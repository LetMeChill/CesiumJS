import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { port: 5207, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route('**/__annotation_test__', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"><main class="app"><section class="heat-dashboard"><header class="dashboard-header">header</header><aside class="dashboard-sidebar">sidebar</aside><div class="map-view">map</div><aside class="dashboard-detail">detail</aside></section><dialog class="policy-workspace"><header>정책 적용 시뮬레이션</header><div class="policy-body">body</div></dialog></main></div><script type="module">import '/src/index.css';import '/src/App.css';import '/src/features/map/components/CesiumMap.css';import '/src/features/simulation/components/PolicyWorkspace.css';document.querySelector('dialog').showModal();window.ready=true;</script></body></html>`,
    }),
  );
  await page.goto('http://localhost:5207/__annotation_test__');
  await page.waitForFunction(() => window.ready);
  const check = async () =>
    page.evaluate(() => {
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:9999';
      document.body.append(overlay);
      const cursor = document.createElement('div');
      cursor.style.cssText = `position:fixed;left:${innerWidth - 8}px;top:${innerHeight - 8}px;width:4px;height:4px`;
      document.body.append(cursor);
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const result = {
        viewport: { width: innerWidth, height: innerHeight },
        root: rect(document.querySelector('#root')),
        sidebar: rect(document.querySelector('.dashboard-sidebar')),
        dialog: rect(document.querySelector('dialog')),
        overlay: rect(overlay),
        cursor: rect(cursor),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
      overlay.remove();
      cursor.remove();
      return result;
    });
  const fixed = await check();
  console.log('FIXED', JSON.stringify(fixed));
  assert.equal(fixed.overlay.width, 1440);
  assert.equal(fixed.overlay.height, 1000);
  assert.equal(fixed.cursor.x, 1432);
  assert.equal(fixed.cursor.y, 992);
  assert.ok(Math.abs(fixed.root.width - 1440) < 1);
  assert.ok(Math.abs(fixed.root.height - 1000) < 1);
  assert.equal(fixed.overflow, false);
  const old = await page.addStyleTag({
    content:
      'html {zoom:.75;container-name:app-viewport;container-type:size} #root {zoom:1;width:100%;height:100%;container-name:none;container-type:normal}',
  });
  const previous = await check();
  assert.equal(previous.overlay.width, 1080);
  assert.equal(previous.overlay.height, 750);
  for (const key of ['root', 'sidebar', 'dialog'])
    for (const dim of ['width', 'height'])
      assert.ok(
        Math.abs(fixed[key][dim] - previous[key][dim]) < 2,
        `${key} ${dim}: ${fixed[key][dim]} vs ${previous[key][dim]}`,
      );
  await old.evaluate((e) => e.remove());
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await check();
  assert.ok(Math.abs(mobile.root.width - 390) < 1);
  assert.equal(mobile.overlay.width, 390);
  assert.equal(mobile.overlay.height, 844);
  assert.equal(mobile.overflow, false);
  console.log(JSON.stringify({ previous, fixed, mobile }, null, 2));
  console.log(
    'PASS: reproduced html zoom clipping to 75%, viewport overlay and cursor now reach bottom-right, original UI/dialog sizes retained, narrow viewport fits.',
  );
} finally {
  await browser?.close();
  await server.close();
}
