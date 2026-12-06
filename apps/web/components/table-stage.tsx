'use client';

import type { Role as EngineRole } from '@werewolf/contracts';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

import { aiPersonalities, findActiveAiModel, personalityLabel } from '@/lib/ai-models';
import type { AiPersonalityId } from '@/lib/ai-models';
import { chatMessagesFromEvents } from '@/lib/chat-messages';
import { describeSeats, judgeLines, judgeLinesFromEvents, phasePrompt } from '@/lib/judge-log';
import type {
  LiveGameEvent,
  LivePrivatePlayerState,
  LiveRoomState,
  SubmitGameAction,
} from '@/lib/live-api';
import { motionTokens } from '@/lib/motion';
import { playGameCue, playUiTone } from '@/lib/sensory';
import type { ChatMessage, PlayerSummary, Role } from '@/lib/types';
import { hasPrivatePlayerState } from '@/lib/use-live-room';
import { useSpeechTranscription } from '@/lib/use-speech-transcription';

import { useUiPreferences } from './app-providers';
import {
  RevealBurst,
  roleFactionClass,
  SkillBurst,
  SpeakingEqualizer,
  type SkillBurstKind,
} from './game-effects';
import { Icons } from './icons';

export const roleLabels: Record<EngineRole, Role> = {
  werewolf: '狼人',
  villager: '村民',
  seer: '预言家',
  witch: '女巫',
  hunter: '猎人',
  guard: '守卫',
};

export const roleGuidance: Record<
  Role,
  { ability: string; advice: string; faction: 'wolf' | 'god' | 'good' }
> = {
  狼人: {
    ability: '每晚与狼队共同选择袭击目标',
    advice: '隐藏阵营，白天用发言争取信任',
    faction: 'wolf',
  },
  村民: {
    ability: '没有夜间技能，依靠发言和投票寻找狼人',
    advice: '记录矛盾，谨慎使用每一票',
    faction: 'good',
  },
  预言家: {
    ability: '每晚可查验一名玩家的阵营',
    advice: '看清真相，但别太早暴露自己',
    faction: 'god',
  },
  女巫: {
    ability: '拥有一瓶解药和一瓶毒药',
    advice: '药剂有限，行动前仔细权衡',
    faction: 'god',
  },
  猎人: {
    ability: '符合条件出局时可带走一名玩家',
    advice: '判断局势，保留最后的威慑',
    faction: 'god',
  },
  守卫: {
    ability: '每晚守护一名玩家免受狼人袭击',
    advice: '不能连续守护同一目标',
    faction: 'god',
  },
};

export function aiModelForPlayer(player: PlayerSummary) {
  return findActiveAiModel(player.ai?.model) ?? findActiveAiModel(player.ai?.provider);
}

export function PlayerPortrait({ player }: { player: PlayerSummary }) {
  // 头像角标：真人只显示图标；AI 按供应商显示 DS（DeepSeek）/ K（Kimi）/ 演（演示 bot）
  const model = player.kind === 'human' ? undefined : aiModelForPlayer(player);
  const provider =
    player.kind === 'human'
      ? 'human'
      : player.ai?.provider === 'Kimi'
        ? 'kimi'
        : model?.providerId === 'kimi'
          ? 'kimi'
          : 'deepseek';
  const badge =
    player.kind === 'human'
      ? ''
      : player.ai?.model === 'demo-bot'
        ? '演'
        : provider === 'kimi'
          ? 'K'
          : 'DS';
  return (
    <span className={`player-portrait portrait-${player.seat} portrait-${provider}`}>
      {player.kind === 'human' ? <Icons.user size={24} /> : <Icons.bot size={22} />}
      {badge ? <i>{badge}</i> : null}
    </span>
  );
}

export function playersFromRoom(room: LiveRoomState | undefined): PlayerSummary[] {
  if (!room) return [];
  const publicPlayers = new Map(room.game?.players.map((player) => [player.id, player]) ?? []);
  return room.seats.map((seat) => {
    const gamePlayer = publicPlayers.get(seat.id);
    const revealedRole = gamePlayer?.revealedRole;
    return {
      seat: seat.number,
      name: seat.nickname,
      kind: seat.kind === 'human' ? 'human' : seat.kind === 'ai_takeover' ? 'takeover' : 'ai',
      ready: seat.ready,
      alive: gamePlayer?.alive ?? true,
      ...(revealedRole ? { role: roleLabels[revealedRole] } : {}),
      ...(seat.ai
        ? {
            ai: {
              provider: seat.ai.providerId,
              model: seat.ai.modelId,
              personality: personalityLabel(seat.ai.personality),
            },
          }
        : {}),
    };
  });
}

export function SeatInspectDialog({
  player,
  room,
  onClose,
}: {
  player: PlayerSummary;
  room: LiveRoomState | undefined;
  onClose: () => void;
}) {
  const seat = room?.seats.find((candidate) => candidate.number === player.seat);
  return (
    <m.div
      animate={{ opacity: 1 }}
      className="seat-inspect-backdrop"
      exit={{ opacity: 0 }}
      initial={{ opacity: 0 }}
      onClick={onClose}
      role="presentation"
    >
      <m.div
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="seat-inspect ornate-panel"
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-label={`${player.seat} 号玩家详情`}
      >
        <div className="seat-inspect-head">
          <PlayerPortrait player={player} />
          <div>
            <p className="panel-kicker">席位详情</p>
            <h2>
              {player.seat} 号 · {player.name}
            </h2>
          </div>
          <button className="secondary-button compact-button" onClick={onClose} type="button">
            关闭
          </button>
        </div>
        <dl className="seat-inspect-facts">
          <div>
            <dt>身份类型</dt>
            <dd>
              {player.kind === 'human'
                ? '真人玩家'
                : player.kind === 'takeover'
                  ? 'AI 接管'
                  : 'AI 玩家'}
            </dd>
          </div>
          <div>
            <dt>存活状态</dt>
            <dd>{player.alive ? '存活' : '已出局'}</dd>
          </div>
          {seat?.ai ? (
            <>
              <div>
                <dt>模型</dt>
                <dd>{seat.ai.modelId}</dd>
              </div>
              <div>
                <dt>性格</dt>
                <dd>{seat.ai.personality}</dd>
              </div>
            </>
          ) : null}
          {player.role ? (
            <div>
              <dt>已公开身份</dt>
              <dd>{player.role}</dd>
            </div>
          ) : null}
        </dl>
      </m.div>
    </m.div>
  );
}

