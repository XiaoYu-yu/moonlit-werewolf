/**
 * 本地演示：在浏览器里跑真实的 @werewolf/game-core 引擎，一局完整对局（天黑 → 夜间技能 →
 * 上警竞选 → 死讯/遗言 → 警长定顺序 → 发言 → 投票 → 放逐/开枪 → 天黑循环 → 胜负）。
 * 其余座位由启发式 bot 扮演，输出和线上房间同形的 LiveRoomState / PrivatePlayerState。
 */
import {
  advancePhase,
  createGame,
  getPrivateView,
  getPublicView,
  startGame,
  submitAction,
} from '@werewolf/game-core';
import type {
  Alignment,
  GameAction,
  GameEvent,
  GamePreset,
  GameState,
  PrivatePlayerState,
  PublicChatMessage,
  PublicGamePhase,
  PublicRoomState,
  Role,
} from '@werewolf/contracts';

import type { LiveGameEvent, LiveRoomState, LiveSeatState, SubmitGameAction } from './live-api';

const DEMO_NICKNAMES = [
  '山岚',
  '临川',
  '晚照',
  '青崖',
  '照夜',
  '松风',
  '白露',
  '星野',
  '寒江',
  '漱玉',
  '远岫',
  '归鸿',
] as const;

/** 演示节奏（毫秒）：bot 行动间隔、法官播报停留时间、发言阅读时间。 */
export interface DemoPacing {
  botQuick: number;
  botNight: number;
  judge: number;
  speechBase: number;
  speechPerChar: number;
  speechMax: number;
}

const DEFAULT_PACING: DemoPacing = {
  botQuick: 900,
  botNight: 1100,
  judge: 3200,
  speechBase: 2200,
  speechPerChar: 32,
  speechMax: 9000,
};

export interface DemoPublicLogEntry {
  readonly sequence: number;
  readonly kind: GameEvent['kind'];
  readonly round: number;
  readonly phase: PublicGamePhase;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface DemoSnapshot extends LiveRoomState {
  readonly publicLog: readonly DemoPublicLogEntry[];
}

export interface DemoDriverOptions {
  readonly code: string;
  readonly preset: GamePreset;
  readonly humanNickname: string;
  readonly seed: number;
  readonly pacing?: Partial<DemoPacing>;
}

interface BotClaim {
  readonly actorId: string;
  readonly checks: { targetId: string; alignment: Alignment; round: number }[];
}

interface BotMemory {
  readonly seerClaims: BotClaim[];
  readonly votes: Record<number, Record<string, string | null>>;
  readonly sheriffTickets: Record<number, string | undefined>;
  readonly speeches: Map<string, string[]>;
}

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROLE_LABEL: Record<Role, string> = {
  werewolf: '狼人',
  villager: '平民',
  seer: '预言家',
  witch: '女巫',
  hunter: '猎人',
  guard: '守卫',
};

export class DemoDriver {
  readonly code: string;
  readonly preset: GamePreset;
  readonly humanId: string;
  private readonly pacing: DemoPacing;
  private readonly random: () => number;
  private readonly listeners = new Set<() => void>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly seats: LiveSeatState[];
  private game: GameState | undefined;
  private chatHistory: PublicChatMessage[] = [];
  private publicLog: DemoPublicLogEntry[] = [];
  private version = 1;
  private phaseEndsAt: number | undefined;
  /** 内部阶段截止时间（夜间也计时，但不对界面公开）。 */
  private deadline: number | undefined;
  private paused = false;
  private disposed = false;
  private memory: BotMemory = {
    seerClaims: [],
    votes: {},
    sheriffTickets: {},
    speeches: new Map(),
  };
  private scheduledFor: string | undefined;

  constructor(options: DemoDriverOptions) {
    this.code = options.code.toUpperCase();
    this.preset = options.preset;
    this.pacing = { ...DEFAULT_PACING, ...options.pacing };
    this.random = mulberry32(options.seed);
    this.humanId = `demo-p${options.preset}-s1`;
    this.seats = Array.from({ length: options.preset }, (_, index): LiveSeatState => {
      const number = index + 1;
      const isHuman = number === 1;
      const base: LiveSeatState = {
        id: `demo-p${options.preset}-s${number}`,
        number,
        kind: isHuman ? 'human' : 'ai',
        nickname: isHuman ? options.humanNickname : (DEMO_NICKNAMES[index] ?? `玩家 ${number}`),
        ready: true,
        connected: true,
      };
      return isHuman
        ? base
        : { ...base, ai: { providerId: 'demo', modelId: 'demo-bot', personality: 'logical' } };
    });
  }

