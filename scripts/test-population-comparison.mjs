import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const dataset = {
  datasetId: 1,
  code: 'mch30_platform_fixed_v2',
  referenceTime: '2026-06-16T02:10:00Z',
  gridVersion: { code: 'mch30_v1' },
  region: { regionId: 1, name: '미추홀구' },
};
const point = [126.655, 37.45];
const population = {
  version: 'michuhol-population-protection-20261125',
  facilityRetrievedDate: '2026-11-25',
  shadeReferenceDate: '2026-11-25',
  dongs: Array.from({ length: 21 }, (_, i) => ({
    type: 'Feature',
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [126.6, 37.4],
            [126.7, 37.4],
            [126.7, 37.5],
            [126.6, 37.4],
          ],
        ],
      ],
    },
    properties: {
      dongCode: String(i),
      dongName: `검토${i}동`,
      geometryBaseDate: '2023-07-01',
      center: point,
      statistics: {
        202610: { totalPopulation: 1000, population65Plus: 200, share65PlusPct: 20 },
        202606: { totalPopulation: 900, population65Plus: 180, share65PlusPct: 20 },
      },
    },
  })),
  facilities: [
    {
      facilityId: 'existing',
      type: 'heat_shelter',
      name: '기존 쉼터',
      longitude: point[0],
      latitude: point[1],
      address: '인천',
      dongCodes: ['0'],
      capacity: 30,
      weekdayOpen: '0900',
      weekdayClose: '1800',
    },
    {
      facilityId: 'shade',
      type: 'shade',
      name: '기존 그늘막',
      longitude: point[0],
      latitude: point[1],
      address: '인천',
      dongCodes: ['0'],
    },
  ],
};