export interface TableStageProps {
  events: readonly LiveGameEvent[];
  isDemo: boolean;
  paused: boolean;
  seconds: number;
  error: string | undefined;
  onAction: (action: SubmitGameAction) => Promise<boolean>;
  onSend: (message: string) => Promise<boolean>;
  players: readonly PlayerSummary[];
  privateState: LivePrivatePlayerState | undefined;
  room: LiveRoomState;
}

type TargetMode = 'none' | 'night' | 'sheriff_vote' | 'day_vote' | 'sheriff_badge';

function detailForPhase(phase: string): string {
  if (phase === 'role_reveal') return 'role';
  if (phase === 'night' || phase.startsWith('night_')) return 'night-action';
  if (phase === 'hunter_shot') return 'hunter-shot';
  if (phase === 'dawn') return 'dawn';
  if (phase === 'resolution') return 'resolution';
  if (phase.startsWith('sheriff')) return 'sheriff';
  if (phase === 'voting') return 'voting';
  if (phase === 'last_words') return 'last-words';
  return 'discussion';
}

function nightActionCopy(
  action: 'seer_check' | 'werewolf_vote' | 'guard' | 'witch' | 'hunter_shot' | undefined,
): {
  heading: string;
  description: string;
  verb: string;
} {
  if (action === 'werewolf_vote') {
    return { heading: '狼人请杀人', description: '与狼队共同决定今晚的袭击目标。', verb: '袭击' };
  }
  if (action === 'guard') {
    return { heading: '守卫请守护', description: '不能连续两晚守护同一目标。', verb: '守护' };
  }
  if (action === 'witch') {
    return {
      heading: '女巫请用药',
      description: '解药、毒药或不使用药剂，只能提交一种。',
      verb: '毒',
    };
  }
  if (action === 'hunter_shot') {
    return {
      heading: '猎人请开枪',
      description: '可以选择带走一名玩家，也可以不开枪。',
      verb: '开枪带走',
    };
  }
  if (action === 'seer_check') {
    return {
      heading: '预言家请验人',
      description: '你将得知目标属于好人阵营或狼人阵营。',
      verb: '查验',
    };
  }
  return {
    heading: '等待你的行动',
    description: '服务器将在合法阶段下发私密目标列表。',
    verb: '选择',
  };
}

