'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';

import { activeAiModels, aiPersonalities } from '@/lib/ai-models';
import type { AiPersonalityId } from '@/lib/ai-models';
import { countRevealedRoles, resultPresentation } from '@/lib/game-result-view';
import { judgeLines, judgeLinesFromEvents } from '@/lib/judge-log';
import { makeIdempotencyKey } from '@/lib/live-api';
import type { AiSeatInput, LiveRoomState, RequestedRoomMode } from '@/lib/live-api';
import { motionTokens, phaseVariants } from '@/lib/motion';
import { playUiTone } from '@/lib/sensory';
import type { GamePhase, PlayerSummary } from '@/lib/types';
import { hasPrivatePlayerState, useLiveRoom } from '@/lib/use-live-room';

import { useUiPreferences } from './app-providers';
import { DealCinematic, IntroCinematic, PhaseCinematic, VictoryRays } from './game-effects';
import { Icons } from './icons';
import { ParticleCanvas } from './particle-canvas';
import { SiteHeader } from './site-header';
import { aiModelForPlayer, PlayerPortrait, playersFromRoom, TableStage } from './table-stage';

const ObserverExperience = dynamic(
  () => import('./observer-experience').then((module) => module.ObserverExperience),
  { loading: ObserverLoadingFallback },
);

function ObserverLoadingFallback() {
  return (
    <section aria-live="polite" className="connection-gate ornate-panel" role="status">
      <span className="connection-emblem">
        <Icons.moon size={34} />
      </span>
      <p className="panel-kicker">AI OBSERVER</p>
      <h1>正在载入观战界面</h1>
      <p>正在恢复公开对局与 AI 状态，请稍候。</p>
    </section>
  );
}

const phaseLabels: Record<GamePhase, string> = {
  lobby: '房间大厅',
  role: '身份揭示',
  day: '白天讨论',
  night: '夜间行动',
  result: '对局结算',
};

const phaseOrder: GamePhase[] = ['lobby', 'role', 'day', 'night', 'result'];

function livePhaseLabel(room: LiveRoomState | undefined, fallback: GamePhase): string {
  const round = room?.game?.round ?? 1;
  switch (room?.phase) {
    case 'role_reveal':
      return '身份确认';
    case 'night':
    case 'night_guard':
    case 'night_werewolves':
    case 'night_seer':
    case 'night_witch':
      return `第 ${round} 夜`;
    case 'dawn':
      return `第 ${round} 天 · 黎明`;
    case 'sheriff_signup':
      return `第 ${round} 天 · 上警`;
    case 'sheriff_campaign':
      return `第 ${round} 天 · 警上发言`;
    case 'sheriff_vote':
      return `第 ${round} 天 · 警长投票`;
    case 'sheriff_badge':
      return `第 ${round} 天 · 警徽处置`;
    case 'sheriff_order':
      return `第 ${round} 天 · 警长定顺序`;
    case 'discussion':
      return `第 ${round} 天 · 发言`;
    case 'voting':
      return `第 ${round} 天 · 放逐投票`;
    case 'last_words':
      return `第 ${round} 天 · 遗言`;
    case 'hunter_shot':
      return `第 ${round} 天 · 猎人开枪`;
    case 'resolution':
      return `第 ${round} 天 · 结算`;
    case 'ended':
      return '对局结束';
    case 'lobby':
      return '准备阶段';
    default:
      return phaseLabels[fallback];
  }
}

function toUiPhase(room: LiveRoomState | undefined): GamePhase {
  if (!room || room.phase === 'lobby') return 'lobby';
  if (room.phase === 'role_reveal') return 'role';
  if (room.phase.startsWith('night')) return 'night';
  if (room.phase === 'ended' || room.status === 'finished') return 'result';
  return 'day';
}

function presetDescription(preset: 6 | 9 | 12): string {
  if (preset === 6) return '2 狼人 · 预言家 · 女巫 · 2 村民';
  if (preset === 12) {
    return '4 狼人 · 预言家 · 女巫 · 猎人 · 守卫 · 4 村民';
  }
  return '3 狼人 · 预言家 · 女巫 · 猎人 · 3 村民';
}

