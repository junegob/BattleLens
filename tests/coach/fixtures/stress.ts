// Deterministic 320-turn stress battle builder (SC-002/SC-009, T023 stress fixture shape).
// Mirrors the locally extended fixture: real-style header/leads, an opening exchange with
// cards, then 300+ turns of harmless Splash actions, then a win.

import { makeLog } from './logs';

export const STRESS_TURNS = 320;

export function buildStressLog(turns: number = STRESS_TURNS): string {
  const lines: string[] = [
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    '|switch|p2a: Gyarados|Gyarados, M|100/100',
    '|turn|1',
    '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
    '|-damage|p1a: Pikachu|60/100',
    '|move|p1a: Pikachu|Thunder Wave|p2a: Gyarados',
    '|-status|p2a: Gyarados|par',
    '|upkeep',
  ];
  for (let turn = 2; turn <= turns; turn += 1) {
    lines.push(`|turn|${turn}`);
    lines.push('|move|p1a: Pikachu|Splash|p1a: Pikachu');
    lines.push('|move|p2a: Gyarados|Splash|p2a: Gyarados');
    lines.push('|upkeep');
  }
  lines.push('|win|PlayerA');
  return makeLog(lines.join('\n'));
}
