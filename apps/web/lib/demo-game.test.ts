import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DemoDriver } from './demo-game';
import type { DemoSnapshot } from './demo-game';

/** 用假计时器把整局演示跑到底：真人座位不操作，靠超时兜底推进。 */
function playOut(preset: 6 | 9 | 12, seed: number, humanActs: boolean): DemoSnapshot {
  const driver = new DemoDriver({
    code: `DEMO${preset}`,
    preset,
    humanNickname: '我',
    seed,
    pacing: {
      botQuick: 50,
      botNight: 50,
      judge: 50,
      speechBase: 50,
      speechPerChar: 0,
      speechMax: 80,
    },
  });
  const snapshots: DemoSnapshot[] = [];
  driver.subscribe(() => snapshots.push(driver.snapshot()));
  driver.start();
  let steps = 0;
  while (driver.snapshot().status !== 'finished' && steps < 4000) {
    if (humanActs) {
      const state = driver.privateState();
      if ('playerId' in state && state.legalActions.length > 0) {
        // 真人按顺序做最简单的合法动作：发言完成、投票随机等价于超时兜底，这里直接交给推进。
        const first = state.legalActions[0];
        if (first === 'finish_speech' || first === 'acknowledge_role' || first === 'sheriff_run') {
          driver.submit({ type: first, run: true });
        } else if (first === 'sheriff_order') {
          driver.submit({ type: 'sheriff_order', direction: 'right' });
        } else if (first === 'sheriff_badge') {
          driver.submit({ type: 'sheriff_badge', targetId: null });
        } else if (first === 'sheriff_vote' || first === 'day_vote') {
          driver.submit({ type: first, targetId: null });
        } else if (
          first === 'werewolf_vote' ||
          first === 'guard' ||
          first === 'hunter_shot' ||
          first === 'seer_check'
        ) {
          const target = state.legalTargetIds[0] ?? '';
          // 按动作类型分别构造，保持判别联合类型正确
          if (first === 'seer_check') driver.submit({ type: 'seer_check', targetId: target });
          else if (first === 'guard') driver.submit({ type: 'guard', targetId: target });
          else if (first === 'hunter_shot')
            driver.submit({ type: 'hunter_shot', targetId: target });
          else driver.submit({ type: 'werewolf_vote', targetId: target });
        } else if (first === 'witch') {
          driver.submit({ type: 'witch', useHeal: false, poisonTargetId: null });
        }
      }
    }
    vi.advanceTimersByTime(400);
    steps += 1;
  }
  const final = driver.snapshot();
  driver.dispose();
  expect(final.status, `对局未在 ${steps} 步内结束`).toBe('finished');
  return final;
}

describe('DemoDriver 完整一局', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    [6, 1],
    [9, 2],
    [12, 3],
  ] as const)('%i 人局能从头跑到胜负并包含网易式流程事件', (preset, seed) => {
    const final = playOut(preset, seed, false);
    expect(final.game?.winner).toBeDefined();
    const kinds = final.publicLog.map((entry) => entry.kind);
    expect(kinds).toContain('game.ended');
    expect(kinds).toContain('dawn.revealed');
    // 首日：上警竞选（无人上警也会走完 sheriff.elected 流失）
    expect(kinds).toContain('sheriff.elected');
    const firstDawn = final.publicLog.findIndex((entry) => entry.kind === 'dawn.revealed');
    const elected = final.publicLog.findIndex((entry) => entry.kind === 'sheriff.elected');
    expect(elected).toBeGreaterThanOrEqual(0);
    // 网易顺序：先上警，后公布死讯
    expect(firstDawn).toBeGreaterThan(elected);
    // 公开聊天记录包含 bot 发言
    expect(final.chatHistory.some((message) => message.type === 'chat.message')).toBe(true);
  });

  it('真人座位按提示操作时也能完成一局', () => {
    const final = playOut(9, 7, true);
    expect(final.game?.winner).toBeDefined();
    expect(final.chatHistory.length).toBeGreaterThan(5);
  });

  it('暂停后不再推进，恢复后继续', () => {
    const driver = new DemoDriver({
      code: 'DEMO9',
      preset: 9,
      humanNickname: '我',
      seed: 11,
      pacing: {
        botQuick: 50,
        botNight: 50,
        judge: 50,
        speechBase: 50,
        speechPerChar: 0,
        speechMax: 80,
      },
    });
    driver.start();
    driver.pause();
    const before = driver.snapshot();
    vi.advanceTimersByTime(5000);
    expect(driver.snapshot().phase).toBe(before.phase);
    driver.resume();
    let steps = 0;
    while (driver.snapshot().status !== 'finished' && steps < 4000) {
      vi.advanceTimersByTime(400);
      steps += 1;
    }
    expect(driver.snapshot().status).toBe('finished');
    driver.dispose();
  });
});
