import { useEffect, useState } from 'react';
import { getDefaultDataset } from '../dataset/api/datasetApi';

export interface ShadeSide {
  candidateId: string;
  gridId: string;
  road: string;
  dong: string;
  direction: string;
  longitude: number;
  latitude: number;
  stopName: string;
  stopNumber: string;
  reviewStatus: 'CANDIDATE' | 'AERIAL_REVIEWED';
  measurements: {
    dailyStopTrips: number;
    localMedianLstC: number;
    residents65Plus150m: number;
    nearestShadeDistanceM: number;
  };
  scores: {
    pedestrianDemand: number;
    heatExposure: number;
    olderResidents: number;
    shadeDistance: number;
  };
  priorityScore: number;
}
export interface ShadeCrossing {
  crossingId: string;
  priorityScore: number;
  sides: ShadeSide[];
}
export interface ShadePriorities {
  version: string;
  observationDate: string;
  scoringVersion: string;
  candidates: ShadeCrossing[];
}
export type ShadeCandidate = ShadeSide & { crossingId: string };
export interface ShadePriorityState {
  data: ShadePriorities | null;
  selected: ShadeCandidate[];
  loading: boolean;
  error: string | null;
  add: (candidate: ShadeCandidate) => void;
  remove: (id: string) => void;
  reset: () => void;
  retry: () => void;
}
export const shadeName = (side: ShadeSide) =>
  `${side.road} · ${side.stopName} 인근 ${side.direction}쪽`;
export const shadeSides = (data: ShadePriorities | null): ShadeCandidate[] =>
  data?.candidates.flatMap((c) => c.sides.map((s) => ({ ...s, crossingId: c.crossingId }))) ?? [];

export function validateShadePriorities(
  value: unknown,
  selectedIds: string[],
  selectedCrossings: string[] = [],
): ShadePriorities {
  const invalid = () => new Error('그늘막 추천 점수와 위치 자료를 확인할 수 없습니다.');
  if (!value || typeof value !== 'object') throw invalid();
  const data = value as ShadePriorities;
  if (data.version !== 'michuhol-shade-20260616-v1' || data.scoringVersion !== 'shade-score-v1')
    throw new Error('그늘막 추천 자료가 아직 준비되지 않았습니다.');
  if (
    data.observationDate !== '2026-06-16' ||
    !Array.isArray(data.candidates) ||
    data.candidates.length > 10
  )
    throw invalid();
  const crossings = new Set<string>(),
    ids = new Set<string>();
  const text = (v: unknown) => typeof v === 'string' && !!v.trim();
  for (const c of data.candidates) {
    if (
      !c ||
      !text(c.crossingId) ||
      crossings.has(c.crossingId) ||
      selectedCrossings.includes(c.crossingId) ||
      !Array.isArray(c.sides) ||
      !c.sides.length ||
      c.sides.length > 42
    )
      throw invalid();
    crossings.add(c.crossingId);
    for (const s of c.sides) {
      if (
        !s ||
        ![s.candidateId, s.gridId, s.road, s.dong, s.direction, s.stopName, s.stopNumber].every(
          text,
        ) ||
        ids.has(s.candidateId) ||
        selectedIds.includes(s.candidateId) ||
        !['CANDIDATE', 'AERIAL_REVIEWED'].includes(s.reviewStatus) ||
        !Number.isFinite(s.longitude) ||
        s.longitude < 126 ||
        s.longitude > 127 ||
        !Number.isFinite(s.latitude) ||
        s.latitude < 37 ||
        s.latitude > 38
      )
        throw invalid();
      ids.add(s.candidateId);
      const m = s.measurements,
        p = s.scores;
      if (
        !m ||
        !p ||
        ![m.dailyStopTrips, m.residents65Plus150m, m.nearestShadeDistanceM].every(
          (n) => Number.isFinite(n) && n >= 0,
        ) ||
        !Number.isFinite(m.localMedianLstC) ||
        m.localMedianLstC < -100 ||
        m.localMedianLstC > 100 ||
        ![6, 12, 18, 24, 30].includes(p.pedestrianDemand) ||
        ![5, 10, 15, 20, 25].includes(p.heatExposure) ||
        ![5, 10, 15, 20, 25].includes(p.olderResidents) ||
        ![4, 8, 12, 16, 20].includes(p.shadeDistance) ||
        s.priorityScore !== p.pedestrianDemand + p.heatExposure + p.olderResidents + p.shadeDistance
      )
        throw invalid();
    }
    if (
      c.priorityScore !== Math.max(...c.sides.map((s) => s.priorityScore)) ||
      c.sides[0].priorityScore !== c.priorityScore
    )
      throw invalid();
  }
  return data;
}