  // ---------- 订阅与快照 ----------

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  snapshot(): DemoSnapshot {
    const game = this.game;
    const publicView: PublicRoomState | undefined = game ? getPublicView(game) : undefined;
    const ended = game?.phase.phase === 'ended';
    return {
      id: this.code.toLowerCase(),
      code: this.code,
      preset: this.preset,
      mode: 'standard',
      status: !game ? 'lobby' : ended ? 'finished' : 'playing',
      phase: !game ? 'lobby' : (publicView?.phase ?? 'lobby'),
      seats: this.seats,
      version: this.version,
      ...(this.phaseEndsAt !== undefined && !this.isNight()
        ? { phaseEndsAt: this.phaseEndsAt }
        : {}),
      isPaused: this.paused,
      ...(publicView ? { game: publicView } : {}),
      chatHistory: this.chatHistory,
      publicLog: this.publicLog,
    };
  }

  privateState(): PrivatePlayerState | { connected: true } {
    if (!this.game) return { connected: true };
    return getPrivateView(this.game, this.humanId) ?? { connected: true };
  }

  isNight(): boolean {
    return this.game?.phase.phase.startsWith('night_') ?? false;
  }

  // ---------- 生命周期 ----------

  start(): void {
    if (this.game) return;
    const created = createGame({
      gameId: `demo-${this.code.toLowerCase()}`,
      preset: this.preset,
      seed: Math.floor(this.random() * 2 ** 31),
      players: this.seats.map((seat) => ({
        id: seat.id,
        seat: seat.number,
        name: seat.nickname,
        kind: seat.kind === 'human' ? 'human' : 'ai',
        ...(seat.ai && seat.kind !== 'human'
          ? {
              ai: {
                providerId: 'deepseek' as const,
                modelId: 'demo-bot',
                personality: 'logical' as const,
              },
            }
          : {}),
      })),
    });
    if (!created.ok) throw new Error(created.error.message);
    const started = startGame(created.state);
    if (!started.ok) throw new Error(started.error.message);
    this.game = started.state;
    this.recordEvents(started.state);
    this.refreshTimer(true);
    this.emit();
    this.schedule();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.listeners.clear();
  }

  // ---------- 玩家操作 ----------

  submit(action: SubmitGameAction & { idempotencyKey?: string }): { ok: boolean; error?: string } {
    if (!this.game) return { ok: false, error: '对局尚未开始' };
    if (this.paused) return { ok: false, error: '对局已暂停' };
    const actorId = this.humanId;
    let gameAction: GameAction;
    switch (action.type) {
      case 'acknowledge_role':
      case 'finish_speech':
      case 'wolf_explode':
        gameAction = { type: action.type, actorId };
        break;
      case 'sheriff_order':
        gameAction = {
          type: 'sheriff_order',
          actorId,
          direction: action.direction === 'right' ? 'right' : 'left',
        };
        break;
      case 'sheriff_run':
        gameAction = { type: 'sheriff_run', actorId, run: action.run !== false };
        break;
      case 'sheriff_badge':
        gameAction = { type: 'sheriff_badge', actorId, targetId: action.targetId ?? null };
        break;
      case 'sheriff_vote':
      case 'day_vote':
      case 'seer_check':
      case 'hunter_shot':
      case 'guard':
      case 'werewolf_vote':
        gameAction = {
          type: action.type,
          actorId,
          targetId: action.targetId ?? null,
        } as GameAction;
        break;
      case 'witch':
        gameAction = {
          type: 'witch',
          actorId,
          useHeal: action.useHeal === true,
          poisonTargetId: action.poisonTargetId ?? null,
        };
        break;
      case 'wolf_chat':
        gameAction = { type: 'wolf_chat', actorId, message: action.message ?? '' };
        break;
      default:
        return { ok: false, error: '演示模式不支持该操作' };
    }
    const result = submitAction(this.game, gameAction);
    if (!result.ok) return { ok: false, error: result.error.message };
    this.applyResult(result.state);
    return { ok: true };
  }

  /** 公开发言（聊天）。真人发言进入公开记录，随后用 finish_speech 结束发言。 */
  chat(message: string): boolean {
    const text = message.trim();
    if (!text || !this.game || this.paused) return false;
    const human = this.seatOf(this.humanId);
    if (!human || this.game.players.find((player) => player.id === this.humanId)?.alive === false)
      return false;
    this.chatHistory = [
      ...this.chatHistory.slice(-199),
      {
        id: `demo-chat-${this.version}-${Date.now()}`,
        type: 'chat.message',
        actorId: this.humanId,
        seatNumber: human.number,
        nickname: human.nickname,
        message: text.slice(0, 240),
        at: Date.now(),
        round: this.game.round,
        phase: getPublicView(this.game).phase,
      },
    ];
    this.emit();
    return true;
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.clearTimers();
    this.emit();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.refreshTimer(true);
    this.emit();
    this.schedule();
  }

