import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
const port = 5203;
const server = await createServer({ server: { port, strictPort: true, open: false } });
await mkdir('test-results', { recursive: true });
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
const fixtures = JSON.parse(
  await readFile(new URL('./fixtures/shade-priorities-v1.json', import.meta.url), 'utf8'),
);
const initial = fixtures.initial.result,
  after = fixtures.after.result;
const pool = [
  ...new Map([...initial.candidates, ...after.candidates].map((c) => [c.crossingId, c])).values(),
];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1388, height: 850 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/vworld-preview.html*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<script>window.commands=[];addEventListener('message',e=>{if(e.data.command)window.commands.push(e.data.command)});</script>`,
    }),
  );
  const requests = [];
  let mode = 'normal',
    release;
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/datasets/default'))
      return route.fulfill({ json: { success: true, result: dataset } });
    if (/\/regions\/\d+\/population$/.test(url))
      return route.fulfill({ json: { success: true, result: population } });
    if (url.endsWith('/shelter-priorities'))
      return route.fulfill({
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
    if (url.endsWith('/shade-priorities')) {
      assert.equal(route.request().method(), 'POST');
      const ids = route.request().postDataJSON().selectedCandidateIds;
      requests.push({ ids, url });
      const thisMode = mode;
      if (thisMode === 'slow' && ids.length)
        await new Promise((resolve) => {
          release = resolve;
        });
      if (thisMode === 'missing')
        return route.fulfill({ status: 404, json: { success: false, code: 'SHADE404' } });
      if (thisMode === 'failure') return route.fulfill({ status: 503, json: { success: false } });
      const base = ids.length ? pool : initial.candidates;
      const result = {
        ...initial,
        candidates: base
          .filter((c) => !c.sides.some((s) => ids.includes(s.candidateId)))
          .slice(0, 10),
      };
      return route.fulfill({ json: { success: true, result } }).catch(() => {});
    }
    return route.fulfill({ status: 404, json: { success: false } });
  });
  await page.goto(`http://localhost:${port}`);
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow?.commands);
  const frame = page.frames().find((f) => f.url().includes('vworld-preview.html'));
  const emit = (event) =>
    frame.evaluate(
      (event) => parent.postMessage({ channel: 'urban-heat-vworld', event }, location.origin),
      event,
    );
  await emit({ type: 'ready', dataset, count: 28258, missing: 47, colorStops: [] });
  await page.getByRole('button', { name: '고령 인구와 시설', exact: true }).click();
  await page.getByLabel('검토할 정책').selectOption('shade');
  const panel = page.getByLabel('그늘막 추가 후보 추천', { exact: true });
  const waitCount = (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll('.shade-priorities .shelter-candidates > li').length === n,
      n,
    );
  const side = (id) => panel.locator(`[data-candidate-id="${id}"]`);
  const add = (id) =>
    side(id).getByRole('button', { name: '이 대기 지점 선택에 추가', exact: true }).click();
  const chosen = page.getByLabel('선택한 그늘막 후보', { exact: true });
  const detail = page.getByLabel('선택한 그늘막 후보 정보', { exact: true });
  await waitCount(10);
  assert.match(
    await panel.locator('.shelter-candidates > li').first().innerText(),
    /주안파크자이[\s\S]*75/,
  );
  await side('shade-0399')
    .getByRole('button', { name: /위치 보기/ })
    .click();
  await detail.waitFor();
  assert.match(await detail.innerText(), /정석항공과학고[\s\S]*남쪽/);
  await emit({ type: 'shade-candidate-selected', candidateId: 'shade-0678' });
  await detail.getByRole('heading', { name: /주안파크자이/ }).waitFor();
  await emit({ type: 'shade-candidate-selected', candidateId: 'shade-0393' });
  assert.match(await detail.innerText(), /주안파크자이/);
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shade-candidates').at(-1)?.visible,
  );
  const lastMap = () =>
    frame.evaluate(() => window.commands.filter((c) => c.type === 'shade-candidates').at(-1));
  const commands = await lastMap();
  const north = commands.candidates.find((c) => c.candidateId === 'shade-0398'),
    south = commands.candidates.find((c) => c.candidateId === 'shade-0399');
  assert.equal(north.rank, south.rank);
  assert.notEqual(
    north.latitude,
    south.latitude,
    'Same grid must retain distinct signal coordinates',
  );
  await add('shade-0399');
  await chosen.waitFor();
  await waitCount(10);
  await side('shade-0399').waitFor({ state: 'detached' });
  assert.equal(await side('shade-0398').count(), 0, 'Both sides excluded');
  assert.deepEqual(requests.at(-1).ids, ['shade-0399']);
  assert.match(await side('shade-0678').innerText(), /75/, 'Other crossing score stays fixed');
  await add('shade-0678');
  await waitCount(9);
  assert.deepEqual(requests.at(-1).ids, ['shade-0399', 'shade-0678']);
  const count = requests.length;
  await page.getByText('기존 폭염 보호시설', { exact: true }).click();
  const master = page.getByRole('checkbox', { name: /^그늘막/ });
  await master.uncheck();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shade-candidates').at(-1)?.visible === false,
  );
  assert.equal(await panel.getByLabel('후보 위치 표시').isDisabled(), true);
  assert.equal(requests.length, count);
  await master.check();
  await panel.getByLabel('후보 위치 표시').uncheck();
  await master.uncheck();
  await master.check();
  assert.equal(await panel.getByLabel('후보 위치 표시').isChecked(), false);
  await panel.getByLabel('후보 위치 표시').check();
  await page.getByLabel('인구 기준월', { exact: true }).selectOption('202606');
  assert.equal(requests.length, count);
  await page.getByLabel('검토할 정책').selectOption('heat_shelter');
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shade-candidates').at(-1)?.visible === false,
  );
  await page.getByLabel('검토할 정책').selectOption('shade');
  await waitCount(9);
  assert.equal(await chosen.locator('li').count(), 2);
  await chosen.getByRole('button', { name: /정석항공과학고.*선택 취소/ }).click();
  await waitCount(10);
  assert.deepEqual(requests.at(-1).ids, ['shade-0678']);
  await chosen.getByRole('button', { name: '전체 초기화' }).click();
  await waitCount(10);
  assert.deepEqual(requests.at(-1).ids, []);
  mode = 'slow';
  await add('shade-0399');
  await chosen.waitFor();
  await page.waitForFunction(() => document.querySelector('.shade-priorities [role="status"]'));
  await chosen.getByRole('button', { name: '전체 초기화' }).click();
  await waitCount(10);
  release?.();
  mode = 'normal';
  await side('shade-0399').waitFor();
  mode = 'failure';
  await page.getByLabel('검토할 정책').selectOption('heat_shelter');
  await page.getByLabel('검토할 정책').selectOption('shade');
  await panel.getByRole('alert').waitFor();
  mode = 'normal';
  await panel.getByRole('button', { name: '추천 다시 불러오기' }).click();
  await waitCount(10);
  mode = 'missing';
  await page.getByLabel('검토할 정책').selectOption('heat_shelter');
  await page.getByLabel('검토할 정책').selectOption('shade');
  await panel.getByText('이 지역의 그늘막 추천 자료가 아직 준비되지 않았습니다.').waitFor();
  mode = 'normal';
  await panel.getByRole('button', { name: '추천 다시 불러오기' }).click();
  await waitCount(10);
  const invalid = await page.evaluate(async (value) => {
    const { validateShadePriorities } = await import('/src/features/population/shadePriorities.ts');
    const mutate = [
      (v) => (v.candidates[0].sides[0].latitude = 999),
      (v) => (v.candidates[0].sides[0].reviewStatus = 'REVIEW_REQUIRED'),
      (v) => (v.candidates[0].sides[0].priorityScore = 99),
      (v) => (v.candidates[0].sides[0].scores.heatExposure = 11),
      (v) => (v.candidates[0].sides[0].measurements.residents65Plus150m = -1),
      (v) => (v.candidates[0].sides = []),
      (v) => v.candidates.push(v.candidates[0]),
      (v) => v.candidates[1].sides.push(v.candidates[0].sides[0]),
      (v) => (v.scoringVersion = 'unknown'),
    ];
    for (const fn of mutate) {
      const clone = structuredClone(value);
      fn(clone);
      let rejected = false;
      try {
        validateShadePriorities(clone, []);
      } catch {
        rejected = true;
      }
      if (!rejected) throw Error('Invalid shade payload accepted');
    }
    let rejected = false;
    try {
      validateShadePriorities(value, [], [value.candidates[0].crossingId]);
    } catch {
      rejected = true;
    }
    if (!rejected) throw Error('Selected crossing returned');
    return mutate.length + 1;
  }, initial);
  assert.equal(invalid, 10);
  await panel.getByText('점수 산정 기준', { exact: true }).click();
  await panel.getByText('단계별 배점과 하한 포함 기준', { exact: true }).waitFor();
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.equal(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/shade-priorities.png', fullPage: true });
  // A new region must never inherit the previous region's selected side IDs.
  await add('shade-0399');
  await chosen.waitFor();
  await emit({
    type: 'ready',
    dataset: { ...dataset, region: { regionId: 2, name: '다른 지역' } },
    count: 1,
    missing: 0,
    colorStops: [],
  });
  await page.waitForFunction(() => !document.querySelector('[aria-label="선택한 그늘막 후보"]'));
  assert.deepEqual(errors, []);
  console.log(
    'PASS: shade initial ranking, separate signal positions, 4 score components, grouped exclusion, cumulative selection/cancel/reset, independent visibility, month/policy isolation, stale response, failure/retry, 10 invalid payloads, new-region reset and narrow layout.',
  );
} finally {
  await browser?.close();
  await server.close();
}
