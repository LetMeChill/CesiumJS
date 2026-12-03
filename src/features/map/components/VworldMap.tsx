import { ThermalComfortCard } from '../../simulation/components/ThermalComfort';
import { useShelterPriorities, type ShelterCandidate } from '../../population/shelterPriorities';
import { captureFailureMessage } from '../utils/mapSnapshot';
import QuickDongNavigation from '../../population/QuickDongNavigation';
import { dongSelection, type DongFeature } from '../../population/populationData';
import ShelterPriorityPanel from '../../population/ShelterPriorityPanel';
import ShadePriorityPanel from '../../population/ShadePriorityPanel';
import {
  useShadePriorities,
  shadeSides,
  shadeName,
  type ShadeCandidate,
} from '../../population/shadePriorities';
import ProtectionReviewPanel from '../../population/ProtectionReviewPanel';
import {
  PopulationControls,
  PopulationLegend,
  PopulationDetail,
} from '../../population/PopulationPanels';
import {
  usePopulationData,
  inPopulationDong,
  type PopulationMonth,
  type PopulationSelection,
} from '../../population/populationData';
import { useEffect, useRef, useState } from 'react';
import type { DatasetSummary } from '../../dataset/api/datasetApi';
import type { GridMapItem } from '../../grid/api/gridApi';
import { useGridDetail } from '../../grid/hooks/useGridDetail';
import { MAP_CHANNEL, type MapCommand, type MapEvent, type MapSnapshot } from '../vworldProtocol';
import { LST_COLOR_STOPS, type LstColorStop } from '../utils/lstColor';
import GridSpatialDetails, { type GridSpatialValues } from './GridSpatialDetails';
import './CesiumMap.css';
import PolicyWorkspace from '../../simulation/components/PolicyWorkspace';

