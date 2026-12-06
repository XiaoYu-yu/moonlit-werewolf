import type { LiveRoomState } from './live-api';

export type DaySurface =
  'discussion' | 'voting' | 'last-words' | 'dawn' | 'hunter-shot' | 'sheriff';

export function daySurfaceForPhase(phase: LiveRoomState['phase'] | undefined): DaySurface {
  if (phase === 'voting') return 'voting';
  if (phase === 'last_words') return 'last-words';
  if (phase === 'dawn' || phase === 'resolution') return 'dawn';
  if (phase === 'hunter_shot') return 'hunter-shot';
  if (
    phase === 'sheriff_signup' ||
    phase === 'sheriff_campaign' ||
    phase === 'sheriff_vote' ||
    phase === 'sheriff_badge' ||
    phase === 'sheriff_order'
  ) {
    return 'sheriff';
  }
  return 'discussion';
}