/** 网易式对局桌面：圆桌席位 + 中央舞台 + 法官播报 + 发言记录 + 行动坞。 */
export function TableStage({
  events,
  isDemo,
  paused,
  seconds,
  error,
  onAction,
  onSend,
  players,
  privateState,
  room,
}: TableStageProps) {
  const { preferences } = useUiPreferences();
  const game = room.game;
  const phase = room.phase;
  const round = game?.round ?? 1;
  const detail = detailForPhase(phase);
  const playerState = hasPrivatePlayerState(privateState) ? privateState : undefined;
  const legal = useMemo(
    () => new Set(playerState?.legalActions ?? []),
    [playerState?.legalActions],
  );
  const legalTargetIds = useMemo(
    () => new Set(playerState?.legalTargetIds ?? []),
    [playerState?.legalTargetIds],
  );
  const seatOfId = useMemo(
    () => new Map(room.seats.map((seat) => [seat.id, seat.number])),
    [room.seats],
  );
  const seatOf = useCallback((playerId: string) => seatOfId.get(playerId), [seatOfId]);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspected, setInspected] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmExplode, setConfirmExplode] = useState(false);
  const [burst, setBurst] = useState<{ kind: SkillBurstKind; id: number } | null>(null);

  useEffect(() => {
    setSubmitting(false);
    setConfirmExplode(false);
  }, [playerState]);

  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(() => setBurst(null), 1_400);
    return () => window.clearTimeout(timer);
  }, [burst]);

  useEffect(() => {
    if (selected !== null && !legalTargetIds.has(selected)) setSelected(null);
  }, [legalTargetIds, selected]);

  const act = useCallback(
    async (action: SubmitGameAction, cue?: SkillBurstKind) => {
      if (submitting) return;
      setSubmitting(true);
      if (cue) {
        setBurst({ kind: cue, id: Date.now() });
        playGameCue(cue, preferences);
      } else {
        playUiTone('confirm', preferences);
      }
      const accepted = await onAction(action);
      if (!accepted || action.type === 'wolf_chat') setSubmitting(false);
      if (accepted) setSelected(null);
    },
    [onAction, preferences, submitting],
  );

  // ---------- 行动类型判定 ----------
  const canAcknowledge = legal.has('acknowledge_role');
  const canFinishSpeech = legal.has('finish_speech');
  const canRun = legal.has('sheriff_run') && phase === 'sheriff_signup';
  const canWithdraw = legal.has('sheriff_run') && phase === 'sheriff_campaign';
  const canSheriffVote = legal.has('sheriff_vote');
  const canDayVote = legal.has('day_vote');
  const canBadge = legal.has('sheriff_badge');
  const canOrder = legal.has('sheriff_order');
  const canExplode = legal.has('wolf_explode');
  const canWolfChat = legal.has('wolf_chat');
  const nightAction = playerState?.legalActions.find(
    (action): action is 'seer_check' | 'werewolf_vote' | 'guard' | 'witch' | 'hunter_shot' =>
      action === 'seer_check' ||
      action === 'werewolf_vote' ||
      action === 'guard' ||
      action === 'witch' ||
      action === 'hunter_shot',
  );
  const targetMode: TargetMode = nightAction
    ? 'night'
    : canSheriffVote
      ? 'sheriff_vote'
      : canDayVote
        ? 'day_vote'
        : canBadge
          ? 'sheriff_badge'
          : 'none';

  const selectedPlayer = players.find(
    (player) =>
      selected !== null && room.seats.find((seat) => seat.number === player.seat)?.id === selected,
  );
  const selectedSeat = selectedPlayer?.seat ?? null;

  // ---------- 场上信息 ----------
  const speakingPhases =
    phase === 'discussion' || phase === 'sheriff_campaign' || phase === 'last_words';
  const currentActorId = speakingPhases ? game?.currentActorIds?.[0] : undefined;
  const currentSeat = currentActorId ? seatOf(currentActorId) : undefined;
  const currentPlayer = players.find((player) => player.seat === currentSeat);
  const speakerQueue = speakingPhases ? (game?.speakerQueue ?? []) : [];
  const sheriffSeat = game?.sheriffId ? seatOf(game.sheriffId) : undefined;
  const candidateSeats = useMemo(
    () =>
      (game?.voteCandidates ?? []).map(seatOf).filter((seat): seat is number => seat !== undefined),
    [game?.voteCandidates, seatOf],
  );
  const me = playerState?.playerId;
  const mySeat = me ? seatOf(me) : undefined;

  const latestVote = useMemo(() => {
    if (!room.publicLog || !game) return undefined;
    for (let index = room.publicLog.length - 1; index >= 0; index -= 1) {
      const entry = room.publicLog[index];
      if (entry?.kind === 'vote.resolved' && entry.round === game.round) return entry;
    }
    return undefined;
  }, [room.publicLog, game]);
  const showVotes = latestVote !== undefined && phase !== 'voting' && phase !== 'sheriff_vote';
  const voteTally = useMemo(() => {
    const map = new Map<string, number>();
    if (!showVotes || !latestVote) return map;
    const tally = latestVote.payload.tally;
    if (tally && typeof tally === 'object') {
      for (const [targetId, count] of Object.entries(tally as Record<string, unknown>)) {
        if (typeof count === 'number') map.set(targetId, count);
      }
    }
    return map;
  }, [latestVote, showVotes]);
  const voteOf = useMemo(() => {
    const map = new Map<string, string | null>();
    if (!showVotes || !latestVote) return map;
    const votes = Array.isArray(latestVote.payload.votes) ? latestVote.payload.votes : [];
    for (const vote of votes) {
      if (vote && typeof vote === 'object') {
        const actorId = (vote as { actorId?: unknown }).actorId;
        if (typeof actorId === 'string')
          map.set(
            actorId,
            ((vote as { targetId?: unknown }).targetId as string | null | undefined) ?? null,
          );
      }
    }
    return map;
  }, [latestVote, showVotes]);

  const judgeFeed = useMemo(() => {
    if (room.publicLog && room.publicLog.length > 0) return judgeLines(room.publicLog, seatOf);
    return judgeLinesFromEvents(events, seatOf);
  }, [events, room.publicLog, seatOf]);
  const latestJudgeLine = judgeFeed.at(-1);
  const messages = useMemo<ChatMessage[]>(
    () => chatMessagesFromEvents(events, room),
    [events, room],
  );

  const dawnDead = useMemo(() => {
    if (!room.publicLog || phase !== 'dawn') return [];
    for (let index = room.publicLog.length - 1; index >= 0; index -= 1) {
      const entry = room.publicLog[index];
      if (entry?.kind === 'dawn.revealed' && entry.round === round) {
        return Array.isArray(entry.payload.deadPlayerIds)
          ? (entry.payload.deadPlayerIds as string[])
              .map(seatOf)
              .filter((seat): seat is number => seat !== undefined)
          : [];
      }
    }
    return [];
  }, [room.publicLog, phase, round, seatOf]);

  const prompt = phasePrompt(phase, {
    round,
    speechDirection: game?.speechDirection,
    voteRound: game?.voteRound,
  });
  const isNight = phase === 'night' || phase.startsWith('night_');
  const canSpeakNow = canFinishSpeech;
  const witchVictim = playerState?.witch?.werewolfVictimId
    ? seatOf(playerState.witch.werewolfVictimId)
    : undefined;
  const canHeal =
    nightAction === 'witch' &&
    playerState?.witch?.healAvailable === true &&
    witchVictim !== undefined &&
    (playerState.witch.werewolfVictimId !== playerState.playerId || round === 1);
  const canPoison = nightAction === 'witch' && playerState?.witch?.poisonAvailable === true;
  const nightCopy = nightActionCopy(nightAction);
  const role = playerState ? roleLabels[playerState.role] : undefined;
  const guidance = role ? roleGuidance[role] : undefined;

  // ---------- 发言记录面板 ----------
  const feedRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = feedRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length]);
  const speech = useSpeechTranscription(!isDemo);
  const [draft, setDraft] = useState('');
  useEffect(() => {
    if (speech.transcript) setDraft(speech.transcript);
  }, [speech.transcript, speech.transcriptRevision]);
  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    const accepted = await onSend(text);
    if (accepted) {
      setDraft('');
      playUiTone('tap', preferences);
    }
  };

  const selectableIds = legalTargetIds;

  const submitTarget = (abstain: boolean) => {
    if (targetMode === 'night') {
      if (!nightAction) return;
      if (nightAction === 'witch') {
        void act({ type: 'witch', useHeal: false, poisonTargetId: selected }, 'poison');
        return;
      }
      const action = nightTargetAction(nightAction, abstain ? null : selected);
      if (action) {
        void act(
          action,
          nightAction === 'seer_check'
            ? 'seer'
            : nightAction === 'guard'
              ? 'guard'
              : nightAction === 'hunter_shot'
                ? 'hunter'
                : 'wolf',
        );
      }
      return;
    }
    if (targetMode === 'sheriff_vote') {
      void act({ type: 'sheriff_vote', targetId: abstain ? null : selected });
      return;
    }
    if (targetMode === 'day_vote') {
      void act({ type: 'day_vote', targetId: abstain ? null : selected });
      return;
    }
    if (targetMode === 'sheriff_badge') {
      void act({ type: 'sheriff_badge', targetId: abstain ? null : selected });
    }
  };

  const targetPlayers = players.filter((player) => {
    if (!player.alive) return false;
    const id = room.seats.find((seat) => seat.number === player.seat)?.id;
    return id !== undefined && selectableIds.has(id);
  });

  // ---------- 中央舞台内容 ----------
  let center: ReactNode;
  if (phase === 'role_reveal') {
    center = (
      <RoleRevealCard
        canAcknowledge={canAcknowledge}
        isDemo={isDemo}
        onAcknowledge={async () => {
          const ok = await onAction({ type: 'acknowledge_role' });
          return ok;
        }}
        role={role}
      />
    );
  } else if (isNight) {
    center = (
      <>
        <span className="tt-center-icon">
          <Icons.moon size={28} />
        </span>
        <p className="tt-center-kicker">{`第 ${round} 夜`}</p>
        <h2 className="tt-center-title">{nightAction ? nightCopy.heading : '天黑请闭眼'}</h2>
        <p className="tt-center-sub">
          {nightAction
            ? nightCopy.description
            : playerState?.alive === false
              ? '你已出局，以上帝视角旁观。'
              : '夜晚行动保密，请等待天亮。'}
        </p>
      </>
    );
  } else if (phase === 'dawn' || phase === 'resolution') {
    center = (
      <>
        <span className="tt-center-icon">
          <Icons.sun size={28} />
        </span>
        <p className="tt-center-kicker">
          {phase === 'resolution' ? `第 ${round} 天 · 结算` : `第 ${round} 天 · 天亮了`}
        </p>
        <h2 className="tt-center-title">
          {phase === 'resolution'
            ? '正在结算本轮结果'
            : dawnDead.length > 0
              ? `昨晚 ${dawnDead.join('、')} 号出局`
              : latestJudgeLine?.tone === 'death' && latestJudgeLine.text.includes('平安夜')
                ? '昨夜是平安夜'
                : '等待法官公布死讯'}
        </h2>
        {dawnDead.length > 0 ? (
          <div className="tt-dead-list">
            {dawnDead.map((seat) => (
              <span key={seat}>{seat} 号出局</span>
            ))}
          </div>
        ) : null}
        {phase === 'dawn' && round === 1 && sheriffSeat === undefined ? (
          <p className="tt-center-sub">首日先进行警长竞选，再公布昨晚死讯。</p>
        ) : null}
      </>
    );
  } else if (phase === 'voting' || phase === 'sheriff_vote') {
    const isSheriff = phase === 'sheriff_vote';
    center = (
      <>
        <p className="tt-center-kicker">{isSheriff ? '警下投票' : `第 ${round} 天 · 放逐投票`}</p>
        <h2 className="tt-center-title">
          {isSheriff
            ? '请投出你的警长票'
            : game?.voteRound === 2
              ? '平票 · 请再次投票'
              : '请投出你的放逐票'}
        </h2>
        <p className="tt-center-sub">
          {isSheriff
            ? '警长白天投票计 1.5 票，并拥有归票权。'
            : '未公开的实时票数不会显示，结果在结算后公布。'}
        </p>
        {candidateSeats.length > 0 ? (
          <div className="tt-candidates">
            {candidateSeats.map((seat) => (
              <span key={seat}>{seat} 号</span>
            ))}
          </div>
        ) : null}
      </>
    );
  } else if (phase === 'sheriff_order') {
    center = (
      <>
        <p className="tt-center-kicker">警长定发言顺序</p>
        <h2 className="tt-center-title">
          {sheriffSeat !== undefined ? `${sheriffSeat} 号警长请选择` : '等待警长选择'}
        </h2>
        <p className="tt-center-sub">警左 / 警右，警长本人最后发言并归票；之后每天自动反向。</p>
      </>
    );
  } else if (phase === 'hunter_shot') {
    center = (
      <>
        <span className="tt-center-icon">
          <Icons.shield size={28} />
        </span>
        <p className="tt-center-kicker">猎人技能</p>
        <h2 className="tt-center-title">猎人请选择是否开枪</h2>
        <p className="tt-center-sub">开枪带走的玩家没有遗言；不开枪则直接结算。</p>
      </>
    );
  } else if (phase === 'sheriff_signup' || phase === 'sheriff_campaign') {
    center = (
      <>
        <p className="tt-center-kicker">第 1 天 · 警长竞选</p>
        <h2 className="tt-center-title">
          {phase === 'sheriff_signup'
            ? '请选择是否上警'
            : currentPlayer
              ? `${currentPlayer.seat} 号 · ${currentPlayer.name} 警上发言`
              : game?.voteRound === 2
                ? '警上平票 · 再次发言'
                : '警上发言'}
        </h2>
        <p className="tt-center-sub">
          {phase === 'sheriff_signup'
            ? '上警后依次发表竞选演讲，由未上警的玩家投票选出警长。'
            : candidateSeats.length > 0
              ? `候选人：${describeSeats(game?.voteCandidates ?? [], seatOf)}`
              : '等待候选人发言。'}
        </p>
        {phase === 'sheriff_campaign' && currentPlayer ? <SpeakingEqualizer /> : null}
        {phase === 'sheriff_campaign' ? (
          <SpeakerQueue queue={speakerQueue} seatOf={seatOf} current={currentActorId} />
        ) : null}
      </>
    );
  } else {
    // discussion / last_words / sheriff_badge
    const isLastWords = phase === 'last_words';
    center = (
      <>
        <p className="tt-center-kicker">{isLastWords ? `第 ${round} 天 · 遗言` : prompt}</p>
        <h2 className="tt-center-title">
          {currentPlayer
            ? `${currentPlayer.seat} 号 · ${currentPlayer.name} ${isLastWords ? '遗言' : '发言中'}`
            : phase === 'sheriff_badge'
              ? '警徽处置'
              : isLastWords
                ? '等待遗言玩家'
                : '等待发言'}
        </h2>
        {currentPlayer ? <SpeakingEqualizer /> : null}
        {!isLastWords && phase === 'discussion' ? (
          <SpeakerQueue queue={speakerQueue} seatOf={seatOf} current={currentActorId} />
        ) : null}
        {showVotes && latestVote ? (
          <p className="tt-tally">
            {latestVote.payload.scope === 'sheriff' ? '警长票' : '放逐票'}：
            {describeVotes(latestVote.payload, seatOf)}
          </p>
        ) : null}
        {sheriffSeat !== undefined ? (
          <p className="tt-center-sub">
            警长：{sheriffSeat} 号
            {game?.speechDirection
              ? ` · 今日${game.speechDirection === 'left' ? '警左' : '警右'}发言`
              : ''}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <section className="tt" data-phase-detail={detail} data-testid="table-stage">
      <SkillBurst key={burst?.id ?? 'idle'} kind={burst?.kind ?? null} />
      <h1 className="sr-only">
        {phase === 'discussion'
          ? '白天讨论与放逐投票'
          : phase === 'voting'
            ? '放逐投票'
            : phase === 'last_words'
              ? '遗言'
              : isNight
                ? '夜间行动'
                : prompt}
      </h1>

      {/* 法官播报 */}
      <aside className="tt-judge ornate-panel" aria-label="法官播报">
        <div className="tt-judge-head">
          <strong>
            <Icons.shield size={16} />
            法官
          </strong>
          <span>{round > 0 ? `第 ${round} ${isNight ? '夜' : '天'}` : ''}</span>
        </div>
        <ol aria-live="polite" className="tt-judge-feed" role="log">
          {judgeFeed.length === 0 ? (
            <li className="tt-judge-line">
              {isDemo ? '法官正在等待开局…' : '等待服务器下发公开事件…'}
            </li>
          ) : null}
          {judgeFeed.map((line, index) => {
            const previous = judgeFeed[index - 1];
            const group = `${line.round}-${line.night ? 'n' : 'd'}`;
            return (
              <li key={line.id}>
                {previous === undefined ||
                `${previous.round}-${previous.night ? 'n' : 'd'}` !== group ? (
                  <p className="tt-judge-round">
                    第 {line.round} {line.night ? '夜' : '天'}
                  </p>
                ) : null}
                <div className="tt-judge-line" data-tone={line.tone}>
                  <i>{index + 1}</i>
                  <span>{line.text}</span>
                </div>
              </li>
            );
          })}
        </ol>
      </aside>

      {/* 圆桌 */}
      <div className="tt-table-area">
        <div className="tt-table" style={{ '--n': players.length } as CSSProperties}>
          <div className="tt-center">
            {phase !== 'role_reveal' ? (
              <span
                aria-label={seconds > 0 ? `剩余 ${seconds} 秒` : undefined}
                className={`tt-timer ${seconds > 0 && seconds <= 10 ? 'urgent' : ''}`}
              >
                {seconds > 0 ? (
                  formatClock(seconds)
                ) : (
                  <small>{paused ? '已暂停' : isNight ? '夜间行动' : '等待'}</small>
                )}
              </span>
            ) : null}
            {center}
          </div>
          {players.map((player) => {
            const id = room.seats.find((seat) => seat.number === player.seat)?.id;
            const angle = 90 + ((player.seat - 1) * 360) / Math.max(players.length, 1);
            const isSpeaking = currentActorId !== undefined && id === currentActorId;
            const isSheriff = game?.sheriffId !== undefined && id === game.sheriffId;
            const isCandidate = id !== undefined && (game?.voteCandidates ?? []).includes(id);
            const isMe = id !== undefined && id === me;
            const selectable = id !== undefined && selectableIds.has(id) && !submitting;
            const isSelected = selected !== null && id === selected;
            const received = id ? (voteTally.get(id) ?? 0) : 0;
            const votedTo = id ? voteOf.get(id) : undefined;
            const className = `table-seat ${speakingPhases && isSpeaking ? 'speaking' : ''} ${!player.alive ? 'dead' : ''} ${
              isSelected ? 'selected' : ''
            } ${selectable ? 'selectable' : ''} ${isMe ? 'me' : ''}`;
            const contents = (
              <>
                <PlayerPortrait player={player} />
                <span className="seat-number">{player.seat}</span>
                {isSheriff ? (
                  <span className="tt-sheriff-badge" title="警长">
                    警
                  </span>
                ) : null}
                {(phase === 'sheriff_signup' ||
                  phase === 'sheriff_campaign' ||
                  phase === 'sheriff_vote' ||
                  phase === 'sheriff_order') &&
                isCandidate ? (
                  <span className="tt-candidate">候选人</span>
                ) : null}
                <strong>{player.name}</strong>
                <small>{player.role ?? (player.kind === 'human' ? '真人' : 'AI')}</small>
                {showVotes && received > 0 ? <span className="tt-votes">{received} 票</span> : null}
                {showVotes && votedTo !== undefined && player.alive ? (
                  <small className="tt-vote-to">
                    投 {votedTo ? (seatOf(votedTo) ?? '?') : '弃'}
                    {votedTo ? ' 号' : '票'}
                  </small>
                ) : null}
              </>
            );
            const style = { '--a': `${angle}deg` } as CSSProperties;
            return selectable ? (
              <button
                aria-pressed={isSelected}
                aria-label={`${player.seat} 号玩家 ${player.name}`}
                className={className}
                key={player.seat}
                onClick={() => setSelected(isSelected ? null : (id ?? null))}
                style={style}
                type="button"
              >
                {contents}
              </button>
            ) : (
              <article className={className} key={player.seat} style={style}>
                <button
                  aria-label={`${player.seat} 号玩家 ${player.name}（查看详情）`}
                  className="seat-inspect-trigger"
                  onClick={() => setInspected(player.seat)}
                  type="button"
                >
                  {contents}
                </button>
              </article>
            );
          })}
        </div>
      </div>

      {/* 发言记录 */}
      <aside className="tt-feed ornate-panel" aria-label="公开发言记录">
        <div className="tt-feed-head">
          <strong>发言记录</strong>
          <span className="live-badge">
            <i aria-hidden="true" />
            {isDemo ? '演示' : '实时'}
          </span>
        </div>
        <div
          aria-live="polite"
          aria-relevant="additions text"
          className="message-list"
          ref={feedRef}
          role="log"
        >
          {messages.length === 0 ? <p className="empty-feed">尚无公开发言</p> : null}
          {messages.map((item) => (
            <m.article
              animate={{ opacity: 1, y: 0 }}
              className={`message ${item.tone === 'system' ? 'system-message' : ''} ${
                item.seat === mySeat ? 'mine' : ''
              }`}
              initial={{ opacity: 0, y: 7 }}
              key={item.id}
              layout="position"
            >
              {item.seat ? (
                <span className="message-seat">{item.seat}</span>
              ) : (
                <span className="message-seal">
                  <Icons.wolf size={15} />
                </span>
              )}
              <div>
                <strong>{item.author}</strong>
                <p>{item.text}</p>
              </div>
            </m.article>
          ))}
          {speakingPhases && currentPlayer && currentPlayer.kind !== 'human' ? (
            <div className="thinking-message">
              <span aria-hidden="true" />
              <span aria-hidden="true" />
              <span aria-hidden="true" /> {currentPlayer.seat} 号 AI 正在组织发言…
            </div>
          ) : null}
        </div>
        <div className="chat-composer">
          <div className="composer-input">
            <input
              aria-label="公开发言内容"
              autoComplete="off"
              data-testid="chat-input"
              disabled={!canSpeakNow || paused}
              enterKeyHint="send"
              maxLength={240}
              name="chatMessage"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  void send();
                }
              }}
              placeholder={
                canFinishSpeech
                  ? '轮到你发言，输入后点击发送…'
                  : canSpeakNow
                    ? '输入公开发言内容…'
                    : '当前不是你的发言阶段…'
              }
              value={draft}
            />
            <button
              aria-label={speech.recording ? '结束录音' : '开始语音输入'}
              className={speech.recording ? 'recording' : ''}
              data-testid="voice-input-toggle"
              disabled={speech.transcribing || !canSpeakNow || paused}
              onClick={() => void speech.toggle()}
              type="button"
            >
              <Icons.mic />
            </button>
          </div>
          <m.button
            className="primary-button send-button"
            data-testid="chat-send"
            disabled={!draft.trim() || !canSpeakNow || paused}
            onClick={() => void send()}
            type="button"
            whileTap={{ scale: 0.96 }}
          >
            发送
          </m.button>
        </div>
        {speech.status ? (
          <p aria-live="polite" className="voice-status">
            {speech.status}
          </p>
        ) : null}
      </aside>

      {/* 行动坞 */}
      <footer className="tt-dock ornate-panel">
        <div className="tt-role-card" data-faction={guidance?.faction ?? 'good'}>
          <span className="tt-role-emblem">
            {playerState?.alignment === 'werewolves' ? (
              <Icons.wolf size={24} />
            ) : role === '猎人' || role === '守卫' ? (
              <Icons.shield size={24} />
            ) : role === '预言家' || role === '女巫' ? (
              <Icons.sun size={24} />
            ) : (
              <Icons.user size={24} />
            )}
          </span>
          <strong>{role ?? '等待身份'}</strong>
          <small>{guidance?.ability ?? (playerState ? '身份尚未下发' : '尚未加入座位')}</small>
          {playerState ? (
            <div className="tt-role-secrets">
              {playerState.role === 'seer' && playerState.seerChecks ? (
                playerState.seerChecks.length === 0 ? (
                  <span>尚未验人</span>
                ) : (
                  playerState.seerChecks.slice(-6).map((check) => (
                    <span
                      className={check.alignment === 'werewolves' ? 'bad' : 'good'}
                      key={`${check.round}-${check.targetId}`}
                    >
                      第 {check.round} 夜 {seatOf(check.targetId) ?? '?'} 号
                      {check.alignment === 'werewolves' ? '查杀' : '金水'}
                    </span>
                  ))
                )
              ) : null}
              {playerState.role === 'witch' && playerState.witch ? (
                <>
                  <span className={playerState.witch.healAvailable ? 'good' : ''}>
                    解药{playerState.witch.healAvailable ? '可用' : '已用'}
                  </span>
                  <span className={playerState.witch.poisonAvailable ? 'bad' : ''}>
                    毒药{playerState.witch.poisonAvailable ? '可用' : '已用'}
                  </span>
                  {witchVictim !== undefined ? <span>今晚 {witchVictim} 号被刀</span> : null}
                </>
              ) : null}
              {playerState.role === 'werewolf' && playerState.werewolfTeamIds ? (
                <>
                  <span className="bad">
                    狼队：{describeSeats(playerState.werewolfTeamIds, seatOf)}
                  </span>
                  {isNight ? <span>请与队友统一刀口</span> : null}
                </>
              ) : null}
              {playerState.role === 'guard' && playerState.guard?.lastTargetId ? (
                <span>昨夜守 {seatOf(playerState.guard.lastTargetId) ?? '?'} 号</span>
              ) : null}
              {sheriffSeat !== undefined ? (
                <span>警长：{sheriffSeat} 号</span>
              ) : (
                <span>无警长</span>
              )}
              {mySeat ? (
                <span>
                  你是 {mySeat} 号 · {playerState.alive ? '存活' : '已出局'}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="tt-actions">
          {phase === 'sheriff_signup' && canRun ? (
            <>
              <button
                className="primary-button"
                disabled={submitting}
                onClick={() => void act({ type: 'sheriff_run', run: true })}
                type="button"
              >
                上警竞选
              </button>
              <button
                className="secondary-button"
                disabled={submitting}
                onClick={() => void act({ type: 'sheriff_run', run: false })}
                type="button"
              >
                不上警
              </button>
            </>
          ) : null}
          {canWithdraw ? (
            <button
              className="ghost-button"
              disabled={submitting}
              onClick={() => void act({ type: 'sheriff_run', run: false })}
              type="button"
            >
              退水
            </button>
          ) : null}
          {canFinishSpeech ? (
            <button
              className="primary-button"
              disabled={submitting}
              onClick={() => void act({ type: 'finish_speech' })}
              type="button"
            >
              {phase === 'last_words'
                ? '完成遗言'
                : phase === 'sheriff_campaign'
                  ? '完成竞选发言'
                  : '完成本轮发言'}
            </button>
          ) : null}
          {canOrder ? (
            <>
              <button
                className="primary-button"
                disabled={submitting}
                onClick={() => void act({ type: 'sheriff_order', direction: 'left' })}
                type="button"
              >
                警左发言
              </button>
              <button
                className="secondary-button"
                disabled={submitting}
                onClick={() => void act({ type: 'sheriff_order', direction: 'right' })}
                type="button"
              >
                警右发言
              </button>
            </>
          ) : null}
          {targetMode !== 'none' && targetMode !== 'night' ? (
            <>
              <div aria-label="选择目标" className="target-grid" role="group">
                {targetPlayers.map((player) => {
                  const id = room.seats.find((seat) => seat.number === player.seat)?.id ?? '';
                  const isSelected = selected === id;
                  const chipClass = targetMode === 'day_vote' ? 'vote-candidate' : 'target-card';
                  return (
                    <button
                      aria-pressed={isSelected}
                      className={`${chipClass} ${isSelected ? 'selected' : ''}`}
                      disabled={submitting}
                      key={player.seat}
                      onClick={() => setSelected(isSelected ? null : id)}
                      type="button"
                    >
                      <PlayerPortrait player={player} />
                      <span>{player.seat} 号</span>
                      <strong>{player.name}</strong>
                      <small>{isSelected ? '已选' : '可选'}</small>
                    </button>
                  );
                })}
              </div>
              <div className="night-action-buttons">
                <button
                  className="primary-button"
                  disabled={submitting || selectedSeat === null}
                  onClick={() => submitTarget(false)}
                  type="button"
                >
                  {targetMode === 'sheriff_vote'
                    ? `投票给 ${selectedSeat ?? '?'} 号`
                    : targetMode === 'day_vote'
                      ? `确认投给 ${selectedSeat ?? '?'} 号`
                      : `移交警徽给 ${selectedSeat ?? '?'} 号`}
                </button>
                <button
                  className="ghost-button"
                  disabled={submitting}
                  onClick={() => submitTarget(true)}
                  type="button"
                >
                  {canBadge ? '撕警徽' : '弃票'}
                </button>
              </div>
            </>
          ) : null}
          {targetMode === 'night' ? (
            <>
              <div aria-label="夜间行动目标" className="target-grid" role="group">
                {targetPlayers.map((player) => {
                  const id = room.seats.find((seat) => seat.number === player.seat)?.id ?? '';
                  const isSelected = selected === id;
                  return (
                    <button
                      aria-pressed={isSelected}
                      className={`target-card ${isSelected ? 'selected' : ''}`}
                      disabled={submitting}
                      key={player.seat}
                      onClick={() => setSelected(isSelected ? null : id)}
                      type="button"
                    >
                      <PlayerPortrait player={player} />
                      <span>{player.seat} 号</span>
                      <strong>{player.name}</strong>
                      <i>{isSelected ? '已选择' : '合法目标'}</i>
                    </button>
                  );
                })}
              </div>
              <div className="night-action-buttons">
                {nightAction === 'witch' ? (
                  <>
                    <button
                      className="primary-button"
                      disabled={submitting || !canHeal}
                      onClick={() =>
                        void act({ type: 'witch', useHeal: true, poisonTargetId: null }, 'heal')
                      }
                      type="button"
                    >
                      使用解药救 {witchVictim ?? '?'} 号
                    </button>
                    <button
                      className="secondary-button"
                      disabled={submitting || !canPoison || selectedSeat === null}
                      onClick={() => submitTarget(false)}
                      type="button"
                    >
                      毒 {selectedSeat ?? '?'} 号
                    </button>{' '}
                    <button
                      className="ghost-button"
                      disabled={submitting}
                      onClick={() =>
                        void act({ type: 'witch', useHeal: false, poisonTargetId: null })
                      }
                      type="button"
                    >
                      放弃本次行动
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="primary-button"
                      disabled={submitting || selectedSeat === null || !nightAction}
                      onClick={() => submitTarget(false)}
                      type="button"
                    >
                      {submitting
                        ? '行动已提交…'
                        : selectedSeat !== null
                          ? `确认${nightCopy.verb} ${selectedSeat} 号`
                          : `请选择${nightCopy.verb}目标`}
                    </button>
                    {nightAction !== 'seer_check' ? (
                      <button
                        className="ghost-button"
                        disabled={submitting}
                        onClick={() => submitTarget(true)}
                        type="button"
                      >
                        放弃本次行动
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </>
          ) : null}
          {canWolfChat ? (
            <WolfChatInline canSend={canWolfChat && !submitting} onAction={onAction} />
          ) : null}
          {canExplode ? (
            confirmExplode ? (
              <>
                <span className="tt-actions-note">确认自爆？将公开狼人身份并直接进入黑夜。</span>
                <button
                  className="ghost-button danger"
                  disabled={submitting}
                  onClick={() => void act({ type: 'wolf_explode' }, 'wolf')}
                  type="button"
                >
                  确认自爆
                </button>
                <button
                  className="secondary-button compact-button"
                  onClick={() => setConfirmExplode(false)}
                  type="button"
                >
                  取消
                </button>
              </>
            ) : (
              <button
                className="ghost-button danger"
                onClick={() => setConfirmExplode(true)}
                type="button"
              >
                自爆
              </button>
            )
          ) : null}
          {!canRun &&
          !canWithdraw &&
          !canFinishSpeech &&
          !canOrder &&
          targetMode === 'none' &&
          !canExplode &&
          !canAcknowledge ? (
            <p className="tt-actions-note">
              <strong>
                {paused ? '对局已暂停' : waitingCopy(phase, isNight, playerState?.alive ?? true)}
              </strong>
            </p>
          ) : null}
        </div>

        <div className="tt-status">
          {paused ? <span className="tt-paused">已暂停 · 等待房主继续</span> : null}
          {error ? <strong role="alert">{error}</strong> : null}
          {currentPlayer && speakingPhases ? (
            <span data-testid="ai-thinking">
              {currentPlayer.seat} 号 · {currentPlayer.name}
              {currentPlayer.kind === 'human' ? ' 发言中' : ' AI 思考中'}
            </span>
          ) : null}
          {isDemo ? <small>本地演示 · 真实引擎在浏览器内运行完整一局</small> : null}
        </div>
      </footer>

      <AnimatePresence>
        {inspected !== null && players.find((player) => player.seat === inspected) ? (
          <SeatInspectDialog
            player={players.find((player) => player.seat === inspected) as PlayerSummary}
            room={room}
            onClose={() => setInspected(null)}
          />
        ) : null}
      </AnimatePresence>
    </section>
  );
}

function waitingCopy(phase: string, isNight: boolean, alive: boolean): string {
  if (!alive) return '你已出局，以上帝视角观战。';
  if (isNight) return '夜晚行动进行中，请等待天亮。';
  if (phase === 'dawn' || phase === 'resolution') return '法官正在结算…';
  if (phase === 'voting' || phase === 'sheriff_vote') return '等待其他玩家投票…';
  if (phase === 'last_words') return '正在听取遗言…';
  return '等待其他玩家行动…';
}

function formatClock(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

type NightTargetAction = 'seer_check' | 'werewolf_vote' | 'guard' | 'hunter_shot';

function nightTargetAction(
  type: NightTargetAction,
  targetId: string | null,
): SubmitGameAction | null {
  switch (type) {
    case 'seer_check':
      return targetId === null ? null : { type, targetId };
    case 'guard':
      return { type, targetId };
    case 'hunter_shot':
      return { type, targetId };
    default:
      return { type: 'werewolf_vote', targetId };
  }
}

function describeVotes(
  payload: Readonly<Record<string, unknown>>,
  seatOf: (id: string) => number | undefined,
): string {
  const parts: string[] = [];
  const tally = payload.tally;
  if (tally && typeof tally === 'object') {
    for (const [targetId, count] of Object.entries(tally as Record<string, unknown>).sort(
      (a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0),
    )) {
      const seat = seatOf(targetId);
      if (seat !== undefined && typeof count === 'number') parts.push(`${seat} 号 ${count} 票`);
    }
  }
  return parts.length > 0 ? parts.join('，') : '暂无票数';
}

function SpeakerQueue({
  queue,
  seatOf,
  current,
}: {
  queue: readonly string[];
  seatOf: (id: string) => number | undefined;
  current: string | undefined;
}) {
  if (queue.length === 0) return null;
  return (
    <div aria-label="发言顺序" className="tt-queue">
      {queue.slice(0, 10).map((id, index) => (
        <span className={id === current ? 'now' : index === 0 ? 'done' : ''} key={id}>
          {seatOf(id) ?? '?'} 号
        </span>
      ))}
    </div>
  );
}

function WolfChatInline({
  canSend,
  onAction,
}: {
  canSend: boolean;
  onAction: (action: SubmitGameAction) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState('');
  const send = async () => {
    const text = draft.trim();
    if (!text || !canSend) return;
    const ok = await onAction({ type: 'wolf_chat', message: text });
    if (ok) setDraft('');
  };
  return (
    <div className="tt-wolf-chat" data-testid="wolf-chat">
      <Icons.wolf size={18} />
      <input
        aria-label="狼队夜聊"
        disabled={!canSend}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void send();
        }}
        placeholder={canSend ? '狼队夜聊：商量刀口…' : '当前不是狼队夜聊时段'}
        value={draft}
      />
      <button
        className="secondary-button compact-button"
        disabled={!canSend || !draft.trim()}
        onClick={() => void send()}
        type="button"
      >
        发送
      </button>
    </div>
  );
}

/** 身份揭示：中央翻牌 + 确认（网易：翻牌 → 我是预言家 → 确认）。 */
function RoleRevealCard({
  canAcknowledge,
  isDemo,
  onAcknowledge,
  role,
}: {
  canAcknowledge: boolean;
  isDemo: boolean;
  onAcknowledge: () => Promise<boolean>;
  role: Role | undefined;
}) {
  const { preferences } = useUiPreferences();
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const guidance = role ? roleGuidance[role] : undefined;

  const reveal = () => {
    if (!role) return;
    setRevealed(true);
    playUiTone('reveal', preferences);
  };

  return (
    <div className="tt-role-reveal">
      <p className="tt-center-kicker">身份牌分发</p>
      <button
        aria-label={revealed && role ? `${role}身份牌` : '翻开身份牌'}
        className={`role-card-wrap ${revealed ? 'revealed' : ''}`}
        disabled={revealed || !role}
        onClick={reveal}
        type="button"
      >
        {revealed && role ? <RevealBurst faction={roleFactionClass[role]} /> : null}
        <m.div
          animate={{ rotateY: revealed ? 180 : 0 }}
          className="role-card"
          transition={{ type: 'spring', stiffness: 190, damping: 24 }}
        >
          <div className="role-card-face role-card-back">
            <div className="role-sigil">
              <Icons.wolf size={72} />
            </div>
            <span>{role ? '轻触翻开' : isDemo ? '等待身份' : '等待服务器'}</span>
          </div>
          <div
            className={`role-card-face role-card-front ${revealed && role ? `fx-front--${roleFactionClass[role]}` : ''}`}
          >
            <div className="seer-orb">
              <span />
            </div>
            <p>你的阵营身份</p>
            <h2>{role ?? '未知'}</h2>
            <div className="role-divider">
              <i />
              <Icons.moon size={16} />
              <i />
            </div>
            <strong>{guidance?.ability ?? '等待私密状态'}</strong>
            <small>{guidance?.advice ?? '连接恢复后将自动更新'}</small>
            <div className="card-shine" aria-hidden="true" />
          </div>
        </m.div>
      </button>
      {revealed ? (
        <m.button
          animate={{ opacity: 1, y: 0 }}
          className="primary-button"
          initial={{ opacity: 0, y: 8 }}
          disabled={!canAcknowledge || submitting}
          onClick={() => {
            setSubmitting(true);
            void onAcknowledge().then((accepted) => {
              if (!accepted) setSubmitting(false);
            });
          }}
          type="button"
        >
          {submitting || !canAcknowledge ? '身份确认已提交 · 等待其他玩家' : '我已记住 · 提交确认'}{' '}
          <Icons.arrow />
        </m.button>
      ) : (
        <p className="tt-center-sub">
          {isDemo ? '演示身份只在当前浏览器内生效。' : '身份牌仅你可见，请确保身边无人窥视。'}
        </p>
      )}
    </div>
  );
}