export function GameExperience({
  requestedMode,
  roomCode,
}: {
  requestedMode: RequestedRoomMode;
  roomCode: string;
}) {
  const { preferences } = useUiPreferences();
  const live = useLiveRoom(roomCode, requestedMode);
  const isDemo = live.mode === 'demo';
  const phase = toUiPhase(live.room);
  const paused = live.room?.isPaused ?? false;
  const seconds = isDemo ? live.seconds : live.seconds;
  const activeActorId = live.room?.game?.currentActorIds?.[0];
  const activeSeat = activeActorId
    ? live.room?.seats.find((seat) => seat.id === activeActorId)
    : undefined;
  const aiThinking =
    !!activeSeat &&
    activeSeat.kind !== 'human' &&
    seconds > 0 &&
    (live.room?.phase === 'discussion' ||
      live.room?.phase === 'sheriff_campaign' ||
      live.room?.phase === 'last_words');
  const roomPlayers = useMemo(() => playersFromRoom(live.room), [live.room]);
  // 结算页时间线：所有 hooks 必须在任何提前 return 之前调用，否则 hooks 数量会随连接状态变化
  const resultTimeline = useMemo(() => {
    const seatOf = (playerId: string) =>
      live.room?.seats.find((seat) => seat.id === playerId)?.number;
    const log = live.room?.publicLog;
    const lines =
      log && log.length > 0 ? judgeLines(log, seatOf) : judgeLinesFromEvents(live.events, seatOf);
    return lines
      .filter((line) => line.tone !== 'judge')
      .slice(-6)
      .map((line) => line.text);
  }, [live.events, live.room]);
  // 快速演示（speed=fast）用于自动化验证，跳过 2 秒以上的昼夜过场
  const [fastDemo, setFastDemo] = useState(false);
  useEffect(() => {
    if (!isDemo) return;
    setFastDemo(new URLSearchParams(window.location.search).get('speed') === 'fast');
  }, [isDemo]);

  useEffect(() => {
    if (!isDemo) return;
    if (phase === 'role') playUiTone('reveal', preferences);
  }, [isDemo, phase, preferences]);

  const togglePause = () => {
    if (phase === 'lobby' || phase === 'result') return;
    if (isDemo || live.isHost) {
      playUiTone('tap', preferences);
      void live.hostControl(paused ? 'resume' : 'pause');
    }
  };

  if (!isDemo && live.mode !== 'live') {
    return (
      <main className="game-page phase-lobby" id="main-content">
        <div className="game-background" aria-hidden="true">
          <div className="game-moon" />
          <div className="roofline" />
          <div className="mist-layer" />
        </div>
        <SiteHeader
          compact
          connectionLabel={live.mode === 'connecting' ? '正在连接' : '连接不可用'}
          roomCode={roomCode}
        />
        <section className="connection-gate ornate-panel">
          <span className="connection-emblem">
            {live.mode === 'connecting' ? <Icons.moon size={34} /> : <Icons.shield size={34} />}
          </span>
          <p className="panel-kicker">LIVE ROOM</p>
          <h1>{live.mode === 'connecting' ? '正在恢复实时房间' : '无法进入实时房间'}</h1>
          <p aria-live="polite">{live.error ?? '正在使用安全会话连接服务器，请稍候。'}</p>
          <div className="connection-actions">
            <button
              className="primary-button"
              disabled={live.mode === 'connecting'}
              onClick={live.retry}
              type="button"
            >
              重新连接
            </button>
            <button className="secondary-button" onClick={live.enterDemo} type="button">
              明确进入本地演示
            </button>
            <a className="ghost-button" href="/">
              返回首页
            </a>
          </div>
          <small>本地演示不会写入线上房间，也不会伪装成其他真人玩家。</small>
        </section>
      </main>
    );
  }

  if (!isDemo && live.isObserver && live.room) {
    return (
      <ObserverExperience
        error={live.error}
        events={live.events}
        onHostControl={live.hostControl}
        pending={live.pending}
        room={live.room}
        roomCode={roomCode}
        observerState={live.observerState}
        seconds={live.seconds}
      />
    );
  }

  const privateState = hasPrivatePlayerState(live.privateState) ? live.privateState : undefined;
  const inTable = phase !== 'lobby' && phase !== 'result' && !!live.room;

  return (
    <main className={`game-page phase-${phase}`} id="main-content">
      <div className="game-background" aria-hidden="true">
        <div className="game-moon" />
        <div className="roofline" />
        <div className="mist-layer" />
      </div>
      <AnimatePresence initial={false}>
        <m.div
          animate={{ opacity: 0 }}
          aria-hidden="true"
          className={`phase-light phase-light--${phase === 'night' || phase === 'role' ? 'night' : 'day'}`}
          initial={{ opacity: 0.5 }}
          key={phase}
          transition={motionTokens.phase}
        />
      </AnimatePresence>
      {phase === 'result' ? <ParticleCanvas mode="embers" /> : null}
      <PhaseCinematic disabled={fastDemo} phase={phase} />
      {!isDemo ? <IntroCinematic /> : null}
      {!isDemo && phase === 'role' ? <DealCinematic count={roomPlayers.length} /> : null}
      <SiteHeader
        compact
        connectionLabel={isDemo ? '本地演示' : '实时连接'}
        {...(live.room ? { playerCount: live.room.seats.length } : {})}
        roomCode={roomCode}
      />

      <div className="game-topbar">
        <div className="phase-status">
          <span>{livePhaseLabel(live.room, phase)}</span>
          {seconds > 0 ? (
            <strong
              aria-label={`剩余 ${seconds} 秒`}
              className={seconds <= 10 ? 'fx-timer-urgent' : undefined}
            >
              {String(Math.floor(seconds / 60)).padStart(2, '0')}:
              {String(seconds % 60).padStart(2, '0')}
            </strong>
          ) : null}
          {aiThinking ? (
            <span className="thinking-chip" data-testid="ai-thinking">
              <i aria-hidden="true" />
              {activeSeat?.number} 号 AI 思考中
            </span>
          ) : null}
        </div>

        {/* 连接状态并入顶栏，作为中间的小胶囊 */}
        <div
          className={`connection-strip connection-strip--${isDemo ? 'demo' : 'live'}`}
          data-testid="room-connection-mode"
        >
          <span aria-hidden="true" className="connection-dot" />
          <div className="connection-copy">
            <span role="status">
              {isDemo ? '本地演示模式：完整一局由浏览器内的真实引擎驱动' : '实时房间已连接'}
            </span>
            {!isDemo ? <span aria-hidden="true"> · 状态版本 {live.room?.version ?? 0}</span> : null}
          </div>
          {live.error ? <strong role="alert">{live.error}</strong> : null}
        </div>

        <div className="host-controls">
          {phase !== 'lobby' && phase !== 'result' && (isDemo || live.isHost) ? (
            <button
              className="secondary-button compact-button"
              disabled={!isDemo && live.pending !== null}
              onClick={togglePause}
              type="button"
            >
              {paused ? '继续' : '暂停'} {paused ? '▶' : 'Ⅱ'}
            </button>
          ) : null}
        </div>
      </div>

      <nav aria-label={isDemo ? '本地演示阶段预览' : '实时对局进度'} className="phase-nav">
        <ol>
          {phaseOrder.map((item, index) => (
            <li
              aria-current={phase === item ? 'step' : undefined}
              className={phase === item ? 'active' : ''}
              key={item}
            >
              <span>{index + 1}</span>
              {phaseLabels[item]}
            </li>
          ))}
        </ol>
      </nav>

      <AnimatePresence initial={false} mode="wait">
        <m.div
          animate="enter"
          className="game-stage"
          data-testid={`room-stage-${phase}`}
          exit="exit"
          initial="initial"
          key={inTable ? 'table' : phase}
          transition={motionTokens.phase}
          variants={phaseVariants}
        >
          {phase === 'lobby' ? (
            <LobbyStage
              isDemo={isDemo}
              isHost={live.isHost}
              onReady={live.setReady}
              onStart={async (aiSeats) => {
                if (isDemo) {
                  playUiTone('reveal', preferences);
                  return live.configureAndStart(aiSeats);
                }
                return live.configureAndStart(aiSeats);
              }}
              ownReady={live.ownSeat?.ready ?? false}
              pending={live.pending}
              room={live.room}
              roomCode={roomCode}
            />
          ) : null}
          {inTable && live.room ? (
            <TableStage
              error={live.error}
              events={live.events}
              isDemo={isDemo}
              onAction={async (action) =>
                live.submitAction({ ...action, idempotencyKey: makeIdempotencyKey(action.type) })
              }
              onSend={live.sendChat}
              paused={paused}
              players={roomPlayers}
              privateState={privateState}
              room={live.room}
              seconds={seconds}
            />
          ) : null}
          {phase === 'result' ? (
            <ResultStage
              isDemo={isDemo}
              onRestart={() => {
                if (isDemo) {
                  playUiTone('tap', preferences);
                  live.restartDemo();
                }
              }}
              players={roomPlayers}
              room={live.room}
              timeline={resultTimeline}
            />
          ) : null}
        </m.div>
      </AnimatePresence>
    </main>
  );
}

