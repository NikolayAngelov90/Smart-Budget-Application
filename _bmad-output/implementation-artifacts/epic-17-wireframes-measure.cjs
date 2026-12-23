// Measures the two transaction months in the wireframe: how tall 25 transactions are on a
// 430 x 932 phone. No network.
//   node epic-17-wireframes-measure.cjs <repo>
const path = require('path');
const { createRequire } = require('module');
const repo = process.argv[2];
const { chromium } = createRequire(path.join(repo, 'package.json'))('@playwright/test');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.route('**/*', (r) =>
    r.request().url().startsWith('file:') ? r.continue() : r.abort()
  );
  await page.goto(
    'file:///' +
      path
        .join(repo, '_bmad-output/implementation-artifacts/epic-17-wireframes.html')
        .replace(/\\/g, '/')
  );
  const result = await page.evaluate(() => {
    const out = {};
    for (const month of ['sparse', 'dense']) {
      const list = document.querySelector(`[data-month="${month}"]`);
      const phone = list.closest('.phone');
      const nav = phone.querySelector('.nav').getBoundingClientRect();
      const top = phone.querySelector('.top').getBoundingClientRect();
      const p = phone.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      const rows = list.querySelectorAll('.r');
      const headers = list.querySelectorAll('.dh');
      // What a phone shows between the app's top bar and the bottom navigation.
      const visible = 932 - (top.bottom - p.top - 8) - nav.height;
      out[month] = {
        transactions: rows.length,
        dayHeaders: headers.length,
        rowPx: Math.round(rows[0].getBoundingClientRect().height),
        headerPx: Math.round(headers[0].getBoundingClientRect().height),
        listPx: Math.round(l.height),
        screensOf932: +(l.height / 932).toFixed(2),
        visibleAreaPx: Math.round(visible),
        screensOfVisibleArea: +(l.height / visible).toFixed(2),
        transactionsInTwoVisibleScreens: [...rows].filter(
          (r) => r.getBoundingClientRect().bottom - l.top <= 2 * visible
        ).length,
      };
    }
    return out;
  });
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
})();
