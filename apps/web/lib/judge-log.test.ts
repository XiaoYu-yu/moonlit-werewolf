import { describe, expect, it } from 'vitest';

import { describeTally, judgeLines, phasePrompt } from './judge-log';
import type { JudgeLogEntry } from './judge-log';

const seats = new Map([
  ['p1', 1],
  ['p2', 2],
  ['p3', 3],
  ['p4', 4],
]);
const seatOf = (id: string) => seats.get(id);

function entry(
  sequence: number,
  kind: JudgeLogEntry['kind'],
  payload: Record<string, unknown>,
  round = 1,
): JudgeLogEntry {
  return { sequence, kind, round, phase: 'discussion', payload };
}

describe('judgeLines', () => {
  it('每个回合只播报一次天黑请闭眼，并按网易流程输出竞选/死讯/票型', () => {
    const lines = judgeLines(
      [
        entry(1, 'phase.changed', { phase: 'night_guard' }),
        entry(2, 'phase.changed', { phase: 'night_werewolves' }),
        entry(3, 'phase.changed', { phase: 'night_witch' }),
        entry(4, 'phase.changed', { phase: 'dawn' }),
        entry(5, 'phase.changed', { phase: 'sheriff_signup' }),
        entry(6, 'phase.changed', { phase: 'sheriff_campaign' }),
        entry(7, 'sheriff.elected', { sheriffId: 'p3' }),
        entry(8, 'dawn.revealed', { deadPlayerIds: ['p4'] }),
        entry(9, 'phase.changed', { phase: 'last_words' }),
        entry(10, 'phase.changed', { phase: 'discussion' }),
        entry(11, 'vote.resolved', {
          votes: [
            { actorId: 'p1', targetId: 'p2' },
            { actorId: 'p2', targetId: null },
            { actorId: 'p3', targetId: 'p2' },
          ],
          tally: { p2: 2 },
          eliminatedId: 'p2',
          tiedIds: ['p2'],
        }),
        entry(12, 'player.died', { playerId: 'p2', cause: 'vote' }),
        entry(13, 'phase.changed', { phase: 'night_guard' }, 2),
        entry(14, 'game.ended', { winner: 'werewolves' }, 2),
      ],
      seatOf,
    );
    expect(lines.map((line) => line.text)).toEqual([
      '天黑请闭眼。',
      '想要竞选警长的玩家请上警。',
      '请警上玩家依次发言。',
      '3 号玩家当选警长，警长拥有 1.5 票归票权，并决定发言方向。',
      '天亮了，昨晚 4 号出局。',
      '请出局玩家发表遗言。',
      '请玩家依次发言。',
      '放逐票型：2 号 2 票，弃票 1 票。2 号被放逐出局。',
      '2 号被放逐出局。',
      '天黑请闭眼。',
      '游戏结束，狼人阵营胜利。',
    ]);
  });

  it('平安夜、警徽流失、撕警徽、自爆与猎人带走各有对应台词', () => {
    const lines = judgeLines(
      [
        entry(1, 'dawn.revealed', { deadPlayerIds: [] }),
        entry(2, 'sheriff.elected', { sheriffId: null }),
        entry(3, 'sheriff.badge', { fromId: 'p1', toId: null, torn: true }),
        entry(4, 'wolf.exploded', { playerId: 'p1', phase: 'discussion' }),
        entry(5, 'player.died', { playerId: 'p3', cause: 'hunter' }),
        entry(6, 'sheriff.order', { sheriffId: 'p2', direction: 'right' }),
        entry(7, 'sheriff.withdraw', { playerId: 'p2', candidateIds: ['p3'] }),
        entry(8, 'game.ended', { winner: 'good' }),
      ],
      seatOf,
    );
    expect(lines.map((line) => line.text)).toEqual([
      '天亮了，昨夜是平安夜。',
      '无人当选警长，警徽流失。',
      '警徽被撕毁。',
      '1 号玩家自爆，狼人身份公开，直接进入黑夜。',
      '3 号被猎人带走。',
      '警长选择警右发言。',
      '2 号玩家退水。',
      '游戏结束，好人阵营胜利。',
    ]);
  });

  it('放逐平票进入 PK，警长票单独标注', () => {
    const lines = judgeLines(
      [
        entry(1, 'vote.resolved', { votes: [], tally: { p1: 1, p2: 1 }, tiedIds: ['p1', 'p2'] }),
        entry(2, 'vote.resolved', {
          scope: 'sheriff',
          votes: [],
          tally: { p3: 2 },
          sheriffId: 'p3',
          tiedIds: ['p3'],
        }),
      ],
      seatOf,
    );
    expect(lines[0]?.text).toBe(
      '放逐票型：1 号 1 票，2 号 1 票。平票，平票玩家 PK 发言后再次投票。',
    );
    expect(lines[1]?.text).toBe('警长票型：3 号 2 票。3 号得票最多。');
  });

  it('只保留最近的台词，并按昼夜分组', () => {
    const lines = judgeLines(
      Array.from({ length: 10 }, (_, index) =>
        entry(index, 'sheriff.badge', { fromId: 'p1', toId: index % 2 ? 'p2' : 'p3' }),
      ),
      seatOf,
      { limit: 4 },
    );
    expect(lines).toHaveLength(4);
    expect(lines[0]?.sequence).toBe(6);
    const grouped = judgeLines(
      [
        entry(1, 'phase.changed', { phase: 'night_guard' }, 2),
        entry(2, 'dawn.revealed', { deadPlayerIds: [] }, 2),
      ],
      seatOf,
    );
    expect(grouped.map((line) => line.night)).toEqual([true, false]);
  });
});

describe('describeTally / phasePrompt', () => {
  it('票型按票数降序并统计弃票', () => {
    expect(
      describeTally(
        {
          tally: { p1: 1, p3: 3, p2: 2 },
          votes: [{ actorId: 'p4', targetId: null }],
        },
        seatOf,
      ),
    ).toBe('3 号 3 票，2 号 2 票，1 号 1 票，弃票 1 票');
  });

  it('阶段提示覆盖网易一局的关键节点', () => {
    expect(phasePrompt('night_werewolves', { round: 2 })).toBe('第 2 夜 · 天黑请闭眼');
    expect(phasePrompt('sheriff_order', { round: 1, speechDirection: 'left' })).toBe(
      '警长已选择警左发言',
    );
    expect(phasePrompt('discussion', { round: 1, voteRound: 2 })).toBe('放逐平票 · PK 发言');
    expect(phasePrompt('voting', { round: 3 })).toBe('放逐投票');
  });
});