  /** 房主推进：强制结束当前阶段（超时兜底）。 */
  advance(): void {
    if (!this.game || this.paused) return;
    const result = advancePhase(this.game, 'host');
    if (!result.ok) return;
    this.applyResult(result.state);
  }

  // ---------- 内部调度 ----------

  private clearTimers(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.scheduledFor = undefined;
  }

  private later(delay: number, task: () => void): void {
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        if (this.disposed || this.paused) return;
        task();
      },
      delay + Math.floor(this.random() * 350),
    );
    this.timers.add(timer);
  }

  private seatOf(playerId: string): LiveSeatState | undefined {
    return this.seats.find((seat) => seat.id === playerId);
  }

  private refreshTimer(reset: boolean): void {
    const game = this.game;
    if (!game || game.phase.phase === 'ended' || game.phase.phase === 'lobby') {
      this.deadline = undefined;
      this.phaseEndsAt = undefined;
      return;
    }
    if (reset || this.deadline === undefined) {
      this.deadline = Date.now() + phaseDurationMs(game.phase.phase);
    }
    this.phaseEndsAt = this.isNight() ? undefined : this.deadline;
  }

  private applyResult(state: GameState): void {
    const previousPhaseId = this.game?.phase.id;
    const phaseChanged = state.phase.id !== previousPhaseId;
    this.game = state;
    this.recordEvents(state);
    // 每次状态变化后，旧的 bot 定时器与倒计时全部作废，按当前阶段重新排程。
    this.clearTimers();
    this.refreshTimer(phaseChanged);
    this.emit();
    this.schedule();
  }

  private recordEvents(state: GameState): void {
    const fresh = state.eventLog.filter(
      (event) => event.sequence > (this.publicLog.at(-1)?.sequence ?? 0),
    );
    for (const event of fresh) {
      if (event.visibility.kind !== 'public') continue;
      const publicPhase = event.phase.startsWith('night_')
        ? 'night'
        : (event.phase as PublicGamePhase);
      this.publicLog = [
        ...this.publicLog.slice(-119),
        {
          sequence: event.sequence,
          kind: event.kind,
          round: event.round,
          phase: publicPhase,
          payload: event.payload as Readonly<Record<string, unknown>>,
        },
      ];
      if (event.kind === 'vote.resolved' && event.payload.scope !== 'sheriff' && event.round > 0) {
        const votes = event.payload.votes as
          { actorId: string; targetId: string | null }[] | undefined;
        if (votes) {
          this.memory.votes[event.round] = Object.fromEntries(
            votes.map((vote) => [vote.actorId, vote.targetId]),
          );
        }
      }
    }
  }

  private schedule(): void {
    if (this.disposed || this.paused || !this.game) return;
    const game = this.game;
    const phase = game.phase.phase;
    const key = `${game.phase.id}|${Object.keys(game.phase.submissions).length}`;
    if (this.scheduledFor === key) return;
    this.scheduledFor = key;

    if (phase === 'lobby' || phase === 'ended') return;

    // 被动阶段：法官播报停留后推进。
    if (phase === 'dawn' || phase === 'resolution') {
      this.later(this.pacing.judge, () => {
        const result = advancePhase(this.game as GameState, 'timeout');
        if (result.ok) this.applyResult(result.state);
      });
      return;
    }

    // 阶段计时器到点后自动兜底推进（真人未操作也能继续）。
    if (this.deadline !== undefined) {
      const wait = Math.max(0, this.deadline - Date.now());
      this.later(wait, () => {
        const current = this.game as GameState;
        const result = advancePhase(current, 'timeout');
        if (result.ok) this.applyResult(result.state);
      });
    }

    const eligible = game.phase.eligibleActorIds.filter(
      (id) => game.phase.submissions[id] === undefined && id !== this.humanId,
    );
    for (const actorId of eligible) {
      const player = game.players.find((candidate) => candidate.id === actorId);
      if (!player || player.kind === 'human') continue;
      this.later(this.startDelayFor(phase), () => this.actAs(actorId));
    }
  }

  /** bot 开始行动前的“思考”延迟。 */
  private startDelayFor(phase: GameState['phase']['phase']): number {
    switch (phase) {
      case 'role_reveal':
        return 600;
      case 'sheriff_campaign':
      case 'discussion':
      case 'last_words':
        return 700;
      case 'night_guard':
      case 'night_werewolves':
      case 'night_seer':
      case 'night_witch':
      case 'hunter_shot':
        return this.pacing.botNight;
      default:
        return this.pacing.botQuick;
    }
  }

  /** 发言阅读时间：按字数给玩家留出阅读时间。 */
  private readingDelayFor(text: string): number {
    const base = this.pacing;
    return Math.min(base.speechMax, base.speechBase + text.length * base.speechPerChar);
  }

  private actAs(actorId: string): void {
    const game = this.game;
    if (!game) return;
    if (
      !game.phase.eligibleActorIds.includes(actorId) ||
      game.phase.submissions[actorId] !== undefined
    ) {
      return;
    }
    const phase = game.phase.phase;
    const player = game.players.find((candidate) => candidate.id === actorId);
    if (!player) return;
    // 遗言、警徽处置、猎人开枪都发生在出局之后，出局玩家仍需行动
    if (
      !player.alive &&
      phase !== 'last_words' &&
      phase !== 'sheriff_badge' &&
      phase !== 'hunter_shot'
    )
      return;
    const privateView = getPrivateView(game, actorId);
    if (!privateView) return;
    const knowledge: Knowledge = {
      game,
      publicView: getPublicView(game),
      privateView,
      memory: this.memory,
      random: this.random,
    };

    if (phase === 'sheriff_campaign' || phase === 'discussion' || phase === 'last_words') {
      const speech = this.speechFor(actorId, phase);
      const speechKind =
        phase === 'last_words'
          ? 'last-words'
          : phase === 'sheriff_campaign'
            ? 'campaign'
            : 'speech';
      const withdraw =
        phase === 'sheriff_campaign' &&
        game.phase.voteRound !== 2 &&
        player.role !== 'seer' &&
        this.random() < 0.08;
      // 先把发言推到公开频道（配合席位发言气泡），留出阅读时间后再结束发言。
      this.pushChat(actorId, speech, speechKind);
      this.later(this.readingDelayFor(speech), () => {
        const current = this.game;
        if (!current || !current.phase.eligibleActorIds.includes(actorId)) return;
        const action: GameAction = withdraw
          ? { type: 'sheriff_run', actorId, run: false }
          : { type: 'finish_speech', actorId };
        const result = submitAction(current, action);
        if (result.ok) this.applyResult(result.state);
      });
      return;
    }

    const action = decideAction(knowledge, actorId);
    if (!action) return;
    const result = submitAction(game, action);
    if (result.ok) this.applyResult(result.state);
  }

  private speechFor(
    actorId: string,
    phase: 'sheriff_campaign' | 'discussion' | 'last_words',
  ): string {
    const game = this.game;
    if (!game) return '';
    const key = `${game.round}:${game.phase.id}:${actorId}:${phase}`;
    const existing = this.memory.speeches.get(key);
    if (existing && existing.length > 0) return existing[0] as string;
    const privateView = getPrivateView(game, actorId);
    if (!privateView) return '我先听听大家的发言。';
    const speech = composeSpeech(
      {
        game,
        publicView: getPublicView(game),
        privateView,
        memory: this.memory,
        random: this.random,
      },
      actorId,
      phase,
    );
    this.memory.speeches.set(key, [speech]);
    return speech;
  }

  private pushChat(
    actorId: string,
    text: string,
    kind: 'speech' | 'campaign' | 'last-words',
  ): void {
    const game = this.game;
    const seat = this.seatOf(actorId);
    if (!game || !seat) return;
    if (kind === 'speech') {
      const sheriffId = game.sheriffId;
      const ticket = /归票\s*(\d+)\s*号/.exec(text)?.[1];
      if (actorId === sheriffId && ticket) {
        const target = this.seats.find((candidate) => candidate.number === Number(ticket));
        if (target) this.memory.sheriffTickets[game.round] = target.id;
      }
      const claim = /我是预言家[^。]*?(\d+)\s*号[^。]*?(金水|查杀)/.exec(text);
      if (claim) {
        const target = this.seats.find((candidate) => candidate.number === Number(claim[1]));
        if (target) {
          this.memory.seerClaims.push({
            actorId,
            checks: [
              {
                targetId: target.id,
                alignment: claim[2] === '查杀' ? 'werewolves' : 'good',
                round: Math.max(1, game.round - 1),
              },
            ],
          });
        }
      }
    }
    const round = game.round;
    const publicView = getPublicView(game);
    this.chatHistory = [
      ...this.chatHistory.slice(-199),
      {
        id: `demo-bot-${round}-${this.chatHistory.length}-${actorId}`,
        type: 'chat.message',
        actorId,
        seatNumber: seat.number,
        nickname: seat.nickname,
        message: text,
        at: Date.now(),
        round,
        phase: publicView.phase,
      },
    ];
    this.emit();
  }
}

