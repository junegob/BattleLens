// Deterministic synthetic battle log builders shared by coach and app tests.

export interface LogOptions {
  p1?: string;
  p2?: string;
  p1Team?: string[];
  p2Team?: string[];
}

export function makeLog(body: string, options: LogOptions = {}): string {
  const p1 = options.p1 ?? 'PlayerA';
  const p2 = options.p2 ?? 'PlayerB';
  const p1Team = options.p1Team ?? ['Pikachu, M'];
  const p2Team = options.p2Team ?? ['Gyarados, M'];
  return [
    '|gametype|singles',
    `|player|p1|${p1}|1|`,
    `|player|p2|${p2}|2|`,
    '|gen|9',
    '|tier|[Gen 9] Monotype',
    '|rated|',
    '|clearpoke',
    ...p1Team.map((mon) => `|poke|p1|${mon}|`),
    ...p2Team.map((mon) => `|poke|p2|${mon}|`),
    '|teampreview',
    '|start',
    body.trim(),
    '',
  ].join('\n');
}

export const DEFAULT_LEADS = [
  '|switch|p1a: Pikachu|Pikachu, M|100/100',
  '|switch|p2a: Gyarados|Gyarados, M|100/100',
  '|turn|1',
].join('\n');

/** Standard battle: PlayerA leads Pikachu, PlayerB leads Gyarados, turn 1 has started. */
export function basicBattle(body: string, options: LogOptions = {}): string {
  return makeLog(`${DEFAULT_LEADS}\n${body.trim()}`, options);
}

export function withLeads(leads: string[], body: string, options: LogOptions = {}): string {
  return makeLog(`${leads.join('\n')}\n|turn|1\n${body.trim()}`, options);
}

export const stressHelpers = { makeLog };