export async function fetchShadePriorities(
  regionId: number | undefined,
  selected: ShadeCandidate[],
  signal: AbortSignal,
) {
  const timedSignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const id = regionId ?? (await getDefaultDataset(timedSignal)).region.regionId;
  const base = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '');
  if (!base) throw new Error('API 기본 주소가 설정되지 않았습니다.');
  const ids = selected.map((c) => c.candidateId);
  const response = await fetch(`${base}/v1/regions/${id}/population/shade-priorities`, {
    method: 'POST',
    signal: timedSignal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ selectedCandidateIds: ids }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success || !body.result) {
    if (body?.code === 'SHADE404')
      throw new Error('이 지역의 그늘막 추천 자료가 아직 준비되지 않았습니다.');
    if (body?.code === 'SHADE400')
      throw new Error('선택한 후보를 확인할 수 없습니다. 선택을 초기화한 뒤 다시 시도해주세요.');
    throw new Error('그늘막 추천을 불러오지 못했습니다. 다시 시도해주세요.');
  }
  return validateShadePriorities(
    body.result,
    ids,
    selected.map((c) => c.crossingId),
  );
}

export function useShadePriorities(enabled: boolean, regionId?: number): ShadePriorityState {
  const context = String(regionId ?? 'default');
  const [selection, setSelection] = useState<{ context: string; items: ShadeCandidate[] }>({
    context,
    items: [],
  });
  const selected = selection.context === context ? selection.items : [];
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([context, selected, attempt]);
  const [response, setResponse] = useState<{
    key: string;
    data: ShadePriorities | null;
    error: string | null;
  } | null>(null);
  const current = response?.key === key ? response : null;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let active = true;
    const [, items] = JSON.parse(key) as [string, ShadeCandidate[]];
    fetchShadePriorities(regionId, items, controller.signal).then(
      (data) => {
        if (active) setResponse({ key, data, error: null });
      },
      (error) => {
        if (active)
          setResponse({
            key,
            data: null,
            error:
              error?.name === 'TimeoutError'
                ? '그늘막 추천 요청이 지연되고 있습니다. 다시 시도해주세요.'
                : error instanceof TypeError
                  ? '그늘막 추천 서비스에 연결할 수 없습니다.'
                  : error instanceof Error
                    ? error.message
                    : '그늘막 추천을 불러오지 못했습니다.',
          });
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, key, regionId]);
  return {
    data: current?.data ?? null,
    selected,
    loading: enabled && !current,
    error: current?.error ?? null,
    add: (candidate) => {
      const crossing = current?.data?.candidates.find((c) => c.crossingId === candidate.crossingId);
      const side = crossing?.sides.find((c) => c.candidateId === candidate.candidateId);
      if (!crossing || !side) return;
      setSelection((previous) => {
        const items = previous.context === context ? previous.items : [];
        return items.some((c) => c.crossingId === crossing.crossingId)
          ? previous
          : { context, items: [...items, { ...side, crossingId: crossing.crossingId }] };
      });
    },
    remove: (id) =>
      setSelection((previous) => ({
        context,
        items:
          previous.context === context ? previous.items.filter((c) => c.candidateId !== id) : [],
      })),
    reset: () => setSelection({ context, items: [] }),
    retry: () => setAttempt((n) => n + 1),
  };
}