// 브이월드 SDK는 별도 문서에서 실행해 npm Cesium과 전역 객체·자원 경로 충돌을 막는다.
export default function VworldMap() {
  const spatialPreview =
    import.meta.env.DEV && new URLSearchParams(location.search).get('preview') === 'grid-detail';
  const [mode, setMode] = useState<'heat' | 'population'>('heat');
  const modeRef = useRef<'heat' | 'population'>('heat');
  const [populationMonth, setPopulationMonth] = useState<PopulationMonth>('202610');
  const [shelters, setShelters] = useState(true);
  const [shade, setShade] = useState(true);
  const [radius, setRadius] = useState<0 | 300 | 500>(0);
  const [populationSelection, setPopulationSelection] = useState<PopulationSelection | null>(null);
  const [populationDetailOpen, setPopulationDetailOpen] = useState(true);
  const [previewCase, setPreviewCase] = useState('values');
  const previewValues: GridSpatialValues | null = spatialPreview
    ? {
        ndvi: previewCase === 'missing' ? null : previewCase === 'zero' ? 0 : 0.28,
        buildingCoverageRatio: previewCase === 'missing' ? null : previewCase === 'zero' ? 0 : 0.42,
        forestGrassRatio: previewCase === 'missing' ? null : previewCase === 'zero' ? 0 : 0.18,
        roadRatio: previewCase === 'missing' ? null : previewCase === 'zero' ? 0 : 0.31,
        waterRatio: previewCase === 'missing' ? null : 0,
        imperviousRatio: previewCase === 'missing' ? null : previewCase === 'zero' ? 0 : 0.67,
      }
    : null;
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [dataset, setDataset] = useState<DatasetSummary | null>(null);
  const [quickNavigationRequested, setQuickNavigationRequested] = useState(false);
  const [quickDongCode, setQuickDongCode] = useState<string | null>(null);
  const population = usePopulationData(
    mode === 'population' || quickNavigationRequested,
    dataset?.region.regionId,
  );
  const [reviewType, setReviewType] = useState<'heat_shelter' | 'shade'>('heat_shelter');
  const [candidateVisible, setCandidateVisible] = useState(true);
  const [focusedCandidateId, setFocusedCandidateId] = useState<string | null>(null);
  const shelterPriorities = useShelterPriorities(
    mode === 'population' && !!population.data && reviewType === 'heat_shelter',
    population.regionId,
  );
  const shadePriorities = useShadePriorities(
    mode === 'population' && !!population.data && reviewType === 'shade',
    population.regionId,
  );
  const [shadeCandidateVisible, setShadeCandidateVisible] = useState(true);
  const shadeItems = [...shadeSides(shadePriorities.data), ...shadePriorities.selected];
  const focusedShadeCandidate =
    shadeItems.find((c) => c.candidateId === focusedCandidateId) ?? null;
  const candidateItems = [
    ...(shelterPriorities.data?.candidates ?? []),
    ...shelterPriorities.selected,
  ];
  const focusedCandidate = candidateItems.find((c) => c.candidateId === focusedCandidateId) ?? null;
  const candidateFocusHandler = useRef<(id: string) => void>(() => {});

  const [selected, setSelected] = useState<GridMapItem | null>(null);
  const detail = useGridDetail(dataset?.datasetId, selected?.gridId ?? null, !spatialPreview);
  const [detailOpen, setDetailOpen] = useState(false);
  const [treesVisible, setTreesVisible] = useState(false);
  const [treeCount, setTreeCount] = useState<number | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [mapSnapshot, setMapSnapshot] = useState<MapSnapshot | null>(null);
  const [mapSnapshotError, setMapSnapshotError] = useState<string | null>(null);
  const snapshotRequest = useRef<{ requestId: string; gridId: string } | null>(null);
  const snapshotTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!policyOpen) {
      window.clearTimeout(snapshotTimer.current);
      snapshotRequest.current = null;
    }
  }, [policyOpen]);
  useEffect(
    () => () => {
      window.clearTimeout(snapshotTimer.current);
      snapshotRequest.current = null;
    },
    [],
  );
  const [count, setCount] = useState<number | null>(null);
  const [heatmapReady, setHeatmapReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [heatVisible, setHeatVisible] = useState(true);
  const [buildingVisible, setBuildingVisible] = useState(true);
  const [opacity, setOpacity] = useState(60);
  const [roadOpacity, setRoadOpacity] = useState(85);
  const [heatView, setHeatView] = useState<'roads' | 'area'>('roads');
  const [vegetation, setVegetation] = useState(false);
  const [colorStops, setColorStops] = useState<readonly LstColorStop[]>(LST_COLOR_STOPS);
  const [surfaceWarning, setSurfaceWarning] = useState<string | null>(null);
  function send(command: MapCommand) {
    frameRef.current?.contentWindow?.postMessage(
      { channel: MAP_CHANNEL, command },
      location.origin,
    );
  }
  function requestMapSnapshot() {
    if (!selected) return;
    window.clearTimeout(snapshotTimer.current);
    setMapSnapshot(null);
    setMapSnapshotError(null);
    const request = { requestId: crypto.randomUUID(), gridId: selected.gridId };
    snapshotRequest.current = request;
    snapshotTimer.current = window.setTimeout(() => {
      if (snapshotRequest.current?.requestId === request.requestId) {
        // A delayed valid reply may still arrive; a retry replaces its request ID.
        setMapSnapshotError(captureFailureMessage('TIMEOUT'));
      }
    }, 11000);
    send({ type: 'capture-selection', ...request });
  }
  function openPolicy() {
    requestMapSnapshot();
    setPolicyOpen(true);
  }
  useEffect(() => {
    const receive = (message: MessageEvent) => {
      if (
        message.origin !== location.origin ||
        message.source !== frameRef.current?.contentWindow ||
        message.data?.channel !== MAP_CHANNEL
      )
        return;
      const event = message.data.event as MapEvent | undefined;
      if (event?.type === 'selection-snapshot') {
        const request = snapshotRequest.current;
        if (!request || event.requestId !== request.requestId || event.gridId !== request.gridId)
          return;
        window.clearTimeout(snapshotTimer.current);
        snapshotRequest.current = null;
        const image = event.snapshot;
        if (
          image &&
          image.gridId === request.gridId &&
          typeof image.imageUrl === 'string' &&
          image.imageUrl.startsWith('data:image/png;base64,') &&
          image.imageUrl.length < 15000000 &&
          [image.marker?.x, image.marker?.y].every(
            (value) => Number.isFinite(value) && value >= 0 && value <= 1,
          )
        ) {
          setMapSnapshot(image);
          setMapSnapshotError(null);
        } else setMapSnapshotError(captureFailureMessage(event.error));
      } else if (event?.type === 'tree-availability') {
        if (
          Number.isInteger(event.count) &&
          event.count >= 0 &&
          (event.error === null || typeof event.error === 'string')
        ) {
          setTreeCount(event.count);
          setTreeError(event.error);
        }
      } else if (event?.type === 'ready') {
        window.clearTimeout(timeoutRef.current);
        setDataset(event.dataset);
        setColorStops(event.colorStops);
        setCount(event.count);
        setHeatmapReady(true);
        setLoading(false);
        setError(null);
      } else if (
        event?.type === 'shelter-candidate-selected' ||
        event?.type === 'shade-candidate-selected'
      ) {
        if (modeRef.current === 'population') candidateFocusHandler.current(event.candidateId);
      } else if (event?.type === 'surface-warning') setSurfaceWarning(event.message);
      else if (event?.type === 'population-selected') {
        if (modeRef.current === 'population') {
          setFocusedCandidateId(null);
          setPopulationSelection(event.selection);
          setPopulationDetailOpen(true);
        }
      } else if (event?.type === 'selected') {
        if (modeRef.current !== 'heat') return;
        setSelected(event.grid);
        setDetailOpen(event.grid !== null);
        setPolicyOpen(false);
      } else if (event?.type === 'error') {
        window.clearTimeout(timeoutRef.current);
        setError(event.message);
        setLoading(false);
      }
    };
    window.addEventListener('message', receive);
    const timer = window.setTimeout(() => {
      setLoading(false);
      setError(
        '지도 연결이 지연되고 있습니다. 브이월드 연결 상태와 백엔드 실행 상태를 확인해주세요.',
      );
    }, 120000);
    timeoutRef.current = timer;
    return () => {
      window.removeEventListener('message', receive);
      window.clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (heatmapReady)
      send({
        type: 'layers',
        heat: heatVisible && mode === 'heat',
        buildings: buildingVisible,
        opacity,
        roadOpacity,
        heatView,
        vegetation: vegetation && mode === 'heat',
        names: false,
      });
  }, [
    mode,
    heatVisible,
    buildingVisible,
    opacity,
    roadOpacity,
    heatmapReady,
    heatView,
    vegetation,
  ]);
  useEffect(() => {
    if (heatmapReady)
      send({
        type: 'population',
        visible: mode === 'population',
        month: populationMonth,
        shelters,
        shade,
        radius,
        selection: populationSelection,
        data: population.data,
      });
  }, [
    mode,
    populationMonth,
    shelters,
    shade,
    radius,
    populationSelection,
    population.data,
    heatmapReady,
  ]);
  useEffect(() => {
    if (heatmapReady) send({ type: 'tree-availability', visible: treesVisible && mode === 'heat' });
  }, [heatmapReady, treesVisible, mode]);
  useEffect(() => {
    if (heatmapReady)
      send({
        type: 'shelter-candidates',
        visible:
          mode === 'population' && reviewType === 'heat_shelter' && shelters && candidateVisible,
        candidates: shelterPriorities.data?.candidates ?? [],
        selected: shelterPriorities.selected,
        focusedId: focusedCandidate?.candidateId ?? null,
      });
  }, [
    heatmapReady,
    mode,
    reviewType,
    candidateVisible,
    shelters,
    shelterPriorities.data,
    shelterPriorities.selected,
    focusedCandidate,
  ]);
  useEffect(() => {
    if (!heatmapReady) return;
    send({
      type: 'shade-candidates',
      visible: mode === 'population' && reviewType === 'shade' && shade && shadeCandidateVisible,
      candidates:
        shadePriorities.data?.candidates.flatMap((c, index) =>
          c.sides.map((s) => ({ ...s, name: shadeName(s), rank: index + 1 })),
        ) ?? [],
      selected: shadePriorities.selected.map((c) => ({ ...c, name: shadeName(c) })),
      focusedId: focusedShadeCandidate?.candidateId ?? null,
    });
  }, [
    heatmapReady,
    mode,
    reviewType,
    shade,
    shadeCandidateVisible,
    shadePriorities.data,
    shadePriorities.selected,
    focusedShadeCandidate,
  ]);
  const quickDong =
    population.data?.dongs.find((d) => d.properties.dongCode === quickDongCode) ?? null;
  useEffect(() => {
    if (heatmapReady) send({ type: 'dong-boundary', dong: quickDong });
  }, [heatmapReady, quickDong]);
  function navigateDong(dong: DongFeature) {
    if (mode === 'heat' && quickDongCode === dong.properties.dongCode) {
      setQuickDongCode(null);
      return;
    }
    setQuickDongCode(dong.properties.dongCode);
    if (mode === 'population') selectPopulation(dongSelection(dong));
    send({ type: 'dong-boundary', dong, focus: true });
  }
  function switchMode(next: 'heat' | 'population') {
    modeRef.current = next;
    setMode(next);
    setPolicyOpen(false);
    if (next === 'population' && heatmapReady) send({ type: 'focus', target: 'whole' });
  }
  function selectPopulation(selection: PopulationSelection) {
    setFocusedCandidateId(null);
    setPopulationSelection(selection);
    setPopulationDetailOpen(true);
    if (heatmapReady)
      send({
        type: 'focus-point',
        longitude: selection.point.longitude,
        latitude: selection.point.latitude,
        range: selection.point.source === 'dong' ? 5000 : 1200,
      });
  }
  function focusCandidate(candidate: ShelterCandidate | ShadeCandidate) {
    setFocusedCandidateId(candidate.candidateId);
    const dong = population.data?.dongs.find((d) =>
      inPopulationDong(candidate.longitude, candidate.latitude, d),
    );
    setPopulationSelection({
      dongCode: dong?.properties.dongCode ?? null,
      facilityId: null,
      point: { longitude: candidate.longitude, latitude: candidate.latitude, source: 'map' },
    });
    setPopulationDetailOpen(true);
    if (heatmapReady)
      send({
        type: 'focus-point',
        longitude: candidate.longitude,
        latitude: candidate.latitude,
        range: 1600,
      });
  }
  useEffect(() => {
    candidateFocusHandler.current = (id) => {
      const candidate = candidateItems.find((c) => c.candidateId === id);
      if (candidate && reviewType === 'heat_shelter' && shelters && candidateVisible)
        focusCandidate(candidate);
      const shadeCandidate = shadeItems.find((c) => c.candidateId === id);
      if (shadeCandidate && reviewType === 'shade' && shade && shadeCandidateVisible)
        focusCandidate(shadeCandidate);
    };
  });
  const reference = dataset
    ? new Date(dataset.referenceTime).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
    : '불러오는 중';
  return (
    <section
      className={`heat-dashboard ${mode === 'population' ? 'population-mode' : ''} ${(mode === 'heat' ? spatialPreview || (selected && detailOpen) : populationSelection && populationDetailOpen && population.data) ? '' : 'detail-collapsed'}`}
      aria-label="미추홀구 열환경 디지털트윈"
    >
      <header className="dashboard-header">
        <div className="brand-mark" aria-hidden="true">
          M
        </div>
        <div>
          <strong>미추홀구 열환경 디지털트윈</strong>
          <small>도시의 열환경을 확인하고 비교하는 공간</small>
        </div>
        <nav className="map-mode-tabs" aria-label="지도 조회 모드">
          <button type="button" aria-pressed={mode === 'heat'} onClick={() => switchMode('heat')}>
            열환경 조회
          </button>
          <button
            type="button"
            aria-pressed={mode === 'population'}
            onClick={() => switchMode('population')}
          >
            고령 인구와 시설
          </button>
        </nav>
        <span className="header-region">인천 미추홀구</span>
        <span className="fixed-badge">고정 기준 자료</span>
      </header>
      <aside className="dashboard-sidebar">
        <div className="sidebar-heading">
          <h2>지도 표시 설정</h2>
          <p>필요한 정보를 골라 확인하세요.</p>
        </div>
        {mode === 'population' ? (
          <PopulationControls
            data={population.data}
            error={population.error}
            loading={population.loading}
            retry={population.retry}
            month={populationMonth}
            setMonth={setPopulationMonth}
            shelters={shelters}
            setShelters={setShelters}
            shade={shade}
            setShade={setShade}
            radius={radius}
            setRadius={setRadius}
            selected={populationSelection}
            onSelect={selectPopulation}
            buildings={buildingVisible}
            setBuildings={setBuildingVisible}
            review={
              population.data && (
                <ProtectionReviewPanel
                  type={reviewType}
                  setType={(type) => {
                    setReviewType(type);
                    setFocusedCandidateId(null);
                  }}
                >
                  {reviewType === 'heat_shelter' ? (
                    <ShelterPriorityPanel
                      state={shelterPriorities}
                      focusedId={focusedCandidate?.candidateId ?? null}
                      onFocus={focusCandidate}
                      visible={candidateVisible}
                      mapEnabled={shelters}
                      setVisible={setCandidateVisible}
                    />
                  ) : (
                    <ShadePriorityPanel
                      state={shadePriorities}
                      focusedId={focusedShadeCandidate?.candidateId ?? null}
                      onFocus={focusCandidate}
                      visible={shadeCandidateVisible}
                      mapEnabled={shade}
                      setVisible={setShadeCandidateVisible}
                    />
                  )}
                </ProtectionReviewPanel>
              )
            }
          />
        ) : (
          <>
            <div className="control-section">
              <h3>분석 레이어</h3>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={heatVisible}
                  onChange={(e) => setHeatVisible(e.target.checked)}
                />{' '}
                관측 지표면온도 <span className="pill">LST</span>
              </label>
              <fieldset className="temperature-view-mode">
                <legend>온도 표시 범위</legend>
                <label>
                  <input
                    type="radio"
                    name="heat-view"
                    value="roads"
                    checked={heatView === 'roads'}
                    onChange={() => setHeatView('roads')}
                  />{' '}
                  도로 온도
                </label>
                <label>
                  <input
                    type="radio"
                    name="heat-view"
                    value="area"
                    checked={heatView === 'area'}
                    onChange={() => setHeatView('area')}
                  />{' '}
                  전체 온도
                </label>
              </fieldset>
              <label className="range-label" htmlFor="heat-opacity">
                전체 온도 불투명도 <b>{opacity}%</b>
              </label>
              <input
                id="heat-opacity"
                type="range"
                min="0"
                max="100"
                value={opacity}
                disabled={!heatVisible || heatView !== 'area'}
                onChange={(e) => setOpacity(Number(e.target.value))}
              />
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={buildingVisible}
                  disabled={!heatmapReady}
                  onChange={(e) => {
                    setBuildingVisible(e.target.checked);
                  }}
                />{' '}
                3D 건물
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={vegetation}
                  disabled={!heatmapReady || heatVisible}
                  onChange={(e) => setVegetation(e.target.checked)}
                />
                녹지 분류 참고 (온도를 끈 뒤 표시)
              </label>
              <label className="range-label" htmlFor="road-opacity">
                도로 온도 강조 <b>{roadOpacity}%</b>
              </label>
              <input
                id="road-opacity"
                type="range"
                min="0"
                max="100"
                value={roadOpacity}
                disabled={heatView !== 'roads' || !heatVisible}
                onChange={(e) => setRoadOpacity(Number(e.target.value))}
              />
              {surfaceWarning && <p role="alert">{surfaceWarning}</p>}
            </div>
            <details className="control-section tree-availability-controls">
              <summary>가로수 정책 적용 위치</summary>
              <div className="tree-availability-content">
                <label className="tree-visibility-toggle">
                  <span className="tree-toggle-title">
                    가로수 식재 가능 격자
                    {treeCount !== null && !treeError && (
                      <span className="pill">{treeCount}개</span>
                    )}
                  </span>
                  <span className="tree-toggle-control">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="가로수 식재 가능 격자 표시"
                      checked={treesVisible}
                      disabled={
                        !heatmapReady || treeCount === null || !!treeError || treeCount === 0
                      }
                      onChange={(event) => setTreesVisible(event.target.checked)}
                    />
                    <span className="tree-toggle-track" aria-hidden="true" />
                    <span className="tree-toggle-state" aria-hidden="true">
                      {treesVisible ? 'ON' : 'OFF'}
                    </span>
                  </span>
                </label>
                <p className="muted">
                  <span className="tree-availability-symbol" aria-hidden="true" />
                  초록색 표시를 클릭하면 해당 격자를 선택합니다.
                </p>
                <button
                  type="button"
                  className="location-button"
                  disabled={!heatmapReady || !treeCount || !!treeError}
                  onClick={() => {
                    setTreesVisible(true);
                    send({ type: 'tree-availability', visible: true });
                    send({ type: 'focus-tree-availability' });
                  }}
                >
                  가능 격자 모아보기 <span aria-hidden="true">↗</span>
                </button>
                {treeError ? (
                  <p className="muted" role="status">
                    {treeError}
                  </p>
                ) : treeCount === null ? (
                  <p className="muted" role="status">
                    가로수 적용 위치를 불러오는 중입니다.
                  </p>
                ) : treeCount === 0 ? (
                  <p className="muted">현재 기준 자료에 적용 가능한 격자가 없습니다.</p>
                ) : null}
              </div>
            </details>
          </>
        )}
        <QuickDongNavigation
          data={population.data}
          loading={population.loading}
          error={population.error}
          ready={heatmapReady}
          selectedCode={quickDongCode}
          onExpand={() => setQuickNavigationRequested(true)}
          onSelect={navigateDong}
          onRetry={population.retry}
        />
        {mode === 'heat' && (
          <div className="control-section map-dataset-info">
            <h3>기준 자료</h3>
            <dl>
              <dt>위성 관측시각 (KST)</dt>
              <dd>{reference}</dd>
              <dt>기본 격자 크기</dt>
              <dd>30m × 30m</dd>
              <dt>조회한 격자</dt>
              <dd>{count?.toLocaleString('ko-KR') ?? '—'}개</dd>
            </dl>
            <p className="data-note">
              위성 열 관측의 원 해상도는 약 100m입니다. 30m 격자는 자료를 연결하는 기준이며, 도로별
              정밀 온도를 뜻하지 않습니다.
            </p>
          </div>
        )}
        <div className="sidebar-footer">
          <span className="status-dot" /> {heatmapReady ? '기준 열환경 연결됨' : '자료 연결 중'}
        </div>
      </aside>
      <div className="map-view">
        <iframe
          ref={frameRef}
          className="map-container vworld-frame"
          title="미추홀구 실사형 3D 지도"
          src="/vworld-preview.html?embedded=1"
        />
        <div className="map-top-label">
          {mode === 'population' ? (
            <>
              65세 이상 인구 비율 <span>행정동 통계</span>
            </>
          ) : heatVisible ? (
            <>
              {heatView === 'roads' ? '도로 온도' : '전체 온도'} <span>지역 내 비교</span>
            </>
          ) : (
            <>3D 배경 지도</>
          )}
        </div>
        {mode === 'heat' && (
          <div className="temperature-legend" aria-label="지표면온도 범례">
            <div>
              <strong>지역 내 상대 온도 · 실제 값 (℃)</strong>
              <span>LST</span>
            </div>
            <div className="legend-gradient" />
            <div className="legend-ticks">
              {colorStops.map(({ temperature: n }, i) => (
                <span key={i}>{n.toFixed(1)}</span>
              ))}
            </div>
          </div>
        )}
        {mode === 'population' && <PopulationLegend month={populationMonth} />}
        {mode === 'population' && (population.loading || population.error) && (
          <div className="population-layer-status" role={population.error ? 'alert' : 'status'}>
            {population.error ?? '인구·시설 지도를 준비하고 있습니다.'}
          </div>
        )}
        {(loading || error) && (
          <div className="map-message" role={error ? 'alert' : 'status'}>
            {error || '지도와 열환경 자료를 불러오는 중입니다.'}
          </div>
        )}
      </div>
      {mode === 'heat' && (spatialPreview || (selected && detailOpen)) && (
        <aside className="dashboard-detail">
          <div className="detail-actions">
            <h2>선택 영역 정보</h2>
            <button
              type="button"
              className="detail-dismiss"
              aria-label="선택 영역 정보 닫기"
              onClick={() => setDetailOpen(false)}
            >
              닫기
            </button>
          </div>
          {selected && dataset && (
            <button type="button" className="policy-open-button" onClick={openPolicy}>
              정책 적용 검토 <span aria-hidden="true">→</span>
            </button>
          )}
          <div className="temperature-card lst-temperature-card">
            <span>관측 지표면온도 · LST</span>
            <strong>
              {selected?.lstC != null ? selected.lstC.toFixed(1) : '—'}
              <small> ℃</small>
            </strong>
            <p>
              {selected
                ? selected.lstC === null
                  ? '이 격자는 관측값이 없습니다.'
                  : '위성 관측 자료의 지표면온도입니다.'
                : '지도에서 바닥을 클릭해 격자를 선택하세요.'}
            </p>
          </div>
          {selected && dataset && (
            <ThermalComfortCard datasetId={dataset.datasetId} gridId={selected.gridId} />
          )}
          <h3 className="grid-info-heading">격자 정보</h3>
          <dl className="detail-list grid-info-list">
            <dt>격자 ID</dt>
            <dd>{selected?.gridId ?? '선택 전'}</dd>
            <dt>면적</dt>
            <dd>
              {selected
                ? `${selected.areaM2.toLocaleString('ko-KR', { maximumFractionDigits: 1 })} ㎡`
                : '—'}
            </dd>
            <dt>
              <strong>자료 기준</strong>
            </dt>
            <dd className="grid-reference-date">
              <strong>2026. 6. 16.</strong>
            </dd>
          </dl>
          {spatialPreview && (
            <div className="spatial-preview-controls">
              <label>
                공간 특성 UI 미리보기
                <select
                  aria-label="공간 특성 예시 상태"
                  value={previewCase}
                  onChange={(e) => setPreviewCase(e.target.value)}
                >
                  <option value="values">일반 값 예시</option>
                  <option value="missing">결측값 예시</option>
                  <option value="zero">실제 0 값 예시</option>
                </select>
              </label>
            </div>
          )}
          <GridSpatialDetails
            selected={selected !== null}
            values={spatialPreview ? previewValues : detail.data}
            preview={spatialPreview}
            loading={detail.loading}
            error={detail.error}
            onRetry={detail.retry}
          />
          <details className="spatial-weather">
            <summary>관측 시점의 기상</summary>
            <div className="weather-cards">
              <div>
                <small>기온</small>
                <b>
                  {dataset?.weather.airTempC ?? '—'}
                  <em> ℃</em>
                </b>
              </div>
              <div>
                <small>습도</small>
                <b>
                  {dataset?.weather.relativeHumidityPct ?? '—'}
                  <em> %</em>
                </b>
              </div>
              <div>
                <small>풍속</small>
                <b>
                  {dataset?.weather.windSpeedMS ?? '—'}
                  <em> m/s</em>
                </b>
              </div>
            </div>
            <p className="muted">인천 ASOS 112 · 실시간 기상이 아닙니다.</p>
          </details>
          <details className="map-building-controls">
            <summary>건물 자료 · 품질 정보</summary>
            <p>3D 건물·지형·배경: 브이월드</p>
            <p>관측 LST·격자·기상: 자체 기준 데이터셋</p>
            <p>
              3D 배경의 제작 시점은 온도 관측일과 다를 수 있으며, 건물별 제공 범위와 상세도는 다를
              수 있습니다.
            </p>
            <p>기상 QC 공백은 정상 확인으로 간주하지 않습니다.</p>
          </details>
          <div className="detail-notice">
            현재 화면은 관측 자료 조회입니다. AI 시나리오 결과와 실제 관측값을 구분해 표시합니다.
          </div>
        </aside>
      )}
      {mode === 'heat' && selected && !detailOpen && !spatialPreview && (
        <button type="button" className="selection-open-button" onClick={() => setDetailOpen(true)}>
          선택 영역 정보 열기
        </button>
      )}
      {mode === 'population' && population.data && populationSelection && populationDetailOpen && (
        <PopulationDetail
          key={populationSelection.dongCode ?? 'no-dong'}
          data={population.data}
          month={populationMonth}
          selection={populationSelection}
          radius={radius}
          onSelect={selectPopulation}
          candidate={reviewType === 'heat_shelter' ? focusedCandidate : null}
          shadeCandidate={reviewType === 'shade' ? focusedShadeCandidate : null}
          shadeCandidateSelected={shadePriorities.selected.some(
            (c) => c.candidateId === focusedCandidateId,
          )}
          candidateSelected={shelterPriorities.selected.some(
            (c) => c.candidateId === focusedCandidateId,
          )}
          onClose={() => setPopulationDetailOpen(false)}
        />
      )}
      {mode === 'population' && populationSelection && !populationDetailOpen && (
        <button
          type="button"
          className="selection-open-button"
          onClick={() => setPopulationDetailOpen(true)}
        >
          인구 지역 정보 열기
        </button>
      )}
      {mode === 'heat' && policyOpen && selected && dataset && (
        <PolicyWorkspace
          key={`${dataset.datasetId}:${selected.gridId}`}
          dataset={dataset}
          selected={selected}
          mapSnapshot={mapSnapshot}
          mapSnapshotError={mapSnapshotError}
          onRetryMapSnapshot={requestMapSnapshot}
          onClose={() => setPolicyOpen(false)}
        />
      )}
    </section>
  );
}
