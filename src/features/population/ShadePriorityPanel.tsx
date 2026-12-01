import { shadeName, type ShadeCandidate, type ShadePriorityState } from './shadePriorities';
import './ShelterPriorityPanel.css';
import './ShadePriorityPanel.css';
const number = (n: number, digits = 0) =>
  n.toLocaleString('ko-KR', { maximumFractionDigits: digits });

export function ShadeCandidateFacts({ candidate: c }: { candidate: ShadeCandidate }) {
  const m = c.measurements,
    s = c.scores;
  return (
    <>
      <p className="shelter-score">
        추천 점수{' '}
        <strong>
          {c.priorityScore}
          <small> / 100점</small>
        </strong>
      </p>
      <dl className="shelter-benefits shade-measurements">
        <dt>정류장 일평균 승하차</dt>
        <dd>
          {number(m.dailyStopTrips, 1)}건 · {s.pedestrianDemand}/30점
        </dd>
        <dt>주변 지표면온도</dt>
        <dd>
          {number(m.localMedianLstC, 2)}℃ · {s.heatExposure}/25점
        </dd>
        <dt>150m 내 65세 이상 추정</dt>
        <dd>
          {number(m.residents65Plus150m)}명 · {s.olderResidents}/25점
        </dd>
        <dt>가장 가까운 그늘막</dt>
        <dd>
          직선 {number(m.nearestShadeDistanceM)}m · {s.shadeDistance}/20점
        </dd>
      </dl>
      <p className="population-note">
        {c.reviewStatus === 'AERIAL_REVIEWED' ? '항공사진 검토 완료' : '1차 공간 조건 통과'} · 설치
        전 현장 확인 필요
      </p>
    </>
  );
}