function LobbyStage({
  isDemo,
  isHost,
  onReady,
  onStart,
  ownReady,
  pending,
  room,
  roomCode,
}: {
  isDemo: boolean;
  isHost: boolean;
  onReady: (ready: boolean) => Promise<boolean>;
  onStart: (seats: readonly AiSeatInput[]) => Promise<boolean>;
  ownReady: boolean;
  pending: string | null;
  room: LiveRoomState | undefined;
  roomCode: string;
}) {
  const { preferences } = useUiPreferences();
  const [draftModels, setDraftModels] = useState<Record<number, string>>({});
  const [draftPersonalities, setDraftPersonalities] = useState<Record<number, AiPersonalityId>>({});
  const [copied, setCopied] = useState(false);
  const preset = room?.preset ?? 9;
  const actualPlayers = playersFromRoom(room);

  const seatList = useMemo(() => {
    if (isDemo) return actualPlayers;
    const bySeat = new Map(actualPlayers.map((player) => [player.seat, player]));
    return Array.from({ length: preset }, (_, index): PlayerSummary => {
      const seat = index + 1;
      const actual = bySeat.get(seat);
      if (actual) return actual;
      const defaultModel = activeAiModels[index % activeAiModels.length] ?? activeAiModels[0];
      const selectedLabel = draftModels[seat] ?? defaultModel.label;
      return {
        seat,
        name: `${selectedLabel} · ${seat}`,
        kind: 'ai',
        ready: true,
        alive: true,
        ai: {
          provider: selectedLabel,
          model: selectedLabel,
          personality: '逻辑型',
        },
      };
    });
  }, [actualPlayers, draftModels, isDemo, preset]);

  const updateModel = (seat: number, model: string) => {
    if (isDemo) return;
    setDraftModels((current) => ({ ...current, [seat]: model }));
  };

  const updatePersonality = (seat: number, personality: AiPersonalityId) => {
    if (isDemo) return;
    setDraftPersonalities((current) => ({ ...current, [seat]: personality }));
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_200);
    } catch {
      setCopied(false);
    }
    playUiTone('tap', preferences);
  };

  const start = () => {
    const aiSeats: AiSeatInput[] = seatList.flatMap((player) => {
      if (player.kind === 'human') return [];
      const selected =
        activeAiModels.find((model) => model.label === draftModels[player.seat]) ??
        aiModelForPlayer(player) ??
        activeAiModels[(player.seat - 1) % activeAiModels.length] ??
        activeAiModels[0];
      return [
        {
          seatNumber: player.seat,
          providerId: selected.providerId,
          modelId: selected.modelId,
          personality: draftPersonalities[player.seat] ?? 'logical',
        },
      ];
    });
    void onStart(aiSeats);
  };

  const humanCount = seatList.filter((player) => player.kind === 'human').length;
  const aiCount = seatList.length - humanCount;

  return (
    <section className="lobby-layout">
      <div className="lobby-main ornate-panel">
        <div className="section-heading">
          <div>
            <p className="panel-kicker">{isDemo ? '等待月升 · 本地演示' : '等待月升'}</p>
            <h1>{preset} 人标准局</h1>
            <p>
              {presetDescription(preset)}
              {isDemo ? ' · 网易标准流程：警长竞选 / 发言 / 放逐 / 遗言 / 猎人开枪' : ''}
            </p>
          </div>
          <button className="room-code" onClick={copyCode} type="button">
            <span>房间码</span>
            <strong>{roomCode}</strong>
            <Icons.copy size={17} />
            {copied ? <i>已复制</i> : null}
          </button>
        </div>

        <div className={`seat-grid seats-${seatList.length}`}>
          {seatList.map((player, index) => (
            <m.article
              animate={{ opacity: 1, y: 0 }}
              className={`seat-card ${player.kind === 'human' ? 'human' : 'ai'}`}
              initial={{ opacity: 0, y: 12 }}
              key={`${player.seat}-${player.kind}`}
              layout
              transition={{ ...motionTokens.spring, delay: index * 0.025 }}
            >
              <PlayerPortrait player={player} />
              <div className="seat-info">
                <span>
                  {player.seat} 号 ·{' '}
                  {player.kind === 'human'
                    ? '真人'
                    : player.kind === 'takeover'
                      ? 'AI 接管'
                      : isDemo
                        ? '演示 bot'
                        : 'AI'}
                </span>
                <strong>{player.name}</strong>
                {player.ai && isDemo ? (
                  // 本地演示的 bot 由浏览器内规则引擎驱动，不调用任何模型，所以不给假下拉框
                  <span
                    className="ready-label bot-mode-label"
                    title="本地演示的 bot 由浏览器内的规则引擎驱动，不调用 AI 模型；想用 Kimi / DeepSeek 当 bot 请开实时房间"
                  >
                    本地规则 bot · 不调用模型
                  </span>
                ) : player.ai ? (
                  <label className="mini-select">
                    <span className="sr-only">为 {player.seat} 号选择模型</span>
                    <select
                      autoComplete="off"
                      disabled={player.kind === 'takeover'}
                      name={`seat-${player.seat}-model`}
                      onChange={(event) => updateModel(player.seat, event.target.value)}
                      value={
                        draftModels[player.seat] ??
                        aiModelForPlayer(player)?.label ??
                        activeAiModels[0].label
                      }
                    >
                      {activeAiModels.map((model) => (
                        <option key={model.label} value={model.label}>
                          {model.label}
                        </option>
                      ))}
                    </select>
                    <Icons.chevron size={16} />
                  </label>
                ) : (
                  <span className="ready-label">{player.ready ? '已准备' : '等待准备'}</span>
                )}
                {player.ai && !isDemo && player.kind !== 'takeover' ? (
                  <label className="mini-select mini-select--personality">
                    <span className="sr-only">为 {player.seat} 号选择性格</span>
                    <select
                      autoComplete="off"
                      name={`seat-${player.seat}-personality`}
                      onChange={(event) =>
                        updatePersonality(player.seat, event.target.value as AiPersonalityId)
                      }
                      value={draftPersonalities[player.seat] ?? 'logical'}
                    >
                      {aiPersonalities.map((personality) => (
                        <option key={personality.id} value={personality.id}>
                          {personality.label}
                        </option>
                      ))}
                    </select>
                    <Icons.chevron size={16} />
                  </label>
                ) : null}
              </div>
              <span
                aria-label={player.ready ? '已准备' : '未准备'}
                className="ready-indicator"
                role="img"
                title={player.ready ? '已准备' : '未准备'}
              />
            </m.article>
          ))}
        </div>
      </div>

      <aside className="lobby-sidebar">
        <section className="ornate-panel room-summary">
          <p className="panel-kicker">本局配置</p>
          <h2>月隐村 · 标准规则</h2>
          <dl>
            <div>
              <dt>人数</dt>
              <dd>
                {seatList.length} / {preset}
              </dd>
            </div>
            <div>
              <dt>真人</dt>
              <dd>{humanCount} 人</dd>
            </div>
            <div>
              <dt>{isDemo ? '演示 bot' : 'AI 补位'}</dt>
              <dd>{aiCount} 席</dd>
            </div>
            {isDemo ? (
              <div>
                <dt>bot 类型</dt>
                <dd>本地规则 bot · 不调用模型</dd>
              </div>
            ) : null}
            <div>
              <dt>发言时长</dt>
              <dd>{isDemo ? '按字数留阅读时间' : '120 秒'}</dd>
            </div>
            <div>
              <dt>胜利条件</dt>
              <dd>屠边</dd>
            </div>
          </dl>
        </section>
        {isDemo || isHost ? (
          <button
            className="primary-button primary-button--large"
            disabled={pending !== null}
            onClick={start}
            type="button"
          >
            <span>
              {pending === 'start'
                ? '正在配置并开局…'
                : isDemo
                  ? '所有人已准备 · 开始演示'
                  : '补齐 AI 并开始实时对局'}
            </span>
            <Icons.arrow />
          </button>
        ) : (
          <button
            className="primary-button primary-button--large"
            disabled={pending !== null}
            onClick={() => void onReady(!ownReady)}
            type="button"
          >
            <span>{pending === 'ready' ? '正在同步…' : ownReady ? '取消准备' : '我已准备'}</span>
            <Icons.arrow />
          </button>
        )}
        <p className="secure-note">
          <Icons.shield size={16} />
          {isDemo
            ? '演示在浏览器内跑完整一局：天黑 → 技能 → 上警 → 发言 → 投票 → 遗言 → 天黑，直到分出胜负'
            : '身份由服务器独立分配，私密状态只发给当前会话'}
        </p>
        {isDemo ? (
          <a className="ghost-button" href="/">
            想让 bot 用 Kimi / DeepSeek？去开 AI 实时房间 <Icons.arrow />
          </a>
        ) : null}
      </aside>
    </section>
  );
}