dataset.weather = { airTempC: 28, relativeHumidityPct: 65, windSpeedMS: 2 };
const shares = [
  34.3,
  42,
  30,
  25,
  20,
  15,
  14.9,
  0,
  null,
  22,
  23,
  24,
  26,
  27,
  28,
  29,
  31,
  32,
  33,
  34,
  35,
];
for (const [i, d] of population.dongs.entries()) {
  d.properties.dongName = i === 0 ? '용현3동' : i === 1 ? '주안1동' : `검토${i}동`;
  const total = i === 0 ? 6508 : i === 8 ? 0 : 1000;
  d.properties.statistics['202610'] = {
    totalPopulation: total,
    population65Plus: Math.round((total * (shares[i] ?? 0)) / 100),
    share65PlusPct: shares[i],
  };
  d.properties.statistics['202606'] = {
    totalPopulation: total,
    population65Plus: Math.round(total * 0.1),
    share65PlusPct: total ? 10 : null,
  };
}
const server = await createServer({ server: { port: 5208, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1388, height: 850 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let populationCalls = 0;
  await page.route('**/vworld-preview.html*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<script>window.commands=[];addEventListener('message',e=>{if(e.data.command)commands.push(e.data.command)})</script>`,
    }),
  );
  await page.route('**/api/v1/**', (r) => {
    const url = r.request().url();
    if (url.endsWith('/datasets/default'))
      return r.fulfill({ json: { success: true, result: dataset } });
    if (url.endsWith('/population')) {
      populationCalls++;
      return r.fulfill({ json: { success: true, result: population } });
    }
    if (url.endsWith('/shelter-priorities'))
      return r.fulfill({
        json: {
          success: true,
          result: {
            version: 'michuhol-shelter-heat-20260616-v2',
            observationDate: '2026-06-16',
            hotThresholdC: 42,
            heatBandLowerBoundsC: [42, 43, 44],
            candidates: [],
          },
        },
      });
    return r.fulfill({ status: 404, json: { success: false } });
  });
  await page.goto('http://localhost:5208');
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow?.commands);
  const frame = page.frames().find((f) => f.url().includes('vworld-preview'));
  const emit = (event) =>
    frame.evaluate(
      (event) => parent.postMessage({ channel: 'urban-heat-vworld', event }, location.origin),
      event,
    );
  await emit({ type: 'ready', dataset, count: 28258, missing: 47, colorStops: [] });
  const quick = page.locator('.quick-dong-navigation');
  assert.equal(await quick.getAttribute('open'), null);
  assert.equal(await page.getByRole('button', { name: /발표 구도 도로와 건물/ }).count(), 0);
  await quick.locator('summary').click();
  await page.waitForFunction(
    () => document.querySelectorAll('.quick-dong-list button').length === 21,
  );
  assert.equal(populationCalls, 1, 'Load inventory lazily once');
  const quickDong = quick.getByRole('button', { name: '용현3동', exact: true });
  await quickDong.click();
  await frame.waitForFunction(() =>
    window.commands.some(
      (c) => c.type === 'dong-boundary' && c.focus && c.dong?.properties.dongCode === '0',
    ),
  );
  assert.equal(await quickDong.getAttribute('aria-pressed'), 'true');
  await quick.locator('summary').click();
  assert.equal(await quick.locator('.quick-dong-list').isVisible(), false);
  await quick.locator('summary').click();
  assert.equal(await quick.getByRole('button').count(), 21);
  await page.getByRole('button', { name: '고령 인구와 시설', exact: true }).click();
  assert.equal(
    await page.getByRole('radio', { name: '65세 이상 인구 수', exact: true }).count(),
    0,
  );
  assert.equal(await page.locator('.population-facility-controls').getAttribute('open'), null);
  assert.equal(
    await page.getByRole('heading', { name: '보호시설 확충 검토', exact: true }).count(),
    0,
  );
  const policySize = await page
    .locator('.policy-review-label')
    .evaluate((e) => ({
      size: getComputedStyle(e).fontSize,
      weight: getComputedStyle(e).fontWeight,
    }));
  assert.equal(
    policySize.size,
    await page
      .locator('.shelter-priorities h4')
      .first()
      .evaluate((e) => getComputedStyle(e).fontSize),
  );
  assert.equal(policySize.weight, '700');
  await quickDong.click();
  const trigger = page.getByRole('button', { name: '행정동별 비율 비교', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '행정동별 65세 이상 인구 비율', exact: true });
  await dialog.waitFor();
  const bars = dialog.locator('.population-share-bars>li');
  assert.equal(await bars.count(), 21);
  assert.equal(await bars.first().getAttribute('data-dong-code'), '1');
  const selected = bars.filter({ has: page.getByText('용현3동', { exact: true }) });
  assert.equal(await selected.getAttribute('data-selected'), 'true');
  assert.match(await dialog.locator('.population-share-summary').innerText(), /34.3%[\s\S]*3번째/);
  const colors = await page.evaluate(async () => {
    const { populationColor } = await import('/src/features/population/populationData.ts');
    return Array.from(document.querySelectorAll('.population-share-bars>li')).every((row) => {
      const code = Number(row.dataset.dongCode);
      const value = [
        34.3,
        42,
        30,
        25,
        20,
        15,
        14.9,
        0,
        null,
        22,
        23,
        24,
        26,
        27,
        28,
        29,
        31,
        32,
        33,
        34,
        35,
      ][code];
      const probe = document.createElement('span');
      probe.style.color = populationColor(value);
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return (
        getComputedStyle(row.querySelector('.population-share-fill')).backgroundColor === expected
      );
    });
  });
  assert.equal(colors, true);
  const missing = dialog.locator('[data-dong-code="8"]');
  assert.match(await missing.innerText(), /정보 없음/);
  assert.doesNotMatch(await missing.innerText(), /0.0%/);
  const expected = population.dongs.reduce(
    (v, d) => [
      v[0] + d.properties.statistics['202610'].population65Plus,
      v[1] + d.properties.statistics['202610'].totalPopulation,
    ],
    [0, 0],
  );
  assert.match(
    await dialog.locator('.population-share-summary').innerText(),
    new RegExp(((expected[0] / expected[1]) * 100).toFixed(1).replace('.', '\.')),
  );
  const count = populationCalls;
  await dialog.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() =>
    document.activeElement?.classList.contains('population-share-open'),
  );
  assert.equal(await trigger.evaluate((e) => e === document.activeElement), true);
  await page.getByLabel('인구 기준월', { exact: true }).selectOption('202606');
  await trigger.click();
  await dialog.waitFor();
  assert.match(await dialog.locator('.population-share-summary').innerText(), /10.0%/);
  assert.match(await dialog.locator('.population-share-header').innerText(), /2026년 6월/);
  assert.equal(populationCalls, count);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true);
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/population-comparison-mobile.png', fullPage: true });
  await dialog.getByRole('button', { name: '행정동별 비율 비교 닫기' }).click();
  await dialog.waitFor({ state: 'detached' });
  const layer = await page.evaluate(async (dong) => {
    const { createDongBoundaryLayer } =
      await import('/src/features/map/layers/createDongBoundaryLayer.ts');
    let source,
      flights = 0,
      removed = 0;
    class Source {
      entities = {
        items: [],
        removeAll() {
          this.items = [];
        },
        add(e) {
          this.items.push(e);
        },
      };
    }
    const C = {
      CustomDataSource: Source,
      Cartesian3: { fromDegreesArray: (a) => a },
      Color: { fromCssColorString: (s) => s },
      BoundingSphere: { fromPoints: () => ({ radius: 3000 }) },
      Matrix4: { IDENTITY: [] },
      HeadingPitchRange: class {
        constructor(h, p, r) {
          this.range = r;
        }
      },
    };
    const viewer = {
      dataSources: {
        add: (s) => {
          source = s;
        },
        remove: () => removed++,
      },
      camera: {
        cancelFlight() {},
        lookAtTransform() {},
        flyToBoundingSphere(_s, options) {
          if (options.offset.range < 9600) throw Error('Bounds did not fit');
          flights++;
        },
      },
      scene: { requestRender() {} },
      isDestroyed: () => false,
    };
    const layer = createDongBoundaryLayer(C, viewer);
    layer.update(dong, true);
    const first = source.entities.items.length;
    layer.update({ ...dong, properties: { ...dong.properties, dongCode: 'other' } }, true);
    if (
      source.entities.items.length !== first ||
      !source.entities.items.every((e) => e.id.includes('other'))
    )
      throw Error('Old boundary remains');
    layer.update(null);
    if (source.show || source.entities.items.length) throw Error('Boundary did not clear');
    layer.destroy();
    return { flights, removed };
  }, population.dongs[0]);
  assert.deepEqual(layer, { flights: 2, removed: 1 });
  assert.deepEqual(errors, []);
  console.log(
    'PASS: 21-dong lazy accordion, heat/population navigation and boundary commands, 21 sorted bars, selected ranking, exact map palette, weighted district share, missing/zero values, month changes, Escape/focus restoration, mobile layout, boundary replacement/clear/fit/cleanup.',
  );
} finally {
  await browser?.close();
  await server.close();
}
