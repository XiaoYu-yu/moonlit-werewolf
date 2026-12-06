import type { UiPreferences } from './types';

let audioContext: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext;
  if (!AudioContextClass) return null;
  audioContext ??= new AudioContextClass();
  return audioContext;
}

export async function unlockAudio(): Promise<void> {
  const audio = context();
  if (audio?.state === 'suspended') await audio.resume();
}

export function playUiTone(
  kind: 'tap' | 'reveal' | 'confirm' | 'victory',
  preferences: UiPreferences,
): void {
  if (!preferences.soundEnabled || preferences.masterVolume <= 0) return;
  const audio = context();
  if (!audio || audio.state !== 'running') return;

  const frequencies = {
    tap: [310],
    reveal: [220, 440],
    confirm: [420, 630],
    victory: [330, 495, 660],
  }[kind];
  const now = audio.currentTime;

  frequencies.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = now + index * 0.055;
    oscillator.type = kind === 'victory' ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, preferences.masterVolume * 0.055),
      start + 0.012,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.14);
  });
}

export type GameCueKind =
  'night' | 'dawn' | 'wolf' | 'seer' | 'poison' | 'heal' | 'guard' | 'hunter' | 'vote' | 'death';

interface CueNote {
  frequency: number;
  endFrequency?: number;
  start: number;
  duration: number;
  type: OscillatorType;
  gain: number;
}

const gameCueNotes: Record<GameCueKind, readonly CueNote[]> = {
  night: [
    { frequency: 220, endFrequency: 110, start: 0, duration: 1.1, type: 'sine', gain: 0.5 },
    { frequency: 165, endFrequency: 82, start: 0.12, duration: 1.2, type: 'triangle', gain: 0.32 },
  ],
  dawn: [
    { frequency: 392, start: 0, duration: 0.5, type: 'triangle', gain: 0.4 },
    { frequency: 523, start: 0.14, duration: 0.5, type: 'triangle', gain: 0.4 },
    { frequency: 659, start: 0.28, duration: 0.72, type: 'triangle', gain: 0.42 },
  ],
  wolf: [
    { frequency: 150, endFrequency: 68, start: 0, duration: 0.5, type: 'sawtooth', gain: 0.3 },
    { frequency: 156, endFrequency: 72, start: 0.02, duration: 0.5, type: 'sawtooth', gain: 0.22 },
  ],
  seer: [
    { frequency: 880, start: 0, duration: 0.3, type: 'sine', gain: 0.26 },
    { frequency: 1318, start: 0.1, duration: 0.3, type: 'sine', gain: 0.22 },
    { frequency: 1760, start: 0.2, duration: 0.44, type: 'sine', gain: 0.18 },
  ],
  poison: [
    { frequency: 320, endFrequency: 190, start: 0, duration: 0.16, type: 'sine', gain: 0.34 },
    { frequency: 280, endFrequency: 160, start: 0.14, duration: 0.16, type: 'sine', gain: 0.3 },
    { frequency: 240, endFrequency: 130, start: 0.28, duration: 0.24, type: 'sine', gain: 0.28 },
  ],
  heal: [
    { frequency: 523, start: 0, duration: 0.34, type: 'sine', gain: 0.32 },
    { frequency: 659, start: 0.12, duration: 0.34, type: 'sine', gain: 0.3 },
    { frequency: 784, start: 0.24, duration: 0.5, type: 'sine', gain: 0.3 },
  ],
  guard: [
    { frequency: 660, start: 0, duration: 0.3, type: 'triangle', gain: 0.3 },
    { frequency: 990, start: 0.03, duration: 0.36, type: 'sine', gain: 0.2 },
  ],
  hunter: [
    { frequency: 90, endFrequency: 46, start: 0, duration: 0.26, type: 'square', gain: 0.3 },
    { frequency: 1800, endFrequency: 320, start: 0, duration: 0.1, type: 'sawtooth', gain: 0.16 },
  ],
  vote: [{ frequency: 190, endFrequency: 120, start: 0, duration: 0.12, type: 'sine', gain: 0.42 }],
  death: [
    { frequency: 110, start: 0, duration: 0.9, type: 'sine', gain: 0.36 },
    { frequency: 220, start: 0.02, duration: 0.7, type: 'sine', gain: 0.16 },
  ],
};

export function playGameCue(kind: GameCueKind, preferences: UiPreferences): void {
  if (!preferences.soundEnabled || preferences.masterVolume <= 0) return;
  const audio = context();
  if (!audio || audio.state !== 'running') return;

  const now = audio.currentTime;
  for (const note of gameCueNotes[kind]) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = now + note.start;
    const end = start + note.duration;
    oscillator.type = note.type;
    oscillator.frequency.setValueAtTime(note.frequency, start);
    if (note.endFrequency !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(note.endFrequency, end);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, preferences.masterVolume * 0.05 * note.gain),
      start + 0.02,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
  }
}