function ResultStage({
  isDemo,
  onRestart,
  players,
  room,
  timeline,
}: {
  isDemo: boolean;
  onRestart: () => void;
  players: readonly PlayerSummary[];
  room: LiveRoomState | undefined;
  timeline: readonly string[];
}) {
  const roleCounts = useMemo(() => countRevealedRoles(players), [players]);
  const winner = room?.game?.winner;
  const presentation = resultPresentation(winner);
  const entries =
    timeline.length > 0
      ? timeline
      : [isDemo ? '本局由浏览器内的真实引擎结算' : '服务器未提供公开事件摘要'];
  const mySeat = players.find((player) => player.kind === 'human');
  const myWon =
    winner !== undefined && mySeat?.role !== undefined
      ? (winner === 'werewolves') === (mySeat.role === '狼人')
      : undefined;

  return (
    <section className="result-stage">
      <m.div
        animate={{ opacity: 1, scale: 1, y: 0 }}
        aria-live="polite"
        className={`victory-emblem ${presentation.ready ? '' : 'syncing'}`}
        initial={{ opacity: 0, scale: 0.78, y: 16 }}
        role="status"
        transition={{ type: 'spring', stiffness: 270, damping: 22 }}
      >
        {presentation.ready ? <VictoryRays /> : null}
        <span>
          {!presentation.ready ? (
            <Icons.moon size={32} />
          ) : winner === 'good' ? (
            <Icons.sun size={32} />
          ) : (
            <Icons.wolf size={32} />
          )}
        </span>
        <p>
          {!presentation.ready ? '对局已结束' : winner === 'werewolves' ? '夜幕降临' : '黎明降临'}
        </p>
        <h1>{presentation.title}</h1>
        <small>
          {presentation.description}
          {myWon === undefined ? '' : myWon ? ' · 你所在的阵营获胜' : ' · 你所在的阵营落败'}
        </small>
      </m.div>

      <div className="result-layout">
        <div className="identity-board ornate-panel">
          <div className="section-heading">
            <div>
              <p className="panel-kicker">身份揭晓</p>
              <h2>{room?.preset ?? 9} 人标准局</h2>
            </div>
            <div className="camp-count">
              <span>好人 {roleCounts.good}</span>
              <span>狼人 {roleCounts.wolf}</span>
            </div>
          </div>
          <div className="identity-grid">
            {players.map((player, index) => (
              <m.article
                animate={{ opacity: 1, rotateY: 0 }}
                className={`identity-card ${
                  player.role === undefined ? 'unknown' : player.role === '狼人' ? 'wolf' : 'good'
                }`}
                initial={{ opacity: 0, rotateY: 80 }}
                key={player.seat}
                transition={{
                  ...motionTokens.spring,
                  delay: 0.16 + index * 0.045,
                }}
              >
                <PlayerPortrait player={player} />
                <span>
                  {player.seat} 号 · {player.name.split(' · ')[0]}
                </span>
                <strong>{player.role ?? '未公开'}</strong>
                <small>{player.alive ? '存活至终局' : '已出局'}</small>
              </m.article>
            ))}
          </div>
        </div>

        <aside className="result-summary ornate-panel">
          <p className="panel-kicker">关键时刻</p>
          <h2>对局时间线</h2>
          <ol className="timeline">
            {entries.map((entry, index) => (
              <li key={`${entry}-${index}`}>
                <span>{timeline.length > 0 ? `第 ${index + 1} 步` : '结束'}</span>
                <p>{entry}</p>
              </li>
            ))}
          </ol>
          <div className="model-mvp">
            <Icons.bot size={24} />
            <div>
              <span>{isDemo ? '演示说明' : 'AI 数据'}</span>
              <strong>
                {isDemo ? '本地完整一局 · 浏览器内真实引擎' : '以模型管理实时统计为准'}
              </strong>
            </div>
            <b>{isDemo ? 'DEMO' : '—'}</b>
          </div>
          {isDemo ? (
            <button className="primary-button" onClick={onRestart} type="button">
              再来一局 <Icons.arrow />
            </button>
          ) : (
            <button className="primary-button" disabled type="button">
              实时再来一局接口待开放
            </button>
          )}
          <a className="ghost-button" href="/">
            返回首页
          </a>
        </aside>
      </div>
    </section>
  );
}
