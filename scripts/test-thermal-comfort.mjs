import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const port = 5198;
const entry = `import React from 'react';import {createRoot} from 'react-dom/client';
import {ThermalComfortCard,ThermalComfortComparison} from '/src/features/simulation/components/ThermalComfort.tsx';
import '/src/index.css';import '/src/App.css';import '/src/features/map/components/CesiumMap.css';import '/src/features/simulation/components/PolicyWorkspace.css';
const root=createRoot(document.getElementById('root'));
window.showComfort=(id='A',policy='green-roof')=>root.render(React.createElement(React.StrictMode,null,
React.createElement('div',null,React.createElement('aside',{style:{width:300}},React.createElement('div',{className:'temperature-card lst-temperature-card'},React.createElement('span',null,'관측 지표면온도 · LST'),React.createElement('p',null,'위성 관측 자료의 지표면온도입니다.')),React.createElement(ThermalComfortCard,{datasetId:1,gridId:id})),React.createElement(ThermalComfortComparison,{datasetId:1,gridId:id,policy}))));window.showComfort();`;
const server = await createServer({
  server: { port, strictPort: true, open: false },
  plugins: [
    {
      name: 'comfort-test',
      resolveId(id) {
        if (id === '/__comfort-entry.js') return '\0comfort-entry';
      },
      load(id) {
        if (id === '\0comfort-entry') return entry;
      },
      configureServer(dev) {
        dev.middlewares.use('/__comfort', async (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await dev.transformIndexHtml(
              '/__comfort',
              '<!doctype html><html lang="ko"><meta charset="utf-8"><div id="root"></div><script type="module" src="/__comfort-entry.js"></script></html>',
            ),
          );
        });
      },
    },
  ],
});
await server.listen();
let browser;
const meta = {
  datasetCode: 'mch30_platform_fixed_v2',
  gridVersion: 'mch30_v1',
  date: '2026-06-16',
  sceneId: 'LC08_L2SP_116034_20260616_20260626_02_T1',
};
let mode = 'normal';
let release;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1388, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/data/policy-availability-20260616.json', (r) =>
    r.fulfill({
      json: {
        ...meta,
        roofAreas: { A: 100 },
        trees: { A: { maxTreeCount: 1, maxNewCanopyAreaM2: 20, status: 'DEMO_ESTIMATE' } },
      },
    }),
  );
  await page.route('**/simulations/**', async (r) => {
    const url = r.request().url();
    const body = r.request().method() === 'POST' ? r.request().postDataJSON() : null;
    const id =
      body?.gridId ?? body?.selectedGridIds?.[0] ?? decodeURIComponent(url.split('/').at(-1));
    if (mode === 'fail') return r.fulfill({ status: 503, json: { success: false } });
    if (id === 'SLOW')
      await new Promise((resolve) => {
        release = resolve;
      });
    if (url.includes('/eligibility/'))
      return r
        .fulfill({
          json: {
            success: true,
            result: {
              ...meta,
              methodVersion: 'roof_geometry_pilot_v1',
              receptor: 'ROOFTOP_USER',
              grid: {
                gridId: id,
                eligible: id !== 'NONE',
                reason: id === 'NONE' ? 'NO_ROOF' : null,
              },
            },
          },
        })
        .catch(() => {});
    const delta = mode === 'zero' ? 0 : mode === 'warming' ? 0.5 : -1.62;
    if (url.endsWith('/scenario'))
      return r
        .fulfill({
          json: {
            success: true,
            result: {
              ...meta,
              methodVersion: 'roof_geometry_pilot_v1',
              receptor: 'ROOFTOP_USER',
              grid: {
                gridId: mode === 'mismatch' ? 'OTHER' : id,
                eligible: true,
                reason: null,
                roofMaterial: body.roofMaterial,
                moisture: body.moisture,
                baselineUtciC: body.roofMaterial === 'cool' ? 28 : 30.17,
                scenarioUtciC: (body.roofMaterial === 'cool' ? 28 : 30.17) + delta,
                deltaUtciC: delta,
              },
            },
          },
        })
        .catch(() => {});
    assert.deepEqual(body.selectedGridIds, ['A']);
    assert([3, 5, 7].includes(body.crownHeightM));
    return r.fulfill({
      json: {
        success: true,
        result: {
          ...meta,
          methodVersion: 'mch30_walkway_direct_shade_v1',
          crownHeightM: body.crownHeightM,
          receptorHeightM: 1.1,
          grids: [
            {
              gridId: id,
              additionalShadeAreaM2: 4.72,
              unknownBuildingHeightMayAffectWalkway: false,
              pedestrian: {
                status: mode === 'held' ? 'UNAVAILABLE' : 'ESTIMATED',
                reason: mode === 'held' ? 'BUILDING_HEIGHT_UNCERTAIN' : null,
                baselineUtciC: mode === 'held' ? null : 32.94,
                scenarioUtciC: mode === 'held' ? null : 30.56,
                deltaUtciC: mode === 'held' ? null : -2.38,
              },
            },
          ],
        },
      },
    });
  });
  await page.goto(`http://localhost:${port}/__comfort`);
  const card = page.getByRole('region', { name: '선택 격자 체감온도', exact: true });
  const comparison = page.locator('.comfort-comparison');
  await card.getByText('30.17', { exact: false }).waitFor();
  await comparison.getByText('−1.62', { exact: false }).waitFor();
  assert.equal(await comparison.locator('.temperature-decrease').count(), 1);
  const emphasis = await page.locator('.lst-temperature-card').evaluate((el) =>
    [...el.children].map((x) => ({
      size: getComputedStyle(x).fontSize,
      weight: getComputedStyle(x).fontWeight,
    })),
  );
  assert(emphasis.every((x) => x.size === '14px' && x.weight === '700'));
  await comparison.getByLabel('기존 지붕 재질').selectOption('cool');
  await comparison.getByText('28.00', { exact: false }).waitFor();
  await comparison.getByLabel('녹화 후 수분 상태').selectOption('dry');
  await comparison.getByText('−1.62', { exact: false }).waitFor();
  mode = 'warming';
  await comparison.getByLabel('녹화 후 수분 상태').selectOption('wet');
  await comparison.locator('.temperature-increase').getByText('+0.50', { exact: false }).waitFor();
  mode = 'zero';
  await comparison.getByLabel('녹화 후 수분 상태').selectOption('dry');
  await comparison.getByText('0.00', { exact: false }).waitFor();
  assert.equal(await comparison.locator('.temperature-increase,.temperature-decrease').count(), 0);
  mode = 'normal';
  await page.evaluate(() => window.showComfort('A', 'street-trees'));
  await comparison.getByText('−2.38', { exact: false }).waitFor();
  await comparison.getByText('4.72㎡', { exact: false }).waitFor();
  await comparison.getByLabel('수관 높이').selectOption('7');
  await comparison.getByText('−2.38', { exact: false }).waitFor();
  mode = 'held';
  await comparison.getByLabel('수관 높이').selectOption('3');
  await comparison.getByText('주변 건물 높이가 불확실해 계산을 보류했습니다.').waitFor();
  assert.equal(await comparison.getByText('계산 불가', { exact: true }).count(), 3);
  mode = 'normal';
  await page.evaluate(() => window.showComfort('NONE'));
  await card.getByText('이 격자에는 계산 대상 옥상이 없습니다.').waitFor();
  assert.equal(await card.locator('strong').innerText(), '계산 불가');
  await card.getByLabel('평가 대상').selectOption('street-trees');
  await card.getByText(/계산 대상 보행 대표점이 없습니다/).waitFor();
  mode = 'fail';
  await page.evaluate(() => window.showComfort('A'));
  await comparison.getByRole('button', { name: '체감온도 다시 불러오기' }).waitFor();
  mode = 'normal';
  await comparison.getByRole('button', { name: '체감온도 다시 불러오기' }).click();
  await comparison.getByText('−1.62', { exact: false }).waitFor();
  mode = 'mismatch';
  await comparison.getByLabel('녹화 후 수분 상태').selectOption('intermediate');
  await comparison.getByText('옥상 이용자 체감온도의 계산 조건이 일치하지 않습니다.').waitFor();
  mode = 'normal';
  await page.evaluate(() => window.showComfort('SLOW'));
  await page.waitForFunction(() =>
    document.querySelector('.comfort-metrics').textContent.includes('계산 중'),
  );
  for (let i = 0; i < 50 && !release; i++) await new Promise((r) => setTimeout(r, 20));
  await page.evaluate(() => window.showComfort('NONE'));
  await comparison.getByText('이 격자에는 계산 대상 옥상이 없습니다.').waitFor();
  release?.();
  await page.waitForTimeout(100);
  assert.equal(await comparison.getByText('계산 불가', { exact: true }).count(), 3);
  await page.evaluate(() => window.showComfort('A'));
  await comparison.getByText('−1.62', { exact: false }).waitFor();
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/thermal-comfort-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await comparison.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
  await page.screenshot({ path: 'test-results/thermal-comfort-mobile.png', fullPage: true });
  if (process.env.COMFORT_LIVE === '1') {
    await page.unroute('**/simulations/**');
    await page.unroute('**/data/policy-availability-20260616.json');
    await page.setViewportSize({ width: 1388, height: 900 });
    await page.evaluate(() => window.showComfort('mch30_v1_c3870_r4058'));
    await card.getByLabel('평가 대상').selectOption('green-roof');
    await comparison.getByLabel('기존 지붕 재질').selectOption('concrete');
    await comparison.getByLabel('녹화 후 수분 상태').selectOption('wet');
    await comparison.getByText('−1.62', { exact: false }).waitFor();
    await card.getByText('30.17', { exact: false }).waitFor();
    await comparison.getByText('28.55', { exact: false }).waitFor();
    await page.screenshot({ path: 'test-results/thermal-comfort-live-roof.png', fullPage: true });
    await page.evaluate(() => window.showComfort('mch30_v1_c3958_r3979', 'street-trees'));
    await card.getByLabel('평가 대상').selectOption('street-trees');
    await comparison.getByLabel('수관 높이').selectOption('5');
    await comparison.getByText('−2.38', { exact: false }).waitFor();
    await comparison.getByText('4.72㎡', { exact: false }).waitFor();
    await card.getByText('32.94', { exact: false }).waitFor();
    await page.screenshot({ path: 'test-results/thermal-comfort-live-tree.png', fullPage: true });
    console.log(
      'PASS: live Spring/Python roof and pedestrian results rendered through Vite proxy.',
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS: baseline card, roof conditions, pedestrian height/shade, warm/cool/zero, held/null, unregistered points, retry, mismatch rejection, stale selection isolation, responsive layout and LST emphasis.',
  );
} finally {
  release?.();
  await browser?.close();
  await server.close();
}