export default function ShadePriorityPanel({
  state,
  focusedId,
  onFocus,
  visible,
  mapEnabled,
  setVisible,
}: {
  state: ShadePriorityState;
  focusedId: string | null;
  onFocus: (candidate: ShadeCandidate) => void;
  visible: boolean;
  mapEnabled: boolean;
  setVisible: (value: boolean) => void;
}) {
  return (
    <div className="shelter-priorities shade-priorities" aria-label="그늘막 추가 후보 추천">
      <h4>그늘막 추가 후보 추천</h4>
      <p className="population-note">
        횡단보도별 가장 높은 대기 지점 점수로 최대 10곳을 추천합니다. 한쪽을 선택하면 같은 횡단보도
        양쪽이 추천에서 제외됩니다.
      </p>
      <label className="check-row">
        <input
          type="checkbox"
          checked={mapEnabled && visible}
          disabled={!mapEnabled}
          onChange={(e) => setVisible(e.target.checked)}
        />
        후보 위치 표시
      </label>
      {!mapEnabled && (
        <p className="population-note">그늘막 표시를 켜면 후보 위치도 표시할 수 있습니다.</p>
      )}
      <p className="shelter-marker-key">
        <i /> 추천 대기 지점 <i className="selected" /> 선택한 지점
      </p>
      {state.selected.length > 0 && (
        <section className="shelter-selected" aria-label="선택한 그늘막 후보">
          <div className="shelter-section-row">
            <h4>선택한 횡단보도 {state.selected.length}곳</h4>
            <button type="button" onClick={state.reset}>
              전체 초기화
            </button>
          </div>
          <ul>
            {state.selected.map((c) => (
              <li key={c.candidateId}>
                <button type="button" onClick={() => onFocus(c)}>
                  {shadeName(c)}
                </button>
                <button
                  type="button"
                  aria-label={`${shadeName(c)} 선택 취소`}
                  onClick={() => state.remove(c.candidateId)}
                >
                  취소
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div aria-live="polite" aria-busy={state.loading}>
        {state.loading && <p role="status">선택을 반영해 그늘막 추천을 불러오고 있습니다.</p>}
        {state.error && (
          <div role="alert">
            <p>{state.error}</p>
            <button type="button" onClick={state.retry}>
              추천 다시 불러오기
            </button>
          </div>
        )}
        {state.data && (
          <>
            <p className="population-note">
              기준일 {state.data.observationDate} · 고정 자료 · 인구 표시월과 별개
            </p>
            <h4>현재 추천 횡단보도 {state.data.candidates.length}곳</h4>
            <ol className="shelter-candidates">
              {state.data.candidates.map((crossing, index) => (
                <li key={crossing.crossingId} data-crossing-id={crossing.crossingId}>
                  <article>
                    <div className="shelter-section-row">
                      <strong>
                        {index + 1}. {crossing.sides[0].stopName} 인근
                      </strong>
                      <span>{crossing.priorityScore}점</span>
                    </div>
                    {crossing.sides.map((side) => {
                      const c = { ...side, crossingId: crossing.crossingId };
                      return (
                        <section
                          className={`shade-side${focusedId === c.candidateId ? ' focused' : ''}`}
                          key={c.candidateId}
                          data-candidate-id={c.candidateId}
                        >
                          <button
                            type="button"
                            className="shade-location"
                            aria-label={`${shadeName(c)} 위치 보기`}
                            aria-pressed={focusedId === c.candidateId}
                            onClick={() => onFocus(c)}
                          >
                            <strong>{c.direction}쪽 대기 지점</strong>
                            <span>
                              {c.road} · {c.dong}
                            </span>
                          </button>
                          <ShadeCandidateFacts candidate={c} />
                          <button
                            type="button"
                            className="shelter-add"
                            onClick={() => {
                              state.add(c);
                              onFocus(c);
                            }}
                          >
                            이 대기 지점 선택에 추가
                          </button>
                        </section>
                      );
                    })}
                  </article>
                </li>
              ))}
            </ol>
            {!state.data.candidates.length && (
              <p className="population-note">추천 가능한 횡단보도를 모두 선택했습니다.</p>
            )}
            <details className="shelter-score-guide">
              <summary>점수 산정 기준</summary>
              <p>
                정류장 승하차 30점, 주변 온도 25점, 150m 내 고령 추정 인구 25점, 기존 그늘막 거리
                20점을 합산합니다.
              </p>
              <table>
                <caption>단계별 배점과 하한 포함 기준</caption>
                <thead>
                  <tr>
                    <th>항목</th>
                    <th>2~5단계 하한</th>
                    <th>1~5단계 점수</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>승하차 건/일</th>
                    <td>200 / 400 / 700 / 1,000</td>
                    <td>6 / 12 / 18 / 24 / 30</td>
                  </tr>
                  <tr>
                    <th>온도 ℃</th>
                    <td>42.5 / 43 / 43.5 / 44</td>
                    <td>5 / 10 / 15 / 20 / 25</td>
                  </tr>
                  <tr>
                    <th>고령 추정 인구 명</th>
                    <td>200 / 300 / 400 / 500</td>
                    <td>5 / 10 / 15 / 20 / 25</td>
                  </tr>
                  <tr>
                    <th>그늘막 거리 m</th>
                    <td>75 / 100 / 150 / 200</td>
                    <td>4 / 8 / 12 / 16 / 20</td>
                  </tr>
                </tbody>
              </table>
              <p>
                승하차는 2026년 6월 정류장 이용 지표이며 실제 횡단보도 통행량은 아닙니다. 온도는
                주변 3×3 격자의 중앙값, 고령 인구는 WorldPop 2026의 직선 150m 추정치입니다. 아래
                행정동 주민등록 통계와 기준이 다릅니다.
              </p>
              <p>
                43개 원지점 중 보류 1곳을 제외한 42개 지점·34개 횡단보도가 대상입니다. 선택해도 다른
                횡단보도 점수는 바뀌지 않으며 주민 수·승하차를 합산하지 않습니다. 선택은 비교
                시나리오로 실제 시설 등록을 저장하지 않습니다.
              </p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
