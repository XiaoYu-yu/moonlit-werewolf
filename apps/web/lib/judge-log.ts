import type { GameEventKind } from '@werewolf/contracts';

/** 法官播报条目：对公开事件日志的网易式台词化。 */
export interface JudgeLogEntry {
  readonly sequence: number;
  readonly kind: GameEventKind;
  readonly round: number;
  readonly phase: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type JudgeTone = 'judge' | 'death' | 'sheriff' | 'vote' | 'wolf' | 'end';

export interface JudgeLine {
  readonly id: string;
  readonly sequence: number;
  readonly round: number;
  /** 该条发生在夜间（用于法官栏的“第 N 夜”分组标题）。 */
  readonly night?: boolean;
  readonly tone: JudgeTone;
  readonly text: string;
}

export type SeatLookup = (playerId: string) => number | undefined;

function ids(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function id(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function number_(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 把玩家 id 列表转成“3 号、5 号”这样的席位描述。 */
export function describeSeats(playerIds: readonly string[], seatOf: SeatLookup): string {
  const seats = playerIds
    .map((playerId) => seatOf(playerId))
    .filter((seat): seat is number => seat !== undefined)
    .sort((a, b) => a - b);
  if (seats.length === 0) return '';
  return `${seats.map((seat) => `${seat} 号`).join('、')}`;
}

/** 票型：“4 号 3 票、7 号 1 票、弃票 1 票”。 */
export function describeTally(
  payload: Readonly<Record<string, unknown>>,
  seatOf: SeatLookup,
): string {
  const tally = payload.tally;
  const parts: string[] = [];
  if (tally && typeof tally === 'object') {
    const entries = Object.entries(tally as Record<string, unknown>)
      .map(([targetId, count]) => ({ targetId, count: number_(count) ?? 0 }))
      .sort((a, b) => b.count - a.count || (seatOf(a.targetId) ?? 99) - (seatOf(b.targetId) ?? 99));
    for (const entry of entries) {
      const seat = seatOf(entry.targetId);
      if (seat !== undefined) parts.push(`${seat} 号 ${entry.count} 票`);
    }
  }
  const votes = Array.isArray(payload.votes) ? payload.votes : [];
  const abstains = votes.filter(
    (vote) =>
      vote && typeof vote === 'object' && (vote as { targetId?: unknown }).targetId === null,
  ).length;
  if (abstains > 0) parts.push(`弃票 ${abstains} 票`);
  return parts.length > 0 ? parts.join('，') : '无人投票';
}

const PHASE_LINES: Partial<Record<string, string>> = {
  sheriff_signup: '想要竞选警长的玩家请上警。',
  sheriff_campaign: '请警上玩家依次发言。',
  sheriff_vote: '请警下玩家投票选出警长。',
  sheriff_order: '请警长选择发言方向。',
  discussion: '请玩家依次发言。',
  voting: '请放逐投票。',
  last_words: '请出局玩家发表遗言。',
  hunter_shot: '猎人请选择是否开枪。',
};

/** 单条事件的法官台词；无台词返回 undefined。 */
export function judgeLineForEvent(
  entry: JudgeLogEntry,
  seatOf: SeatLookup,
  context?: { readonly firstNightPhaseOfRound?: boolean },
): Omit<JudgeLine, 'id'> | undefined {
  const { payload } = entry;
  switch (entry.kind) {
    case 'phase.changed': {
      const phase = id(payload.phase);
      if (phase === undefined) return undefined;
      if (phase.startsWith('night_')) {
        return context?.firstNightPhaseOfRound === false
          ? undefined
          : { sequence: entry.sequence, round: entry.round, tone: 'judge', text: '天黑请闭眼。' };
      }
      const line = PHASE_LINES[phase];
      if (line) return { sequence: entry.sequence, round: entry.round, tone: 'judge', text: line };
      return undefined;
    }
    case 'dawn.revealed': {
      const dead = ids(payload.deadPlayerIds);
      const described = describeSeats(dead, seatOf);
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'death',
        text: described ? `天亮了，昨晚 ${described}出局。` : '天亮了，昨夜是平安夜。',
      };
    }
    case 'player.died': {
      const seat = seatOf(id(payload.playerId) ?? '');
      const who = seat === undefined ? '玩家' : `${seat} 号`;
      const cause = id(payload.cause);
      const text =
        cause === 'vote'
          ? `${who}被放逐出局。`
          : cause === 'explode'
            ? `${who}自爆出局。`
            : cause === 'hunter'
              ? `${who}被猎人带走。`
              : `${who}出局。`;
      return { sequence: entry.sequence, round: entry.round, tone: 'death', text };
    }
    case 'sheriff.elected': {
      const sheriffId = id(payload.sheriffId);
      if (payload.swallowed === true) {
        return {
          sequence: entry.sequence,
          round: entry.round,
          tone: 'sheriff',
          text: '警徽被吞，本局没有警长。',
        };
      }
      if (!sheriffId) {
        return {
          sequence: entry.sequence,
          round: entry.round,
          tone: 'sheriff',
          text: '无人当选警长，警徽流失。',
        };
      }
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'sheriff',
        text: `${seatOf(sheriffId) ?? '?'} 号玩家当选警长，警长拥有 1.5 票归票权，并决定发言方向。`,
      };
    }
    case 'sheriff.badge': {
      const toId = id(payload.toId);
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'sheriff',
        text: toId ? `警徽移交给 ${seatOf(toId) ?? '?'} 号玩家。` : '警徽被撕毁。',
      };
    }
    case 'sheriff.withdraw': {
      const seat = seatOf(id(payload.playerId) ?? '');
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'sheriff',
        text: `${seat ?? '?'} 号玩家退水。`,
      };
    }
    case 'sheriff.order': {
      const direction = id(payload.direction);
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'sheriff',
        text: direction === 'right' ? '警长选择警右发言。' : '警长选择警左发言。',
      };
    }
    case 'wolf.exploded': {
      const seat = seatOf(id(payload.playerId) ?? '');
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'wolf',
        text: `${seat ?? '?'} 号玩家自爆，狼人身份公开，直接进入黑夜。`,
      };
    }
    case 'vote.resolved': {
      const tally = describeTally(payload, seatOf);
      if (payload.scope === 'sheriff') {
        const sheriffId = id(payload.sheriffId);
        const head = `警长票型：${tally}。`;
        if (sheriffId) {
          return {
            sequence: entry.sequence,
            round: entry.round,
            tone: 'vote',
            text: `${head}${seatOf(sheriffId) ?? '?'} 号得票最多。`,
          };
        }
        if (ids(payload.tiedIds).length > 1) {
          return {
            sequence: entry.sequence,
            round: entry.round,
            tone: 'vote',
            text: `${head}平票，平票玩家再次发言后重新投票。`,
          };
        }
        return { sequence: entry.sequence, round: entry.round, tone: 'vote', text: head };
      }
      const head = `放逐票型：${tally}。`;
      const eliminated = id(payload.eliminatedId);
      if (eliminated) {
        return {
          sequence: entry.sequence,
          round: entry.round,
          tone: 'vote',
          text: `${head}${seatOf(eliminated) ?? '?'} 号被放逐出局。`,
        };
      }
      if (ids(payload.tiedIds).length > 1) {
        return {
          sequence: entry.sequence,
          round: entry.round,
          tone: 'vote',
          text: `${head}平票，平票玩家 PK 发言后再次投票。`,
        };
      }
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'vote',
        text: `${head}本轮无人出局。`,
      };
    }
    case 'game.ended': {
      const winner = id(payload.winner);
      return {
        sequence: entry.sequence,
        round: entry.round,
        tone: 'end',
        text: winner === 'werewolves' ? '游戏结束，狼人阵营胜利。' : '游戏结束，好人阵营胜利。',
      };
    }
    default:
      return undefined;
  }
}

