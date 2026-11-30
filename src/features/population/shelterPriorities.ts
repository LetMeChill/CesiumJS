import { useEffect, useState } from 'react';
import { getDefaultDataset } from '../dataset/api/datasetApi';

export interface ShelterCandidate {
  candidateId: string;
  name: string;
  dong: string;
  longitude: number;
  latitude: number;
  priorityScore: number;
  hotResidents: number;
  hotResidents65Plus: number;
  newResidents: number;
  unknownLstResidents: number;
}
export interface ShelterPriorities {
  version: string;
  observationDate: string;
  hotThresholdC: number;
  heatBandLowerBoundsC: number[];
  candidates: ShelterCandidate[];
}
export interface ShelterPriorityState {
  data: ShelterPriorities | null;
  selected: ShelterCandidate[];
  loading: boolean;
  error: string | null;
  add: (candidate: ShelterCandidate) => void;
  remove: (id: string) => void;
  reset: () => void;
  retry: () => void;
}

export function validateShelterPriorities(
  value: unknown,
  selectedIds: string[],
): ShelterPriorities {
  const invalid = () => new Error('쉼터 추천 점수와 위치 자료를 확인할 수 없습니다.');
  if (!value || typeof value !== 'object') throw invalid();
  const data = value as ShelterPriorities;
  if (data.version !== 'michuhol-shelter-heat-20260616-v2')
    throw new Error('점수제 쉼터 추천 자료가 아직 준비되지 않았습니다.');
  if (
    data.observationDate !== '2026-06-16' ||
    !Number.isFinite(data.hotThresholdC) ||
    !Array.isArray(data.heatBandLowerBoundsC) ||
    data.heatBandLowerBoundsC.length !== 3 ||
    !data.heatBandLowerBoundsC.every(Number.isFinite) ||
    data.heatBandLowerBoundsC[0] !== data.hotThresholdC ||
    !(
      data.heatBandLowerBoundsC[0] < data.heatBandLowerBoundsC[1] &&
      data.heatBandLowerBoundsC[1] < data.heatBandLowerBoundsC[2]
    ) ||
    !Array.isArray(data.candidates) ||
    data.candidates.length > 10
  )
    throw invalid();
  const seen = new Set<string>();
  for (const candidate of data.candidates) {
    if (
      !candidate ||
      typeof candidate.candidateId !== 'string' ||
      !candidate.candidateId.trim() ||
      seen.has(candidate.candidateId) ||
      selectedIds.includes(candidate.candidateId) ||
      typeof candidate.name !== 'string' ||
      !candidate.name.trim() ||
      typeof candidate.dong !== 'string' ||
      !candidate.dong.trim() ||
      !Number.isFinite(candidate.longitude) ||
      candidate.longitude < 126 ||
      candidate.longitude > 127 ||
      !Number.isFinite(candidate.latitude) ||
      candidate.latitude < 37 ||
      candidate.latitude > 38 ||
      !Number.isFinite(candidate.priorityScore) ||
      candidate.priorityScore < 0 ||
      ![
        candidate.hotResidents,
        candidate.hotResidents65Plus,
        candidate.newResidents,
        candidate.unknownLstResidents,
      ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      candidate.hotResidents65Plus > candidate.hotResidents ||
      candidate.hotResidents > candidate.newResidents ||
      candidate.unknownLstResidents > candidate.newResidents
    )
      throw invalid();
    seen.add(candidate.candidateId);
  }
  // Preserve the API order: displayed scores are rounded and must not be re-sorted.
  return data;
}

export async function fetchShelterPriorities(
  regionId: number | undefined,
  ids: string[],
  signal: AbortSignal,
) {
  const timedSignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const id = regionId ?? (await getDefaultDataset(timedSignal)).region.regionId;
  const base = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '');
  if (!base) throw new Error('API 기본 주소가 설정되지 않았습니다.');
  const response = await fetch(`${base}/v1/regions/${id}/population/shelter-priorities`, {
    method: 'POST',
    signal: timedSignal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ selectedCandidateIds: ids }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success || !body.result) {
    if (body?.code === 'SHELTER404')
      throw new Error('이 지역의 쉼터 추천 자료가 아직 준비되지 않았습니다.');
    if (body?.code === 'SHELTER400')
      throw new Error('선택한 후보를 확인할 수 없습니다. 선택을 초기화한 뒤 다시 시도해주세요.');
    throw new Error('쉼터 추천을 불러오지 못했습니다. 다시 시도해주세요.');
  }
  return validateShelterPriorities(body.result, ids);
}

export function useShelterPriorities(enabled: boolean, regionId?: number): ShelterPriorityState {
  const context = String(regionId ?? 'default');
  const [selection, setSelection] = useState<{ context: string; items: ShelterCandidate[] }>({
    context,
    items: [],
  });
  const selected = selection.context === context ? selection.items : [];
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([context, selected.map((c) => c.candidateId), attempt]);
  const [response, setResponse] = useState<{
    key: string;
    data: ShelterPriorities | null;
    error: string | null;
  } | null>(null);
  const current = response?.key === key ? response : null;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let active = true;
    const [, ids] = JSON.parse(key) as [string, string[]];
    fetchShelterPriorities(regionId, ids, controller.signal).then(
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
                ? '쉼터 추천 요청이 지연되고 있습니다. 다시 시도해주세요.'
                : error instanceof TypeError
                  ? '쉼터 추천 서비스에 연결할 수 없습니다.'
                  : error instanceof Error
                    ? error.message
                    : '쉼터 추천을 불러오지 못했습니다.',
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
      if (!current?.data?.candidates.some((c) => c.candidateId === candidate.candidateId)) return;
      setSelection((previous) => {
        const items = previous.context === context ? previous.items : [];
        return items.some((c) => c.candidateId === candidate.candidateId)
          ? previous
          : { context, items: [...items, candidate] };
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
