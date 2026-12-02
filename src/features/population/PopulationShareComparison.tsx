import { useEffect, useRef, type CSSProperties } from 'react';
import { populationColor, type PopulationData, type PopulationMonth } from './populationData';
import './PopulationShareComparison.css';

export default function PopulationShareComparison({
  data,
  month,
  selectedDongCode,
  onClose,
}: {
  data: PopulationData;
  month: PopulationMonth;
  selectedDongCode: string | null;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  function closeComparison() {
    dialog.current?.close();
    onClose();
  }
  const rows = data.dongs
    .map((d) => ({
      code: d.properties.dongCode,
      name: d.properties.dongName.replaceAll('·', '.'),
      stats: d.properties.statistics[month],
    }))
    .sort((a, b) => {
      const av = a.stats.share65PlusPct,
        bv = b.stats.share65PlusPct;
      if (av === null) return bv === null ? a.name.localeCompare(b.name, 'ko') : 1;
      return bv === null ? -1 : bv - av || a.name.localeCompare(b.name, 'ko');
    });
  const validRows = rows.filter((r) => r.stats.share65PlusPct !== null);
  const totals = rows.reduce(
    (sum, r) => ({
      all: sum.all + r.stats.totalPopulation,
      older: sum.older + r.stats.population65Plus,
    }),
    { all: 0, older: 0 },
  );
  const regionShare = totals.all > 0 ? (100 * totals.older) / totals.all : null;
  const max = Math.min(
    100,
    Math.max(
      10,
      Math.ceil(Math.max(...validRows.map((r) => r.stats.share65PlusPct!), regionShare ?? 0) / 5) *
        5,
    ),
  );
  const ticks = Array.from({ length: 5 }, (_, i) => (max * i) / 4);
  const selected = rows.find((r) => r.code === selectedDongCode);
  const rank =
    selected?.stats.share65PlusPct == null
      ? null
      : 1 +
        validRows.filter((r) => r.stats.share65PlusPct! > selected.stats.share65PlusPct!).length;
  const monthLabel = month === '202610' ? '2026년 10월' : '2026년 6월';
  return (
    <dialog
      ref={dialog}
      className="population-share-dialog"
      aria-labelledby="population-share-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="population-share-header">
        <div>
          <p>{monthLabel} 주민등록 인구</p>
          <h2 id="population-share-title">행정동별 65세 이상 인구 비율</h2>
        </div>
        <button
          type="button"
          className="population-share-close"
          aria-label="행정동별 비율 비교 닫기"
          onClick={closeComparison}
        >
          닫기 ×
        </button>
      </header>
      <div className="population-share-summary">
        {selected && (
          <p>
            <strong>
              {selected.name}{' '}
              {selected.stats.share65PlusPct === null
                ? '정보 없음'
                : `${selected.stats.share65PlusPct.toFixed(1)}%`}
            </strong>
            {rank !== null && (
              <span>
                {' '}
                · {validRows.length}개 행정동 중 {rank}번째로 높음
              </span>
            )}
          </p>
        )}
        <p>
          {regionShare !== null ? (
            <>
              미추홀구 전체 <strong>{regionShare.toFixed(1)}%</strong>
              <span className="population-share-line-key" aria-hidden="true" />
            </>
          ) : (
            '미추홀구 전체 비율 정보 없음'
          )}
        </p>
      </div>
      <div
        className="population-share-chart"
        style={
          {
            '--population-region-position': `${regionShare === null ? 0 : (regionShare / max) * 100}%`,
          } as CSSProperties
        }
      >
        <div className="population-share-axis" aria-hidden="true">
          <span>높은 비율 순</span>
          <div>
            {ticks.map((n) => (
              <span key={n}>{Number(n.toFixed(1))}%</span>
            ))}
          </div>
          <span>비율</span>
        </div>
        <ol className="population-share-bars" aria-label="행정동별 고령 인구 비율 비교 그래프">
          {rows.map((r) => (
            <li
              key={r.code}
              data-dong-code={r.code}
              data-selected={r.code === selectedDongCode}
              aria-current={r.code === selectedDongCode ? 'true' : undefined}
              aria-label={`${r.name} ${r.stats.share65PlusPct === null ? '정보 없음' : `${r.stats.share65PlusPct.toFixed(1)}%`}${r.code === selectedDongCode ? ' · 선택한 행정동' : ''}`}
            >
              <span className="population-share-name">{r.name}</span>
              <div
                className={`population-share-track${regionShare === null ? ' no-region-line' : ''}`}
                aria-hidden="true"
              >
                <div
                  className="population-share-fill"
                  style={{
                    width: `${r.stats.share65PlusPct === null ? 0 : (r.stats.share65PlusPct / max) * 100}%`,
                    backgroundColor: populationColor(r.stats.share65PlusPct),
                  }}
                />
              </div>
              <strong className="population-share-value">
                {r.stats.share65PlusPct === null
                  ? '정보 없음'
                  : `${r.stats.share65PlusPct.toFixed(1)}%`}
              </strong>
            </li>
          ))}
        </ol>
      </div>
      <footer className="population-share-footer">
        막대 색은 지도의 65세 이상 비율 색상 구간과 같습니다. 점선은 미추홀구 전체 비율이며, 선택한
        행정동은 테두리로 강조합니다.
      </footer>
    </dialog>
  );
}
