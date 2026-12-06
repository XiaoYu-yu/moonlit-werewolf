'use client';

import { useEffect, useRef, useState } from 'react';

import { playGameCue } from '@/lib/sensory';
import type { GamePhase, Role } from '@/lib/types';

import { useUiPreferences } from './app-providers';
import { Icons } from './icons';

export type SkillBurstKind = 'wolf' | 'seer' | 'poison' | 'heal' | 'guard' | 'hunter';

export const roleFactionClass: Record<Role, string> = {
  狼人: 'wolf',
  村民: 'villager',
  预言家: 'seer',
  女巫: 'witch',
  猎人: 'hunter',
  守卫: 'guard',
};

const cinematicStars = [
  { left: 8, top: 14, delay: 0, size: 2 },
  { left: 18, top: 30, delay: 0.4, size: 1.5 },
  { left: 27, top: 10, delay: 0.9, size: 2 },
  { left: 38, top: 24, delay: 0.2, size: 1.5 },
  { left: 49, top: 8, delay: 1.1, size: 2.5 },
  { left: 58, top: 19, delay: 0.6, size: 1.5 },
  { left: 67, top: 31, delay: 0.1, size: 2 },
  { left: 76, top: 12, delay: 0.8, size: 2 },
  { left: 85, top: 26, delay: 0.3, size: 1.5 },
  { left: 93, top: 16, delay: 1.2, size: 2 },
  { left: 13, top: 46, delay: 0.7, size: 1.5 },
  { left: 31, top: 42, delay: 1.0, size: 2 },
  { left: 70, top: 45, delay: 0.5, size: 1.5 },
  { left: 89, top: 41, delay: 0.9, size: 2 },
] as const;

const poisonBubbles = [
  { left: 38, delay: 0, size: 10 },
  { left: 46, delay: 0.18, size: 14 },
  { left: 52, delay: 0.08, size: 8 },
  { left: 58, delay: 0.26, size: 12 },
  { left: 43, delay: 0.34, size: 7 },
  { left: 55, delay: 0.42, size: 9 },
] as const;

const healSparkles = [
  { left: 40, top: 56, delay: 0 },
  { left: 48, top: 48, delay: 0.14 },
  { left: 56, top: 54, delay: 0.26 },
  { left: 50, top: 62, delay: 0.38 },
] as const;

/**
 * Full-screen ceremonial overlay for nightfall / daybreak, in the spirit of a
 * hosted werewolf table. Purely decorative: never intercepts pointer events,
 * never renders under reduced motion or the low performance tier, and removes
 * itself from the DOM once the animation window ends.
 */
export function PhaseCinematic({
  disabled = false,
  phase,
}: {
  disabled?: boolean;
  phase: GamePhase;
}) {
  const { preferences, tier } = useUiPreferences();
  const previousPhase = useRef<GamePhase | null>(null);
  const [cinematic, setCinematic] = useState<{ kind: 'night' | 'dawn'; id: number } | null>(null);

  useEffect(() => {
    const previous = previousPhase.current;
    previousPhase.current = phase;
    if (disabled || previous === null || previous === phase || tier === 'low') return;
    if (phase === 'night') {
      setCinematic({ kind: 'night', id: Date.now() });
      playGameCue('night', preferences);
    } else if (phase === 'day' && (previous === 'night' || previous === 'role')) {
      setCinematic({ kind: 'dawn', id: Date.now() });
      playGameCue('dawn', preferences);
    }
  }, [disabled, phase, preferences, tier]);

  useEffect(() => {
    if (disabled) setCinematic(null);
  }, [disabled]);

  useEffect(() => {
    if (!cinematic) return;
    const timer = window.setTimeout(
      () => setCinematic(null),
      cinematic.kind === 'night' ? 2_650 : 2_450,
    );
    return () => window.clearTimeout(timer);
  }, [cinematic]);

  if (!cinematic || tier === 'low' || disabled) return null;

  return (
    <div
      aria-hidden="true"
      className={`fx-cinematic fx-cinematic--${cinematic.kind}`}
      key={cinematic.id}
    >
      <div className="fx-cinematic-sky" />
      {cinematic.kind === 'night' ? (
        <>
          <div className="fx-stars">
            {cinematicStars.map((star, index) => (
              <i
                key={index}
                style={{
                  left: `${star.left}%`,
                  top: `${star.top}%`,
                  width: star.size,
                  height: star.size,
                  animationDelay: `${star.delay}s`,
                }}
              />
            ))}
          </div>
          <div className="fx-moon" />
          <div className="fx-mist" />
        </>
      ) : (
        <>
          <div className="fx-dawn-rays" />
          <div className="fx-sun" />
        </>
      )}
      <div className="fx-cinematic-title">
        {cinematic.kind === 'night' ? <Icons.moon size={30} /> : <Icons.sun size={30} />}
        <strong>{cinematic.kind === 'night' ? '天黑请闭眼' : '天亮了'}</strong>
        <small>
          {cinematic.kind === 'night' ? '夜色降临，技能将暗中执行' : '昨夜的结果即将公布'}
        </small>
      </div>
    </div>
  );
}