// ---------- 阶段时长（官方时间设定） ----------

function phaseDurationMs(phase: GameState['phase']['phase']): number {
  switch (phase) {
    case 'role_reveal':
      return 8_000;
    case 'dawn':
    case 'resolution':
      return 5_000;
    case 'sheriff_signup':
    case 'sheriff_order':
      return 15_000;
    case 'voting':
    case 'sheriff_vote':
      return 15_000;
    case 'sheriff_badge':
      return 30_000;
    case 'discussion':
    case 'last_words':
    case 'sheriff_campaign':
      return 120_000;
    case 'hunter_shot':
      return 30_000;
    default:
      return 60_000;
  }
}

// ---------- Bot 决策 ----------

interface Knowledge {
  readonly game: GameState;
  readonly publicView: PublicRoomState;
  readonly privateView: PrivatePlayerState;
  readonly memory: BotMemory;
  readonly random: () => number;
}

function seatNumberOf(game: GameState, playerId: string): number {
  return game.players.find((player) => player.id === playerId)?.seat ?? 0;
}

function livingPlayers(game: GameState): GameState['players'] {
  return game.players.filter((player) => player.alive);
}

function wolvesOf(game: GameState): string[] {
  return game.players.filter((player) => player.role === 'werewolf').map((player) => player.id);
}

