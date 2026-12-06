import type { ChatMessage } from './types';
import type { LiveGameEvent, LiveRoomState } from './live-api';

/** 把实时事件流（真人 chat.message / AI ai.action 带文本）转成发言记录。 */
export function chatMessagesFromEvents(
  events: readonly LiveGameEvent[],
  room: LiveRoomState | undefined,
): ChatMessage[] {
  return events.flatMap((event, index) => {
    const isHumanChat = event.type === 'chat.message';
    const isAiSpeech = event.type === 'ai.action' && typeof event.message === 'string';
    if ((!isHumanChat && !isAiSpeech) || typeof event.message !== 'string') {
      return [];
    }

    const actorId = typeof event.actorId === 'string' ? event.actorId : undefined;
    const actorSeat = actorId ? room?.seats.find((seat) => seat.id === actorId) : undefined;
    const eventSeat =
      typeof event.seatNumber === 'number'
        ? event.seatNumber
        : typeof event.seat === 'number'
          ? event.seat
          : (actorSeat?.number ?? null);
    const author =
      typeof event.nickname === 'string'
        ? event.nickname
        : typeof event.author === 'string'
          ? event.author
          : (actorSeat?.nickname ?? (isAiSpeech ? 'AI 玩家' : '房间玩家'));

    return [
      {
        id:
          typeof event.id === 'string'
            ? event.id
            : `live-${event.version ?? event.at ?? index}-${index}`,
        seat: eventSeat,
        author,
        text: event.message,
        tone: 'normal' as const,
      },
    ];
  });
}
