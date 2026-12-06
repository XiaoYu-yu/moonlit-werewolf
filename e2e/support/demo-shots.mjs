// 本地演示全流程截图：node e2e/support/demo-shots.mjs [preset] [outDir]
// 以 1280×720 打开 /room/DEMO{preset}?mode=demo&speed=fast&seed=7，替真人座位做最简合法动作，
// 每个新阶段截一张图，直到对局结束。
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { chromium } from '@playwright/test';

const preset = Number(process.argv[2] ?? 9);
const outDir = resolve(process.argv[3] ?? `output/demo-run-16`);
const base = process.env.DEMO_BASE_URL ?? 'http://localhost:3000';
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning')
    logs.push(`[${message.type()}] ${message.text()}`);
});
page.on('pageerror', (error) => logs.push(`[pageerror] ${error.message}`));

const shots = new Map();
let shotIndex = 0;
async function shot(name) {
  if (shots.has(name)) return;
  shots.set(name, true);
  shotIndex += 1;
  const file = resolve(outDir, `${String(shotIndex).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log('shot', file);
}

await page.goto(`${base}/room/DEMO${preset}?mode=demo&speed=fast&seed=7`, {
  waitUntil: 'networkidle',
});
await page.getByRole('button', { name: /开始演示/ }).waitFor({ timeout: 20_000 });
await page.waitForTimeout(600);
await shot('lobby');

await page.getByRole('button', { name: /开始演示/ }).click();
await page.getByTestId('room-stage-role').waitFor({ timeout: 20_000 });
await page.waitForTimeout(900);
await shot('role-back');
const flip = page.getByRole('button', { name: '翻开身份牌' });
if (await flip.count()) await flip.click();
await page.waitForTimeout(1400);
await shot('role-front');
const ack = page.getByRole('button', { name: /提交确认/ });
if (await ack.count()) await ack.click();

await page
  .getByTestId('chat-input')
  .waitFor({ state: 'attached', timeout: 20_000 })
  .catch(() => {});
let lastDetail = '';
const started = Date.now();
while (Date.now() - started < 900_000) {
  const stage = page.getByTestId('room-stage-result');
  if (await stage.count()) break;
  const detail = await page.evaluate(
    () =>
      document.querySelector('[data-testid="table-stage"]')?.getAttribute('data-phase-detail') ??
      '',
  );
  const label = await page.evaluate(
    () => document.querySelector('.phase-status > span')?.textContent ?? '',
  );
  const round = await page.evaluate(
    () => document.querySelector('.tt-judge-head > span')?.textContent ?? '',
  );
  const key = `${round}-${detail}-${label}`;
  if (detail && key !== lastDetail) {
    lastDetail = key;
    await page.waitForTimeout(500);
    await shot(`${round}-${detail}`);
  }

  // 替真人做最简合法动作
  const clickIfEnabled = async (locator) => {
    if ((await locator.count()) && (await locator.first().isEnabled())) {
      await locator
        .first()
        .click({ timeout: 1500 })
        .catch(() => {});
      return true;
    }
    return false;
  };
  if (await clickIfEnabled(page.locator('.night-action-buttons .primary-button'))) {
    await page.waitForTimeout(200);
    continue;
  }
  if (await clickIfEnabled(page.getByRole('button', { name: /上警竞选/ }))) continue;
  if (await clickIfEnabled(page.getByRole('button', { name: /不上警/ }))) continue;
  if (await clickIfEnabled(page.getByRole('button', { name: /警左发言/ }))) continue;
  if (await clickIfEnabled(page.locator('.vote-candidate:not([disabled])'))) {
    await page.waitForTimeout(120);
    await clickIfEnabled(page.locator('.night-action-buttons .primary-button'));
    continue;
  }
  if (await clickIfEnabled(page.locator('.target-card:not([disabled])'))) {
    await page.waitForTimeout(120);
    await clickIfEnabled(page.locator('.night-action-buttons .primary-button'));
    continue;
  }
  if (
    await clickIfEnabled(page.getByRole('button', { name: /完成本轮发言|完成竞选发言|完成遗言/ }))
  ) {
    if (await clickIfEnabled(page.getByTestId('chat-input'))) {
      await page.getByTestId('chat-input').fill('我是好人，先听预言家。');
      await page
        .getByTestId('chat-send')
        .click()
        .catch(() => {});
    }
    continue;
  }
  if (await clickIfEnabled(page.getByRole('button', { name: /^弃票$/ }))) continue;
  if (await clickIfEnabled(page.getByRole('button', { name: /不使用药剂/ }))) continue;
  if (await clickIfEnabled(page.getByRole('button', { name: /撕警徽/ }))) continue;
  await page.waitForTimeout(250);
}

await page.waitForTimeout(1500);
if (await page.getByTestId('room-stage-result').count()) {
  await page
    .locator('.victory-emblem h1')
    .waitFor({ state: 'visible', timeout: 10_000 })
    .catch(() => {});
}
await shot('result');
const summary = await page.evaluate(() => ({
  judge: Array.from(document.querySelectorAll('.tt-judge-line > span')).map(
    (node) => node.textContent,
  ),
  timeline: Array.from(document.querySelectorAll('.timeline p')).map((node) => node.textContent),
  title: document.querySelector('.victory-emblem h1')?.textContent ?? '',
}));
console.log(JSON.stringify({ summary, logs: logs.slice(0, 30) }, null, 2));
await browser.close();
