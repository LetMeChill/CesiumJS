import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
const port = 5198;
const server = await createServer({
  server: { port, strictPort: true, open: false },
  plugins: [
    {
      name: 'policy-review-test',
      resolveId(id) {
        if (id === '/__policy-review-entry.js') return '\0policy-review-test';
      },
      load(id) {
        if (id === '\0policy-review-test')
          return `import React from 'react';import {createRoot} from 'react-dom/client';import ProtectionReviewPanel from '/src/features/population/ProtectionReviewPanel.tsx';import PolicyEvidencePanel from '/src/features/policy/PolicyEvidencePanel.tsx';import '/src/styles/typography.css';import '/src/features/population/PopulationPanels.css';const root=createRoot(document.getElementById('root'));window.showReview=(data,month)=>root.render(React.createElement(ProtectionReviewPanel,{data,month,type:'shade',setType:()=>{},children:null,onSelect:s=>window.lastSelection=s}));window.showEvidence=policy=>root.render(React.createElement(PolicyEvidencePanel,{policy}));`;
      },
      configureServer(dev) {
        dev.middlewares.use('/__policy-review', async (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await dev.transformIndexHtml(
              '/__policy-review',
              '<!doctype html><html lang="ko"><meta charset="utf-8"><div id="root" style="width:260px"></div><script type="module" src="/__policy-review-entry.js"></script></html>',
            ),
          );
        });
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${port}/__policy-review`);
  await page.waitForFunction(() => window.showReview);
  const check = await page.evaluate(async () => {
    const { protectionReview } = await import('/src/features/population/protectionReview.ts');
    const { POLICY_CATALOG } = await import('/src/features/policy/policyCatalog.ts');
    const check = (value, message) => {
      if (!value) throw new Error(message);
    };
    const dong = (id, oct, june = oct) => ({
      type: 'Feature',
      geometry: { type: 'MultiPolygon', coordinates: [] },
      properties: {
        dongCode: id,
        dongName: id,
        center: [126.65, 37.45],
        statistics: {
          202610: { totalPopulation: oct * 2, population65Plus: oct, share65PlusPct: 50 },
          202606: { totalPopulation: june * 2, population65Plus: june, share65PlusPct: 50 },
        },
      },
    });
    const facility = (id, type, dongCodes) => ({ facilityId: id, type, dongCodes });
    const data = {
      version: 'test',
      dongs: [dong('A', 100), dong('B', 200, 600), dong('C', 150), dong('D', 0)],
      facilities: [
        facility('b1', 'heat_shelter', ['B', 'B']),
        facility('b2', 'heat_shelter', ['B']),
        facility('c1', 'heat_shelter', ['C']),
        facility('a1', 'shade', ['A']),
        facility('b3', 'shade', ['B']),
        facility('b4', 'shade', ['B']),
      ],
    };
    const original = JSON.stringify(data);
    const october = protectionReview(data, '202610', 'heat_shelter');
    check(
      october.map((r) => r.dong.properties.dongCode).join(',') === 'A,C,B',
      'No facilities first; other dongs sorted by actual ratio',
    );
    check(
      october[0].olderPerFacility === null,
      'Missing denominator must not become Infinity or zero',
    );
    check(october[2].facilityCount === 2, 'Duplicate membership must not count twice');
    check(
      protectionReview(data, '202606', 'heat_shelter')
        .map((r) => r.dong.properties.dongCode)
        .join(',') === 'A,B,C',
      'Month changes must change demand',
    );
    check(
      protectionReview(data, '202610', 'shade')[0].dong.properties.dongCode === 'C',
      'Policy-specific supply must be used',
    );
    const duplicate = { ...data, facilities: [...data.facilities, data.facilities[0]] };
    check(
      protectionReview(duplicate, '202610', 'heat_shelter').find(
        (r) => r.dong.properties.dongCode === 'B',
      ).facilityCount === 2,
      'Duplicate facility ID must not inflate supply',
    );
    const missingCapacity = {
      ...data,
      facilities: data.facilities.map((f) => ({ ...f, capacity: null })),
    };
    check(
      JSON.stringify(protectionReview(missingCapacity, '202610', 'heat_shelter')) ===
        JSON.stringify(october),
      'Capacity missing must not secretly become zero or alter count-based ranking',
    );
    check(JSON.stringify(data) === original, 'Source data must remain unmodified');
    check(
      Object.keys(POLICY_CATALOG).sort().join(',') === 'green-roof,heat-shelter,shade,street-trees',
      'Only the four agreed policies may be offered',
    );
    return { data };
  });
  await page.evaluate((data) => window.showReview(data, '202610'), check.data);
  await page.getByRole('heading', { name: '보호시설 확충 검토' }).waitFor();
  await page.locator('.protection-review li button').first().click();
  assert.equal(await page.evaluate(() => window.lastSelection.dongCode), 'C');
  await page.getByLabel('검토할 정책').selectOption('shade');
  await page.waitForFunction(
    () => document.querySelector('.protection-review li button strong').textContent === 'C',
  );
  assert.equal(
    await page.locator('.protection-review').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  await page.getByText('그늘막 근거와 적용 조건', { exact: true }).click();
  await page.getByText('300m·500m는 시설 탐색용 직선거리입니다.', { exact: false }).waitFor();
  await page.evaluate(() => window.showEvidence('street-trees'));
  await page.getByText('가로수 식재 근거와 적용 조건', { exact: true }).click();
  await page.getByText('40~46년생', { exact: false }).waitFor();
  await page.getByRole('link', { name: '서성혁·정태열 (2026)', exact: false }).waitFor();
  await page.evaluate(() => window.showEvidence('green-roof'));
  if ((await page.locator('details').getAttribute('open')) === null)
    await page.getByText('옥상녹화 근거와 적용 조건', { exact: true }).click();
  await page.getByText('65㎡', { exact: false }).waitFor();
  if (process.env.POLICY_REVIEW_FIXTURE) {
    const live = JSON.parse(await readFile(process.env.POLICY_REVIEW_FIXTURE, 'utf8'));
    const result = await page.evaluate(async (data) => {
      const { protectionReview } = await import('/src/features/population/protectionReview.ts');
      return Object.fromEntries(
        ['heat_shelter', 'shade'].map((type) => [
          type,
          protectionReview(data, '202610', type)
            .slice(0, 3)
            .map((r) => ({
              name: r.dong.properties.dongName,
              older: r.olderPopulation,
              facilities: r.facilityCount,
            })),
        ]),
      );
    }, live);
    await page.evaluate((data) => window.showReview(data, '202610'), live);
    await page.getByRole('heading', { name: '보호시설 확충 검토' }).waitFor();
    if (process.env.POLICY_REVIEW_SCREENSHOT)
      await page.screenshot({ path: process.env.POLICY_REVIEW_SCREENSHOT, fullPage: true });
    console.log('Current-data candidates:', JSON.stringify(result));
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS: zero/duplicate/missing supply, month and policy separation, zero older population, source immutability, four-policy scope, selection navigation, evidence links, narrow layout.',
  );
} finally {
  await browser?.close();
  await server.close();
}
