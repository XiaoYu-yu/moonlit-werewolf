import type {
  GameAction,
  GamePreset,
  GameResult,
  GameState,
  PlayerInput,
  Role,
} from '@werewolf/contracts';
import { describe, expect, it } from 'vitest';

import {
  advancePhase,
  createGame,
  getPresetRoles,
  getPrivateView,
  getPublicView,
  getVisibleEventLog,
  replayGame,
  startGame,
  submitAction,
} from './index.js';

function players(count: number): readonly PlayerInput[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    seat: index + 1,
    name: `Player ${index + 1}`,
    kind: index === 0 ? 'human' : 'ai',
  }));
}

function unwrap(result: GameResult): GameState {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.state;
}

function create(preset: GamePreset, seed = 42): GameState {
  return unwrap(
    createGame({
      gameId: `game-${preset}`,
      preset,
      seed,
      players: players(preset),
    }),
  );
}

const roles6: Readonly<Record<string, Role>> = {
  p1: 'werewolf',
  p2: 'werewolf',
  p3: 'seer',
  p4: 'witch',
  p5: 'villager',
  p6: 'villager',
};

const roles9: Readonly<Record<string, Role>> = {
  p1: 'werewolf',
  p2: 'werewolf',
  p3: 'werewolf',
  p4: 'seer',
  p5: 'witch',
  p6: 'hunter',
  p7: 'villager',
  p8: 'villager',
  p9: 'villager',
};

const roles12: Readonly<Record<string, Role>> = {
  p1: 'werewolf',
  p2: 'werewolf',
  p3: 'werewolf',
  p4: 'werewolf',
  p5: 'seer',
  p6: 'witch',
  p7: 'hunter',
  p8: 'guard',
  p9: 'villager',
  p10: 'villager',
  p11: 'villager',
  p12: 'villager',
};

function started(preset: GamePreset, assignments: Readonly<Record<string, Role>>): GameState {
  return unwrap(startGame(create(preset), { roleAssignments: assignments }));
}

function send(state: GameState, action: GameAction): GameState {
  return unwrap(submitAction(state, action));
}

/** 从 dawn 推进到天亮后的第一个可行动阶段（死讯公布会停留一个 dawn 阶段）。 */
function toDay(state: GameState): GameState {
  let current = state;
  let guard = 0;
  while (current.phase.phase === 'dawn' && guard < 3) {
    current = unwrap(advancePhase(current));
    guard += 1;
  }
  return current;
}

function acknowledgeAll(state: GameState): GameState {
  let current = state;
  for (const player of state.players) {
    current = send(current, { type: 'acknowledge_role', actorId: player.id });
  }
  return current;
}

function finishCurrentSpeechesUntilVoting(state: GameState): GameState {
  let current = state;
  const speechish = [
    'discussion',
    'last_words',
    'sheriff_signup',
    'sheriff_campaign',
    'sheriff_vote',
    'sheriff_order',
    'dawn',
  ];
  while (speechish.includes(current.phase.phase)) {
    if (current.phase.phase === 'dawn') {
      current = unwrap(advancePhase(current));
      continue;
    }
    const actorId = current.phase.eligibleActorIds.find(
      (id) => current.phase.submissions[id] === undefined,
    );
    if (actorId === undefined) throw new Error('Speech phase had no speaker.');
    if (current.phase.phase === 'sheriff_signup') {
      current = send(current, { type: 'sheriff_run', actorId, run: false });
    } else if (current.phase.phase === 'sheriff_vote') {
      current = send(current, { type: 'sheriff_vote', actorId, targetId: null });
    } else if (current.phase.phase === 'sheriff_order') {
      current = send(current, { type: 'sheriff_order', actorId, direction: 'left' });
    } else {
      current = send(current, { type: 'finish_speech', actorId });
    }
  }
  return current;
}

/** 首夜狼人空刀、无人死亡，推进到第一天的放逐投票。 */
function noKillFirstNight9(): GameState {
  let state = acknowledgeAll(started(9, roles9));
  for (const wolf of ['p1', 'p2', 'p3']) {
    state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: null });
  }
  state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
  state = send(state, {
    type: 'witch',
    actorId: 'p5',
    useHeal: false,
    poisonTargetId: null,
  });
  expect(state.phase.phase).toBe('dawn');
  state = toDay(state);
  return finishCurrentSpeechesUntilVoting(state);
}

