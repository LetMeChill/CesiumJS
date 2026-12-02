import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({
  server: { port: 5206, strictPort: true },
  plugins: [
    {
      name: 'capture-harness',
      enforce: 'pre',
      transform(_code, id) {
        if (id.replaceAll('\\', '/').endsWith('/simulation/components/PolicyWorkspace.tsx'))
          return `import React from 'react';export default function Test(p){return React.createElement('section',{'aria-label':'snapshot-test'},React.createElement('span',null,p.mapSnapshotError??'loading'),p.mapSnapshot&&React.createElement('b',null,p.mapSnapshot.capturedAt),React.createElement('button',{onClick:p.onRetryMapSnapshot},'retry'));}`;
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  await page.clock.install();
  const dataset = {
    datasetId: 1,
    code: 'mch30_platform_fixed_v2',
    weather: { airTempC: 28, relativeHumidityPct: 65, windSpeedMS: 2 },
    referenceTime: '2026-06-16T02:10:00Z',
    gridVersion: { code: 'mch30_v1' },
    region: { regionId: 1, name: '미추홀구' },
  };
  const grid = {
    gridId: 'A',
    areaM2: 900,
    lstC: 43.95,
    boundary: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [126.66, 37.45],
            [126.661, 37.45],
            [126.661, 37.451],
            [126.66, 37.45],
          ],
        ],
      ],
    },
  };
  await page.route('**/vworld-preview.html*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<script>window.commands=[];addEventListener('message',e=>{if(e.data.command)commands.push(e.data.command)})</script>`,
    }),
  );
  await page.route('**/api/v1/**', (r) =>
    r.fulfill({
      json: {
        success: true,
        result: r.request().url().endsWith('/datasets/default')
          ? dataset
          : {
              ...grid,
              datasetId: 1,
              ndvi: 0.25,
              buildingCoverageRatio: 0.3,
              forestGrassRatio: 0,
              roadRatio: 0.5,
              waterRatio: 0,
              imperviousRatio: 1,
            },
      },
    }),
  );
  await page.goto('http://localhost:5206');
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow?.commands);
  const frame = page.frames().find((f) => f.url().includes('vworld-preview'));
  const emit = (event) =>
    frame.evaluate(
      (event) => parent.postMessage({ channel: 'urban-heat-vworld', event }, location.origin),
      event,
    );
  await emit({ type: 'ready', dataset, count: 1, missing: 0, colorStops: [] });
  await emit({ type: 'selected', grid });
  await page.getByRole('button', { name: '정책 적용 검토', exact: true }).click();
  const panel = page.getByLabel('snapshot-test');
  await panel.waitFor();
  await frame.waitForFunction(() => window.commands.some((c) => c.type === 'capture-selection'));
  const request = () =>
    frame.evaluate(() => window.commands.filter((c) => c.type === 'capture-selection').at(-1));
  const first = await request();
  await page.clock.fastForward(12000);
  await panel.getByText('지도 캡처 응답이 지연되고 있습니다.', { exact: false }).waitFor();
  const snapshot = {
    gridId: 'A',
    imageUrl: 'data:image/png;base64,AA',
    marker: { x: 0.5, y: 0.5 },
    capturedAt: 'late-valid',
  };
  await emit({ ...first, type: 'selection-snapshot', snapshot });
  await panel.getByText('late-valid', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'retry', exact: true }).click();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'capture-selection').length === 2,
  );
  const second = await request();
  await emit({
    ...first,
    type: 'selection-snapshot',
    snapshot: { ...snapshot, capturedAt: 'stale' },
  });
  assert.equal(await panel.getByText('stale', { exact: true }).count(), 0);
  await emit({ ...second, type: 'selection-snapshot', snapshot: null, error: 'READ_BLOCKED' });
  await panel.getByText('브라우저가 지도 이미지 읽기를 차단했습니다.', { exact: false }).waitFor();
  await panel.getByRole('button', { name: 'retry', exact: true }).click();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'capture-selection').length === 3,
  );
  const third = await request();
  await emit({
    ...third,
    type: 'selection-snapshot',
    snapshot: { ...snapshot, capturedAt: 'recovered' },
  });
  await panel.getByText('recovered', { exact: true }).waitFor();
  const checks = await page.evaluate(async (grid) => {
    const { captureMapSnapshot, captureFailure } =
      await import('/src/features/map/utils/mapSnapshot.ts');
    const { measureMapStage, MapStageError, mapFailureMessage } =
      await import('/src/features/map/utils/mapPerformance.ts');
    const source = document.createElement('canvas');
    source.width = 100;
    source.height = 100;
    source.getContext('2d').fillRect(0, 0, 100, 100);
    let listener,
      position = { x: 50, y: 50 },
      removed = 0;
    const C = {
      Cartographic: { fromDegrees: () => ({}) },
      Cartesian3: { fromDegrees: () => ({}) },
      SceneTransforms: { wgs84ToWindowCoordinates: () => position },
    };
    const viewer = {
      canvas: source,
      scene: {
        globe: { getHeight: () => 0 },
        postRender: {
          addEventListener: (f) => {
            listener = f;
            return () => {
              removed++;
            };
          },
        },
        requestRender: () => {},
      },
      render: () => listener(),
    };
    const ok = await captureMapSnapshot(C, viewer, grid);
    if (ok.marker.x !== 0.5) throw Error('Legacy projection failed');
    position = { x: -10, y: 50 };
    try {
      await captureMapSnapshot(C, viewer, grid);
      throw Error('Outside view accepted');
    } catch (e) {
      if (captureFailure(e) !== 'OUTSIDE_VIEW') throw e;
    }
    position = { x: 50, y: 50 };
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    try {
      await captureMapSnapshot(C, viewer, grid);
      throw Error('Blocked canvas accepted');
    } catch (e) {
      if (captureFailure(e) !== 'READ_BLOCKED') throw e;
    } finally {
      HTMLCanvasElement.prototype.toDataURL = original;
    }
    try {
      await measureMapStage('data-total', () =>
        measureMapStage('grids', async () => {
          throw Error('HTTP 503');
        }),
      );
      throw Error('Error swallowed');
    } catch (e) {
      if (
        !(e instanceof MapStageError) ||
        e.stage !== 'grids' ||
        !mapFailureMessage(e).includes('격자')
      )
        throw e;
    }
    if (!mapFailureMessage(new MapStageError('sdk-init', Error())).includes('브이월드'))
      throw Error('SDK diagnosis missing');
    return removed;
  }, grid);
  assert.equal(checks, 3);
  console.log(
    'PASS: late response, retry, stale response rejection, blocked-canvas reason, legacy projection, offscreen rejection, cleanup and map stage diagnosis.',
  );
} finally {
  await browser?.close();
  await server.close();
}
