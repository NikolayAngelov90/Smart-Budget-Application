#!/usr/bin/env node
/**
 * Look at the local app in a browser:  npm run look -- steps.mjs [--base http://localhost:3013]
 *
 * steps.mjs exports a function: export default async ({ page, context, base, signIn }) => ...
 * What it returns is printed. It is loaded only after the app has proved to be local and
 * the browser has proved that it cannot leave this machine (guard.mjs).
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertLocalApp, newLocalContext, proveBlocked } from './guard.mjs';

const args = process.argv.slice(2);
const flag = args.indexOf('--base');
const base = flag >= 0 ? args.splice(flag, 2)[1] : 'http://localhost:3013';
const [steps] = args;
let browser;

try {
  if (!steps) throw new Error('usage: npm run look -- steps.mjs [--base http://localhost:3013]');
  await assertLocalApp(base);

  const { chromium } = await import('@playwright/test');
  browser = await chromium.launch();
  const local = await newLocalContext(browser, { viewport: { width: 1280, height: 1400 } });
  await proveBlocked(local, base);

  const page = await local.context.newPage();
  const signIn = async (email, password) => {
    await page.goto(new URL('/login', base).href);
    const submit = page.locator('form button[type=submit]').first();
    // Before React listens, a filled field does not enable the button: fill again.
    for (let i = 0; i < 20 && !(await submit.isEnabled()); i++) {
      await page.locator('#email').fill('');
      await page.locator('#email').fill(email);
      await page.locator('#password').fill('');
      await page.locator('#password').fill(password);
      await page.waitForTimeout(500);
    }
    await submit.click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 90_000 });
  };
  const run = (await import(pathToFileURL(path.resolve(steps)).href)).default;
  const result = await run({ page, context: local.context, base, signIn });
  if (result !== undefined) console.log(JSON.stringify(result, null, 2));
  const hosts = [...new Set(local.blocked.map((url) => new URL(url).host))];
  if (hosts.length > 0) console.log(`blocked on the way out: ${hosts.join(', ')}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