/**
 * Short full-screen skill flourish shown when the local player commits a night
 * action. Decorative only; the authoritative action still travels through the
 * private socket path unchanged.
 */
export function SkillBurst({ kind }: { kind: SkillBurstKind | null }) {
  const { tier } = useUiPreferences();
  if (!kind || tier === 'low') return null;

  return (
    <div aria-hidden="true" className={`fx-burst fx-burst--${kind}`}>
      {kind === 'wolf' ? (
        <>
          <i className="fx-claw fx-claw-1" />
          <i className="fx-claw fx-claw-2" />
          <i className="fx-claw fx-claw-3" />
          <span className="fx-burst-glyph">
            <Icons.wolf size={46} />
          </span>
        </>
      ) : null}
      {kind === 'seer' ? (
        <>
          <i className="fx-rune-ring" />
          <i className="fx-rune-ring fx-rune-ring--inner" />
          <i className="fx-seer-eye" />
        </>
      ) : null}
      {kind === 'poison' ? (
        <>
          <i className="fx-poison-glow" />
          {poisonBubbles.map((bubble, index) => (
            <i
              className="fx-bubble"
              key={index}
              style={{
                left: `${bubble.left}%`,
                width: bubble.size,
                height: bubble.size,
                animationDelay: `${bubble.delay}s`,
              }}
            />
          ))}
        </>
      ) : null}
      {kind === 'heal' ? (
        <>
          <i className="fx-heal-ring" />
          {healSparkles.map((sparkle, index) => (
            <i
              className="fx-sparkle"
              key={index}
              style={{
                left: `${sparkle.left}%`,
                top: `${sparkle.top}%`,
                animationDelay: `${sparkle.delay}s`,
              }}
            />
          ))}
        </>
      ) : null}
      {kind === 'guard' ? (
        <>
          <i className="fx-shield-ring" />
          <span className="fx-burst-glyph fx-burst-glyph--guard">
            <Icons.shield size={42} />
          </span>
        </>
      ) : null}
      {kind === 'hunter' ? (
        <>
          <i className="fx-shot-flash" />
          <i className="fx-crosshair fx-crosshair--h" />
          <i className="fx-crosshair fx-crosshair--v" />
          <i className="fx-shot-ring" />
        </>
      ) : null}
    </div>
  );
}

/**
 * Opening title sequence shown once when a table is entered. Plays over the
 * lobby and removes itself, so the lobby is reached automatically without any
 * click. Decorative only.
 */
export function IntroCinematic() {
  const { tier } = useUiPreferences();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 2_900);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible || tier === 'low') return null;

  return (
    <div aria-hidden="true" className="fx-intro">
      <div className="fx-intro-sky" />
      <div className="fx-stars">
        {cinematicStars.map((star, index) => (
          <i
            key={index}
            style={{
              left: `${star.left}%`,
              top: `${star.top}%`,
              width: star.size,
              height: star.size,
              animationDelay: `${star.delay}s`,
            }}
          />
        ))}
      </div>
      <div className="fx-intro-moon" />
      <div className="fx-intro-title">
        <Icons.moon size={40} />
        <strong>月夜狼人杀</strong>
        <small>真实 AI 同桌 · 正式规则对局</small>
      </div>
      <div className="fx-intro-ring" />
    </div>
  );
}

const dealCards = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

/**
 * Card-dealing flourish played when roles are dealt. Cards fan out from the
 * centre and fade; the private role card underneath is untouched.
 */
export function DealCinematic({ count }: { count: number }) {
  const { tier } = useUiPreferences();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 2_300);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible || tier === 'low') return null;

  return (
    <div aria-hidden="true" className="fx-deal">
      <div className="fx-deal-table" />
      {dealCards.slice(0, Math.max(6, Math.min(count, 12))).map((index) => (
        <i
          className="fx-deal-card"
          key={index}
          style={{ animationDelay: `${index * 0.09}s`, ['--deal-index' as string]: index }}
        />
      ))}
      <div className="fx-deal-title">
        <strong>发牌中</strong>
        <small>身份只属于你自己</small>
      </div>
    </div>
  );
}

/** Three animated bars marking the seat that currently holds the floor. */
export function SpeakingEqualizer() {
  return (
    <span aria-hidden="true" className="fx-equalizer">
      <i />
      <i />
      <i />
    </span>
  );
}

/** One-shot radial burst behind the role card at the moment of reveal. */
export function RevealBurst({ faction }: { faction: string }) {
  return <span aria-hidden="true" className={`fx-reveal-burst fx-reveal-burst--${faction}`} />;
}

/** Rotating light rays behind a decided victory emblem. */
export function VictoryRays() {
  return <span aria-hidden="true" className="fx-victory-rays" />;
}

/** Slam-in seal for eliminated players on the dawn board. */
export function DeathStamp() {
  return (
    <span aria-hidden="true" className="fx-death-stamp">
      出局
    </span>
  );
}

/** Slam-in seal confirming the local vote was submitted. */
export function VoteSeal() {
  return (
    <span aria-hidden="true" className="fx-vote-seal">
      已投票
    </span>
  );
}