describe('configuration and deterministic setup', () => {
  it('exposes the exact 6/9/12 player role presets', () => {
    expect(getPresetRoles(6)).toEqual([
      'werewolf',
      'werewolf',
      'seer',
      'witch',
      'villager',
      'villager',
    ]);
    expect(getPresetRoles(9)).toHaveLength(9);
    expect(getPresetRoles(9).filter((role) => role === 'werewolf')).toHaveLength(3);
    expect(getPresetRoles(12)).toContain('guard');
    expect(getPresetRoles(12).filter((role) => role === 'villager')).toHaveLength(4);
  });

  it('rejects malformed rooms and role distributions', () => {
    const invalidRoom = createGame({
      gameId: 'bad',
      preset: 6,
      seed: 1,
      players: players(5),
    });
    expect(invalidRoom).toMatchObject({
      ok: false,
      error: { code: 'INVALID_CONFIGURATION' },
    });

    const invalidStart = startGame(create(6), {
      roleAssignments: { ...roles6, p6: 'seer' },
    });
    expect(invalidStart).toMatchObject({
      ok: false,
      error: { code: 'INVALID_CONFIGURATION' },
    });
  });

  it('assigns the same roles for the same seed', () => {
    const first = unwrap(startGame(create(9, 800)));
    const second = unwrap(startGame(create(9, 800)));
    expect(first.players.map((player) => player.role)).toEqual(
      second.players.map((player) => player.role),
    );
  });
});

