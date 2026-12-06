import { expect, test, type Page } from '@playwright/test';

import { auditPage, expectAuditClean } from './support/page-audit';

test.describe('本地演示（桌面）', () => {
  test('首页一键进入演示会打开真实身份揭示并等待确认', async ({ page }) => {
    const audit = auditPage(page);
    await page.goto('/room/DEMO6?mode=demo&seed=11');
    await expect(page.getByRole('button', { name: /开始演示/ })).toBeVisible();
    await expect(page.getByTestId('room-connection-mode')).toContainText('本地演示');
    await page.getByRole('button', { name: /开始演示/ }).click();
    await expect(page.getByTestId('room-stage-role')).toBeVisible();
    await page.getByRole('button', { name: '翻开身份牌' }).click();
    await expect(page.locator('.role-card-front h2')).toHaveText(/狼人|村民|预言家|女巫/);
    await expect(page.getByTestId('chat-input')).toBeDisabled();
    await expect(page.getByTestId('room-connection-mode')).toContainText('本地演示');
    expectAuditClean(audit);
  });

  test('断网后明确进入演示仍能完成身份揭示', async ({ page, context }) => {
    await page.goto('/room/DEMO9?mode=demo&seed=12');
    await expect(page.getByRole('button', { name: /开始演示/ })).toBeVisible();
    // 进入演示房间后再断网：整局由浏览器内引擎驱动，不依赖任何网络请求
    await context.setOffline(true);
    await page.getByRole('button', { name: /开始演示/ }).click();
    await expect(page.getByTestId('room-stage-role')).toBeVisible();
    await page.getByRole('button', { name: '翻开身份牌' }).click();
    await expect(page.locator('.role-card-front h2')).toBeVisible();
    await expect(page.getByRole('button', { name: /提交确认/ })).toBeVisible();
    await page.getByRole('button', { name: /提交确认/ }).click();
    await expect(page.getByRole('button', { name: /提交确认|身份确认已提交/ })).toBeVisible();
  });

  test('演示跑完网易式完整一局：天黑→技能→上警→发言→投票→遗言→结算→再来一局', async ({ page }) => {
    test.setTimeout(360_000);
    const audit = auditPage(page);
    await page.goto('/room/DEMO6?mode=demo&speed=fast&seed=3');
    await expect(page.getByRole('button', { name: /开始演示/ })).toBeVisible();
    await page.getByRole('button', { name: /开始演示/ }).click();
    await expect(page.getByTestId('room-stage-role')).toBeVisible();
    await page.getByRole('button', { name: '翻开身份牌' }).click();
    await expect(page.locator('.role-card-front h2')).toHaveText(/狼人|村民|预言家|女巫/);
    await page.getByRole('button', { name: /提交确认/ }).click();

    const judgeTexts = new Set<string>();
    const details = new Set<string>();
    const clickIfEnabled = async (locator: ReturnType<Page['locator']>) => {
      if ((await locator.count()) === 0) return false;
      const target = locator.first();
      if (!(await target.isEnabled())) return false;
      await target.click({ timeout: 1500 }).catch(() => undefined);
      return true;
    };

    // 替真人座位做最简合法动作，直到对局结束（bot 座位由浏览器内引擎驱动）。
    const deadline = Date.now() + 300_000;
    while (Date.now() < deadline) {
      if (await page.getByTestId('room-stage-result').count()) break;
      const stage = page.getByTestId('table-stage');
      if (await stage.count()) {
        details.add((await stage.getAttribute('data-phase-detail')) ?? '');
        for (const text of await page.locator('.tt-judge-line > span').allInnerTexts())
          judgeTexts.add(text);
      }
      if (await clickIfEnabled(page.locator('.night-action-buttons .primary-button'))) {
        await page.waitForTimeout(150);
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
        await clickIfEnabled(
          page.getByRole('button', { name: /完成本轮发言|完成竞选发言|完成遗言/ }),
        )
      ) {
        continue;
      }
      if (await clickIfEnabled(page.getByRole('button', { name: /^弃票$/ }))) continue;
      if (await clickIfEnabled(page.getByRole('button', { name: /不使用药剂/ }))) continue;
      if (await clickIfEnabled(page.getByRole('button', { name: /撕警徽/ }))) continue;
      await page.waitForTimeout(200);
    }

    await expect(page.getByTestId('room-stage-result')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.victory-emblem h1')).toHaveText(/阵营/);
    // 网易式一局的关键节点都在法官播报里出现
    expect([...judgeTexts]).toContain('天黑请闭眼。');
    expect([...judgeTexts].some((text) => text.startsWith('天亮了'))).toBe(true);
    expect([...judgeTexts].some((text) => text.startsWith('请玩家依次发言'))).toBe(true);
    expect([...judgeTexts].some((text) => text.startsWith('放逐票型'))).toBe(true);
    expect(details.has('night-action')).toBe(true);
    expect(details.has('discussion')).toBe(true);
    expect(details.has('voting')).toBe(true);
    expectAuditClean(audit);

    // 再来一局：回到演示大厅
    await page.getByRole('button', { name: /再来一局/ }).click();
    await expect(page.getByRole('button', { name: /开始演示/ })).toBeVisible();
    await expect(page.getByTestId('room-stage-lobby')).toBeVisible();
  });
});
