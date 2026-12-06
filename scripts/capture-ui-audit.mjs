// 全界面截图审计：首页三模式、帮助/设置弹窗、DEMO9 全相位、席位详情、后台模型页。
// 用法：node scripts/capture-ui-audit.mjs <输出目录名>  （依赖本地 3000 服务）
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = `D:/20278/code/ai langren_kill/output/${process.argv[2] ?? 'ui-audit'}`;
mkdirSync(OUT, { recursive: true });
const WEB = 'http://localhost:3000';

const browser = await chromium.launch();
const width = Number(process.argv[3] ?? 1440);
const height = Number(process.argv[4] ?? 900);
const context = await browser.newContext({
  viewport: { width, height },
  locale: 'zh-CN',
  reducedMotion: 'no-preference',
});
const page = await context.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
const shot = async (name, opts = {}) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
};

// ---------- 首页 ----------
await page.goto(`${WEB}/`);
await page.waitForTimeout(1500);
await shot('01-home-create');
await page.getByRole('tab', { name: /加入房间/ }).click();
await shot('02-home-join');
await page.getByRole('tab', { name: /AI 观战局/ }).click();
await shot('03-home-observe');
await page.getByRole('button', { name: '游戏帮助' }).click();
await shot('04-help-dialog');
await page.keyboard.press('Escape');
await page.getByRole('button', { name: '界面设置' }).click();
await shot('05-settings-dialog');
await page.keyboard.press('Escape');

// ---------- 后台 ----------
await page.goto(`${WEB}/admin/models`);
await shot('06-admin-models');

// ---------- 演示局全相位 ----------
await page.goto(`${WEB}/room/DEMO9?mode=demo`);
await page.waitForTimeout(3500);
await shot('07-demo-lobby');
await page.getByRole('button', { name: '所有人已准备 · 开始演示' }).click();
await page.waitForTimeout(1500);
await shot('08-demo-deal');
await page.getByRole('button', { name: '翻开身份牌' }).click();
await shot('09-demo-role-revealed');
await page.getByRole('button', { name: '我已记住 · 提交确认' }).click();
await page.getByTestId('room-stage-day').waitFor({ state: 'visible', timeout: 20_000 });
await page.waitForTimeout(4500);
await shot('10-demo-day');
await page.locator('article.table-seat .seat-inspect-trigger').first().click();
await shot('11-demo-seat-inspect');
await page
  .getByRole('button', { name: '关闭' })
  .click()
  .catch(() => {});
await page.getByRole('button', { name: /预览夜间阶段/ }).click();
await page.waitForTimeout(3400); // 等待"天黑请闭眼"转场（2650ms）结束
await shot('12-demo-night');
await page.locator('.target-card').first().click();
await shot('13-demo-night-selected');
await page.getByRole('button', { name: /确认查验 \d+ 号/ }).click();
await page.waitForTimeout(2400); // 等待技能法阵与结算页身份牌翻牌动画结束
await page.evaluate(() => window.scrollTo(0, 0));
await shot('14-demo-result');

await browser.close();
console.log(JSON.stringify({ out: OUT }));
