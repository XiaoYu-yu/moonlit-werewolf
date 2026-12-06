import type {
  GameAction,
  GameEvent,
  GamePhase,
  GamePlayer,
  GameState,
  PrivatePlayerState,
  PublicDeath,
  PublicGamePhase,
  PublicRoomState,
} from '@werewolf/contracts';

import { chooseFallbackAction } from './engine.js';
import { getAlignment } from './presets.js';

function toPublicPhase(phase: GamePhase): PublicGamePhase {
  switch (phase) {
    case 'night_guard':
    case 'night_werewolves':
    case 'night_seer':
    case 'night_witch':
      return 'night';
    default:
      return phase;
  }
}

export function getPublicView(state: GameState): PublicRoomState {
  const ended = state.phase.phase === 'ended';
  const publicPhase = toPublicPhase(state.phase.phase);
  const actorIdsArePublic = [
    'role_reveal',
    'last_words',
    'sheriff_signup',
    'sheriff_campaign',
    'sheriff_vote',
    'sheriff_badge',
    'sheriff_order',
    'discussion',
    'voting',
    'hunter_shot',
  ].includes(state.phase.phase);
  // 首日先上警、后公布死讯：死讯公布前，夜晚死亡在公开视图中仍然“存活”，避免通过行动名单泄露。
  const revealed = state.eventLog.some(
    (event) => event.kind === 'dawn.revealed' && event.round === state.round,
  );
  const hiddenDeath = (player: GamePlayer): boolean =>
    !revealed &&
    player.death !== undefined &&
    player.death.round === state.round &&
    player.death.cause !== 'explode' &&
    player.death.cause !== 'vote' &&
    player.death.cause !== 'hunter';
  const hiddenIds = state.players.filter(hiddenDeath).map((player) => player.id);
  const deaths: PublicDeath[] = state.players
    .filter((player) => player.death !== undefined && !hiddenDeath(player))
    .map((player) => {
      const death = player.death;
      if (death === undefined) throw new Error('Unreachable death mapping.');
      const publicCause =
        death.cause === 'vote' || death.cause === 'hunter' || death.cause === 'explode';
      return {
        playerId: player.id,
        round: death.round,
        ...(publicCause ? { cause: death.cause } : {}),
      };
    });
  const currentActorIds = actorIdsArePublic ? [...state.phase.eligibleActorIds] : [];
  if (
    hiddenIds.length > 0 &&
    (state.phase.phase === 'sheriff_signup' || state.phase.phase === 'sheriff_vote')
  ) {
    currentActorIds.push(...hiddenIds);
    currentActorIds.sort();
  }
  return {
    gameId: state.gameId,
    preset: state.preset,
    round: state.round,
    phase: publicPhase,
    phaseId: publicPhase === 'night' ? `${state.round}:night` : state.phase.id,
    players: state.players.map((player) => ({
      id: player.id,
      seat: player.seat,
      name: player.name,
      kind: player.kind,
      alive: hiddenDeath(player) ? true : player.alive,
      ...(ended && player.role !== undefined
        ? { revealedRole: player.role }
        : player.death?.cause === 'explode' && player.role !== undefined
          ? { revealedRole: player.role }
          : {}),
    })),
    deaths,
    currentActorIds,
    ...(state.phase.voteRound === undefined ? {} : { voteRound: state.phase.voteRound }),
    ...(state.phase.candidates === undefined ? {} : { voteCandidates: state.phase.candidates }),
    ...(state.phase.speakerQueue === undefined || !actorIdsArePublic
      ? {}
      : { speakerQueue: state.phase.speakerQueue }),
    ...(state.speechDirection === undefined ? {} : { speechDirection: state.speechDirection }),
    ...(state.sheriffId === undefined ? {} : { sheriffId: state.sheriffId }),
    ...(state.winner === undefined ? {} : { winner: state.winner }),
  };
}

