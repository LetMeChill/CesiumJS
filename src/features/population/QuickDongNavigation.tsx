import type { PopulationData, DongFeature } from './populationData';
import './QuickDongNavigation.css';
export default function QuickDongNavigation({
  data,
  loading,
  error,
  selectedCode,
  onExpand,
  onSelect,
  onRetry,
  ready,
}: {
  data: PopulationData | null;
  loading: boolean;
  error: string | null;
  selectedCode: string | null;
  onExpand: () => void;
  onSelect: (dong: DongFeature) => void;
  onRetry: () => void;
  ready: boolean;
}) {
  const dongs = [...(data?.dongs ?? [])].sort((a, b) =>
    a.properties.dongName.localeCompare(b.properties.dongName, 'ko'),
  );
  return (
    <details
      className="control-section quick-dong-navigation"
      onToggle={(e) => {
        if (e.currentTarget.open) onExpand();
      }}
    >
      <summary>빠른 이동</summary>
      <div className="quick-dong-content">
        {loading && (
          <p className="muted" role="status">
            행정동 목록을 불러오는 중입니다.
          </p>
        )}
        {error && (
          <div role="alert">
            <p className="muted">{error}</p>
            <button type="button" className="location-button" onClick={onRetry}>
              행정동 다시 불러오기
            </button>
          </div>
        )}
        {!error && dongs.length > 0 && (
          <>
            <p className="muted">행정동을 선택하면 해당 경계로 이동합니다.</p>
            <div className="quick-dong-list" aria-label="미추홀구 행정동 빠른 이동">
              {dongs.map((d) => (
                <button
                  type="button"
                  key={d.properties.dongCode}
                  aria-pressed={selectedCode === d.properties.dongCode}
                  disabled={!ready}
                  onClick={() => onSelect(d)}
                >
                  {d.properties.dongName.replaceAll('·', '.')}
                  <span aria-hidden="true">↗</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