/** 基于 bot 已知信息（公开视图 + 私有视角 + 记忆）估算嫌疑。 */
function suspicionFor(knowledge: Knowledge, actorId: string): Map<string, number> {
  const { game, privateView, memory } = knowledge;
  const scores = new Map<string, number>();
  const isWolf = privateView.alignment === 'werewolves';
  const living = livingPlayers(game).filter((player) => player.id !== actorId);
  for (const player of living) scores.set(player.id, 0);
  if (isWolf) {
    const wolves = new Set(wolvesOf(game));
    for (const id of scores.keys()) if (wolves.has(id)) scores.set(id, -100);
  }
  // 预言家跳身份：第一个跳的更可信；对跳则互为假。
  const claims = memory.seerClaims.filter(
    (claim) => game.players.find((player) => player.id === claim.actorId)?.alive,
  );
  claims.forEach((claim, index) => {
    if (claim.actorId === actorId) {
      for (const check of claim.checks) {
        if (check.alignment === 'werewolves')
          scores.set(check.targetId, (scores.get(check.targetId) ?? 0) + 8);
        else scores.set(check.targetId, (scores.get(check.targetId) ?? 0) - 6);
      }
      return;
    }
    if (privateView.role === 'seer') {
      scores.set(claim.actorId, (scores.get(claim.actorId) ?? 0) + 9);
      return;
    }
    const weight = index === 0 ? 0.7 : 0.35;
    for (const check of claim.checks) {
      if (check.alignment === 'werewolves') {
        scores.set(check.targetId, (scores.get(check.targetId) ?? 0) + (isWolf ? -2 : 6 * weight));
      } else {
        scores.set(check.targetId, (scores.get(check.targetId) ?? 0) - 4 * weight);
      }
    }
  });
  // 真预言家的查验结果必然可信。
  for (const check of privateView.seerChecks ?? []) {
    scores.set(
      check.targetId,
      (scores.get(check.targetId) ?? 0) + (check.alignment === 'werewolves' ? 10 : -8),
    );
  }
  // 投票行为：投过我的人 +2。
  const votes = memory.votes[game.round] ?? {};
  for (const [voter, target] of Object.entries(votes)) {
    if (target === actorId) scores.set(voter, (scores.get(voter) ?? 0) + 2);
  }
  return scores;
}

function topSuspect(knowledge: Knowledge, actorId: string, exclude?: string[]): string | undefined {
  const scores = suspicionFor(knowledge, actorId);
  const candidates = [...scores.entries()]
    .filter(([id]) => !exclude?.includes(id))
    .sort((left, right) => right[1] - left[1]);
  return candidates[0]?.[0];
}

function pick<T>(items: readonly T[], random: () => number): T | undefined {
  return items.length === 0 ? undefined : items[Math.floor(random() * items.length)];
}

