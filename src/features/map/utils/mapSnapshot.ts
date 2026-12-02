import type { GridMapItem } from '../../grid/api/gridApi';
import type { Viewer } from 'cesium';
import type { MapSnapshot, MapCaptureFailure } from '../vworldProtocol';

type Runtime = typeof import('cesium');
export class MapCaptureError extends Error {
  readonly code: MapCaptureFailure;
  constructor(code: MapCaptureFailure) {
    super(code);
    this.code = code;
    this.name = 'MapCaptureError';
  }
}
export function captureFailure(error: unknown): MapCaptureFailure {
  return error instanceof MapCaptureError
    ? error.code
    : error instanceof Error && error.name === 'SecurityError'
      ? 'READ_BLOCKED'
      : 'CAPTURE_FAILED';
}
export function captureFailureMessage(code: MapCaptureFailure = 'CAPTURE_FAILED') {
  const messages: Record<MapCaptureFailure, string> = {
    TIMEOUT: '지도 캡처 응답이 지연되고 있습니다. 지도 다시 가져오기를 눌러주세요.',
    OUTSIDE_VIEW:
      '선택한 격자가 현재 지도 화면 밖에 있습니다. 작업창을 닫고 격자가 보이도록 지도를 이동해주세요.',
    CANVAS_UNAVAILABLE: '지도 화면이 아직 준비되지 않았습니다. 잠시 후 다시 가져오기를 눌러주세요.',
    READ_BLOCKED:
      '브라우저가 지도 이미지 읽기를 차단했습니다. 좌표 정보는 아래에서 확인할 수 있습니다.',
    GRID_MISMATCH:
      '지도와 선택 격자 정보가 일치하지 않습니다. 작업창을 닫고 격자를 다시 선택해주세요.',
    CAPTURE_FAILED: '지도 이미지를 가져오지 못했습니다. 지도 다시 가져오기를 눌러주세요.',
  };
  return messages[code] ?? messages.CAPTURE_FAILED;
}

/** Capture the existing scene without changing its camera, layers, or rendering options. */
export function captureMapSnapshot(
  C: Runtime,
  viewer: Viewer,
  grid: GridMapItem,
): Promise<MapSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      removeListener?.();
      reject(new MapCaptureError('TIMEOUT'));
    }, 8000);
    const stop = () => {
      window.clearTimeout(timer);
      removeListener?.();
    };
    const removeListener = viewer.scene.postRender.addEventListener(() => {
      try {
        const points = grid.boundary.coordinates.flat(2);
        if (!points.length) throw new Error('Missing selected geometry');
        const longitude =
          (Math.min(...points.map((p) => p[0])) + Math.max(...points.map((p) => p[0]))) / 2;
        const latitude =
          (Math.min(...points.map((p) => p[1])) + Math.max(...points.map((p) => p[1]))) / 2;
        const height =
          viewer.scene.globe.getHeight(C.Cartographic.fromDegrees(longitude, latitude)) ?? 0;
        const center = C.Cartesian3.fromDegrees(longitude, latitude, height);
        // The VWorld SDK can bundle an older Cesium version than the npm type definitions.
        const transforms = C.SceneTransforms as typeof C.SceneTransforms & {
          wgs84ToWindowCoordinates?: typeof C.SceneTransforms.worldToWindowCoordinates;
        };
        const project = transforms.worldToWindowCoordinates ?? transforms.wgs84ToWindowCoordinates;
        const position = project?.(viewer.scene, center);
        const source = viewer.canvas;
        const x = position ? position.x / (source.clientWidth || source.width) : NaN;
        const y = position ? position.y / (source.clientHeight || source.height) : NaN;
        if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
          throw new MapCaptureError('OUTSIDE_VIEW');
        const scale = Math.min(1, 1600 / source.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(source.width * scale));
        canvas.height = Math.max(1, Math.round(source.height * scale));
        const context = canvas.getContext('2d');
        if (!context || source.width === 0 || source.height === 0)
          throw new MapCaptureError('CANVAS_UNAVAILABLE');
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        const imageUrl = canvas.toDataURL('image/png');
        if (!imageUrl.startsWith('data:image/png;base64,')) throw new Error('Invalid map capture');
        stop();
        resolve({
          gridId: grid.gridId,
          imageUrl,
          marker: { x, y },
          capturedAt: new Date().toISOString(),
        });
      } catch (error) {
        stop();
        reject(error);
      }
    });
    try {
      // Read the WebGL buffer during postRender, before it is cleared. Do not enable preserveDrawingBuffer globally.
      viewer.scene.requestRender();
      viewer.render();
    } catch (error) {
      stop();
      reject(error);
    }
  });
}