/**
 * 把公开事件日志转成法官台词。phase.changed 只保留每个回合的第一条“天黑请闭眼”，
 * 避免夜间四个子阶段重复播报。
 */
export function judgeLines(
  log: readonly JudgeLogEntry[],
  seatOf: SeatLookup,
  options: { readonly limit?: number } = {},
): JudgeLine[] {
  const seenNight = new Set<number>();
  const lines: JudgeLine[] = [];
  for (const entry of log) {
    if (entry.kind === 'phase.changed' && id(entry.payload.phase)?.startsWith('night_')) {
      if (seenNight.has(entry.round)) continue;
      seenNight.add(entry.round);
    }
    const line = judgeLineForEvent(entry, seatOf);
    if (!line) continue;
    // 同一阶段下每位玩家发言都会触发一次 phase.changed，相同台词只保留第一条
    const previous = lines.at(-1);
    if (previous && previous.text === line.text) continue;
    const night = (
      entry.kind === 'phase.changed' ? (id(entry.payload.phase) ?? entry.phase) : entry.phase
    ).startsWith('night');
    lines.push({ id: `judge-${entry.sequence}`, night, ...line });
  }
  const limit = options.limit ?? 60;
  return lines.length > limit ? lines.slice(-limit) : lines;
}

/** 线上房间旧版快照没有 publicLog 时，用扁平化的 game.event 事件流兜底生成法官台词。 */
export function judgeLinesFromEvents(
  events: ReadonlyArray<{ readonly type?: string; readonly [key: string]: unknown }>,
  seatOf: SeatLookup,
): JudgeLine[] {
  const seen = new Set<string>();
  const lines: JudgeLine[] = [];
  events.forEach((event, index) => {
    const kind = event.type;
    if (typeof kind !== 'string' || !LIVE_JUDGE_KINDS.has(kind as GameEventKind)) return;
    const payload = { ...event } as Readonly<Record<string, unknown>>;
    const sequence = typeof event.sequence === 'number' ? event.sequence : index;
    const round = typeof event.round === 'number' ? event.round : 0;
    const key = `${kind}-${sequence}-${JSON.stringify(payload)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const line = judgeLineForEvent(
      { sequence, kind: kind as GameEventKind, round, phase: 'discussion', payload },
      seatOf,
    );
    if (!line) return;
    const previous = lines.at(-1);
    const night = String(payload.phase ?? '').startsWith('night');
    if (!previous || previous.text !== line.text)
      lines.push({ id: `judge-live-${index}-${sequence}`, night, ...line });
  });
  return lines;
}

const LIVE_JUDGE_KINDS: ReadonlySet<GameEventKind> = new Set([
  'dawn.revealed',
  'player.died',
  'vote.resolved',
  'sheriff.elected',
  'sheriff.badge',
  'sheriff.withdraw',
  'sheriff.order',
  'wolf.exploded',
  'game.ended',
]);

/** 根据当前公开阶段生成“正在发生”的法官提示（用于表格中央与法官栏顶部）。 */
export function phasePrompt(
  phase: string,
  context: {
    readonly round: number;
    readonly speechDirection?: 'left' | 'right' | undefined;
    readonly voteRound?: number | undefined;
  },
): string {
  const round = context.round;
  switch (phase) {
    case 'night':
    case 'night_guard':
    case 'night_werewolves':
    case 'night_seer':
    case 'night_witch':
      return `第 ${round} 夜 · 天黑请闭眼`;
    case 'dawn':
      return `第 ${round} 天 · 天亮了`;
    case 'sheriff_signup':
      return '第 1 天 · 请选择是否上警竞选警长';
    case 'sheriff_campaign':
      return context.voteRound === 2 ? '警上平票 · 请再次发言' : '警上发言';
    case 'sheriff_vote':
      return '警下投票 · 选出警长';
    case 'sheriff_order':
      return context.speechDirection === 'left' ? '警长已选择警左发言' : '警长已选择警右发言';
    case 'discussion':
      return context.voteRound === 2 ? '放逐平票 · PK 发言' : `第 ${round} 天 · 发言`;
    case 'voting':
      return context.voteRound === 2 ? '放逐平票 · 再次投票' : '放逐投票';
    case 'last_words':
      return '遗言';
    case 'hunter_shot':
      return '猎人 · 请选择是否开枪';
    case 'resolution':
      return `第 ${round} 天 · 结算`;
    case 'role_reveal':
      return '身份牌分发';
    case 'ended':
      return '对局结束';
    default:
      return '等待开始';
  }
}