function decideAction(knowledge: Knowledge, actorId: string): GameAction | undefined {
  const { game, privateView, memory, random } = knowledge;
  const phase = game.phase.phase;
  const role = privateView.role;
  const living = livingPlayers(game).filter((player) => player.id !== actorId);
  const legalTargets = privateView.legalTargetIds.filter((id) => id !== actorId);
  const wolves = new Set(wolvesOf(game));
  const isWolf = privateView.alignment === 'werewolves';
  const nonWolves = living.filter((player) => !wolves.has(player.id));
  const claimants = memory.seerClaims
    .map((claim) => claim.actorId)
    .filter((id) => id !== actorId && game.players.find((player) => player.id === id)?.alive);
  const sheriffId = game.sheriffId;
  const suspicious = topSuspect(knowledge, actorId);

  switch (phase) {
    case 'role_reveal':
      return { type: 'acknowledge_role', actorId };
    case 'sheriff_signup': {
      const chance =
        role === 'seer' ? 0.9 : isWolf ? 0.55 : role === 'witch' || role === 'hunter' ? 0.35 : 0.4;
      return { type: 'sheriff_run', actorId, run: random() < chance };
    }
    case 'sheriff_vote': {
      const candidates = game.phase.candidates ?? [];
      if (candidates.length === 0) return { type: 'sheriff_vote', actorId, targetId: null };
      const wolfCandidate = candidates.find((id) => wolves.has(id));
      const trusted = candidates.find(
        (id) =>
          !wolves.has(id) &&
          (privateView.seerChecks ?? []).every((c) => c.targetId !== id || c.alignment === 'good'),
      );
      const target = isWolf
        ? (wolfCandidate ?? pick(candidates, random))
        : role === 'seer'
          ? (trusted ?? candidates[0])
          : (candidates.find((id) => claimants.includes(id) && !isClaimedByFake(memory, id)) ??
            candidates[0]);
      return { type: 'sheriff_vote', actorId, targetId: target ?? null };
    }
    case 'sheriff_badge': {
      const heirs = legalTargets.length > 0 ? legalTargets : living.map((player) => player.id);
      const heir =
        claimants.find((id) => heirs.includes(id) && privateView.role === 'seer') ??
        (isWolf ? heirs.find((id) => wolves.has(id)) : pick(heirs, random));
      return { type: 'sheriff_badge', actorId, targetId: heir ?? null };
    }
    case 'sheriff_order':
      return { type: 'sheriff_order', actorId, direction: random() < 0.5 ? 'left' : 'right' };
    case 'voting': {
      const candidates = game.phase.candidates?.length ? game.phase.candidates : legalTargets;
      const ticket = memory.sheriffTickets[game.round];
      const pool = candidates.filter((id) => id !== actorId && legalTargets.includes(id));
      if (pool.length === 0) return { type: 'day_vote', actorId, targetId: null };
      let target: string | undefined;
      if (isWolf) {
        target =
          pool.find((id) => claimants.includes(id)) ??
          (sheriffId !== actorId && pool.includes(sheriffId ?? '') ? sheriffId : undefined) ??
          pick(
            pool.filter((id) => !wolves.has(id)),
            random,
          );
      } else {
        const confirmed = (privateView.seerChecks ?? []).find(
          (check) => check.alignment === 'werewolves' && pool.includes(check.targetId),
        );
        const followTicket =
          ticket !== undefined &&
          pool.includes(ticket) &&
          random() < 0.5 &&
          sheriffId !== undefined &&
          !isSuspected(knowledge, actorId, sheriffId);
        target =
          confirmed?.targetId ??
          (followTicket ? ticket : undefined) ??
          (suspicious && pool.includes(suspicious) ? suspicious : pick(pool, random));
      }
      return { type: 'day_vote', actorId, targetId: target ?? null };
    }
    case 'night_guard': {
      const last = game.resources.guardLastTargetId;
      const options = legalTargets.filter((id) => id !== last);
      const seer = claimants.find((id) => options.includes(id) && !wolves.has(id));
      return {
        type: 'guard',
        actorId,
        targetId: seer ?? (options.includes(actorId) ? actorId : (pick(options, random) ?? null)),
      };
    }
    case 'night_werewolves': {
      const targets = legalTargets.filter((id) => !wolves.has(id));
      const seer = claimants.find((id) => targets.includes(id) && !wolves.has(id));
      const sheriffTarget =
        sheriffId !== undefined && targets.includes(sheriffId) ? sheriffId : undefined;
      const target = seer ?? sheriffTarget ?? targets[0];
      return { type: 'werewolf_vote', actorId, targetId: target ?? null };
    }
    case 'night_seer': {
      const checked = new Set((privateView.seerChecks ?? []).map((check) => check.targetId));
      const unchecked = legalTargets.filter((id) => !checked.has(id));
      const target =
        claimants.find((id) => unchecked.includes(id)) ??
        (suspicious && unchecked.includes(suspicious) ? suspicious : pick(unchecked, random));
      return target ? { type: 'seer_check', actorId, targetId: target } : undefined;
    }
    case 'night_witch': {
      const victim = privateView.witch?.werewolfVictimId;
      const heal = privateView.witch?.healAvailable === true;
      const poison = privateView.witch?.poisonAvailable === true;
      const victimIsSelf = victim === actorId;
      const victimIsClaimant = victim !== undefined && claimants.includes(victim);
      const firstNight = game.round === 1;
      if (heal && victim !== undefined && (victimIsSelf ? firstNight : true)) {
        const chance = victimIsClaimant ? 0.9 : firstNight ? 0.55 : 0.4;
        if (random() < chance)
          return { type: 'witch', actorId, useHeal: true, poisonTargetId: null };
      }
      if (
        poison &&
        game.round > 1 &&
        suspicious &&
        legalTargets.includes(suspicious) &&
        random() < 0.35
      ) {
        return { type: 'witch', actorId, useHeal: false, poisonTargetId: suspicious };
      }
      return { type: 'witch', actorId, useHeal: false, poisonTargetId: null };
    }
    case 'hunter_shot': {
      return suspicious && legalTargets.includes(suspicious)
        ? { type: 'hunter_shot', actorId, targetId: suspicious }
        : {
            type: 'hunter_shot',
            actorId,
            targetId: legalTargets.length > 0 ? (pick(legalTargets, random) ?? null) : null,
          };
    }
    default:
      return undefined;
  }
}

