import type { Role } from '@werewolf/contracts';

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function createSeededRandom(seed: number): () => number {
  return mulberry32(seed);
}

/** 按种子与回合确定性抽取一项（狼刀平票随机等场景），保证回放一致。 */
export function seededPick<T>(items: readonly T[], seed: number, round: number): T | undefined {
  if (items.length === 0) return undefined;
  const random = mulberry32((seed ^ Math.imul(round + 1, 0x9e3779b9)) >>> 0);
  return items[Math.floor(random() * items.length)];
}

export function shuffleRoles(roles: readonly Role[], seed: number): readonly Role[] {
  const shuffled = [...roles];
  const random = mulberry32(seed);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    const value = shuffled[index];
    shuffled[index] = shuffled[target] as Role;
    shuffled[target] = value as Role;
  }
  return shuffled;
}