function legalTargetsFromFallbackShape(state: GameState, playerId: string): readonly string[] {
  const actor = state.players.find((player) => player.id === playerId);
  if (actor === undefined || !state.phase.eligibleActorIds.includes(playerId)) return [];
  const living = state.players.filter((player) => player.alive);
  switch (state.phase.phase) {
    case 'night_guard':
      return living
        .filter((player) => player.id !== state.resources.guardLastTargetId)
        .map((player) => player.id);
    case 'night_werewolves':
      return living.filter((player) => player.role !== 'werewolf').map((player) => player.id);
    case 'night_seer':
      return living.filter((player) => player.id !== playerId).map((player) => player.id);
    case 'night_witch':
      return state.resources.witchPoisonAvailable
        ? living.filter((player) => player.id !== playerId).map((player) => player.id)
        : [];
    case 'voting':
      return living
        .filter(
          (player) =>
            player.id !== playerId &&
            (state.phase.candidates === undefined || state.phase.candidates.includes(player.id)),
        )
        .map((player) => player.id);
    case 'hunter_shot':
      return living.filter((player) => player.id !== playerId).map((player) => player.id);
    case 'sheriff_vote':
      return living
        .filter((player) => (state.phase.candidates ?? []).includes(player.id))
        .map((player) => player.id);
    case 'sheriff_badge':
      return living.filter((player) => player.id !== playerId).map((player) => player.id);
    default:
      return [];
  }
}

export function getPrivateView(state: GameState, playerId: string): PrivatePlayerState | undefined {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player?.role === undefined) return undefined;
  const fallback = chooseFallbackAction(state, playerId);
  const legalActions: GameAction['type'][] = fallback === undefined ? [] : [fallback.type];
  if (
    state.phase.id === 'night_werewolves' &&
    player.role === 'werewolf' &&
    player.alive &&
    !legalActions.includes('wolf_chat')
  ) {
    legalActions.push('wolf_chat');
  }
  if (
    player.role === 'werewolf' &&
    player.alive &&
    ['sheriff_signup', 'sheriff_campaign', 'sheriff_vote', 'discussion', 'last_words'].includes(
      state.phase.phase,
    ) &&
    !legalActions.includes('wolf_explode')
  ) {
    legalActions.push('wolf_explode');
  }
  if (
    state.phase.phase === 'sheriff_campaign' &&
    state.phase.eligibleActorIds.includes(playerId) &&
    !legalActions.includes('sheriff_run')
  ) {
    // 警上发言时可退水。
    legalActions.push('sheriff_run');
  }
  return {
    playerId,
    role: player.role,
    alignment: getAlignment(player.role),
    alive: player.alive,
    legalActions,
    legalTargetIds: legalTargetsFromFallbackShape(state, playerId),
    ...(player.role === 'werewolf'
      ? {
          werewolfTeamIds: state.players
            .filter((candidate) => candidate.role === 'werewolf')
            .map((candidate) => candidate.id),
        }
      : {}),
    ...(player.role === 'seer' ? { seerChecks: state.resources.seerChecks[playerId] ?? [] } : {}),
    ...(player.role === 'witch'
      ? {
          witch: {
            healAvailable: state.resources.witchHealAvailable,
            poisonAvailable: state.resources.witchPoisonAvailable,
            // 解药用掉后，女巫不再得知刀口。
            ...(state.phase.phase === 'night_witch' &&
            state.resources.witchHealAvailable &&
            state.night.werewolfTargetId !== undefined
              ? { werewolfVictimId: state.night.werewolfTargetId }
              : {}),
          },
        }
      : {}),
    ...(player.role === 'guard'
      ? {
          guard: {
            ...(state.resources.guardLastTargetId === undefined
              ? {}
              : { lastTargetId: state.resources.guardLastTargetId }),
          },
        }
      : {}),
  };
}

export function canPlayerSeeEvent(event: GameEvent, playerId?: string): boolean {
  switch (event.visibility.kind) {
    case 'public':
      return true;
    case 'server':
      return false;
    case 'players':
      return playerId !== undefined && event.visibility.playerIds.includes(playerId);
  }
}

export function getVisibleEventLog(state: GameState, playerId?: string): readonly GameEvent[] {
  return state.eventLog.filter((event) => canPlayerSeeEvent(event, playerId));
}
