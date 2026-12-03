import { useEffect, useState } from 'react';
import {
  getThermalComfort,
  comfortReason,
  type ComfortConditions,
  type ThermalComfort,
} from '../api/thermalComfortApi';
import type { Policy } from '../api/simulationApi';
import './ThermalComfort.css';
import '../../../styles/resultSectionHeading.css';

const defaults: ComfortConditions = { material: 'concrete', moisture: 'wet', crownHeight: 5 };
const format = (n: number) => n.toFixed(2);
function useComfort(
  datasetId: number,
  gridId: string,
  policy: Policy,
  conditions: ComfortConditions,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data: ThermalComfort | null;
    error: string | null;
  } | null>(null);
  const key = JSON.stringify([datasetId, gridId, policy, conditions, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    getThermalComfort(datasetId, gridId, policy, conditions, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ key, data, error: null });
      },
      (error) => {
        if (!controller.signal.aborted)
          setState({
            key,
            data: null,
            error:
              error instanceof DOMException && error.name === 'TimeoutError'
                ? '체감온도 응답이 지연되고 있습니다. 다시 시도해주세요.'
                : error instanceof Error
                  ? error.message
                  : '체감온도를 불러오지 못했습니다.',
          });
      },
    );
    return () => controller.abort();
  }, [datasetId, gridId, policy, conditions, key]);
  const current = state?.key === key ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: current === null,
    retry: () => setAttempt((v) => v + 1),
  };
}
function Conditions({
  policy,
  conditions,
  onChange,
  baselineOnly = false,
}: {
  policy: Policy;
  conditions: ComfortConditions;
  onChange: (c: ComfortConditions) => void;
  baselineOnly?: boolean;
}) {
  return (
    <div className="comfort-conditions">
      {policy === 'green-roof' ? (
        <>
          <label>
            기존 지붕 재질
            <select
              value={conditions.material}
              onChange={(e) =>
                onChange({
                  ...conditions,
                  material: e.target.value as ComfortConditions['material'],
                })
              }
            >
              <option value="dark">어두운 방수면</option>
              <option value="concrete">보통 콘크리트</option>
              <option value="cool">밝은 고반사 지붕</option>
            </select>
          </label>
          {!baselineOnly && (
            <label>
              녹화 후 수분 상태
              <select
                value={conditions.moisture}
                onChange={(e) =>
                  onChange({
                    ...conditions,
                    moisture: e.target.value as ComfortConditions['moisture'],
                  })
                }
              >
                <option value="dry">건조</option>
                <option value="intermediate">중간</option>
                <option value="wet">습윤</option>
              </select>
            </label>
          )}
        </>
      ) : (
        !baselineOnly && (
          <label>
            수관 높이
            <select
              value={conditions.crownHeight}
              onChange={(e) =>
                onChange({
                  ...conditions,
                  crownHeight: Number(e.target.value) as ComfortConditions['crownHeight'],
                })
              }
            >
              <option value="3">3m</option>
              <option value="5">5m</option>
              <option value="7">7m</option>
            </select>
          </label>
        )
      )}
    </div>
  );
}
function Status({ value }: { value: ReturnType<typeof useComfort> }) {
  return (
    <>
      {value.loading && <p role="status">체감온도를 계산하고 있습니다.</p>}
      {value.data?.reason && (
        <p className="comfort-unavailable">{comfortReason(value.data.reason)}</p>
      )}
      {value.error && (
        <div className="comfort-error" role="alert">
          <p>{value.error}</p>
          <button type="button" onClick={value.retry}>
            체감온도 다시 불러오기
          </button>
        </div>
      )}
    </>
  );
}
export function ThermalComfortCard({ datasetId, gridId }: { datasetId: number; gridId: string }) {
  const [policy, setPolicy] = useState<Policy>('green-roof');
  const [conditions, setConditions] = useState(defaults);
  const value = useComfort(datasetId, gridId, policy, conditions);
  return (
    <section className="temperature-card thermal-comfort-card" aria-label="선택 격자 체감온도">
      <span>{policy === 'green-roof' ? '옥상 이용자 체감온도' : '보행자 체감온도'} (UTCI)</span>
      <strong className={value.data?.baseline == null ? 'comfort-empty' : undefined}>
        {value.data?.baseline != null ? (
          <>
            {format(value.data.baseline)}
            <small> ℃</small>
          </>
        ) : value.loading ? (
          '계산 중'
        ) : value.error ? (
          '조회 실패'
        ) : (
          '계산 불가'
        )}
      </strong>
      <Status value={value} />
      <p>정책 적용 전 추정값입니다.</p>
      <div className="comfort-conditions">
        <label>
          평가 대상
          <select value={policy} onChange={(e) => setPolicy(e.target.value as Policy)}>
            <option value="green-roof">옥상 이용자</option>
            <option value="street-trees">보행자</option>
          </select>
        </label>
      </div>
      <Conditions policy={policy} conditions={conditions} onChange={setConditions} baselineOnly />
      <p className="comfort-source">
        2026. 6. 16. 관측 시점 기준
        <br />
        기온·습도·바람·복사열을 반영한 추정값입니다.
      </p>
    </section>
  );
}
export function ThermalComfortComparison({
  datasetId,
  gridId,
  policy,
}: {
  datasetId: number;
  gridId: string;
  policy: Policy;
}) {
  const [conditions, setConditions] = useState(defaults);
  const value = useComfort(datasetId, gridId, policy, conditions);
  const label = policy === 'green-roof' ? '옥상 이용자 체감온도' : '보행자 체감온도';
  return (
    <section className="comfort-comparison" aria-label={`${label} 적용 전후 비교`}>
      <h3 className="result-section-heading">
        2. <span className="result-temperature-title">{label} (UTCI)</span> 비교{' '}
        <small className="result-policy-subtitle">
          ({policy === 'green-roof' ? '옥상녹화' : '가로수 식재'} 적용 전후)
        </small>
      </h3>
      <Conditions policy={policy} conditions={conditions} onChange={setConditions} />
      <p className="comfort-source">
        기온·습도·바람·복사열을 반영한 추정값입니다. 아래 조건은 체감온도 계산에 적용됩니다.
      </p>
      <div className="policy-metrics comfort-metrics">
        {(['baseline', 'scenario', 'delta'] as const).map((key, i) => {
          const n = value.data?.[key];
          return (
            <article className="policy-metric" key={key}>
              <span>{['적용 전 체감온도', '적용 후 체감온도', '체감온도 변화량'][i]}</span>
              <strong
                className={
                  n == null
                    ? 'comfort-empty'
                    : key === 'delta'
                      ? n < 0
                        ? 'temperature-decrease'
                        : n > 0
                          ? 'temperature-increase'
                          : undefined
                      : undefined
                }
              >
                {n == null ? (
                  value.loading ? (
                    '계산 중'
                  ) : value.error ? (
                    '조회 실패'
                  ) : (
                    '계산 불가'
                  )
                ) : (
                  <>
                    {key === 'delta' ? (n < 0 ? '−' : n > 0 ? '+' : '') : ''}
                    {format(key === 'delta' ? Math.abs(n) : n)}
                    <small> ℃</small>
                  </>
                )}
              </strong>
            </article>
          );
        })}
      </div>
      <Status value={value} />
      {value.data?.additionalShadeAreaM2 != null && (
        <p className="comfort-shade-area">
          보행 통로 추가 그늘 면적 <strong>{format(value.data.additionalShadeAreaM2)}㎡</strong>
        </p>
      )}
      <p className="comfort-source">
        {policy === 'green-roof'
          ? '선택 격자의 후보 옥상 면적 전체를 녹화했을 때, 옥상 위 이용자의 체감온도입니다.'
          : '높이 1.1m의 지정 보행 대표점에서 직달일사 차폐에 따른 변화입니다. 통로 전체의 평균값이 아닙니다.'}{' '}
        2026. 6. 16. 관측 시점의 조건이며 실제 시공 효과를 보장하지 않습니다.
      </p>
      {value.data?.uncertainBuildingHeight && (
        <p className="comfort-source">
          높이가 확인되지 않은 건물이 보행 통로의 그늘에 영향을 줄 수 있습니다.
        </p>
      )}
    </section>
  );
}
