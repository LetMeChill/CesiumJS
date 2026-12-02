import { useState } from 'react';
import type { ShelterCandidate, ShelterPriorityState } from './shelterPriorities';
import './ShelterPriorityPanel.css';
const count = (n: number) => n.toLocaleString('ko-KR');
const score = (n: number) =>
  n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function ShelterCandidateFacts({ candidate }: { candidate: ShelterCandidate }) {
  return (
    <>
      <p className="shelter-score">
        추천 점수{' '}
        <strong>
          {score(candidate.priorityScore)}
          <small> 점</small>
        </strong>
      </p>
      <dl className="shelter-benefits">
        <dt>신규 고온 수혜</dt>
        <dd>{count(candidate.hotResidents)}명</dd>
        <dt>그중 65세 이상</dt>
        <dd>{count(candidate.hotResidents65Plus)}명</dd>
        <dt>전체 신규 수혜</dt>
        <dd>{count(candidate.newResidents)}명</dd>
        {candidate.unknownLstResidents > 0 && (
          <>
            <dt>온도 관측 없음</dt>
            <dd>{count(candidate.unknownLstResidents)}명</dd>
          </>
        )}
      </dl>
    </>
  );
}
export default function ShelterPriorityPanel({
  state,
  focusedId,
  onFocus,
  visible,
  mapEnabled,
  setVisible,
}: {
  state: ShelterPriorityState;
  focusedId: string | null;
  onFocus: (candidate: ShelterCandidate) => void;
  visible: boolean;
  mapEnabled: boolean;
  setVisible: (visible: boolean) => void;
}) {
  const [recommendationsOpen, setRecommendationsOpen] = useState(false);
  return (
    <div className="shelter-priorities" aria-label="쉼터 추가 후보 추천">
      <h4>쉼터 추가 후보 추천</h4>
      <p className="population-note">
        도보 600m 내 신규 수혜에 온도 구간·고령 인구 가중치를 반영한 순서입니다.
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
        <p className="population-note">무더위쉼터 표시를 켜면 후보 위치도 표시할 수 있습니다.</p>
      )}
      <p className="shelter-marker-key">
        <i /> 추천 후보 <i className="selected" /> 선택한 후보
      </p>
      {state.selected.length > 0 && (
        <section className="shelter-selected" aria-label="선택한 쉼터 후보">
          <div className="shelter-section-row">
            <h4>선택한 후보 {state.selected.length}곳</h4>
            <button type="button" onClick={state.reset}>
              전체 초기화
            </button>
          </div>
          <ul>
            {state.selected.map((c) => (
              <li key={c.candidateId}>
                <button type="button" onClick={() => onFocus(c)}>
                  {c.name}
                </button>
                <button
                  type="button"
                  aria-label={`${c.name} 선택 취소`}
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
        {state.loading && <p role="status">선택을 반영해 추천 순위를 계산하고 있습니다.</p>}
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
            <details
              className="shelter-recommendation-list"
              open={recommendationsOpen}
              onToggle={(e) => setRecommendationsOpen(e.currentTarget.open)}
            >
              <summary>현재 추천 {state.data.candidates.length}곳</summary>
              <ol className="shelter-candidates">
                {state.data.candidates.map((c, index) => (
                  <li key={c.candidateId} data-candidate-id={c.candidateId}>
                    <article className={focusedId === c.candidateId ? 'focused' : undefined}>
                      <button
                        type="button"
                        className="shelter-location"
                        aria-label={`${c.name} 위치 보기`}
                        aria-pressed={focusedId === c.candidateId}
                        onClick={() => onFocus(c)}
                      >
                        <span className="shelter-rank">{index + 1}</span>
                        <strong>{c.name}</strong>
                        <span>{c.dong}</span>
                      </button>
                      <ShelterCandidateFacts candidate={c} />
                      <button
                        type="button"
                        className="shelter-add"
                        onClick={() => {
                          state.add(c);
                          onFocus(c);
                        }}
                      >
                        선택에 추가
                      </button>
                    </article>
                  </li>
                ))}
              </ol>
              {!state.data.candidates.length && (
                <p className="population-note">
                  현재 선택 조건에서 추가 고온 수혜가 있는 후보가 없습니다.
                </p>
              )}
            </details>
            <details className="shelter-score-guide">
              <summary>점수 산정 기준</summary>
              <p>
                주거지 온도 80·90·95분위 하한은 각각{' '}
                {state.data.heatBandLowerBoundsC.map((n) => `${n.toFixed(2)}℃`).join(' · ')}입니다.
              </p>
              <p>
                세 고온 구간에 1·2·3점, 65세 이상 주민에게는 2·4·6점을 부여합니다. 기존·선택 쉼터의
                보행권과 겹치는 수혜는 제외합니다.
              </p>
              <p>후보 선택은 비교 시나리오이며 실제 시설 등록이나 설치 결정을 저장하지 않습니다.</p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