describe('actions, phase authority and privacy', () => {
  it('rejects wrong-phase, invalid-target, duplicate, and ineligible actions', () => {
    let state = started(6, roles6);
    expect(
      submitAction(state, { type: 'seer_check', actorId: 'p3', targetId: 'p1' }),
    ).toMatchObject({ ok: false, error: { code: 'WRONG_PHASE' } });

    state = send(state, { type: 'acknowledge_role', actorId: 'p1' });
    expect(submitAction(state, { type: 'acknowledge_role', actorId: 'p1' })).toMatchObject({
      ok: false,
      error: { code: 'DUPLICATE_ACTION' },
    });

    state = acknowledgeAll(unwrap(startGame(create(6, 99), { roleAssignments: roles6 })));
    expect(
      submitAction(state, { type: 'werewolf_vote', actorId: 'p1', targetId: 'p2' }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_TARGET' } });
    expect(
      submitAction(state, { type: 'werewolf_vote', actorId: 'p5', targetId: 'p1' }),
    ).toMatchObject({ ok: false, error: { code: 'ACTOR_NOT_ELIGIBLE' } });
  });

  it('keeps roles and secret events out of the public view', () => {
    let state = acknowledgeAll(started(6, roles6));
    state = send(state, { type: 'werewolf_vote', actorId: 'p1', targetId: 'p5' });
    state = send(state, { type: 'werewolf_vote', actorId: 'p2', targetId: 'p5' });
    state = send(state, { type: 'seer_check', actorId: 'p3', targetId: 'p1' });

    expect(getPublicView(state).players.every((player) => player.revealedRole === undefined)).toBe(
      true,
    );
    expect(getVisibleEventLog(state).some((event) => event.kind === 'seer.result')).toBe(false);
    expect(getVisibleEventLog(state, 'p3').some((event) => event.kind === 'seer.result')).toBe(
      true,
    );
    expect(getPublicView(state).currentActorIds).toEqual([]);
    expect(
      getVisibleEventLog(state).some(
        (event) =>
          event.kind === 'phase.changed' && Object.hasOwn(event.payload, 'eligibleActorIds'),
      ),
    ).toBe(false);
    expect(getPrivateView(state, 'p3')?.seerChecks).toEqual([
      { round: 1, targetId: 'p1', alignment: 'werewolves' },
    ]);
    expect(getPrivateView(state, 'p1')?.werewolfTeamIds).toEqual(['p1', 'p2']);
  });

  it('makes dead-role night schedules indistinguishable in the public view', () => {
    const eliminatedIds = new Set(['p5', 'p6', 'p8']);
    const base = started(12, roles12);
    const commonPlayers = base.players.map((player) =>
      eliminatedIds.has(player.id)
        ? {
            ...player,
            alive: false,
            death: { round: 1, cause: 'werewolves' as const },
          }
        : player,
    );
    const skippedSpecialRoles: GameState = {
      ...base,
      round: 2,
      players: commonPlayers,
      phase: {
        id: '2:night_werewolves:secret',
        phase: 'night_werewolves',
        eligibleActorIds: ['p1', 'p2', 'p3', 'p4'],
        submissions: {},
      },
    };
    const livingGuard: GameState = {
      ...skippedSpecialRoles,
      players: commonPlayers.map((player) =>
        player.id === 'p8'
          ? { ...player, role: 'villager' as const }
          : player.id === 'p9'
            ? { ...player, role: 'guard' as const }
            : player,
      ),
      phase: {
        id: '2:night_guard:secret',
        phase: 'night_guard',
        eligibleActorIds: ['p9'],
        submissions: {},
      },
    };

    expect(getPublicView(skippedSpecialRoles)).toEqual(getPublicView(livingGuard));
    expect(getPublicView(skippedSpecialRoles)).toMatchObject({
      phase: 'night',
      phaseId: '2:night',
      currentActorIds: [],
    });
  });
});

describe('night role interactions', () => {
  it('makes a same-night guard plus heal kill the werewolf victim', () => {
    let state = acknowledgeAll(started(12, roles12));
    state = send(state, { type: 'guard', actorId: 'p8', targetId: 'p9' });
    for (const wolf of ['p1', 'p2', 'p3', 'p4']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: 'p9' });
    }
    state = send(state, { type: 'seer_check', actorId: 'p5', targetId: 'p1' });
    state = send(state, {
      type: 'witch',
      actorId: 'p6',
      useHeal: true,
      poisonTargetId: null,
    });
    expect(state.phase.phase).toBe('dawn');
    expect(state.players.find((player) => player.id === 'p9')?.alive).toBe(false);
    expect(state.players.find((player) => player.id === 'p9')?.death?.cause).toBe('werewolves');
  });

  it('does not let a poison-killed hunter shoot', () => {
    let state = acknowledgeAll(started(9, roles9));
    for (const wolf of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: 'p7' });
    }
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    state = send(state, {
      type: 'witch',
      actorId: 'p5',
      useHeal: false,
      poisonTargetId: 'p6',
    });
    state = toDay(state);
    // 首日先上警：无人上警，警徽流失后才公布死讯。
    expect(state.phase.phase).toBe('sheriff_signup');
    // 上警期间首夜死者仍显示为存活，不通过行动名单泄露。
    expect(getPublicView(state).players.find((player) => player.id === 'p7')?.alive).toBe(true);
    expect(
      getPublicView(state).players.find((player) => player.id === 'p7')?.revealedRole,
    ).toBeUndefined();
    expect(getPublicView(state).deaths).toEqual([]);
    for (const actorId of state.phase.eligibleActorIds) {
      state = send(state, { type: 'sheriff_run', actorId, run: false });
    }
    expect(state.sheriffId).toBeUndefined();
    expect(state.eventLog.some((event) => event.kind === 'dawn.revealed')).toBe(true);
    expect(state.phase.phase).toBe('dawn');
    expect(getPublicView(state).players.find((player) => player.id === 'p7')?.alive).toBe(false);
    state = toDay(state);
    expect(state.phase.phase).toBe('last_words');
    expect(state.phase.eligibleActorIds[0]).toBe('p7');
    expect(state.eventLog.some((event) => event.kind === 'hunter_shot')).toBe(false);
    expect(state.players.find((player) => player.id === 'p7')?.death?.cause).toBe('werewolves');
    expect(state.players.find((player) => player.id === 'p6')?.death?.cause).toBe('witch_poison');
  });

  it('resolves a tied werewolf vote by picking one tied target deterministically', () => {
    const run = () => {
      let state = acknowledgeAll(started(9, roles9));
      state = send(state, { type: 'werewolf_vote', actorId: 'p1', targetId: 'p7' });
      state = send(state, { type: 'werewolf_vote', actorId: 'p2', targetId: 'p8' });
      state = send(state, { type: 'werewolf_vote', actorId: 'p3', targetId: null });
      state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
      state = send(state, {
        type: 'witch',
        actorId: 'p5',
        useHeal: false,
        poisonTargetId: null,
      });
      return state;
    };
    const state = run();
    expect(['p7', 'p8']).toContain(state.night.werewolfTargetId);
    expect(state.pendingDeaths).toEqual([state.night.werewolfTargetId]);
    expect(run().night.werewolfTargetId).toBe(state.night.werewolfTargetId);
  });

  it('enforces guard consecutive-target and witch self-save restrictions', () => {
    let state = acknowledgeAll(started(12, roles12));
    state = send(state, { type: 'guard', actorId: 'p8', targetId: 'p9' });
    state = {
      ...state,
      round: 2,
      phase: {
        id: '2:night_guard:test',
        phase: 'night_guard',
        eligibleActorIds: ['p8'],
        submissions: {},
      },
    };
    expect(submitAction(state, { type: 'guard', actorId: 'p8', targetId: 'p9' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TARGET' },
    });

    const skipped = send(state, { type: 'guard', actorId: 'p8', targetId: null });
    const followingNight: GameState = {
      ...skipped,
      round: 3,
      phase: {
        id: '3:night_guard:test',
        phase: 'night_guard',
        eligibleActorIds: ['p8'],
        submissions: {},
      },
    };
    expect(
      submitAction(followingNight, { type: 'guard', actorId: 'p8', targetId: 'p9' }),
    ).toMatchObject({ ok: true });

    const witchTurn: GameState = {
      ...state,
      night: { werewolfTargetId: 'p6' },
      phase: {
        id: '2:night_witch:test',
        phase: 'night_witch',
        eligibleActorIds: ['p6'],
        submissions: {},
      },
    };
    expect(
      submitAction(witchTurn, {
        type: 'witch',
        actorId: 'p6',
        useHeal: true,
        poisonTargetId: null,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_TARGET' } });
  });
});

describe('day voting and victory', () => {
  it('runs one restricted runoff and eliminates nobody on a second tie', () => {
    let state = noKillFirstNight9();
    expect(state.phase.phase).toBe('voting');
    const firstVotes: Readonly<Record<string, string | null>> = {
      p1: 'p7',
      p2: 'p7',
      p3: 'p7',
      p4: 'p8',
      p5: 'p8',
      p6: 'p8',
      p7: null,
      p8: null,
      p9: null,
    };
    for (const [actorId, targetId] of Object.entries(firstVotes)) {
      state = send(state, { type: 'day_vote', actorId, targetId });
    }
    // 平票：平票者 PK 发言后再投一轮。
    expect(state.phase.phase).toBe('discussion');
    expect(state.phase.voteRound).toBe(2);
    expect(state.phase.candidates).toEqual(['p7', 'p8']);
    expect(state.phase.speakerQueue).toEqual(['p7', 'p8']);
    const resolved = state.eventLog.find((event) => event.kind === 'vote.resolved');
    expect(resolved?.payload.tally).toEqual({ p7: 3, p8: 3 });
    expect(resolved?.payload.votes).toHaveLength(9);
    state = finishCurrentSpeechesUntilVoting(state);
    expect(state.phase.phase).toBe('voting');
    expect(state.phase.voteRound).toBe(2);
    expect(state.phase.candidates).toEqual(['p7', 'p8']);
    expect(submitAction(state, { type: 'day_vote', actorId: 'p1', targetId: 'p9' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TARGET' },
    });

    const runoff: Readonly<Record<string, string | null>> = {
      p1: 'p7',
      p2: 'p7',
      p3: 'p8',
      p4: 'p8',
      p5: null,
      p6: null,
      p7: null,
      p8: null,
      p9: null,
    };
    for (const [actorId, targetId] of Object.entries(runoff)) {
      state = send(state, { type: 'day_vote', actorId, targetId });
    }
    expect(state.phase.phase).toBe('resolution');
    expect(state.players.every((player) => player.alive)).toBe(true);
  });

  it('declares good victorious when the final werewolf is voted out', () => {
    let state = noKillFirstNight9();
    state = {
      ...state,
      players: state.players.map((player) =>
        player.id === 'p2' || player.id === 'p3'
          ? {
              ...player,
              alive: false,
              death: { round: 1, cause: 'hunter' as const },
            }
          : player,
      ),
    };
    for (const actor of state.phase.eligibleActorIds) {
      state = send(state, {
        type: 'day_vote',
        actorId: actor,
        targetId: actor === 'p1' ? null : 'p1',
      });
    }
    expect(state.phase.phase).toBe('ended');
    expect(state.winner).toBe('good');
    expect(getPublicView(state).players.every((player) => player.revealedRole !== undefined)).toBe(
      true,
    );
  });

  it('declares werewolves victorious when either good role edge is gone', () => {
    let state = acknowledgeAll(started(6, roles6));
    state = {
      ...state,
      players: state.players.map((player) =>
        player.role === 'villager'
          ? {
              ...player,
              alive: false,
              death: { round: 1, cause: 'werewolves' as const },
            }
          : player,
      ),
      pendingDeaths: ['p5', 'p6'],
      pendingDeathCauses: { p5: 'werewolves', p6: 'werewolves' },
      sheriffElectionDone: true,
      phase: {
        id: 'test-dawn',
        phase: 'dawn',
        eligibleActorIds: [],
        submissions: {},
      },
    };
    state = toDay(state);
    expect(state.phase.phase).toBe('ended');
    expect(state.winner).toBe('werewolves');
  });
});

describe('fallbacks and replay', () => {
  it('uses deterministic legal fallbacks to prevent a timed-out phase from blocking', () => {
    const initial = started(6, roles6);
    const first = unwrap(advancePhase(initial, 'timeout'));
    const second = unwrap(advancePhase(started(6, roles6), 'timeout'));
    expect(first.phase.phase).toBe('night_werewolves');
    expect(first.eventLog.filter((event) => event.kind === 'action.accepted')).toEqual(
      second.eventLog.filter((event) => event.kind === 'action.accepted'),
    );
  });

  it('replays command events to the same authoritative state', () => {
    let state = acknowledgeAll(started(6, roles6));
    state = send(state, { type: 'werewolf_vote', actorId: 'p1', targetId: 'p5' });
    state = send(state, { type: 'werewolf_vote', actorId: 'p2', targetId: 'p5' });
    state = send(state, { type: 'seer_check', actorId: 'p3', targetId: 'p1' });
    state = send(state, {
      type: 'witch',
      actorId: 'p4',
      useHeal: true,
      poisonTargetId: null,
    });
    state = unwrap(advancePhase(state));

    const replayed = unwrap(replayGame(state.eventLog));
    expect(replayed).toEqual(state);
  });

  it('rejects an event log with no creation record', () => {
    expect(replayGame([])).toMatchObject({
      ok: false,
      error: { code: 'INVALID_EVENT_LOG' },
    });
  });
});

describe('sheriff election, badge and wolf chat', () => {
  function nightNoKill(): GameState {
    let state = acknowledgeAll(started(9, roles9));
    for (const wolf of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: null });
    }
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    state = send(state, { type: 'witch', actorId: 'p5', useHeal: false, poisonTargetId: null });
    return toDay(state);
  }

  function electSheriffP4(): GameState {
    let state = nightNoKill();
    expect(state.phase.phase).toBe('sheriff_signup');
    for (const player of state.players) {
      state = send(state, {
        type: 'sheriff_run',
        actorId: player.id,
        run: player.id === 'p1' || player.id === 'p4',
      });
    }
    expect(state.phase.phase).toBe('sheriff_campaign');
    while (state.phase.phase === 'sheriff_campaign') {
      const actorId = state.phase.eligibleActorIds[0] as string;
      state = send(state, { type: 'finish_speech', actorId });
    }
    expect(state.phase.phase).toBe('sheriff_vote');
    for (const voter of state.phase.eligibleActorIds) {
      state = send(state, { type: 'sheriff_vote', actorId: voter, targetId: 'p4' });
    }
    expect(state.sheriffId).toBe('p4');
    // 警长就任后先公布死讯（平安夜），再由警长决定发言方向。
    expect(state.eventLog.some((event) => event.kind === 'dawn.revealed')).toBe(true);
    expect(state.phase.phase).toBe('dawn');
    state = toDay(state);
    expect(state.phase.phase).toBe('sheriff_order');
    expect(state.phase.eligibleActorIds).toEqual(['p4']);
    state = send(state, { type: 'sheriff_order', actorId: 'p4', direction: 'left' });
    expect(state.phase.phase).toBe('discussion');
    // 警左：从警长下一位（座位号递增）开始，警长最后发言。
    expect(state.phase.speakerQueue).toEqual([
      'p5',
      'p6',
      'p7',
      'p8',
      'p9',
      'p1',
      'p2',
      'p3',
      'p4',
    ]);
    return state;
  }

  it('elects a sheriff and lets the 1.5 badge vote break a day tie', () => {
    let state = electSheriffP4();
    while (state.phase.phase === 'discussion') {
      const actorId = state.phase.eligibleActorIds[0] as string;
      state = send(state, { type: 'finish_speech', actorId });
    }
    expect(state.phase.phase).toBe('voting');
    const votes: Readonly<Record<string, string | null>> = {
      p1: null,
      p2: 'p7',
      p3: 'p8',
      p4: 'p7',
      p5: 'p8',
      p6: 'p7',
      p7: null,
      p8: null,
      p9: null,
    };
    for (const voter of state.phase.eligibleActorIds) {
      state = send(state, { type: 'day_vote', actorId: voter, targetId: votes[voter] ?? null });
    }
    const resolved = state.eventLog.find(
      (event) => event.kind === 'vote.resolved' && event.payload.scope !== 'sheriff',
    );
    expect(resolved?.payload.eliminatedId).toBe('p7');
    expect(resolved?.payload.voteRound).toBe(1);
    expect(resolved?.payload.tally).toEqual({ p7: 3.5, p8: 2 });
  });

  it('routes a dying sheriff through badge transfer before last words', () => {
    let state = electSheriffP4();
    while (state.phase.phase === 'discussion') {
      const actorId = state.phase.eligibleActorIds[0] as string;
      state = send(state, { type: 'finish_speech', actorId });
    }
    for (const voter of state.phase.eligibleActorIds) {
      state = send(state, { type: 'day_vote', actorId: voter, targetId: null });
    }
    state = unwrap(advancePhase(state));
    expect(state.round).toBe(2);
    state = send(state, { type: 'werewolf_vote', actorId: 'p1', targetId: 'p4' });
    state = send(state, { type: 'werewolf_vote', actorId: 'p2', targetId: 'p4' });
    state = send(state, { type: 'werewolf_vote', actorId: 'p3', targetId: 'p4' });
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    state = send(state, { type: 'witch', actorId: 'p5', useHeal: false, poisonTargetId: null });
    state = toDay(state);
    expect(state.phase.phase).toBe('sheriff_badge');
    state = send(state, { type: 'sheriff_badge', actorId: 'p4', targetId: 'p2' });
    expect(state.sheriffId).toBe('p2');
    // 第二天夜死没有遗言：移交警徽后直接进入发言。
    expect(state.phase.phase).toBe('discussion');
    expect(state.phase.speakerQueue?.at(-1)).toBe('p2');
  });

  it('reverses the sheriff speech order on the following day', () => {
    let state = electSheriffP4();
    state = finishCurrentSpeechesUntilVoting(state);
    for (const voter of state.phase.eligibleActorIds) {
      state = send(state, { type: 'day_vote', actorId: voter, targetId: null });
    }
    state = unwrap(advancePhase(state));
    expect(state.round).toBe(2);
    for (const wolf of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: null });
    }
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    state = send(state, { type: 'witch', actorId: 'p5', useHeal: false, poisonTargetId: null });
    state = toDay(state);
    expect(state.phase.phase).toBe('discussion');
    expect(state.speechDirection).toBe('right');
    expect(state.phase.speakerQueue).toEqual([
      'p3',
      'p2',
      'p1',
      'p9',
      'p8',
      'p7',
      'p6',
      'p5',
      'p4',
    ]);
  });

  it('lets candidates withdraw and elects the last remaining candidate directly', () => {
    let state = nightNoKill();
    for (const player of state.players) {
      state = send(state, {
        type: 'sheriff_run',
        actorId: player.id,
        run: player.id === 'p1' || player.id === 'p2' || player.id === 'p4',
      });
    }
    expect(state.phase.phase).toBe('sheriff_campaign');
    expect(state.phase.eligibleActorIds).toEqual(['p1']);
    state = send(state, { type: 'sheriff_run', actorId: 'p1', run: false });
    expect(state.eventLog.some((event) => event.kind === 'sheriff.withdraw')).toBe(true);
    expect(state.phase.phase).toBe('sheriff_campaign');
    expect(state.phase.candidates).toEqual(['p2', 'p4']);
    expect(state.phase.eligibleActorIds).toEqual(['p2']);
    state = send(state, { type: 'sheriff_run', actorId: 'p2', run: false });
    expect(state.sheriffId).toBe('p4');
    expect(state.eventLog.some((event) => event.kind === 'sheriff.elected')).toBe(true);
    expect(state.eventLog.some((event) => event.kind === 'vote.resolved')).toBe(false);
    state = toDay(state);
    expect(state.phase.phase).toBe('sheriff_order');
  });

  it('elects a lone candidate without a vote', () => {
    let state = nightNoKill();
    for (const player of state.players) {
      state = send(state, { type: 'sheriff_run', actorId: player.id, run: player.id === 'p4' });
    }
    expect(state.sheriffId).toBe('p4');
    state = toDay(state);
    expect(state.phase.phase).toBe('sheriff_order');
  });

  it('lets a wolf explode during discussion, reveal its role and skip to night', () => {
    let state = electSheriffP4();
    expect(getPrivateView(state, 'p1')?.legalActions).toContain('wolf_explode');
    state = send(state, { type: 'wolf_explode', actorId: 'p1' });
    expect(state.players.find((player) => player.id === 'p1')?.death).toEqual({
      round: 1,
      cause: 'explode',
    });
    expect(getPublicView(state).players.find((player) => player.id === 'p1')?.revealedRole).toBe(
      'werewolf',
    );
    expect(getPublicView(state).deaths.find((death) => death.playerId === 'p1')?.cause).toBe(
      'explode',
    );
    expect(state.phase.phase).toBe('last_words');
    expect(state.phase.eligibleActorIds).toEqual(['p1']);
    state = send(state, { type: 'finish_speech', actorId: 'p1' });
    expect(state.phase.phase).toBe('resolution');
    state = unwrap(advancePhase(state));
    expect(state.round).toBe(2);
    expect(state.phase.phase).toBe('night_werewolves');
    expect(replayGame(state.eventLog)).toMatchObject({ ok: true });
  });

  it('swallows the badge when a wolf explodes during the election', () => {
    let state = nightNoKill();
    state = send(state, { type: 'wolf_explode', actorId: 'p2' });
    expect(state.sheriffElectionDone).toBe(true);
    expect(state.sheriffId).toBeUndefined();
    expect(state.eventLog.find((event) => event.kind === 'sheriff.elected')?.payload).toEqual({
      sheriffId: null,
      swallowed: true,
    });
    expect(state.phase.phase).toBe('last_words');
    expect(state.phase.eligibleActorIds).toEqual(['p2']);
    state = send(state, { type: 'finish_speech', actorId: 'p2' });
    state = unwrap(advancePhase(state));
    expect(state.round).toBe(2);
  });

  it('rejects explosion from non-wolves and during voting', () => {
    let state = nightNoKill();
    expect(submitAction(state, { type: 'wolf_explode', actorId: 'p4' })).toMatchObject({
      ok: false,
      error: { code: 'ROLE_FORBIDDEN' },
    });
    state = finishCurrentSpeechesUntilVoting(state);
    expect(state.phase.phase).toBe('voting');
    expect(submitAction(state, { type: 'wolf_explode', actorId: 'p1' })).toMatchObject({
      ok: false,
      error: { code: 'WRONG_PHASE' },
    });
  });

  it('gives no last words to hunter victims or to night deaths after night one', () => {
    let state = noKillFirstNight9();
    for (const voter of state.phase.eligibleActorIds) {
      state = send(state, {
        type: 'day_vote',
        actorId: voter,
        targetId: voter === 'p6' ? null : 'p6',
      });
    }
    expect(state.phase.phase).toBe('hunter_shot');
    state = send(state, { type: 'hunter_shot', actorId: 'p6', targetId: 'p8' });
    // 被放逐的猎人有遗言，被枪带走的 8 号没有遗言。
    expect(state.phase.phase).toBe('last_words');
    expect(state.phase.speakerQueue).toEqual(['p6']);
    state = finishCurrentSpeechesUntilVoting(state);
    state = unwrap(advancePhase(state));
    expect(state.round).toBe(2);
    for (const wolf of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: 'p7' });
    }
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    state = send(state, { type: 'witch', actorId: 'p5', useHeal: false, poisonTargetId: null });
    state = toDay(state);
    // 第二天夜死没有遗言，直接进入发言（从死者下一位开始）。
    expect(
      state.eventLog.some((event) => event.kind === 'dawn.revealed' && event.round === 2),
    ).toBe(true);
    expect(state.phase.phase).toBe('discussion');
    // 死者 7 号下一位（8 号已被枪带走）→ 从 9 号开始。
    expect(state.phase.speakerQueue?.[0]).toBe('p9');
    expect(state.players.find((player) => player.id === 'p7')?.alive).toBe(false);
  });

  it('hides the kill target from the witch once the heal is used', () => {
    let state = acknowledgeAll(started(9, roles9));
    for (const wolf of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: 'p7' });
    }
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    expect(getPrivateView(state, 'p5')?.witch?.werewolfVictimId).toBe('p7');
    state = send(state, { type: 'witch', actorId: 'p5', useHeal: true, poisonTargetId: null });
    expect(state.pendingDeaths).toEqual([]);
    state = toDay(state);
    state = finishCurrentSpeechesUntilVoting(state);
    for (const voter of state.phase.eligibleActorIds) {
      state = send(state, { type: 'day_vote', actorId: voter, targetId: null });
    }
    state = unwrap(advancePhase(state));
    for (const wolf of ['p1', 'p2', 'p3']) {
      state = send(state, { type: 'werewolf_vote', actorId: wolf, targetId: 'p8' });
    }
    state = send(state, { type: 'seer_check', actorId: 'p4', targetId: 'p1' });
    expect(getPrivateView(state, 'p5')?.witch).toEqual({
      healAvailable: false,
      poisonAvailable: true,
    });
    expect(getPrivateView(state, 'p5')?.witch?.werewolfVictimId).toBeUndefined();
  });

  it('keeps wolf chat wolf-only and non-blocking', () => {
    let state = acknowledgeAll(started(9, roles9));
    // 9 人局无守卫，直接进入狼人夜。
    expect(state.phase.phase).toBe('night_werewolves');
    const chatted = unwrap(
      submitAction(state, { type: 'wolf_chat', actorId: 'p1', message: '今晚刀7号。' }),
    );
    expect(chatted.phase.phase).toBe('night_werewolves');
    expect(chatted.phase.submissions).toEqual({});
    const chatEvent = chatted.eventLog.at(-1);
    expect(chatEvent?.kind).toBe('wolf.chat');
    expect(chatEvent?.visibility).toEqual({ kind: 'players', playerIds: ['p1', 'p2', 'p3'] });
    expect(
      submitAction(state, { type: 'wolf_chat', actorId: 'p4', message: '我是好人' }),
    ).toMatchObject({ ok: false, error: { code: 'ROLE_FORBIDDEN' } });
  });
});
