import type {
  CreateGameOptions,
  DeathCause,
  GameAction,
  GameEvent,
  GameEventKind,
  GameEventVisibility,
  GamePhase,
  GamePlayer,
  GameResult,
  GameState,
  PhaseAdvanceReason,
  PhaseContext,
  Role,
  SpeechDirection,
  StartGameOptions,
  Winner,
} from '@werewolf/contracts';

import { failure } from './errors.js';
import { getAlignment, getPresetRoles, isGodRole } from './presets.js';
import { seededPick, shuffleRoles } from './random.js';

interface EventDraft {
  readonly kind: GameEventKind;
  readonly visibility: GameEventVisibility;
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly phase?: GamePhase;
  readonly round?: number;
}

interface StateEvents {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

interface PhaseOptions {
  readonly voteRound?: 1 | 2;
  readonly candidates?: readonly string[];
  readonly speakerQueue?: readonly string[];
  readonly resumePhase?: GamePhase;
}

const PUBLIC: GameEventVisibility = { kind: 'public' };
const SERVER: GameEventVisibility = { kind: 'server' };

/** 狼人可在这些白天阶段自爆（投票阶段不可自爆）。 */
const EXPLODABLE_PHASES: ReadonlySet<GamePhase> = new Set([
  'sheriff_signup',
  'sheriff_campaign',
  'sheriff_vote',
  'discussion',
  'last_words',
]);

const ELECTION_PHASES: ReadonlySet<GamePhase> = new Set([
  'sheriff_signup',
  'sheriff_campaign',
  'sheriff_vote',
]);

function flipDirection(direction: SpeechDirection): SpeechDirection {
  return direction === 'left' ? 'right' : 'left';
}

function dawnWasRevealed(state: GameState): boolean {
  return state.eventLog.some(
    (event) => event.kind === 'dawn.revealed' && event.round === state.round,
  );
}

function omitSheriff(state: GameState): GameState {
  const { sheriffId: _removed, ...rest } = state;
  return rest;
}

function appendEvents(state: GameState, drafts: readonly EventDraft[]): StateEvents {
  let sequence = state.sequence;
  const events = drafts.map((draft): GameEvent => {
    sequence += 1;
    return {
      sequence,
      kind: draft.kind,
      visibility: draft.visibility,
      round: draft.round ?? state.round,
      phase: draft.phase ?? state.phase.phase,
      payload: draft.payload ?? {},
    };
  });
  return {
    state: {
      ...state,
      sequence,
      eventLog: [...state.eventLog, ...events],
    },
    events,
  };
}

function result(value: StateEvents): GameResult {
  return { ok: true, state: value.state, events: value.events };
}

function phaseContext(
  state: GameState,
  phase: GamePhase,
  eligibleActorIds: readonly string[],
  options: PhaseOptions = {},
): PhaseContext {
  return {
    id: `${state.round}:${phase}:${state.sequence + 1}`,
    phase,
    eligibleActorIds,
    submissions: {},
    ...(options.voteRound === undefined ? {} : { voteRound: options.voteRound }),
    ...(options.candidates === undefined ? {} : { candidates: options.candidates }),
    ...(options.speakerQueue === undefined ? {} : { speakerQueue: options.speakerQueue }),
    ...(options.resumePhase === undefined ? {} : { resumePhase: options.resumePhase }),
  };
}

function changePhase(
  state: GameState,
  phase: GamePhase,
  eligibleActorIds: readonly string[],
  options: PhaseOptions = {},
): StateEvents {
  const changed: GameState = {
    ...state,
    phase: phaseContext(state, phase, eligibleActorIds, options),
  };
  return appendEvents(changed, [
    {
      kind: 'phase.changed',
      visibility: PUBLIC,
      phase,
      payload: {
        phase,
        phaseId: changed.phase.id,
        ...(options.voteRound === undefined ? {} : { voteRound: options.voteRound }),
        ...(options.candidates === undefined ? {} : { candidates: options.candidates }),
      },
    },
  ]);
}

function mergeEvents(first: StateEvents, next: StateEvents): StateEvents {
  return { state: next.state, events: [...first.events, ...next.events] };
}

function livingPlayers(state: GameState): readonly GamePlayer[] {
  return state.players.filter((player) => player.alive);
}

function livingRole(state: GameState, role: Role): readonly GamePlayer[] {
  return state.players.filter((player) => player.alive && player.role === role);
}

function playerById(state: GameState, playerId: string): GamePlayer | undefined {
  return state.players.find((player) => player.id === playerId);
}

function sortedIds(players: readonly GamePlayer[]): readonly string[] {
  return [...players].sort((left, right) => left.seat - right.seat).map((player) => player.id);
}

function expectedActionType(phase: GamePhase): GameAction['type'] | undefined {
  switch (phase) {
    case 'role_reveal':
      return 'acknowledge_role';
    case 'night_guard':
      return 'guard';
    case 'night_werewolves':
      return 'werewolf_vote';
    case 'night_seer':
      return 'seer_check';
    case 'night_witch':
      return 'witch';
    case 'last_words':
    case 'discussion':
    case 'sheriff_campaign':
      return 'finish_speech';
    case 'sheriff_signup':
      return 'sheriff_run';
    case 'sheriff_vote':
      return 'sheriff_vote';
    case 'sheriff_badge':
      return 'sheriff_badge';
    case 'sheriff_order':
      return 'sheriff_order';
    case 'voting':
      return 'day_vote';
    case 'hunter_shot':
      return 'hunter_shot';
    default:
      return undefined;
  }
}

function validateConfiguration(options: CreateGameOptions): string | undefined {
  if (options.players.length !== options.preset) {
    return `Preset ${options.preset} requires exactly ${options.preset} players.`;
  }
  const ids = new Set(options.players.map((player) => player.id));
  const seats = new Set(options.players.map((player) => player.seat));
  if (ids.size !== options.players.length || seats.size !== options.players.length) {
    return 'Player ids and seat numbers must be unique.';
  }
  if (
    options.players.some(
      (player) =>
        player.id.trim().length === 0 ||
        player.name.trim().length === 0 ||
        !Number.isInteger(player.seat) ||
        player.seat < 1 ||
        player.seat > options.preset,
    )
  ) {
    return 'Players require a non-empty id/name and an in-range integer seat.';
  }
  return undefined;
}

export function createGame(options: CreateGameOptions): GameResult {
  const configurationError = validateConfiguration(options);
  if (configurationError !== undefined) {
    return failure('INVALID_CONFIGURATION', configurationError);
  }
  const players: readonly GamePlayer[] = [...options.players]
    .sort((left, right) => left.seat - right.seat)
    .map((player) => ({
      id: player.id,
      seat: player.seat,
      name: player.name,
      kind: player.kind,
      alive: true,
      ...(player.ai === undefined ? {} : { ai: player.ai }),
    }));
  const initial: GameState = {
    version: 1,
    gameId: options.gameId,
    preset: options.preset,
    seed: options.seed,
    round: 0,
    phase: {
      id: '0:lobby:0',
      phase: 'lobby',
      eligibleActorIds: [],
      submissions: {},
    },
    players,
    night: {},
    resources: {
      witchHealAvailable: true,
      witchPoisonAvailable: true,
      seerChecks: {},
    },
    pendingDeaths: [],
    pendingDeathCauses: {},
    sequence: 0,
    eventLog: [],
  };
  return result(
    appendEvents(initial, [
      {
        kind: 'game.created',
        visibility: SERVER,
        payload: {
          options: {
            gameId: options.gameId,
            preset: options.preset,
            seed: options.seed,
            players: options.players,
          },
        },
      },
    ]),
  );
}

function validateAssignments(
  state: GameState,
  assignments: Readonly<Record<string, Role>>,
): string | undefined {
  if (Object.keys(assignments).length !== state.players.length) {
    return 'Every player must have exactly one role assignment.';
  }
  if (state.players.some((player) => assignments[player.id] === undefined)) {
    return 'A role assignment references a missing player.';
  }
  const expected = [...getPresetRoles(state.preset)].sort();
  const actual = Object.values(assignments).sort();
  if (expected.length !== actual.length || expected.some((role, index) => role !== actual[index])) {
    return 'Role assignments must exactly match the selected preset.';
  }
  return undefined;
}

export function startGame(state: GameState, options: StartGameOptions = {}): GameResult {
  if (state.phase.phase !== 'lobby') {
    return failure('GAME_ALREADY_STARTED', 'The game has already started.');
  }
  const assignment =
    options.roleAssignments ??
    Object.fromEntries(
      state.players.map((player, index) => [
        player.id,
        shuffleRoles(getPresetRoles(state.preset), state.seed)[index] as Role,
      ]),
    );
  const assignmentError = validateAssignments(state, assignment);
  if (assignmentError !== undefined) {
    return failure('INVALID_CONFIGURATION', assignmentError);
  }
  const started: GameState = {
    ...state,
    round: 1,
    players: state.players.map((player) => ({
      ...player,
      role: assignment[player.id] as Role,
    })),
  };
  const command = appendEvents(started, [
    {
      kind: 'game.started',
      visibility: SERVER,
      round: 1,
      payload: { roleAssignments: assignment },
    },
  ]);
  const changed = changePhase(command.state, 'role_reveal', sortedIds(command.state.players));
  return result(mergeEvents(command, changed));
}

function validateTargetAlive(state: GameState, targetId: string): boolean {
  return playerById(state, targetId)?.alive === true;
}

function validateAction(state: GameState, action: GameAction): GameResult<never> | undefined {
  if (state.phase.phase === 'ended') {
    return failure('GAME_ENDED', 'The game is already over.');
  }
  // 狼队夜聊是沟通动作：可重复发送、不占用刀人提交，单独校验。
  if (action.type === 'wolf_chat') {
    if (state.phase.phase !== 'night_werewolves') {
      return failure('WRONG_PHASE', 'Wolf chat is only allowed during the werewolf night.');
    }
    const wolf = playerById(state, action.actorId);
    if (wolf === undefined) return failure('UNKNOWN_ACTOR', `Unknown player ${action.actorId}.`);
    if (wolf.role !== 'werewolf' || !wolf.alive) {
      return failure('ROLE_FORBIDDEN', 'Only a living werewolf may use wolf chat.');
    }
    if (action.message.trim().length === 0) {
      return failure('INVALID_CONFIGURATION', 'Wolf chat message must be non-empty.');
    }
    return undefined;
  }
  // 狼人自爆：白天任意发言阶段可用，不占用当前发言提交，单独校验。
  if (action.type === 'wolf_explode') {
    if (!EXPLODABLE_PHASES.has(state.phase.phase)) {
      return failure('WRONG_PHASE', 'A werewolf may only explode during daytime speeches.');
    }
    const wolf = playerById(state, action.actorId);
    if (wolf === undefined) return failure('UNKNOWN_ACTOR', `Unknown player ${action.actorId}.`);
    if (wolf.role !== 'werewolf' || !wolf.alive) {
      return failure('ROLE_FORBIDDEN', 'Only a living werewolf may explode.');
    }
    return undefined;
  }
  // 警上发言时可以退水：用 sheriff_run{run:false} 表达。
  const isWithdraw =
    state.phase.phase === 'sheriff_campaign' &&
    action.type === 'sheriff_run' &&
    action.run === false;
  const expected = expectedActionType(state.phase.phase);
  if (!isWithdraw && (expected === undefined || expected !== action.type)) {
    return failure(
      'WRONG_PHASE',
      `Action ${action.type} is not allowed during ${state.phase.phase}.`,
    );
  }
  const actor = playerById(state, action.actorId);
  if (actor === undefined) {
    return failure('UNKNOWN_ACTOR', `Unknown player ${action.actorId}.`);
  }
  if (!state.phase.eligibleActorIds.includes(action.actorId)) {
    return failure('ACTOR_NOT_ELIGIBLE', 'This player is not eligible to act now.');
  }
  if (state.phase.submissions[action.actorId] !== undefined) {
    return failure('DUPLICATE_ACTION', 'This player has already acted in the current phase.');
  }

  switch (action.type) {
    case 'acknowledge_role':
    case 'finish_speech':
      return undefined;
    case 'guard': {
      if (actor.role !== 'guard') {
        return failure('ROLE_FORBIDDEN', 'Only the guard may guard a player.');
      }
      if (action.targetId === null) return undefined;
      if (!validateTargetAlive(state, action.targetId)) {
        return failure('INVALID_TARGET', 'The guard target must be alive.');
      }
      if (state.resources.guardLastTargetId === action.targetId) {
        return failure(
          'INVALID_TARGET',
          'The guard cannot protect the same player twice in a row.',
        );
      }
      return undefined;
    }
    case 'werewolf_vote': {
      if (actor.role !== 'werewolf') {
        return failure('ROLE_FORBIDDEN', 'Only a werewolf may submit a night vote.');
      }
      if (action.targetId === null) return undefined;
      const target = playerById(state, action.targetId);
      if (target?.alive !== true || target.role === 'werewolf') {
        return failure('INVALID_TARGET', 'Werewolves must target a living non-werewolf.');
      }
      return undefined;
    }
    case 'seer_check':
      if (actor.role !== 'seer') {
        return failure('ROLE_FORBIDDEN', 'Only the seer may inspect a player.');
      }
      if (action.targetId === action.actorId || !validateTargetAlive(state, action.targetId)) {
        return failure('INVALID_TARGET', 'The seer must inspect another living player.');
      }
      return undefined;
    case 'witch': {
      if (actor.role !== 'witch') {
        return failure('ROLE_FORBIDDEN', 'Only the witch may use potions.');
      }
      if (action.useHeal && action.poisonTargetId !== null) {
        return failure('INVALID_TARGET', 'The witch cannot use both potions in one night.');
      }
      if (action.useHeal) {
        if (!state.resources.witchHealAvailable || state.night.werewolfTargetId === undefined) {
          return failure('RESOURCE_UNAVAILABLE', 'The healing potion cannot be used now.');
        }
        if (state.night.werewolfTargetId === actor.id && state.round !== 1) {
          return failure('INVALID_TARGET', 'The witch may only save herself on the first night.');
        }
      }
      if (action.poisonTargetId !== null) {
        if (!state.resources.witchPoisonAvailable) {
          return failure('RESOURCE_UNAVAILABLE', 'The poison potion has already been used.');
        }
        if (
          action.poisonTargetId === actor.id ||
          !validateTargetAlive(state, action.poisonTargetId)
        ) {
          return failure('INVALID_TARGET', 'The witch must poison another living player.');
        }
      }
      return undefined;
    }
    case 'day_vote': {
      if (
        action.targetId !== null &&
        (!validateTargetAlive(state, action.targetId) ||
          action.targetId === actor.id ||
          (state.phase.candidates !== undefined &&
            !state.phase.candidates.includes(action.targetId)))
      ) {
        return failure('INVALID_TARGET', 'The vote target is not eligible.');
      }
      return undefined;
    }
    case 'hunter_shot':
      if (actor.role !== 'hunter') {
        return failure('ROLE_FORBIDDEN', 'Only the hunter may shoot.');
      }
      if (
        action.targetId !== null &&
        (action.targetId === actor.id || !validateTargetAlive(state, action.targetId))
      ) {
        return failure('INVALID_TARGET', 'The hunter must target another living player.');
      }
      return undefined;
    case 'sheriff_run':
      return undefined;
    case 'sheriff_vote': {
      if (
        action.targetId !== null &&
        (state.phase.candidates === undefined ||
          !state.phase.candidates.includes(action.targetId) ||
          !validateTargetAlive(state, action.targetId))
      ) {
        return failure('INVALID_TARGET', 'The sheriff vote must target a living candidate.');
      }
      return undefined;
    }
    case 'sheriff_badge': {
      if (
        action.targetId !== null &&
        (action.targetId === actor.id || !validateTargetAlive(state, action.targetId))
      ) {
        return failure('INVALID_TARGET', 'The badge must go to another living player.');
      }
      return undefined;
    }
    case 'sheriff_order': {
      if (state.sheriffId !== actor.id) {
        return failure('ROLE_FORBIDDEN', 'Only the sheriff may choose the speech order.');
      }
      if (action.direction !== 'left' && action.direction !== 'right') {
        return failure('INVALID_TARGET', 'Speech order must be left or right.');
      }
      return undefined;
    }
  }
}

function tallyOf(targetIds: readonly (string | null)[]): Readonly<Record<string, number>> {
  const counts = new Map<string, number>();
  for (const targetId of targetIds) {
    if (targetId !== null) counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

function plurality(targetIds: readonly (string | null)[]): {
  readonly winner?: string;
  readonly tied: readonly string[];
} {
  const counts = new Map<string, number>();
  for (const targetId of targetIds) {
    if (targetId !== null) counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  }
  if (counts.size === 0) return { tied: [] };
  const maximum = Math.max(...counts.values());
  const tied = [...counts.entries()]
    .filter(([, count]) => count === maximum)
    .map(([targetId]) => targetId)
    .sort();
  return tied.length === 1 ? { winner: tied[0] as string, tied } : { tied };
}

function enterNight(
  state: GameState,
  from: 'guard' | 'werewolves' | 'seer' | 'witch',
): StateEvents {
  const order: readonly {
    readonly key: typeof from;
    readonly phase: GamePhase;
    readonly role: Role;
  }[] = [
    { key: 'guard', phase: 'night_guard', role: 'guard' },
    { key: 'werewolves', phase: 'night_werewolves', role: 'werewolf' },
    { key: 'seer', phase: 'night_seer', role: 'seer' },
    { key: 'witch', phase: 'night_witch', role: 'witch' },
  ];
  const start = order.findIndex((entry) => entry.key === from);
  for (let index = start; index < order.length; index += 1) {
    const entry = order[index];
    if (entry === undefined) continue;
    const actors = sortedIds(livingRole(state, entry.role));
    if (actors.length > 0) return changePhase(state, entry.phase, actors);
  }
  return resolveNight(state);
}

function applyDeaths(state: GameState, deaths: Readonly<Record<string, DeathCause>>): GameState {
  return {
    ...state,
    players: state.players.map((player) => {
      const cause = deaths[player.id];
      return cause === undefined
        ? player
        : { ...player, alive: false, death: { round: state.round, cause } };
    }),
    pendingDeaths: Object.keys(deaths),
    pendingDeathCauses: deaths,
  };
}

function resolveNight(state: GameState): StateEvents {
  const deaths: Record<string, DeathCause> = {};
  const victim = state.night.werewolfTargetId;
  if (victim !== undefined) {
    const guarded = state.night.guardedTargetId === victim;
    const healed = state.night.healedTargetId === victim;
    if ((!guarded && !healed) || (guarded && healed)) deaths[victim] = 'werewolves';
  }
  if (state.night.poisonedTargetId !== undefined) {
    deaths[state.night.poisonedTargetId] = 'witch_poison';
  }
  const resolved = applyDeaths(state, deaths);
  const nightEvent = appendEvents(resolved, [
    {
      kind: 'night.resolved',
      visibility: SERVER,
      payload: { deaths },
    },
  ]);
  const dawn = changePhase(nightEvent.state, 'dawn', []);
  return mergeEvents(nightEvent, dawn);
}

function winnerFor(state: GameState): Winner | undefined {
  const alive = livingPlayers(state);
  const wolves = alive.filter((player) => player.role === 'werewolf');
  if (wolves.length === 0) return 'good';
  const villagers = alive.filter((player) => player.role === 'villager');
  const gods = alive.filter((player) => player.role !== undefined && isGodRole(player.role));
  if (villagers.length === 0 || gods.length === 0) return 'werewolves';
  return undefined;
}

function endIfWon(state: GameState): StateEvents | undefined {
  const winner = winnerFor(state);
  if (winner === undefined) return undefined;
  const ended: GameState = { ...state, winner };
  const changed = changePhase(ended, 'ended', []);
  const event = appendEvents(changed.state, [
    {
      kind: 'game.ended',
      visibility: PUBLIC,
      phase: 'ended',
      payload: { winner },
    },
  ]);
  return mergeEvents(changed, event);
}

function hunterEligibleFromPending(state: GameState): readonly string[] {
  return state.pendingDeaths.filter((playerId) => {
    const player = playerById(state, playerId);
    return player?.role === 'hunter' && state.pendingDeathCauses[playerId] !== 'witch_poison';
  });
}

/**
 * 遗言规则（网易/官方）：夜晚死亡只有首夜有遗言；白天死亡（放逐、自爆）都有遗言；
 * 被猎人枪带走的人没有遗言。
 */
function lastWordsQueue(state: GameState, resumePhase: GamePhase): readonly string[] {
  return state.pendingDeaths.filter((playerId) => {
    if (state.pendingDeathCauses[playerId] === 'hunter') return false;
    if (resumePhase === 'discussion') return state.round === 1;
    return true;
  });
}

function enterLastWords(
  state: GameState,
  resumePhase: GamePhase,
  queue: readonly string[] = lastWordsQueue(state, resumePhase),
): StateEvents {
  if (queue.length === 0) {
    return resumeAfterSpeeches(state, resumePhase);
  }
  return changePhase(state, 'last_words', [queue[0] as string], {
    speakerQueue: queue,
    resumePhase,
  });
}

/**
 * 发言顺序：有警长时由警长首日选警左/警右，之后每天反向，警长永远最后发言（归票）；
 * 无警长时从死者下一位开始，平安夜则按天数轮换起点。
 */
function speechOrderFor(state: GameState, startAfterId?: string): readonly string[] {
  const living = sortedIds(livingPlayers(state));
  const total = state.preset;
  const seatOf = (id: string): number => playerById(state, id)?.seat ?? 0;
  const sheriffId =
    state.sheriffId !== undefined && living.includes(state.sheriffId) ? state.sheriffId : undefined;
  if (sheriffId === undefined) {
    const anchorSeat = startAfterId !== undefined ? seatOf(startAfterId) : undefined;
    const startSeat = anchorSeat ?? ((state.round - 1) % total) + 1;
    const distance = (id: string): number =>
      (((seatOf(id) - startSeat + total) % total) + total) % total;
    return [...living].sort((left, right) => distance(left) - distance(right));
  }
  const sheriffSeat = seatOf(sheriffId);
  const step = state.speechDirection === 'right' ? -1 : 1;
  const distance = (id: string): number =>
    ((((seatOf(id) - sheriffSeat) * step) % total) + total) % total;
  const others = living
    .filter((id) => id !== sheriffId)
    .sort((left, right) => distance(left) - distance(right));
  return [...others, sheriffId];
}

function enterDiscussion(state: GameState, startAfterId?: string): StateEvents {
  const living = sortedIds(livingPlayers(state));
  if (living.length === 0) return changePhase(state, 'voting', [], { voteRound: 1 });
  if (
    state.sheriffId !== undefined &&
    living.includes(state.sheriffId) &&
    state.speechDirection === undefined
  ) {
    return changePhase(state, 'sheriff_order', [state.sheriffId]);
  }
  const queue = speechOrderFor(state, startAfterId);
  return changePhase(state, 'discussion', [queue[0] as string], {
    speakerQueue: queue,
  });
}

function resumeAfterSpeeches(state: GameState, resumePhase: GamePhase): StateEvents {
  const startAfterId = resumePhase === 'discussion' ? state.pendingDeaths[0] : undefined;
  const cleaned: GameState = { ...state, pendingDeaths: [], pendingDeathCauses: {} };
  if (resumePhase === 'discussion') {
    if (cleaned.round === 1 && cleaned.sheriffElectionDone !== true) {
      return enterSheriffSignup(cleaned);
    }
    return enterDiscussion(cleaned, startAfterId);
  }
  return changePhase(cleaned, 'resolution', []);
}

/** 警长死亡时先决定移交/撕警徽，再进入遗言/结算。 */
function routeAfterDeath(state: GameState, resumePhase: GamePhase): StateEvents {
  if (state.sheriffId !== undefined && state.pendingDeaths.includes(state.sheriffId)) {
    return changePhase(state, 'sheriff_badge', [state.sheriffId], { resumePhase });
  }
  return enterLastWords(state, resumePhase);
}

function enterSheriffSignup(state: GameState): StateEvents {
  return changePhase(state, 'sheriff_signup', sortedIds(livingPlayers(state)));
}

function enterSheriffVote(
  state: GameState,
  voteRound: 1 | 2,
  candidates: readonly string[],
): StateEvents {
  const voters = sortedIds(livingPlayers(state)).filter((id) => !candidates.includes(id));
  if (voters.length === 0) return finishElection(state, undefined);
  return changePhase(state, 'sheriff_vote', voters, { voteRound, candidates });
}

/**
 * 竞选结束：警长就任后，首日才公布昨夜死讯（网易顺序：上警 → 死讯 → 遗言 → 警长定顺序）。
 */
function finishElection(state: GameState, sheriffId: string | undefined): StateEvents {
  const elected: GameState = {
    ...state,
    sheriffElectionDone: true,
    ...(sheriffId === undefined ? {} : { sheriffId }),
  };
  const event = appendEvents(elected, [
    {
      kind: 'sheriff.elected',
      visibility: PUBLIC,
      payload: { sheriffId: sheriffId ?? null },
    },
  ]);
  const next = dawnWasRevealed(event.state)
    ? enterDiscussion(event.state)
    : revealDawn(event.state);
  return mergeEvents(event, next);
}

/**
 * 公布昨夜死讯并停留一个 dawn 阶段供法官播报；从第二天起警长发言方向每天反向。
 * 后续（再次 advance）才进入猎人开枪 / 遗言 / 发言。
 */
function revealDawn(state: GameState): StateEvents {
  const base: GameState =
    state.round > 1 && state.speechDirection !== undefined
      ? { ...state, speechDirection: flipDirection(state.speechDirection) }
      : state;
  const revealed = appendEvents(base, [
    {
      kind: 'dawn.revealed',
      visibility: PUBLIC,
      payload: { deadPlayerIds: base.pendingDeaths },
    },
  ]);
  return mergeEvents(revealed, changePhase(revealed.state, 'dawn', []));
}

/** 死讯已公布后的天亮推进：猎人开枪 → 胜负 → 遗言/发言。 */
function continueAfterDawn(state: GameState): StateEvents {
  const hunterIds = hunterEligibleFromPending(state);
  if (hunterIds.length > 0) {
    return changePhase(state, 'hunter_shot', hunterIds, { resumePhase: 'discussion' });
  }
  const won = endIfWon(state);
  if (won !== undefined) return won;
  return routeAfterDeath(state, 'discussion');
}

/** 狼人自爆：公开身份并直接进入黑夜；竞选阶段自爆吞掉当日警徽。 */
function explodeWolf(
  state: GameState,
  action: Extract<GameAction, { type: 'wolf_explode' }>,
): GameResult {
  const invalid = validateAction(state, action);
  if (invalid !== undefined) return invalid;
  const actor = playerById(state, action.actorId) as GamePlayer & { role: 'werewolf' };
  let current = applyDeaths(state, {
    ...state.pendingDeathCauses,
    [actor.id]: 'explode',
  });
  const drafts: EventDraft[] = [
    { kind: 'action.accepted', visibility: SERVER, payload: { action } },
    {
      kind: 'player.died',
      visibility: PUBLIC,
      payload: { playerId: actor.id, cause: 'explode' },
    },
    {
      kind: 'wolf.exploded',
      visibility: PUBLIC,
      payload: { playerId: actor.id, phase: state.phase.phase },
    },
  ];
  if (ELECTION_PHASES.has(state.phase.phase)) {
    current = { ...current, sheriffElectionDone: true };
    drafts.push({
      kind: 'sheriff.elected',
      visibility: PUBLIC,
      payload: { sheriffId: null, swallowed: true },
    });
  } else if (current.sheriffId === actor.id) {
    current = omitSheriff(current);
    drafts.push({
      kind: 'sheriff.badge',
      visibility: PUBLIC,
      payload: { fromId: actor.id, toId: null, torn: true },
    });
  }
  const withEvents = appendEvents(current, drafts);
  const won = endIfWon(withEvents.state);
  if (won !== undefined) return result(mergeEvents(withEvents, won));
  return result(
    mergeEvents(withEvents, enterLastWords(withEvents.state, 'resolution', [actor.id])),
  );
}

function weightedPlurality(
  entries: readonly { readonly targetId: string | null; readonly actorId: string }[],
  sheriffId: string | undefined,
): {
  readonly winner?: string;
  readonly tied: readonly string[];
  readonly tally: Readonly<Record<string, number>>;
} {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.targetId === null) continue;
    const weight = entry.actorId === sheriffId ? 1.5 : 1;
    counts.set(entry.targetId, (counts.get(entry.targetId) ?? 0) + weight);
  }
  const tally = Object.fromEntries(counts);
  if (counts.size === 0) return { tied: [], tally };
  const maximum = Math.max(...counts.values());
  const tied = [...counts.entries()]
    .filter(([, count]) => count === maximum)
    .map(([targetId]) => targetId)
    .sort();
  return tied.length === 1 ? { winner: tied[0] as string, tied, tally } : { tied, tally };
}

/** 平票 PK：平票玩家依次发言后再投一轮（voteRound=2）。 */
function enterPkSpeeches(state: GameState, tied: readonly string[]): StateEvents {
  return changePhase(state, 'discussion', [tied[0] as string], {
    speakerQueue: tied,
    candidates: tied,
    voteRound: 2,
  });
}

function enterVoting(
  state: GameState,
  voteRound: 1 | 2,
  candidates?: readonly string[],
): StateEvents {
  const voters = sortedIds(livingPlayers(state));
  return changePhase(state, 'voting', voters, {
    voteRound,
    ...(candidates === undefined ? {} : { candidates }),
  });
}

function resolveVote(state: GameState): StateEvents {
  const actions = Object.values(state.phase.submissions).filter(
    (action): action is Extract<GameAction, { type: 'day_vote' }> => action.type === 'day_vote',
  );
  const resolution = weightedPlurality(
    actions.map((action) => ({ targetId: action.targetId, actorId: action.actorId })),
    state.sheriffId,
  );
  const voteRound = state.phase.voteRound ?? 1;
  const voteEvent = appendEvents(state, [
    {
      kind: 'vote.resolved',
      visibility: PUBLIC,
      payload: {
        voteRound,
        votes: actions.map((action) => ({ actorId: action.actorId, targetId: action.targetId })),
        tally: resolution.tally,
        ...(resolution.winner === undefined ? {} : { eliminatedId: resolution.winner }),
        tiedIds: resolution.tied,
      },
    },
  ]);
  if (resolution.winner === undefined) {
    if (voteRound === 1 && resolution.tied.length > 1) {
      return mergeEvents(voteEvent, enterPkSpeeches(voteEvent.state, resolution.tied));
    }
    const resolutionPhase = changePhase(voteEvent.state, 'resolution', []);
    return mergeEvents(voteEvent, resolutionPhase);
  }

  const killed = applyDeaths(voteEvent.state, { [resolution.winner]: 'vote' });
  const deathEvent = appendEvents(killed, [
    {
      kind: 'player.died',
      visibility: PUBLIC,
      payload: { playerId: resolution.winner, cause: 'vote' },
    },
  ]);
  const hunterIds = hunterEligibleFromPending(deathEvent.state);
  if (hunterIds.length > 0) {
    const hunter = changePhase(deathEvent.state, 'hunter_shot', hunterIds, {
      resumePhase: 'resolution',
    });
    return mergeEvents(mergeEvents(voteEvent, deathEvent), hunter);
  }
  const won = endIfWon(deathEvent.state);
  if (won !== undefined) return mergeEvents(mergeEvents(voteEvent, deathEvent), won);
  const speeches = routeAfterDeath(deathEvent.state, 'resolution');
  return mergeEvents(mergeEvents(voteEvent, deathEvent), speeches);
}

function settleCompletedPhase(state: GameState): StateEvents {
  switch (state.phase.phase) {
    case 'role_reveal':
      return enterNight(state, 'guard');
    case 'night_guard':
      return enterNight(state, 'werewolves');
    case 'night_werewolves': {
      const actions = Object.values(state.phase.submissions).filter(
        (action): action is Extract<GameAction, { type: 'werewolf_vote' }> =>
          action.type === 'werewolf_vote',
      );
      // 狼刀平票：在平票目标中按种子随机选一人（官方 App 规则），保证回放一致。
      const tally = plurality(actions.map((action) => action.targetId));
      const selected =
        tally.winner ??
        (tally.tied.length > 0 ? seededPick(tally.tied, state.seed, state.round) : undefined);
      const updated: GameState = {
        ...state,
        night:
          selected === undefined
            ? { ...state.night }
            : { ...state.night, werewolfTargetId: selected },
      };
      return enterNight(updated, 'seer');
    }
    case 'night_seer':
      return enterNight(state, 'witch');
    case 'night_witch':
      return resolveNight(state);
    case 'last_words':
      return resumeAfterSpeeches(state, state.phase.resumePhase ?? 'resolution');
    case 'discussion': {
      const queue = state.phase.speakerQueue?.slice(1) ?? [];
      if (queue.length > 0) {
        return changePhase(state, 'discussion', [queue[0] as string], {
          speakerQueue: queue,
          ...(state.phase.candidates === undefined ? {} : { candidates: state.phase.candidates }),
          ...(state.phase.voteRound === undefined ? {} : { voteRound: state.phase.voteRound }),
        });
      }
      if (state.phase.voteRound === 2) return enterVoting(state, 2, state.phase.candidates ?? []);
      return enterVoting(state, 1);
    }
    case 'sheriff_signup': {
      const candidates = sortedIds(livingPlayers(state)).filter(
        (id) =>
          (state.phase.submissions[id] as Extract<GameAction, { type: 'sheriff_run' }> | undefined)
            ?.run === true,
      );
      if (candidates.length === 0) return finishElection(state, undefined);
      // 只有一人上警：直接当选警长。
      if (candidates.length === 1) return finishElection(state, candidates[0]);
      return changePhase(state, 'sheriff_campaign', [candidates[0] as string], {
        speakerQueue: candidates,
        candidates,
      });
    }
    case 'sheriff_campaign': {
      const speakerId = state.phase.eligibleActorIds[0];
      const action = speakerId === undefined ? undefined : state.phase.submissions[speakerId];
      const candidates = state.phase.candidates ?? [];
      const voteRound = state.phase.voteRound ?? 1;
      if (action?.type === 'sheriff_run' && action.run === false) {
        // 退水：退出竞选，不可投票也不可被选；只剩一人时直接当选。
        const remaining = candidates.filter((id) => id !== speakerId);
        const withdrawn = appendEvents(state, [
          {
            kind: 'sheriff.withdraw',
            visibility: PUBLIC,
            payload: { playerId: speakerId, candidateIds: remaining },
          },
        ]);
        if (remaining.length === 0) {
          return mergeEvents(withdrawn, finishElection(withdrawn.state, undefined));
        }
        if (remaining.length === 1) {
          return mergeEvents(withdrawn, finishElection(withdrawn.state, remaining[0]));
        }
        const queue = (state.phase.speakerQueue ?? [])
          .slice(1)
          .filter((id) => remaining.includes(id));
        if (queue.length === 0) {
          return mergeEvents(
            withdrawn,
            enterSheriffVote(withdrawn.state, voteRound === 2 ? 2 : 1, remaining),
          );
        }
        return mergeEvents(
          withdrawn,
          changePhase(withdrawn.state, 'sheriff_campaign', [queue[0] as string], {
            speakerQueue: queue,
            candidates: remaining,
            ...(voteRound === 1 ? {} : { voteRound: 2 }),
          }),
        );
      }
      const queue = (state.phase.speakerQueue ?? []).slice(1);
      if (queue.length > 0) {
        return changePhase(state, 'sheriff_campaign', [queue[0] as string], {
          speakerQueue: queue,
          candidates,
          ...(voteRound === 1 ? {} : { voteRound: 2 }),
        });
      }
      return enterSheriffVote(state, voteRound === 2 ? 2 : 1, candidates);
    }
    case 'sheriff_vote': {
      const actions = Object.values(state.phase.submissions).filter(
        (action): action is Extract<GameAction, { type: 'sheriff_vote' }> =>
          action.type === 'sheriff_vote',
      );
      const tally = plurality(actions.map((action) => action.targetId));
      const voteRound = state.phase.voteRound ?? 1;
      const resolved = appendEvents(state, [
        {
          kind: 'vote.resolved',
          visibility: PUBLIC,
          payload: {
            scope: 'sheriff',
            voteRound,
            votes: actions.map((action) => ({
              actorId: action.actorId,
              targetId: action.targetId,
            })),
            tally: tallyOf(actions.map((action) => action.targetId)),
            tiedIds: tally.tied,
            ...(tally.winner === undefined ? {} : { sheriffId: tally.winner }),
          },
        },
      ]);
      if (tally.winner !== undefined) {
        return mergeEvents(resolved, finishElection(resolved.state, tally.winner));
      }
      if (voteRound === 1 && tally.tied.length > 1) {
        // 平票：平票者再发言，警下再投；再平票警徽流失。
        return mergeEvents(
          resolved,
          changePhase(resolved.state, 'sheriff_campaign', [tally.tied[0] as string], {
            speakerQueue: tally.tied,
            candidates: tally.tied,
            voteRound: 2,
          }),
        );
      }
      return mergeEvents(resolved, finishElection(resolved.state, undefined));
    }
    case 'sheriff_order': {
      const action = Object.values(state.phase.submissions).find(
        (entry): entry is Extract<GameAction, { type: 'sheriff_order' }> =>
          entry.type === 'sheriff_order',
      );
      const direction = action?.direction ?? 'left';
      const ordered: GameState = { ...state, speechDirection: direction };
      const event = appendEvents(ordered, [
        {
          kind: 'sheriff.order',
          visibility: PUBLIC,
          payload: { sheriffId: state.sheriffId ?? null, direction },
        },
      ]);
      return mergeEvents(event, enterDiscussion(event.state));
    }
    case 'sheriff_badge': {
      const action = Object.values(state.phase.submissions).find(
        (entry): entry is Extract<GameAction, { type: 'sheriff_badge' }> =>
          entry.type === 'sheriff_badge',
      );
      const fromId = state.sheriffId;
      const toId = action?.targetId ?? null;
      const badgeState: GameState =
        toId === null
          ? (({ sheriffId: _removed, ...rest }) => rest)(state)
          : { ...state, sheriffId: toId };
      const badgeEvent = appendEvents(badgeState, [
        {
          kind: 'sheriff.badge',
          visibility: PUBLIC,
          payload: { fromId: fromId ?? null, toId },
        },
      ]);
      const words = enterLastWords(badgeEvent.state, state.phase.resumePhase ?? 'resolution');
      return mergeEvents(badgeEvent, words);
    }
    case 'voting':
      return resolveVote(state);
    case 'hunter_shot': {
      const action = Object.values(state.phase.submissions).find(
        (entry): entry is Extract<GameAction, { type: 'hunter_shot' }> =>
          entry.type === 'hunter_shot',
      );
      let afterShot = state;
      let shotEvent: StateEvents | undefined;
      if (action?.targetId !== null && action?.targetId !== undefined) {
        afterShot = applyDeaths(state, {
          ...state.pendingDeathCauses,
          [action.targetId]: 'hunter',
        });
        shotEvent = appendEvents(afterShot, [
          {
            kind: 'player.died',
            visibility: PUBLIC,
            payload: { playerId: action.targetId, cause: 'hunter' },
          },
        ]);
        afterShot = shotEvent.state;
      }
      const won = endIfWon(afterShot);
      if (won !== undefined) {
        return shotEvent === undefined ? won : mergeEvents(shotEvent, won);
      }
      const words = routeAfterDeath(afterShot, state.phase.resumePhase ?? 'resolution');
      return shotEvent === undefined ? words : mergeEvents(shotEvent, words);
    }
    default:
      return { state, events: [] };
  }
}

function isPhaseComplete(state: GameState): boolean {
  return (
    state.phase.eligibleActorIds.length > 0 &&
    state.phase.eligibleActorIds.every((actorId) => state.phase.submissions[actorId] !== undefined)
  );
}

function applyAcceptedAction(state: GameState, action: GameAction): StateEvents {
  let updated: GameState = {
    ...state,
    phase: {
      ...state.phase,
      submissions: { ...state.phase.submissions, [action.actorId]: action },
    },
  };
  const extraEvents: EventDraft[] = [];

  switch (action.type) {
    case 'guard':
      updated = {
        ...updated,
        night:
          action.targetId === null
            ? { ...updated.night }
            : { ...updated.night, guardedTargetId: action.targetId },
        resources:
          action.targetId === null
            ? {
                witchHealAvailable: updated.resources.witchHealAvailable,
                witchPoisonAvailable: updated.resources.witchPoisonAvailable,
                seerChecks: updated.resources.seerChecks,
              }
            : {
                ...updated.resources,
                guardLastTargetId: action.targetId,
              },
      };
      break;
    case 'seer_check': {
      const target = playerById(updated, action.targetId) as GamePlayer & { role: Role };
      const checks = updated.resources.seerChecks[action.actorId] ?? [];
      const check = {
        round: updated.round,
        targetId: target.id,
        alignment: getAlignment(target.role),
      };
      updated = {
        ...updated,
        resources: {
          ...updated.resources,
          seerChecks: {
            ...updated.resources.seerChecks,
            [action.actorId]: [...checks, check],
          },
        },
      };
      extraEvents.push({
        kind: 'seer.result',
        visibility: { kind: 'players', playerIds: [action.actorId] },
        payload: check,
      });
      break;
    }
    case 'witch':
      updated = {
        ...updated,
        night: {
          ...updated.night,
          ...(action.useHeal && updated.night.werewolfTargetId !== undefined
            ? { healedTargetId: updated.night.werewolfTargetId }
            : {}),
          ...(action.poisonTargetId === null ? {} : { poisonedTargetId: action.poisonTargetId }),
        },
        resources: {
          ...updated.resources,
          witchHealAvailable: action.useHeal ? false : updated.resources.witchHealAvailable,
          witchPoisonAvailable:
            action.poisonTargetId === null ? updated.resources.witchPoisonAvailable : false,
        },
      };
      break;
    default:
      break;
  }

  return appendEvents(updated, [
    {
      kind: 'action.accepted',
      visibility: SERVER,
      payload: { action },
    },
    ...extraEvents,
  ]);
}

export function submitAction(state: GameState, action: GameAction): GameResult {
  if (action.type === 'wolf_explode') return explodeWolf(state, action);
  const invalid = validateAction(state, action);
  if (invalid !== undefined) return invalid;
  if (action.type === 'wolf_chat') {
    const wolves = sortedIds(livingRole(state, 'werewolf'));
    const chatted = appendEvents(state, [
      {
        kind: 'action.accepted',
        visibility: SERVER,
        payload: { action },
      },
      {
        kind: 'wolf.chat',
        visibility: { kind: 'players', playerIds: wolves },
        payload: { actorId: action.actorId, message: action.message.trim().slice(0, 500) },
      },
    ]);
    return result(chatted);
  }
  const accepted = applyAcceptedAction(state, action);
  if (!isPhaseComplete(accepted.state)) return result(accepted);
  const settled = settleCompletedPhase(accepted.state);
  return result(mergeEvents(accepted, settled));
}

function passiveAdvance(state: GameState): StateEvents {
  switch (state.phase.phase) {
    case 'dawn': {
      if (dawnWasRevealed(state)) return continueAfterDawn(state);
      // 首日先上警竞选，警长就任后再公布死讯（网易流程）。
      if (state.round === 1 && state.sheriffElectionDone !== true) {
        return enterSheriffSignup(state);
      }
      return revealDawn(state);
    }
    case 'resolution': {
      const won = endIfWon(state);
      if (won !== undefined) return won;
      const nextRound: GameState = {
        ...state,
        round: state.round + 1,
        night: {},
        pendingDeaths: [],
        pendingDeathCauses: {},
      };
      return enterNight(nextRound, 'guard');
    }
    default:
      return { state, events: [] };
  }
}

export function chooseFallbackAction(state: GameState, actorId: string): GameAction | undefined {
  if (
    !state.phase.eligibleActorIds.includes(actorId) ||
    state.phase.submissions[actorId] !== undefined
  ) {
    return undefined;
  }
  const actor = playerById(state, actorId);
  if (actor === undefined) return undefined;
  const bySeat = (ids: readonly string[]): string | undefined =>
    ids
      .map((id) => playerById(state, id))
      .filter((player): player is GamePlayer => player !== undefined)
      .sort((left, right) => left.seat - right.seat)[0]?.id;

  switch (state.phase.phase) {
    case 'role_reveal':
      return { type: 'acknowledge_role', actorId };
    case 'night_guard': {
      const targets = livingPlayers(state)
        .filter((player) => player.id !== state.resources.guardLastTargetId)
        .map((player) => player.id);
      return { type: 'guard', actorId, targetId: bySeat(targets) ?? null };
    }
    case 'night_werewolves': {
      const targets = livingPlayers(state)
        .filter((player) => player.role !== 'werewolf')
        .map((player) => player.id);
      return { type: 'werewolf_vote', actorId, targetId: bySeat(targets) ?? null };
    }
    case 'night_seer': {
      const targets = livingPlayers(state)
        .filter((player) => player.id !== actorId)
        .map((player) => player.id);
      const targetId = bySeat(targets);
      return targetId === undefined ? undefined : { type: 'seer_check', actorId, targetId };
    }
    case 'night_witch':
      return { type: 'witch', actorId, useHeal: false, poisonTargetId: null };
    case 'last_words':
    case 'discussion':
      return { type: 'finish_speech', actorId };
    case 'voting': {
      const targets = livingPlayers(state)
        .filter(
          (player) =>
            player.id !== actorId &&
            (state.phase.candidates === undefined || state.phase.candidates.includes(player.id)),
        )
        .map((player) => player.id);
      return { type: 'day_vote', actorId, targetId: bySeat(targets) ?? null };
    }
    case 'hunter_shot':
      return { type: 'hunter_shot', actorId, targetId: null };
    case 'sheriff_signup':
      return {
        type: 'sheriff_run',
        actorId,
        run: actor.role === 'seer' || actor.role === 'werewolf',
      };
    case 'sheriff_campaign':
      return { type: 'finish_speech', actorId };
    case 'sheriff_vote': {
      const candidates = state.phase.candidates ?? [];
      return { type: 'sheriff_vote', actorId, targetId: bySeat(candidates) ?? null };
    }
    case 'sheriff_badge': {
      const heirs = livingPlayers(state)
        .filter((player) => player.id !== actorId)
        .map((player) => player.id);
      return { type: 'sheriff_badge', actorId, targetId: bySeat(heirs) ?? null };
    }
    case 'sheriff_order':
      return {
        type: 'sheriff_order',
        actorId,
        direction: (actor.seat + state.round) % 2 === 0 ? 'left' : 'right',
      };
    default:
      return undefined;
  }
}

export function advancePhase(state: GameState, reason: PhaseAdvanceReason = 'timeout'): GameResult {
  if (state.phase.phase === 'ended') {
    return failure('GAME_ENDED', 'The game is already over.');
  }
  const expected = expectedActionType(state.phase.phase);
  const marker = appendEvents(state, [
    {
      kind: 'phase.force_advanced',
      visibility: SERVER,
      payload: { reason, mode: expected === undefined ? 'passive' : 'fallbacks' },
    },
  ]);
  if (expected === undefined) {
    const advanced = passiveAdvance(marker.state);
    if (advanced.events.length === 0) {
      return failure('WRONG_PHASE', `Phase ${state.phase.phase} cannot be advanced.`);
    }
    return result(mergeEvents(marker, advanced));
  }

  let current = marker.state;
  let events = [...marker.events];
  const originalPhaseId = state.phase.id;
  while (current.phase.id === originalPhaseId) {
    const missing = current.phase.eligibleActorIds.find(
      (actorId) => current.phase.submissions[actorId] === undefined,
    );
    if (missing === undefined) break;
    const fallback = chooseFallbackAction(current, missing);
    if (fallback === undefined) {
      return failure('INVALID_CONFIGURATION', `No legal fallback exists for ${missing}.`);
    }
    const submitted = submitAction(current, fallback);
    if (!submitted.ok) return submitted;
    current = submitted.state;
    events = [...events, ...submitted.events];
  }
  return { ok: true, state: current, events };
}

export const resolvePhaseWithFallbacks = advancePhase;
