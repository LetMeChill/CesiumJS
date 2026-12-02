import { createDongBoundaryLayer } from './layers/createDongBoundaryLayer';
import { createShelterCandidateLayer } from './layers/createShelterCandidateLayer';
import { getAvailability } from '../simulation/api/simulationApi';
import {
  createTreeAvailabilityLayer,
  treeAvailabilityGrids,
} from './layers/createTreeAvailabilityLayer';
import { captureMapSnapshot, captureFailure } from './utils/mapSnapshot';
import { trackMapRendering } from './utils/mapRenderingMetrics';
import { createGridPicker } from './utils/gridPicker';
import { createPopulationLayer } from './layers/createPopulationLayer';
import { loadMapRasters } from './utils/preparedMapAssets';
import { MAP_CHANNEL, type MapCommand, type MapEvent } from './vworldProtocol';
import { type GridMapData, type GridMapItem } from '../grid/api/gridApi';
import { loadMapData } from './utils/loadMapData';
import { measureMapStage, mapFailureMessage, MapStageError } from './utils/mapPerformance';
import type { Viewer, ImageryLayer, Cartesian2 } from 'cesium';
import './VworldPreview.css';

type CesiumRuntime = typeof import('cesium');
interface VworldRuntime {
  Map: new () => {
    setOption(options: object): void;
    start(): void;
    getLayerElement(id: string): { show(): void; hide(): void } | undefined;
  };
  CameraPosition: new (coordinate: unknown, direction: unknown) => unknown;
  CoordZ: new (longitude: number, latitude: number, height: number) => unknown;
  Direction: new (heading: number, pitch: number, roll: number) => unknown;
  ws3dInitCallBack?: () => void;
}
declare global {
  interface Window {
    CESIUM_BASE_URL?: string;
    WS3D_BASE_URL?: string;
    vw?: VworldRuntime;
    ws3d?: { viewer: Viewer };
    Cesium?: CesiumRuntime;
  }
}
const embedded = new URLSearchParams(location.search).get('embedded') === '1';
if (embedded) document.body.classList.add('embedded-map');
function notify(event: MapEvent) {
  if (embedded) window.parent.postMessage({ channel: MAP_CHANNEL, event }, location.origin);
}
const status = document.querySelector<HTMLParagraphElement>('#preview-status')!;
const heatToggle = document.querySelector<HTMLInputElement>('#heat-toggle')!;
const opacity = document.querySelector<HTMLInputElement>('#preview-opacity')!;
const controller = new AbortController();
let viewer: Viewer | undefined;
let heatLayer: ImageryLayer | undefined;
let roadLayer: ImageryLayer | undefined;
let greenLayer: ImageryLayer | undefined;
let dongBoundaryLayer: ReturnType<typeof createDongBoundaryLayer> | undefined;
let populationLayer: ReturnType<typeof createPopulationLayer> | undefined;
let shelterCandidateLayer: ReturnType<typeof createShelterCandidateLayer> | undefined;
let shadeCandidateLayer: ReturnType<typeof createShelterCandidateLayer> | undefined;
let treeAvailabilityLayer: ReturnType<typeof createTreeAvailabilityLayer> | undefined;
let treesVisible = false;
let selectedGrid: GridMapItem | null = null;
let stopClick: (() => void) | undefined;
window.addEventListener(
  'pagehide',
  () => {
    controller.abort();
    stopClick?.();
    populationLayer?.destroy();
    dongBoundaryLayer?.destroy();
    shelterCandidateLayer?.destroy();
    shadeCandidateLayer?.destroy();
    treeAvailabilityLayer?.destroy();
    if (viewer && !viewer.isDestroyed()) viewer.destroy();
  },
  { once: true },
);

