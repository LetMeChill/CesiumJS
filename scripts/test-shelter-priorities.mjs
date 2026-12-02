import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

// All API and map traffic is mocked. No live dataset writes or external AI calls.
const port = 5199;
const server = await createServer({ server: { port, strictPort: true, open: false } });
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
const candidate = (id, name, score) => ({
  candidateId: `candidate-${id}`,
  name,
  dong: '검토0동',
  longitude: point[0],
  latitude: point[1],
  priorityScore: score,
  hotResidents: 176,
  hotResidents65Plus: 39,
  newResidents: 500,
  unknownLstResidents: 0,
});
const initial = [
  candidate(23, '노적산경로당', 546.61),
  candidate(20, '어울림경로당', 185.42),
  candidate(19, '상이경로당', 185.42),
  candidate(8, '보훈회관', 185.42),
  candidate(40, '승학경로당', 10.75),
  candidate(18, '천일경로당', 6.63),
  candidate(5, '용현시장스포츠센터', 6.63),
];
const result = (ids) => ({
  version: 'michuhol-shelter-heat-20260616-v2',
  observationDate: '2026-06-16',
  hotThresholdC: 42.8886374,
  heatBandLowerBoundsC: [42.8886374, 43.38083228, 43.79099468],
  candidates: initial.filter(
    (c) =>
      !ids.includes(c.candidateId) &&
      !(
        ids.some((id) => ['candidate-20', 'candidate-19', 'candidate-8'].includes(id)) &&
        ['candidate-20', 'candidate-19', 'candidate-8'].includes(c.candidateId)
      ),
  ),
});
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
  let mode = 'normal',
    release;
  const requests = [];
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/datasets/default'))
      return route.fulfill({ json: { success: true, result: dataset } });
    if (/\/regions\/\d+\/population$/.test(url))
      return route.fulfill({ json: { success: true, result: population } });
    if (url.endsWith('/shelter-priorities')) {
      assert.equal(route.request().method(), 'POST');
      assert.ok(route.request().headers()['content-type'].includes('application/json'));
      const { selectedCandidateIds: ids } = route.request().postDataJSON();
      assert.equal(new Set(ids).size, ids.length);
      requests.push({ ids, url });
      const currentMode = mode;
      if (currentMode === 'slow' && ids.length)
        await new Promise((resolve) => {
          release = resolve;
        });
      if (currentMode === 'missing')
        return route.fulfill({ status: 404, json: { success: false, code: 'SHELTER404' } });
      if (currentMode === 'failure')
        return route.fulfill({ status: 503, json: { success: false, code: 'COMMON503' } });
      const data = result(ids);
      if (currentMode === 'v1') data.version = 'michuhol-shelter-heat-20260616-v1';
      return route.fulfill({ json: { success: true, result: data } }).catch(() => {});
    }
    return route.fulfill({ status: 404, json: { success: false } });
  });
  await page.goto(`http://localhost:${port}`);
  await page
    .locator('iframe')
    .waitFor({ timeout: 10000 })
    .catch(async (error) => {
      console.log(
        'Browser errors:',
        errors,
        'Page:',
        (await page.locator('body').innerText()).slice(0, 800),
      );
      throw error;
    });
  await page
    .waitForFunction(() => document.querySelector('iframe')?.contentWindow?.commands, null, {
      timeout: 10000,
    })
    .catch(async (error) => {
      console.log(
        'Browser errors:',
        errors,
        'Frames:',
        page.frames().map((f) => f.url()),
      );
      throw error;
    });
  const frame = page.frames().find((f) => f.url().includes('vworld-preview.html'));
  assert.ok(frame);
  const emit = (event) =>
    frame.evaluate(
      (event) =>
        window.parent.postMessage({ channel: 'urban-heat-vworld', event }, location.origin),
      event,
    );
  await emit({ type: 'ready', dataset, count: 28258, missing: 47, colorStops: [] });
  await page.getByRole('button', { name: '고령 인구와 시설', exact: true }).click();
  const panel = page.getByLabel('쉼터 추가 후보 추천', { exact: true });
  const cards = panel.locator('.shelter-candidates > li');
  const waitCount = (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll('.shelter-candidates > li').length === n,
      n,
    );
  await waitCount(7);
  assert.equal(await panel.locator('.shelter-recommendation-list').getAttribute('open'), null);
  await panel.locator('.shelter-recommendation-list>summary').click();
  assert.match(await cards.first().innerText(), /노적산경로당[\s\S]*546\.61/);
  assert.ok(
    (await cards.allTextContents())[1].includes('어울림경로당'),
    'Keep API order for rounded-score ties',
  );
  const lastMap = () =>
    frame.evaluate(() => window.commands.filter((c) => c.type === 'shelter-candidates').at(-1));
  await frame.waitForFunction(() =>
    window.commands.some((c) => c.type === 'shelter-candidates' && c.candidates.length === 7),
  );
  assert.equal((await lastMap()).visible, true);
  await panel.getByRole('button', { name: '어울림경로당 위치 보기' }).click();
  await page
    .getByLabel('선택한 쉼터 후보 정보', { exact: true })
    .getByRole('heading', { name: '어울림경로당' })
    .waitFor();
  await frame.waitForFunction(() =>
    window.commands.some((c) => c.type === 'focus-point' && c.range === 1600),
  );
  await emit({ type: 'shelter-candidate-selected', candidateId: 'candidate-23' });
  await page
    .getByLabel('선택한 쉼터 후보 정보', { exact: true })
    .getByRole('heading', { name: '노적산경로당' })
    .waitFor();
  await emit({ type: 'shelter-candidate-selected', candidateId: 'unknown' });
  assert.ok(
    await page
      .getByLabel('선택한 쉼터 후보 정보', { exact: true })
      .getByRole('heading', { name: '노적산경로당' })
      .count(),
  );
  const add = async (id) => {
    const list = panel.locator('.shelter-recommendation-list');
    if ((await list.getAttribute('open')) === null) await list.locator('summary').click();
    await panel
      .locator(`[data-candidate-id="${id}"]`)
      .getByRole('button', { name: '선택에 추가' })
      .click();
  };
  await add('candidate-20');
  await waitCount(4);
  assert.deepEqual(requests.at(-1).ids, ['candidate-20']);
  assert.deepEqual(await cards.locator('.shelter-location strong').allTextContents(), [
    '노적산경로당',
    '승학경로당',
    '천일경로당',
    '용현시장스포츠센터',
  ]);
  const chosen = page.getByLabel('선택한 쉼터 후보', { exact: true });
  await chosen.getByRole('button', { name: '어울림경로당', exact: true }).waitFor();
  await frame.waitForFunction(() =>
    window.commands.some(
      (c) =>
        c.type === 'shelter-candidates' && c.selected.length === 1 && c.candidates.length === 4,
    ),
  );
  await add('candidate-23');
  await waitCount(3);
  assert.deepEqual(requests.at(-1).ids, ['candidate-20', 'candidate-23']);
  await chosen.getByRole('button', { name: '어울림경로당 선택 취소' }).click();
  await waitCount(6);
  assert.deepEqual(requests.at(-1).ids, ['candidate-23']);
  await chosen.getByRole('button', { name: '전체 초기화' }).click();
  await waitCount(7);
  assert.deepEqual(requests.at(-1).ids, []);
  const count = requests.length;
  await page.getByLabel('인구 기준월', { exact: true }).selectOption('202606');
  await frame.waitForFunction(() =>
    window.commands.some((c) => c.type === 'population' && c.month === '202606'),
  );
  assert.equal(requests.length, count, 'Map month must not change fixed recommendation data');
  // The existing shelter switch is the master map visibility control.
  await add('candidate-20');
  await waitCount(4);
  assert.equal(await page.locator('.population-facility-controls').getAttribute('open'), null);
  await page.getByText('기존 폭염 보호시설', { exact: true }).click();
  const masterShelters = page.getByRole('checkbox', { name: /^무더위쉼터/ });
  const beforeHideRequests = requests.length;
  await masterShelters.uncheck();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shelter-candidates').at(-1)?.visible === false,
  );
  assert.equal(await panel.getByLabel('후보 위치 표시').isDisabled(), true);
  assert.equal(await panel.getByLabel('후보 위치 표시').isChecked(), false);
  assert.equal(await cards.count(), 4);
  assert.equal(await chosen.getByRole('button', { name: '어울림경로당', exact: true }).count(), 1);
  assert.equal(
    requests.length,
    beforeHideRequests,
    'Visibility must not recalculate or clear selected candidates',
  );
  await masterShelters.check();
  await frame.waitForFunction(() => {
    const c = window.commands.filter((c) => c.type === 'shelter-candidates').at(-1);
    return c?.visible && c.selected.length === 1 && c.candidates.length === 4;
  });
  assert.equal(await panel.getByLabel('후보 위치 표시').isChecked(), true);
  await chosen.getByRole('button', { name: '전체 초기화' }).click();
  await waitCount(7);
  await panel.getByLabel('후보 위치 표시').uncheck();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shelter-candidates').at(-1)?.visible === false,
  );
  await masterShelters.uncheck();
  await masterShelters.check();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shelter-candidates').at(-1)?.visible === false,
  );
  assert.equal(
    await panel.getByLabel('후보 위치 표시').isChecked(),
    false,
    'Retain the separate candidate visibility preference',
  );
  await panel.getByLabel('후보 위치 표시').check();
  await page.getByLabel('검토할 정책').selectOption('shade');
  await page.getByRole('heading', { name: '그늘막 추가 후보 추천' }).waitFor();
  assert.equal(await panel.count(), 0);
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shelter-candidates').at(-1)?.visible === false,
  );
  await page.getByLabel('검토할 정책').selectOption('heat_shelter');
  await waitCount(7);
  await page.getByRole('button', { name: '열환경 조회', exact: true }).click();
  await frame.waitForFunction(
    () => window.commands.filter((c) => c.type === 'shelter-candidates').at(-1)?.visible === false,
  );
  await page.getByRole('button', { name: '고령 인구와 시설', exact: true }).click();
  await waitCount(7);
  mode = 'failure';
  await add('candidate-20');
  await panel.getByRole('alert').waitFor();
  assert.equal(
    await cards.count(),
    0,
    'Do not show previous recommendations after a failed recalculation',
  );
  await chosen.getByRole('button', { name: '어울림경로당', exact: true }).waitFor();
  mode = 'normal';
  await panel.getByRole('button', { name: '추천 다시 불러오기' }).click();
  await waitCount(4);
  assert.deepEqual(requests.at(-1).ids, ['candidate-20']);
  mode = 'missing';
  await chosen.getByRole('button', { name: '전체 초기화' }).click();
  await panel
    .getByRole('alert')
    .getByText('이 지역의 쉼터 추천 자료가 아직 준비되지 않았습니다.')
    .waitFor();
  mode = 'v1';
  await panel.getByRole('button', { name: '추천 다시 불러오기' }).click();
  await panel
    .getByRole('alert')
    .getByText('점수제 쉼터 추천 자료가 아직 준비되지 않았습니다.')
    .waitFor();
  mode = 'normal';
  await panel.getByRole('button', { name: '추천 다시 불러오기' }).click();
  await waitCount(7);
  mode = 'slow';
  await add('candidate-20');
  await page.waitForFunction(() => document.querySelector('.shelter-priorities [role="status"]'));
  await chosen.getByRole('button', { name: '전체 초기화' }).click();
  await waitCount(7);
  assert.ok(release);
  release();
  mode = 'normal';
  await page.getByText('현재 추천 7곳', { exact: true }).waitFor();
  for (const width of [1388, 1024, 390]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      true,
      'Candidate panel must fit ' + width,
    );
  }
  await page.setViewportSize({ width: 1388, height: 850 });
  await panel.scrollIntoViewIfNeeded();
  if (process.env.SHELTER_SCREENSHOT_DIR) {
    await mkdir(process.env.SHELTER_SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({
      path: `${process.env.SHELTER_SCREENSHOT_DIR}/shelter-v2.png`,
      fullPage: true,
    });
  }
  const validations = await page.evaluate(async (initial) => {
    const { validateShelterPriorities } =
      await import('/src/features/population/shelterPriorities.ts');
    const valid = {
      version: 'michuhol-shelter-heat-20260616-v2',
      observationDate: '2026-06-16',
      hotThresholdC: 42,
      heatBandLowerBoundsC: [42, 43, 44],
      candidates: initial,
    };
    const cases = [
      null,
      { ...valid, version: 'v1' },
      { ...valid, candidates: [initial[0], initial[0]] },
      { ...valid, candidates: [{ ...initial[0], priorityScore: -1 }] },
      { ...valid, candidates: [{ ...initial[0], longitude: 0 }] },
      { ...valid, heatBandLowerBoundsC: [44, 43, 42] },
      { ...valid, candidates: [{ ...initial[0], hotResidents65Plus: 999 }] },
      { ...valid, candidates: [{ ...initial[0], newResidents: 1 }] },
    ];
    let rejected = 0;
    for (const data of cases)
      try {
        validateShelterPriorities(data, []);
      } catch {
        rejected++;
      }
    try {
      validateShelterPriorities(valid, ['candidate-23']);
    } catch {
      rejected++;
    }
    if (JSON.stringify(validateShelterPriorities(valid, []).candidates) !== JSON.stringify(initial))
      throw Error('API order changed');
    return rejected;
  }, initial);
  assert.equal(validations, 9);
  const layer = await page.evaluate(async (initial) => {
    const { createShelterCandidateLayer } =
      await import('/src/features/map/layers/createShelterCandidateLayer.ts');
    const sources = [],
      pickedIds = [];
    let picked = null,
      removed = 0,
      renders = 0;
    class Source {
      show = false;
      entities = {
        items: [],
        removeAll() {
          this.items = [];
        },
        add(value) {
          this.items.push(value);
          return value;
        },
      };
    }
    const C = {
      CustomDataSource: Source,
      Cartesian3: { fromDegrees: (x, y) => [x, y] },
      VerticalOrigin: { BOTTOM: 0 },
      HeightReference: { CLAMP_TO_GROUND: 1 },
    };
    const viewer = {
      dataSources: {
        add(s) {
          sources.push(s);
        },
        remove() {
          removed++;
        },
      },
      scene: {
        requestRender() {
          renders++;
        },
        pick() {
          return picked;
        },
      },
      isDestroyed() {
        return false;
      },
    };
    const layer = createShelterCandidateLayer(C, viewer, (id) => pickedIds.push(id));
    layer.update({
      type: 'shelter-candidates',
      visible: true,
      candidates: initial,
      selected: [],
      focusedId: null,
    });
    if (sources[0].entities.items.length !== 7) throw Error('Expected seven markers');
    picked = { id: { id: 'shelter-candidate:candidate-20' } };
    if (!layer.handleClick({})) throw Error('Candidate click was not consumed');
    picked = { id: { id: 'population-facility:existing' } };
    if (layer.handleClick({})) throw Error('Existing facility click was consumed');
    layer.update({
      type: 'shelter-candidates',
      visible: true,
      candidates: initial.slice(4),
      selected: [initial[1]],
      focusedId: 'candidate-20',
    });
    if (sources[0].entities.items.length !== 4) throw Error('Selected marker missing');
    const selected = sources[0].entities.items.find(
      (e) => e.id === 'shelter-candidate:candidate-20',
    );
    if (!decodeURIComponent(selected.billboard.image).includes('#007d73'))
      throw Error('Selected marker color missing');
    layer.update({
      type: 'shelter-candidates',
      visible: false,
      candidates: initial,
      selected: [],
      focusedId: null,
    });
    if (layer.handleClick({}) || sources[0].show) throw Error('Hidden candidates remain active');
    layer.destroy();
    return { pickedIds, removed, renders };
  }, initial);
  assert.deepEqual(layer.pickedIds, ['candidate-20']);
  assert.equal(layer.removed, 1);
  await add('candidate-20');
  await waitCount(4);
  await emit({
    type: 'ready',
    dataset: { ...dataset, region: { regionId: 2, name: '다른 지역' } },
    count: 28258,
    missing: 47,
    colorStops: [],
  });
  await waitCount(7);
  assert.ok(requests.at(-1).url.includes('/regions/2/'));
  assert.deepEqual(requests.at(-1).ids, [], 'Selection must not cross region boundaries');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: v2 scores/order, cumulative selection, cancel/reset, fixed observation month, map focus/picking/visibility/lifecycle, shade separation, retry/missing/v1 rejection, stale response isolation, 9 invalid responses, region isolation, responsive layout.',
  );
} finally {
  await browser?.close();
  await server.close();
}
