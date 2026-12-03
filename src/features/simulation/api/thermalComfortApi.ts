import { getAvailability, type Policy } from './simulationApi';

export type RoofMaterial = 'dark' | 'concrete' | 'cool';
export type Moisture = 'dry' | 'intermediate' | 'wet';
export interface ComfortConditions {
  material: RoofMaterial;
  moisture: Moisture;
  crownHeight: 3 | 5 | 7;
}
export interface ThermalComfort {
  baseline: number | null;
  scenario: number | null;
  delta: number | null;
  reason: string | null;
  additionalShadeAreaM2?: number;
  uncertainBuildingHeight?: boolean;
}
const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const unavailable = (reason: string): ThermalComfort => ({
  baseline: null,
  scenario: null,
  delta: null,
  reason,
});

export const comfortReason = (reason: string) =>
  ({
    NO_ROOF: '이 격자에는 계산 대상 옥상이 없습니다.',
    OVERLAPPING_RECORDS: '건물 도형이 중첩되어 계산을 보류했습니다.',
    INSUFFICIENT_RECEPTOR_AREA: '옥상 이용자 대표점을 배치할 면적이 부족합니다.',
    WEATHER_OUT_OF_DOMAIN: '기상 조건이 계산 가능한 범위를 벗어났습니다.',
    BUILDING_HEIGHT_UNCERTAIN: '주변 건물 높이가 불확실해 계산을 보류했습니다.',
    EXISTING_CANOPY_UNCERTAIN: '기존 수관의 그늘이 불확실해 계산을 보류했습니다.',
    SURFACE_TEMPERATURE_MISSING: '지표면온도 자료가 없어 계산할 수 없습니다.',
    WEATHER_MISSING: '기상 자료가 없어 계산할 수 없습니다.',
    OUTSIDE_UTCI_DOMAIN: '입력 조건이 계산 가능한 범위를 벗어났습니다.',
    UNREGISTERED_GRID: '이 격자는 현재 체감온도 계산 자료에 포함되지 않습니다.',
    NO_PEDESTRIAN_POINT:
      '이 격자에는 계산 대상 보행 대표점이 없습니다. 가로수 식재 가능 격자 26개를 지원합니다.',
  })[reason] ?? '현재 자료로는 체감온도를 계산할 수 없습니다.';

export async function getThermalComfort(
  datasetId: number,
  gridId: string,
  policy: Policy,
  conditions: ComfortConditions,
  signal: AbortSignal,
): Promise<ThermalComfort> {
  const base = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '');
  if (!base) throw new Error('API 기본 주소가 설정되지 않았습니다.');
  const prefix = `${base}/v1/datasets/${datasetId}/simulations`;
  const combinedSignal = AbortSignal.any([signal, AbortSignal.timeout(40000)]);
  async function request(path: string, input?: unknown) {
    const response = await fetch(`${prefix}${path}`, {
      method: input === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
      signal: combinedSignal,
    });
    if (response.status === 422) return null;
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok || !object(body) || body.success !== true || !object(body.result))
      throw new Error(
        response.status === 503
          ? '체감온도 계산 서비스에 연결하지 못했습니다. 다시 시도해주세요.'
          : '체감온도 결과를 불러오지 못했습니다. 다시 시도해주세요.',
      );
    const r = body.result;
    if (
      r.datasetCode !== 'mch30_platform_fixed_v2' ||
      r.gridVersion !== 'mch30_v1' ||
      r.date !== '2026-06-16' ||
      r.sceneId !== 'LC08_L2SP_116034_20260616_20260626_02_T1'
    )
      throw new Error('선택한 자료와 체감온도 결과의 기준이 일치하지 않습니다.');
    return r;
  }
  function temperatures(g: Record<string, unknown>): ThermalComfort {
    const before = g.baselineUtciC,
      after = g.scenarioUtciC,
      delta = g.deltaUtciC;
    if (
      !finite(before) ||
      !finite(after) ||
      !finite(delta) ||
      Math.abs(after - before - delta) > 1e-5
    )
      throw new Error('체감온도 전후 값과 변화량을 확인할 수 없습니다.');
    return { baseline: before, scenario: after, delta, reason: null };
  }
  if (policy === 'green-roof') {
    const eligibility = await request(`/green-roof/utci/eligibility/${encodeURIComponent(gridId)}`);
    if (!eligibility) return unavailable('UNREGISTERED_GRID');
    if (
      eligibility.receptor !== 'ROOFTOP_USER' ||
      eligibility.methodVersion !== 'roof_geometry_pilot_v1' ||
      !object(eligibility.grid) ||
      eligibility.grid.gridId !== gridId ||
      typeof eligibility.grid.eligible !== 'boolean'
    )
      throw new Error('옥상 이용자 체감온도의 대상 격자를 확인할 수 없습니다.');
    if (!eligibility.grid.eligible) return unavailable(String(eligibility.grid.reason));
    const r = await request('/green-roof/utci/scenario', {
      gridId,
      roofMaterial: conditions.material,
      moisture: conditions.moisture,
    });
    if (!r) return unavailable('UNREGISTERED_GRID');
    const g = r.grid;
    if (
      r.receptor !== 'ROOFTOP_USER' ||
      r.methodVersion !== 'roof_geometry_pilot_v1' ||
      !object(g) ||
      g.gridId !== gridId ||
      typeof g.eligible !== 'boolean' ||
      g.roofMaterial !== conditions.material ||
      g.moisture !== conditions.moisture
    )
      throw new Error('옥상 이용자 체감온도의 계산 조건이 일치하지 않습니다.');
    return g.eligible ? temperatures(g) : unavailable(String(g.reason));
  }
  const availability = await getAvailability(combinedSignal);
  if (!availability.trees[gridId]) return unavailable('NO_PEDESTRIAN_POINT');
  const r = await request('/street-trees/utci/shade', {
    selectedGridIds: [gridId],
    crownHeightM: conditions.crownHeight,
  });
  if (!r) return unavailable('UNREGISTERED_GRID');
  const g = Array.isArray(r.grids) && r.grids.length === 1 ? r.grids[0] : null;
  if (
    r.methodVersion !== 'mch30_walkway_direct_shade_v1' ||
    r.crownHeightM !== conditions.crownHeight ||
    r.receptorHeightM !== 1.1 ||
    !object(g) ||
    g.gridId !== gridId ||
    !object(g.pedestrian) ||
    !finite(g.additionalShadeAreaM2) ||
    g.additionalShadeAreaM2 < 0
  )
    throw new Error('보행자 체감온도의 대상 격자와 계산 조건을 확인할 수 없습니다.');
  const p = g.pedestrian;
  if (!['ESTIMATED', 'UNAVAILABLE'].includes(String(p.status)))
    throw new Error('보행자 체감온도 상태를 확인할 수 없습니다.');
  const result = p.status === 'ESTIMATED' ? temperatures(p) : unavailable(String(p.reason));
  return {
    ...result,
    additionalShadeAreaM2: g.additionalShadeAreaM2,
    uncertainBuildingHeight: g.unknownBuildingHeightMayAffectWalkway === true,
  };
}
