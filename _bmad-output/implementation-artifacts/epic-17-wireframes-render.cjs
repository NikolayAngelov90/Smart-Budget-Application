// Renders epic-17-wireframes.html to one PNG per frame. No network: every request that is
// not the file itself is aborted.
//   node epic-17-wireframes-render.cjs <repo> <output folder>
const path = require('path');
const { createRequire } = require('module');
const repo = process.argv[2];
const out = process.argv[3];
const { chromium } = createRequire(path.join(repo, 'package.json'))('@playwright/test');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 2,
  });
  await page.route('**/*', (r) =>
    r.request().url().startsWith('file:') ? r.continue() : r.abort()
  );
  await page.goto(
    'file:///' +
      path
        .join(repo, '_bmad-output/implementation-artifacts/epic-17-wireframes.html')
        .replace(/\\/g, '/')
  );
  const names = [
    '1-home',
    '2-insights-hub',
    '3-analysis-categories',
    '4-household-hub',
    '5-goals-wishlist',
    '6-transactions',
  ];
  for (let i = 0; i < names.length; i++) {
    for (const [k, size] of [
      ['m', 'mobile'],
      ['d', 'desktop'],
    ]) {
      const el = page.locator(`#${k}${i}`);
      await el.screenshot({ path: path.join(out, `${names[i]}-${size}.png`) });
    }
  }
  // The two measured transaction months (phone only).
  for (const month of ['sparse', 'dense']) {
    await page
      .locator(`#tx-${month}`)
      .screenshot({ path: path.join(out, `7-transactions-${month}-month-mobile.png`) });
  }
  await browser.close();
  console.log('rendered', names.length * 2 + 2);
})();
