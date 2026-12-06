// 截取 Phase 14 新界面：开场动画、发牌动画、席位详情、警长竞选、狼队夜聊。
// 用法：node scripts/capture-phase14.mjs  （依赖本地 3000/3001 服务）
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = 'D:/20278/code/ai langren_kill/output/phase14-flow';
mkdirSync(OUT, { recursive: true });
const WEB = 'http://localhost:3000';

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  locale: 'zh-CN',
  reducedMotion: 'no-preference',
});
const page = await context.newPage();
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

// 1 开场动画（演示大厅挂载即播，自动消退进大厅）
await page.goto(`${WEB}/room/DEMO6?mode=demo`);
await page.waitForTimeout(1200);
await shot('01-intro');
await page.waitForTimeout(2200);

// 2 发牌动画
await page.getByRole('button', { name: '所有人已准备 · 开始演示' }).click();
await page.waitForTimeout(900);
await shot('02-deal');
await page.getByRole('button', { name: '翻开身份牌' }).click();
await page.getByRole('button', { name: '我已记住 · 提交确认' }).click();
await page.waitForTimeout(1200);

// 3 席位详情弹窗（点 AI 席位）
await page.locator('article.table-seat .seat-inspect-trigger').first().click();
await page.waitForTimeout(600);
await shot('03-seat-inspect');
await page
  .getByRole('button', { name: '关闭' })
  .click()
  .catch(() => {});

// 4/5 实时局：警长报名 + 狼队夜聊（人类抽到狼才可见）
let wolfShot = false;
let sheriffShot = false;
for (let attempt = 1; attempt <= 3 && (!wolfShot || !sheriffShot); attempt += 1) {
  await page.goto(`${WEB}/`);
  await page.getByLabel('你的称呼').fill('小雨');
  await page.getByLabel('建房邀请码').fill('MOONLIT-DEV');
  await page.getByRole('button', { name: '6 人局' }).click();
  await page.getByTestId('home-submit').click();
  await page.getByRole('button', { name: '补齐 AI 并开始实时对局' }).click();
  await page.getByRole('button', { name: '翻开身份牌' }).click();
  const role = (await page.locator('.role-card-front h2').innerText()).trim();
  await page.getByRole('button', { name: '我已记住 · 提交确认' }).click();

  if (role === '狼人' && !wolfShot) {
    const panel = page.getByTestId('wolf-chat');
    await panel.waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForTimeout(2500);
    await shot('04-wolf-chat');
    wolfShot = true;
  }
  // 完成本夜人类行动
  const target = page.locator('.target-card').first();
  if (await target.isVisible().catch(() => false)) {
    await target.click();
    await page.locator('.night-confirm .primary-button').click();
  } else {
    const skip = page.getByRole('button', { name: /跳过/ }).first();
    if (await skip.isVisible().catch(() => false)) await skip.click();
  }
  const signup = page.getByRole('button', { name: '不上警' });
  const lastWords = page.getByRole('button', { name: '完成遗言' });
  await Promise.race([
    signup.waitFor({ state: 'visible', timeout: 180_000 }),
    lastWords.waitFor({ state: 'visible', timeout: 180_000 }),
  ]);
  if (await lastWords.isVisible().catch(() => false)) {
    await lastWords.click();
    await signup.waitFor({ state: 'visible', timeout: 120_000 });
  }
  if (!sheriffShot) {
    await page.waitForTimeout(600);
    await shot('05-sheriff-signup');
    sheriffShot = true;
    await page.getByRole('button', { name: '上警竞选' }).click();
    await page.waitForTimeout(1500);
    await shot('06-sheriff-campaign');
  } else {
    await signup.click();
  }
}
await browser.close();
console.log(JSON.stringify({ wolfShot, sheriffShot }));