function isClaimedByFake(memory: BotMemory, id: string): boolean {
  return memory.seerClaims.some((claim) =>
    claim.checks.some((check) => check.targetId === id && check.alignment === 'werewolves'),
  );
}

function isSuspected(knowledge: Knowledge, actorId: string, targetId: string): boolean {
  return (suspicionFor(knowledge, actorId).get(targetId) ?? 0) > 4;
}

// ---------- 发言生成 ----------

function composeSpeech(
  knowledge: Knowledge,
  actorId: string,
  phase: 'sheriff_campaign' | 'discussion' | 'last_words',
): string {
  const { game, privateView, memory, random } = knowledge;
  const wolves = new Set(wolvesOf(game));
  const isWolf = privateView.alignment === 'werewolves';
  const seatOfId = (id: string): number => seatNumberOf(game, id);
  const sheriff = game.sheriffId;
  const isSheriff = sheriff === actorId;
  const claims = memory.seerClaims.filter((claim) => claim.actorId !== actorId);
  const iAlreadyClaimed = memory.seerClaims.some((claim) => claim.actorId === actorId);
  const living = livingPlayers(game).filter((player) => player.id !== actorId);
  const scores = suspicionFor(knowledge, actorId);
  const top = [...scores.entries()].sort((left, right) => right[1] - left[1])[0]?.[0];
  const topSeat = top ? seatOfId(top) : undefined;
  const votes = memory.votes[game.round] ?? memory.votes[game.round - 1] ?? {};
  const reasonFor = (targetId: string | undefined): string => {
    if (!targetId) return '发言太空，没有立场';
    const targetSeat = seatOfId(targetId);
    if (privateView.role === 'seer') {
      const check = (privateView.seerChecks ?? []).find((item) => item.targetId === targetId);
      if (check?.alignment === 'werewolves') return `${targetSeat} 号是我的查杀`;
    }
    const claim = claims.find((item) =>
      item.checks.some((check) => check.targetId === targetId && check.alignment === 'werewolves'),
    );
    if (claim) return `${seatOfId(claim.actorId)} 号给了他查杀`;
    const votedMe = Object.entries(votes).find(
      ([voter, target]) => voter === targetId && target === actorId,
    );
    if (votedMe) return `上一轮他投了我`;
    const votedGood = Object.entries(votes).find(
      ([voter, target]) => voter === targetId && target && !wolves.has(target),
    );
    if (votedGood) return `他的票投给了好人`;
    return pick(
      [
        '发言太空，没有立场',
        '一直在划水',
        '站边反复',
        '逻辑对不上',
        '跟票现象明显',
        '一直没给票向',
      ],
      random,
    ) as string;
  };

  // 真预言家：报查验。
  if (privateView.role === 'seer' && (phase === 'sheriff_campaign' || phase === 'discussion')) {
    const checks = (privateView.seerChecks ?? []).filter(
      (check) => !iAlreadyClaimed || check.round === game.round - 1,
    );
    const latest = checks.at(-1) ?? (privateView.seerChecks ?? [])[0];
    const wolf = [...(privateView.seerChecks ?? [])]
      .reverse()
      .find(
        (check) =>
          check.alignment === 'werewolves' &&
          game.players.find((p) => p.id === check.targetId)?.alive,
      );
    const parts = ['我是预言家'];
    if (latest) {
      parts.push(
        `昨晚查验了 ${seatOfId(latest.targetId)} 号，${latest.alignment === 'werewolves' ? '查杀' : '金水'}。`,
      );
    }
    if (claims.length > 0)
      parts.push(
        `${claims.map((claim) => seatOfId(claim.actorId)).join('、')} 号对跳，他是狼，今天先出他。`,
      );
    else if (wolf && game.players.find((p) => p.id === wolf.targetId)?.alive)
      parts.push(`之前给过 ${seatOfId(wolf.targetId)} 号查杀，他还在场上。`);
    if (phase === 'sheriff_campaign') parts.push('警徽给我，我带队验人。');
    else if (isSheriff)
      parts.push(
        `归票 ${wolf && game.players.find((p) => p.id === wolf.targetId)?.alive ? seatOfId(wolf.targetId) : (topSeat ?? 0)} 号。`,
      );
    return parts.join('');
  }

  // 狼人：一定概率悍跳预言家。
  if (isWolf && (phase === 'sheriff_campaign' || (phase === 'discussion' && game.round === 1))) {
    const realClaimant = claims.find((claim) => !wolves.has(claim.actorId));
    const fakeChance = realClaimant ? 0.75 : 0.45;
    if (!iAlreadyClaimed && random() < fakeChance) {
      const teammate = living.find((player) => wolves.has(player.id));
      const targetId =
        realClaimant?.actorId ??
        pick(
          living.filter((player) => !wolves.has(player.id)),
          random,
        )?.id;
      if (targetId) {
        const alignment: Alignment = realClaimant ? 'werewolves' : teammate ? 'good' : 'werewolves';
        return `我是预言家，昨晚查验了 ${seatOfId(targetId)} 号，${alignment === 'werewolves' ? '查杀' : '金水'}。${realClaimant ? `对跳的 ${seatOfId(realClaimant.actorId)} 号是狼，大家别被他带偏。` : ''}${phase === 'sheriff_campaign' ? '警徽给我，我来带队。' : ''}`;
      }
    }
  }

  // 女巫 / 猎人：第二天起可酌情报身份。
  if (privateView.role === 'witch' && phase === 'discussion' && game.round > 1 && random() < 0.5) {
    const healed = privateView.witch?.healAvailable === false ? '解药已经用掉了' : '解药还在';
    const poisoned = privateView.witch?.poisonAvailable === false ? '毒也交出去了' : '';
    return `我是女巫。${healed}，${poisoned}${topSeat ? `。我这边怀疑 ${topSeat} 号，${reasonFor(top)}` : ''}。`;
  }

  if (phase === 'last_words') {
    const reveal =
      privateView.role === 'seer' || privateView.role === 'witch' || isWolf
        ? ''
        : `我是${ROLE_LABEL[privateView.role]}，`;
    return `${reveal}我被带走之前提醒大家，${topSeat ? `${topSeat} 号有问题，${reasonFor(top)}` : '把票握紧，别乱跟'}。`;
  }

  if (phase === 'sheriff_campaign') {
    const claim = iAlreadyClaimed
      ? '刚才的身份是真的，警徽给我，我带队归票。'
      : (pick(
          [
            '我上警是想帮好人带节奏，我身份不错，不会乱归票。',
            '我上警不是来抢警徽的，是想听大家的验人信息。',
            '好人阵营建议给我警徽，我发言会很直接。',
            '我是来竞选警长的，我相信自己的判断。',
          ],
          random,
        ) as string);
    return `${claim}${topSeat ? `目前我比较关注 ${topSeat} 号。` : ''}`;
  }

  // 普通发言
  const parts: string[] = [];
  if (phase === 'discussion' && !iAlreadyClaimed && game.round === 1) {
    parts.push(pick(['我是平民', '我是个好人', '平民身份'], random) as string);
  }
  if (isSheriff) parts.push('我是警长，最后发言。');
  if (claims.length > 0) {
    const first = claims[0];
    if (first) {
      const believed = isWolf ? wolves.has(first.actorId) : random() < 0.6;
      parts.push(
        believed
          ? `我信 ${seatOfId(first.actorId)} 号的验人。`
          : `${seatOfId(first.actorId)} 号的发言我不太信。`,
      );
    }
  }
  if (topSeat && top !== actorId) {
    parts.push(`${topSeat} 号我最怀疑，${reasonFor(top)}。`);
  } else {
    parts.push(
      pick(
        ['今天信息不多，先听后置位。', '先不要急着投票，听完一圈。', '我保留意见，看票型再定。'],
        random,
      ) as string,
    );
  }
  if (isSheriff && topSeat) parts.push(`归票 ${topSeat} 号。`);
  if (game.phase.voteRound === 2 && game.phase.candidates?.includes(actorId)) {
    return `平票 PK 我不认。${topSeat ? `${topSeat} 号才是狼，${reasonFor(top)}。` : ''}请把票投给该投的人。`;
  }
  return parts.join('');
}

/** 把公开事件转成法官播报（界面使用）。 */
export function demoEventsFromChat(chat: readonly PublicChatMessage[]): LiveGameEvent[] {
  return chat.map((message, index) => ({
    type: 'chat.message',
    id: message.id,
    at: message.at,
    version: index + 1,
    message: message.message,
    actorId: message.actorId,
    seatNumber: message.seatNumber,
    nickname: message.nickname,
  }));
}