// 브이월드가 제공한 Cesium 런타임만 사용한다. npm Cesium 엔진을 중복 생성하지 않는다.
function connectGridClick(C: CesiumRuntime, mapViewer: Viewer, data: GridMapData) {
  const pickGrid = createGridPicker(data);
  const handler = new C.ScreenSpaceEventHandler(mapViewer.canvas);
  handler.setInputAction((event: { position: Cartesian2 }) => {
    if (shelterCandidateLayer?.handleClick(event.position)) return;
    if (shadeCandidateLayer?.handleClick(event.position)) return;
    if (populationLayer?.handleClick(event.position)) return;
    let grid = treeAvailabilityLayer?.pickGrid(event.position);
    if (!grid) {
      const ray = mapViewer.camera.getPickRay(event.position);
      const point = ray && mapViewer.scene.globe.pick(ray, mapViewer.scene);
      if (!point) return;
      const c = C.Cartographic.fromCartesian(point);
      grid = pickGrid(C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude));
    }
    selectedGrid = grid ?? null;
    notify({ type: 'selected', grid: selectedGrid });
    mapViewer.entities.removeById('selected-grid');
    if (grid) {
      mapViewer.entities.add({
        id: 'selected-grid',
        polyline: {
          positions: C.Cartesian3.fromDegreesArray(grid.boundary.coordinates[0][0].flat()),
          clampToGround: true,
          width: 4,
          material: C.Color.CYAN,
        },
      });
    }
    mapViewer.scene.requestRender();
    document.querySelector('#grid-info')!.textContent = grid
      ? `${grid.gridId} · ${grid.areaM2.toFixed(1)} ㎡ · LST ${grid.lstC === null ? '관측값 없음' : grid.lstC.toFixed(1) + ' ℃'}`
      : '미추홀구 격자 바닥을 클릭해주세요.';
  }, C.ScreenSpaceEventType.LEFT_CLICK);
  stopClick = () => handler.destroy();
}
async function main() {
  if (!import.meta.env.VITE_VWORLD_API_KEY?.trim()) throw new Error('키 설정 없음');
  const vw = window.vw;
  if (!vw || !window.Cesium) throw new Error('SDK 준비 실패');
  // Vite 기본 화면의 npm Cesium 자원 경로 대신 SDK와 같은 버전의 자원을 사용한다.
  const sdkBase = window.WS3D_BASE_URL;
  if (!sdkBase) throw new Error('SDK 자원 경로 없음');
  window.CESIUM_BASE_URL = sdkBase;
  (
    window.Cesium.buildModuleUrl as ((url: string) => string) & { setBaseUrl(url: string): void }
  ).setBaseUrl(sdkBase);
  // SDK 초기화와 독립적인 다운로드를 먼저 시작한다. 실패는 아래 await에서 처리한다.
  // Optional policy markers must not delay or prevent the temperature map.
  const availabilityPromise = getAvailability(controller.signal).catch(() => null);
  const dataPromise = measureMapStage('data-total', () => loadMapData(controller.signal));
  const rastersPromise = measureMapStage('rasters-total', () =>
    loadMapRasters(dataPromise, controller.signal),
  );
  void dataPromise.catch(() => {});
  void rastersPromise.then(
    (raster) => {
      if (controller.signal.aborted) raster.dispose();
    },
    () => {},
  );
  status.textContent = '브이월드 3D 지도 초기화 중…';
  let sdkMap: InstanceType<VworldRuntime['Map']> | undefined;
  await measureMapStage(
    'sdk-init',
    () =>
      new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('지도 초기화 시간 초과')), 60000);
        vw.ws3dInitCallBack = () => {
          window.clearTimeout(timer);
          resolve();
        };
        const map = new vw.Map();
        sdkMap = map;
        map.setOption({
          mapId: 'vworld-map',
          initPosition: new vw.CameraPosition(
            new vw.CoordZ(
              embedded ? 126.665 : 126.646,
              embedded ? 37.451 : 37.4474,
              embedded ? 12500 : 1800,
            ),
            new vw.Direction(0, -55, 0),
          ),
          logo: true,
          navigation: true,
        });
        map.start();
      }),
  );
  controller.signal.throwIfAborted();
  const C = window.Cesium!,
    mapViewer = window.ws3d?.viewer;
  if (!mapViewer) throw new Error('브이월드 뷰어 없음');
  viewer = mapViewer;
  trackMapRendering(mapViewer, controller.signal);
  dongBoundaryLayer = createDongBoundaryLayer(C, mapViewer);
  populationLayer = createPopulationLayer(C, mapViewer, (selection) =>
    notify({ type: 'population-selected', selection }),
  );
  shelterCandidateLayer = createShelterCandidateLayer(C, mapViewer, (candidateId) =>
    notify({ type: 'shelter-candidate-selected', candidateId }),
  );
  shadeCandidateLayer = createShelterCandidateLayer(
    C,
    mapViewer,
    (candidateId) => notify({ type: 'shade-candidate-selected', candidateId }),
    'shade',
  );
  // 홈페이지에서 확인한 LoD3·LoD4를 공식 SDK 레이어로 함께 표시한다.
  for (const id of ['facility_build_lod3', 'facility_build']) {
    const layer = sdkMap?.getLayerElement(id);
    if (!layer) throw new Error('건물 레이어 없음');
    layer.show();
  }
  const nameIds = ['POI_GROUP', 'poi_base', 'poi_eng', 'poi_road', 'poi_bound'];
  // 이름·업체명은 기본적으로 숨기고 공식 로고와 출처는 유지한다.
  nameIds.forEach((id) => sdkMap?.getLayerElement(id)?.hide());
  sdkMap?.getLayerElement('bill_tree')?.hide();
  const focus = (lon: number, lat: number, range: number) => {
    mapViewer.camera.cancelFlight();
    mapViewer.camera.lookAt(
      C.Cartesian3.fromDegrees(lon, lat, 10),
      new C.HeadingPitchRange(0, -0.9, range),
    );
    mapViewer.camera.lookAtTransform(C.Matrix4.IDENTITY);
    mapViewer.scene.requestRender();
  };
  for (const [id, lon, lat, range] of [
    ['sk-view', 126.646, 37.4474, 1800],
    ['north-view', 126.679, 37.465, 2300],
    ['whole-view', 126.665, 37.451, 12500],
  ] as const) {
    const button = document.getElementById(id) as HTMLButtonElement;
    button.disabled = false;
    button.onclick = () => focus(lon, lat, range);
  }
  if (embedded) focus(126.665, 37.451, 12500);
  else focus(126.646, 37.4474, 1800);
  status.textContent = '3D 지도 연결됨 · 기준 온도 자료를 읽는 중…';
  const { dataset, region, data } = await dataPromise;
  for (const polygon of region.boundary.coordinates) {
    for (const ring of polygon) {
      mapViewer.entities.add({
        polyline: {
          positions: C.Cartesian3.fromDegreesArray(ring.flat()),
          width: 2,
          material: C.Color.CYAN,
          clampToGround: true,
        },
      });
    }
  }
  const raster = await rastersPromise;
  const colorStops = [...raster.colorStops];
  const ticks = document.querySelectorAll('.preview-ticks span');
  colorStops.forEach((stop, i) => {
    if (ticks[i]) ticks[i].textContent = stop.temperature.toFixed(1);
  });
  const previewTitle = document.querySelector('#preview-legend b');
  if (previewTitle) previewTitle.textContent = '지역 내 상대 온도 (℃)';
  try {
    const rectangle = C.Rectangle.fromDegrees(...raster.bounds);
    const provider =
      typeof C.SingleTileImageryProvider.fromUrl === 'function'
        ? await C.SingleTileImageryProvider.fromUrl(raster.url, { rectangle })
        : new C.SingleTileImageryProvider({ url: raster.url, rectangle } as ConstructorParameters<
            typeof C.SingleTileImageryProvider
          >[0]);
    const legacyReady = (provider as typeof provider & { readyPromise?: Promise<boolean> })
      .readyPromise;
    if (legacyReady) await legacyReady;
    controller.signal.throwIfAborted();
    heatLayer = new C.ImageryLayer(provider, { alpha: embedded ? 0.6 : 0.45 });
    mapViewer.imageryLayers.add(heatLayer);
    try {
      const surface = raster.surface;
      if (surface) {
        const makeLayer = async (url: string, alpha: number) => {
          const p =
            typeof C.SingleTileImageryProvider.fromUrl === 'function'
              ? await C.SingleTileImageryProvider.fromUrl(url, { rectangle })
              : new C.SingleTileImageryProvider({ url, rectangle } as ConstructorParameters<
                  typeof C.SingleTileImageryProvider
                >[0]);
          const ready = (p as typeof p & { readyPromise?: Promise<boolean> }).readyPromise;
          if (ready) await ready;
          controller.signal.throwIfAborted();
          const layer = new C.ImageryLayer(p, { alpha });
          mapViewer.imageryLayers.add(layer);
          return layer;
        };
        greenLayer = await makeLayer(surface.vegetation, 0.65);
        greenLayer.show = false;
        roadLayer = await makeLayer(surface.roads, 0.85);
        heatLayer.show = !embedded;
        roadLayer.show = embedded;
      } else {
        notify({
          type: 'surface-warning',
          message: '도로·녹지 강조 자료를 읽지 못했습니다. 기본 LST는 계속 표시합니다.',
        });
      }
    } catch {
      controller.signal.throwIfAborted();
      notify({
        type: 'surface-warning',
        message: '도로·녹지 강조 자료를 읽지 못했습니다. 기본 LST는 계속 표시합니다.',
      });
    }
  } finally {
    raster.dispose();
  }
  heatToggle.disabled = false;
  heatToggle.checked = true;
  opacity.disabled = false;
  heatToggle.onchange = () => {
    if (heatLayer) heatLayer.show = heatToggle.checked;
    mapViewer.scene.requestRender();
  };
  opacity.oninput = () => {
    const value = Number(opacity.value);
    document.querySelector('#opacity-value')!.textContent = value + '%';
    if (heatLayer) heatLayer.alpha = value / 100;
    mapViewer.scene.requestRender();
  };
  connectGridClick(C, mapViewer, data);
  // 외부 사이트의 메시지는 받지 않고, 현재 부모 화면의 명령만 처리한다.
  const onCommand = (message: MessageEvent) => {
    if (
      !embedded ||
      message.origin !== location.origin ||
      message.source !== window.parent ||
      message.data?.channel !== MAP_CHANNEL
    )
      return;
    const command = message.data.command as MapCommand | undefined;
    if (!command) return;
    if (command.type === 'capture-selection') {
      if (typeof command.requestId !== 'string' || command.requestId.length > 100) return;
      const grid = selectedGrid;
      if (!grid || command.gridId !== grid.gridId) {
        notify({
          type: 'selection-snapshot',
          requestId: command.requestId,
          gridId: command.gridId,
          snapshot: null,
          error: 'GRID_MISMATCH',
        });
        return;
      }
      void captureMapSnapshot(C, mapViewer, grid).then(
        (snapshot) =>
          notify({
            type: 'selection-snapshot',
            requestId: command.requestId,
            gridId: grid.gridId,
            snapshot,
          }),
        (error: unknown) =>
          notify({
            type: 'selection-snapshot',
            requestId: command.requestId,
            gridId: grid.gridId,
            snapshot: null,
            error: captureFailure(error),
          }),
      );
      return;
    }
    if (command.type === 'dong-boundary') {
      dongBoundaryLayer?.update(command.dong, command.focus);
    } else if (command.type === 'tree-availability') {
      treesVisible = command.visible === true;
      treeAvailabilityLayer?.setVisible(treesVisible);
    } else if (command.type === 'focus-tree-availability') {
      treeAvailabilityLayer?.focus();
    } else if (command.type === 'shelter-candidates') {
      shelterCandidateLayer?.update(command);
    } else if (command.type === 'shade-candidates') {
      shadeCandidateLayer?.update(command);
    } else if (command.type === 'population') {
      populationLayer?.update(command);
    } else if (command.type === 'focus-point') {
      if (
        Number.isFinite(command.longitude) &&
        Number.isFinite(command.latitude) &&
        command.longitude > 126 &&
        command.longitude < 127 &&
        command.latitude > 37 &&
        command.latitude < 38
      )
        focus(command.longitude, command.latitude, Math.max(600, Math.min(14000, command.range)));
    } else if (command.type === 'layers') {
      if (heatLayer) {
        heatLayer.show = command.heat && (command.heatView === 'area' || !roadLayer);
        heatLayer.alpha = Math.max(0, Math.min(100, command.opacity)) / 100;
      }
      if (roadLayer) {
        roadLayer.show = command.heatView === 'roads' && command.heat;
        roadLayer.alpha = Math.max(0, Math.min(100, command.roadOpacity)) / 100;
      }
      if (greenLayer) greenLayer.show = command.vegetation && !command.heat;
      for (const id of nameIds) {
        const layer = sdkMap?.getLayerElement(id);
        if (command.names) layer?.show();
        else layer?.hide();
      }
      for (const id of ['facility_build_lod3', 'facility_build']) {
        const layer = sdkMap?.getLayerElement(id);
        if (command.buildings) layer?.show();
        else layer?.hide();
      }
    } else if (command.type === 'focus') {
      if (command.target === 'whole') focus(126.665, 37.451, 12500);
      else if (command.target === 'presentation') focus(126.65, 37.449, 1000);
      else focus(126.646, 37.4474, 1800);
    } else if (command.type === 'zoom') {
      if (command.direction === 'in') mapViewer.camera.zoomIn();
      else mapViewer.camera.zoomOut();
    }
    mapViewer.scene.requestRender();
  };
  window.addEventListener('message', onCommand);
  window.addEventListener('pagehide', () => window.removeEventListener('message', onCommand), {
    once: true,
  });
  void availabilityPromise.then((availability) => {
    if (controller.signal.aborted) return;
    try {
      if (!availability)
        throw new Error('가로수 적용 위치 자료를 불러오지 못했습니다. 지도를 새로고침해주세요.');
      const grids = treeAvailabilityGrids(dataset, data, availability);
      treeAvailabilityLayer = createTreeAvailabilityLayer(C, mapViewer, grids);
      treeAvailabilityLayer.setVisible(treesVisible);
      notify({ type: 'tree-availability', count: grids.length, error: null });
    } catch (error) {
      notify({
        type: 'tree-availability',
        count: 0,
        error: error instanceof Error ? error.message : '가로수 적용 위치를 표시하지 못했습니다.',
      });
    }
  });
  // SDK 초기 비행이 뒤늦게 구도를 덮어쓸 수 있어 준비 완료 시 최종 구도를 확정한다.
  if (embedded) focus(126.665, 37.451, 12500);
  else focus(126.646, 37.4474, 1800);
  performance.measure('urban-heat:ready', { start: 0, end: performance.now() });
  notify({
    type: 'ready',
    dataset,
    count: data.count,
    colorStops,
    missing: data.grids.filter((g) => g.lstC === null).length,
  });

  status.textContent = `연결 완료 · ${data.count.toLocaleString('ko-KR')}개 격자 · 브이월드 외관 표시 확인 필요`;
  mapViewer.scene.requestRender();
}
void main().catch((error: unknown) => {
  controller.abort();
  console.error('[urban-heat:map-init]', {
    stage: error instanceof MapStageError ? error.stage : 'sdk-setup',
    error:
      error instanceof MapStageError && error.cause instanceof Error
        ? error.cause.name
        : error instanceof Error
          ? error.name
          : 'UnknownError',
  });
  const message = mapFailureMessage(error);
  status.textContent = message;
  notify({ type: 'error', message });
});
