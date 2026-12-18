#!/usr/bin/env node
// Battle Lens local practice server (development/practice only).
//
// A tiny loopback-only mock Showdown protocol server for trying the Lobby, Team Preview, Battle
// and Coach screens without contacting the official server or another player. It accepts any
// non-empty username/password login, advertises the supported Gen 9 singles formats, accepts
// `/vtm` team validation, and answers `/search` with a scripted battle against a practice bot
// that uses your uploaded team's species and moves.
//
// Run with: node tools/practice-server.mjs [port]
// Defaults to 127.0.0.1:8000. Never binds to a non-loopback interface.

/* global Buffer, URL, URLSearchParams, clearTimeout, console, process, setTimeout */

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const HOST = '127.0.0.1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const BOT_NAME = 'Practice Bot';
const BATTLE_DELAY_MS = Math.max(0, Number(process.env.PRACTICE_DELAY_MS ?? 800) || 0);
const PLAYER_DAMAGE = 50;
const BOT_DAMAGE = 25;

const FORMAT_NAMES = {
  gen9monotype: '[Gen 9] Monotype',
  gen9ou: '[Gen 9] OU',
  gen9uu: '[Gen 9] UU',
  gen9ru: '[Gen 9] RU',
  gen9nu: '[Gen 9] NU',
  gen9pu: '[Gen 9] PU',
  gen9zu: '[Gen 9] ZU',
  gen9ubers: '[Gen 9] Ubers',
  gen9ubersuu: '[Gen 9] Ubers UU',
  gen9lc: '[Gen 9] LC',
  gen9lcuu: '[Gen 9] LC UU',
  gen9anythinggoes: '[Gen 9] Anything Goes',
  gen9nationaldex: '[Gen 9] National Dex',
  gen9nationaldexubers: '[Gen 9] National Dex Ubers',
  gen9nationaldexuu: '[Gen 9] National Dex UU',
  gen9nationaldexru: '[Gen 9] National Dex RU',
  gen9nationaldexlc: '[Gen 9] National Dex LC',
  gen9nationaldexmonotype: '[Gen 9] National Dex Monotype',
  gen9nationaldexag: '[Gen 9] National Dex AG',
  gen9balancedhackmons: '[Gen 9] Balanced Hackmons',
  gen9purehackmons: '[Gen 9] Pure Hackmons',
  gen9cap: '[Gen 9] CAP',
  gen9randombattle: '[Gen 9] Random Battle',
  gen9randombattleblitz: '[Gen 9] Random Battle (Blitz)',
  gen9unratedrandombattle: '[Gen 9] Unrated Random Battle',
  gen9monotyperandombattle: '[Gen 9] Monotype Random Battle',
};

const RANDOM_FORMATS = new Set([
  'gen9randombattle',
  'gen9randombattleblitz',
  'gen9unratedrandombattle',
  'gen9monotyperandombattle',
]);

// Optional dex/sim lookups for nice move display names and packed-team unpacking; safe fallback
// if the workspace is not installed.
let dexMoves = null;
let dexSpecies = null;
let simTeams = null;
try {
  const requireFromCoach = createRequire(new URL('../coach/package.json', import.meta.url));
  const { Dex } = requireFromCoach('@pkmn/dex');
  const dex = Dex.mod('gen9');
  dexMoves = dex.moves;
  dexSpecies = dex.species;
} catch {
  dexMoves = null;
}
try {
  const requireFromCoach = createRequire(new URL('../coach/package.json', import.meta.url));
  const { Teams } = requireFromCoach('@pkmn/sim');
  simTeams = Teams;
} catch {
  simTeams = null;
}

function toMoveId(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function moveDisplayName(value) {
  const raw = String(value ?? '').trim();
  const id = toMoveId(raw);
  const found = id ? dexMoves?.get(id) : null;
  if (found?.name) return found.name;
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const DEFAULT_TEAM = [
  { species: 'Pikachu', moves: ['Thunderbolt', 'Surf', 'Quick Attack', 'Iron Tail'] },
  { species: 'Charizard', moves: ['Flamethrower', 'Air Slash', 'Dragon Claw', 'Earthquake'] },
  { species: 'Blastoise', moves: ['Surf', 'Ice Beam', 'Body Press', 'Rapid Spin'] },
  { species: 'Venusaur', moves: ['Energy Ball', 'Sludge Bomb', 'Earth Power', 'Sleep Powder'] },
  { species: 'Snorlax', moves: ['Body Slam', 'Crunch', 'Earthquake', 'Rest'] },
  { species: 'Dragonite', moves: ['Dragon Claw', 'Extreme Speed', 'Earthquake', 'Fire Punch'] },
];

const BOT_SPECIES = ['Gyarados', 'Vaporeon', 'Toxapex', 'Ferrothorn', 'Slowbro', 'Keldeo'];

function canonicalSpeciesName(value) {
  const raw = String(value ?? '').trim();
  if (!raw || !dexSpecies) return raw;
  try {
    const species = dexSpecies.get(raw);
    return species.exists ? species.name : raw;
  } catch {
    return raw;
  }
}

function makeMon(species, moveNames, nickname) {
  const list = (moveNames?.length ? moveNames : ['Tackle']).slice(0, 4);
  const cleanSpecies = canonicalSpeciesName(species);
  const rawNickname = typeof nickname === 'string' ? nickname.trim() : '';
  return {
    species: cleanSpecies,
    nickname: rawNickname || cleanSpecies,
    hp: 100,
    moves: list.map((name) => {
      const id = toMoveId(name) || 'tackle';
      return { id, name: moveDisplayName(name), pp: 20, maxpp: 20 };
    }),
  };
}

function monLabel(mon) {
  return mon.nickname || mon.species;
}

function defaultTeam() {
  return DEFAULT_TEAM.map((mon) => makeMon(mon.species, mon.moves));
}

function botTeam() {
  return BOT_SPECIES.map((species) => makeMon(species, ['Tackle']));
}

/** Parse a Showdown packed team into display mons. */
function parsePackedTeam(packed) {
  const text = String(packed ?? '').trim();
  if (!text) return [];
  if (simTeams) {
    try {
      const sets = simTeams.unpack(text);
      if (Array.isArray(sets) && sets.length > 0) {
        return sets
          .filter((set) => set && typeof set.species === 'string' && set.species.trim())
          .slice(0, 6)
          .map((set) =>
            makeMon(
              set.species.trim(),
              Array.isArray(set.moves) ? set.moves.filter((move) => typeof move === 'string') : [],
              typeof set.name === 'string' ? set.name : '',
            ),
          );
      }
    } catch {
      // Fall through to the minimal packed-text parser below.
    }
  }
  const mons = [];
  for (const rawSet of text.split(']')) {
    const fields = rawSet.split('|');
    const rawSpecies = String(fields[1] || fields[0] || '')
      .split(',')[0]
      .trim();
    if (!rawSpecies) continue;
    const rawNickname = String(fields[0] || '')
      .split(',')[0]
      .trim();
    const moveIds = String(fields[4] ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    mons.push(makeMon(rawSpecies, moveIds, rawNickname));
    if (mons.length >= 6) break;
  }
  return mons;
}

function encodeFrame(opcode, payload) {
  const header = [0x80 | opcode];
  if (payload.length < 126) {
    header.push(payload.length);
  } else if (payload.length <= 0xffff) {
    header.push(126, (payload.length >> 8) & 0xff, payload.length & 0xff);
  } else {
    header.push(127, 0, 0, 0, 0, 0, 0, 0, 0);
    header[2] = (payload.length >>> 24) & 0xff;
    header[3] = (payload.length >>> 16) & 0xff;
    header[4] = (payload.length >>> 8) & 0xff;
    header[5] = payload.length & 0xff;
  }
  return Buffer.concat([Buffer.from(header), payload]);
}

function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let length = b1 & 0x7f;
    let cursor = offset + 2;
    if (length === 126) {
      if (cursor + 2 > buffer.length) break;
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      if (cursor + 8 > buffer.length) break;
      length = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }
    let mask = null;
    if (masked) {
      if (cursor + 4 > buffer.length) break;
      mask = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
    }
    if (cursor + length > buffer.length) break;
    const payload = Buffer.from(buffer.subarray(cursor, cursor + length));
    if (mask) {
      for (let index = 0; index < payload.length; index += 1) {
        payload[index] ^= mask[index % 4];
      }
    }
    frames.push({ opcode, payload });
    offset = cursor + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

const connections = new Set();
let nextConnectionId = 1;
let nextBattleId = 1;

function sendText(conn, text) {
  if (conn.closed || conn.socket.destroyed) return;
  try {
    conn.socket.write(encodeFrame(0x01, Buffer.from(text, 'utf8')));
  } catch {
    conn.closed = true;
  }
}

function sendFrame(conn, opcode, payload) {
  if (conn.closed || conn.socket.destroyed) return;
  try {
    conn.socket.write(encodeFrame(opcode, payload));
  } catch {
    conn.closed = true;
  }
}

function formatsLine() {
  return `|formats|${Object.values(FORMAT_NAMES).join('|')}`;
}

function sendUpdatesearch(conn, searching) {
  sendText(
    conn,
    `|updatesearch|${JSON.stringify({ searching: searching ? [conn.searchingFormat] : [], games: null })}`,
  );
}

function popup(conn, lines) {
  sendText(conn, `|popup|${lines.join('||')}`);
}

function orderedOwn(battle) {
  const active = battle.own[battle.activeSelf];
  if (!active) return battle.own.slice();
  return [active, ...battle.own.filter((_, index) => index !== battle.activeSelf)];
}

function sidePokemon(battle) {
  return orderedOwn(battle).map((mon, index) => ({
    ident: `p1: ${monLabel(mon)}`,
    details: `${mon.species}, M`,
    condition: mon.hp <= 0 ? '0/100 fnt' : `${mon.hp}/100`,
    moves: [],
    active: index === 0,
  }));
}

function activeRequest(battle) {
  const active = battle.own[battle.activeSelf];
  const hasUsableMove = active.moves.some((move) => move.pp > 0);
  const requestMoves = hasUsableMove
    ? active.moves.map((move) => ({
        move: move.name,
        id: move.id,
        pp: move.pp,
        maxpp: move.maxpp,
        disabled: move.pp <= 0,
      }))
    : [{ move: 'Struggle', id: 'struggle', pp: 1, maxpp: 1, disabled: false }];
  return {
    side: { id: 'p1', name: battle.userName, pokemon: sidePokemon(battle) },
    active: [{ moves: requestMoves }],
    rqid: battle.rqid++,
  };
}

function forceSwitchRequest(battle) {
  return {
    forceSwitch: [true],
    side: { id: 'p1', name: battle.userName, pokemon: sidePokemon(battle) },
    rqid: battle.rqid++,
  };
}

function sendRoom(conn, battle, lines) {
  sendText(conn, `>${battle.id}\n${lines.join('\n')}`);
}

function createBattle(conn, formatId) {
  const useDefault = RANDOM_FORMATS.has(formatId) || !conn.teamPacked;
  const parsed = useDefault ? [] : parsePackedTeam(conn.teamPacked);
  const own = parsed.length > 0 ? parsed : defaultTeam();
  const battle = {
    id: `battle-${formatId}-${nextBattleId++}`,
    formatId,
    userName: conn.user || 'Player',
    own,
    bot: botTeam(),
    activeSelf: 0,
    activeBot: 0,
    turn: 0,
    phase: 'preview',
    rqid: 1,
  };
  conn.battle = battle;
  return battle;
}

function startPreview(conn, battle) {
  const previewRequest = {
    teamPreview: true,
    side: { id: 'p1', name: battle.userName, pokemon: sidePokemon(battle) },
    rqid: battle.rqid++,
  };
  sendRoom(conn, battle, [
    `|player|p1|${battle.userName}|1|`,
    `|player|p2|${BOT_NAME}|2|`,
    `|teamsize|p1|${battle.own.length}`,
    `|teamsize|p2|${battle.bot.length}`,
    '|gametype|singles',
    '|gen|9',
    `|tier|${FORMAT_NAMES[battle.formatId] ?? battle.formatId}`,
    '|clearpoke',
    `|users|3,${battle.userName},${BOT_NAME},Practice Spectator`,
    ...battle.own.map((mon) => `|poke|p1|${mon.species}, M|`),
    ...battle.bot.map((mon) => `|poke|p2|${mon.species}, M|`),
    '|teampreview',
    `|request|${JSON.stringify(previewRequest)}`,
  ]);
  console.log(`[battle ${battle.id}] team preview for ${battle.userName}`);
}

function advanceTurn(conn, battle, lines) {
  battle.turn += 1;
  lines.push(`|turn|${battle.turn}`);
  lines.push(`|request|${JSON.stringify(activeRequest(battle))}`);
  sendRoom(conn, battle, lines);
}

function applyBotAttack(conn, battle, lines) {
  const self = battle.own[battle.activeSelf];
  const bot = battle.bot[battle.activeBot];
  lines.push(`|move|p2a: ${monLabel(bot)}|Tackle|p1a: ${monLabel(self)}`);
  self.hp = Math.max(0, self.hp - BOT_DAMAGE);
  if (self.hp <= 0) {
    lines.push(`|-damage|p1a: ${monLabel(self)}|0/100 fnt`);
    lines.push(`|faint|p1a: ${monLabel(self)}`);
    const hasHealthy = battle.own.some((mon) => mon.hp > 0);
    if (!hasHealthy) {
      battle.phase = 'ended';
      lines.push(`|win|${BOT_NAME}`);
      sendRoom(conn, battle, lines);
      return;
    }
    battle.phase = 'force-switch';
    lines.push(`|request|${JSON.stringify(forceSwitchRequest(battle))}`);
    sendRoom(conn, battle, lines);
    return;
  }
  lines.push(`|-damage|p1a: ${monLabel(self)}|${self.hp}/100`);
  battle.phase = 'active';
  advanceTurn(conn, battle, lines);
}

function beginBattle(conn, battle, orderText) {
  const digits = String(orderText ?? '')
    .split('')
    .map((value) => Number.parseInt(value, 10));
  const lead = digits.find(
    (slot) => Number.isInteger(slot) && slot >= 1 && slot <= battle.own.length,
  );
  battle.activeSelf = lead ? lead - 1 : 0;
  battle.activeBot = 0;
  battle.turn = 1;
  battle.phase = 'active';
  const self = battle.own[battle.activeSelf];
  const bot = battle.bot[battle.activeBot];
  sendRoom(conn, battle, [
    '|start|',
    `|switch|p1a: ${monLabel(self)}|${self.species}, M|${self.hp}/100`,
    `|switch|p2a: ${monLabel(bot)}|${bot.species}, M|${bot.hp}/100`,
    '|turn|1',
    `|request|${JSON.stringify(activeRequest(battle))}`,
  ]);
}

function handleChooseMove(conn, battle, argument) {
  if (battle.phase !== 'active') return;
  const self = battle.own[battle.activeSelf];
  const bot = battle.bot[battle.activeBot];
  const index = Number.parseInt(argument, 10) - 1;
  const allDepleted = self.moves.every((candidate) => candidate.pp <= 0);
  const struggle = allDepleted && index === 0;
  const move = struggle
    ? { id: 'struggle', name: 'Struggle', pp: 1, maxpp: 1 }
    : Number.isInteger(index)
      ? self.moves[index]
      : null;
  if (!move || (!struggle && move.pp <= 0)) {
    sendRoom(conn, battle, [
      '|error|Choose one of your available moves.',
      `|request|${JSON.stringify(activeRequest(battle))}`,
    ]);
    return;
  }
  if (!struggle) move.pp = Math.max(0, move.pp - 1);
  const lines = [`|move|p1a: ${monLabel(self)}|${move.name}|p2a: ${monLabel(bot)}`];
  bot.hp = Math.max(0, bot.hp - PLAYER_DAMAGE);
  if (bot.hp <= 0) {
    lines.push(`|-damage|p2a: ${monLabel(bot)}|0/100 fnt`);
    lines.push(`|faint|p2a: ${monLabel(bot)}`);
    const nextBot = battle.bot.findIndex((mon) => mon.hp > 0);
    if (nextBot === -1) {
      battle.phase = 'ended';
      lines.push(`|win|${battle.userName}`);
      sendRoom(conn, battle, lines);
      return;
    }
    battle.activeBot = nextBot;
    const replacement = battle.bot[nextBot];
    lines.push(
      `|switch|p2a: ${monLabel(replacement)}|${replacement.species}, M|${replacement.hp}/100`,
    );
    battle.phase = 'active';
    advanceTurn(conn, battle, lines);
    return;
  }
  lines.push(`|-damage|p2a: ${monLabel(bot)}|${bot.hp}/100`);
  applyBotAttack(conn, battle, lines);
}

function handleChooseSwitch(conn, battle, argument) {
  if (battle.phase !== 'active' && battle.phase !== 'force-switch') return;
  const slot = Number.parseInt(argument, 10);
  const targetIndex = Number.isInteger(slot) ? slot - 1 : -1;
  const ordered = orderedOwn(battle);
  const target = ordered[targetIndex];
  if (!target || targetIndex === 0 || target.hp <= 0) {
    const request =
      battle.phase === 'force-switch' ? forceSwitchRequest(battle) : activeRequest(battle);
    sendRoom(conn, battle, [
      '|error|That Pokémon cannot be switched in.',
      `|request|${JSON.stringify(request)}`,
    ]);
    return;
  }
  battle.activeSelf = battle.own.indexOf(target);
  const lines = [`|switch|p1a: ${monLabel(target)}|${target.species}, M|${target.hp}/100`];
  if (battle.phase === 'force-switch') {
    battle.phase = 'active';
    advanceTurn(conn, battle, lines);
    return;
  }
  applyBotAttack(conn, battle, lines);
}

function handleBattleCommand(conn, roomId, command) {
  const battle = conn.battle;
  if (!battle || battle.id !== roomId) return;
  if (command === '/leave') return;
  if (battle.phase === 'ended') return;
  if (command.startsWith('/choose team ')) {
    beginBattle(conn, battle, command.slice('/choose team '.length));
    return;
  }
  if (command.startsWith('/choose move ')) {
    handleChooseMove(conn, battle, command.slice('/choose move '.length));
    return;
  }
  if (command.startsWith('/choose switch ')) {
    handleChooseSwitch(conn, battle, command.slice('/choose switch '.length));
    return;
  }
  if (!command.startsWith('/')) {
    sendRoom(conn, battle, [`|c:|${Date.now()}|${conn.user || battle.userName}|${command}`]);
    return;
  }
  if (command === '/forfeit') {
    battle.phase = 'ended';
    sendRoom(conn, battle, [`|-message|${battle.userName} forfeited.`, `|win|${BOT_NAME}`]);
  }
}

function handleQueue(conn, formatId) {
  if (!FORMAT_NAMES[formatId]) {
    popup(conn, ['Invalid or unsupported format.']);
    return;
  }
  if (!RANDOM_FORMATS.has(formatId) && !conn.teamPacked) {
    popup(conn, ['Invalid team.', '- Choose a team before queueing.']);
    return;
  }
  if (conn.searchTimer) clearTimeout(conn.searchTimer);
  conn.searching = true;
  conn.searchingFormat = formatId;
  sendUpdatesearch(conn, true);
  console.log(`[queue] ${conn.user || 'guest'} searching for ${formatId}`);
  conn.searchTimer = setTimeout(() => {
    conn.searchTimer = null;
    if (conn.closed || !conn.searching) return;
    conn.searching = false;
    sendUpdatesearch(conn, false);
    const battle = createBattle(conn, formatId);
    startPreview(conn, battle);
  }, BATTLE_DELAY_MS);
}

function handleValidation(conn, formatId) {
  if (!FORMAT_NAMES[formatId] || RANDOM_FORMATS.has(formatId)) {
    popup(conn, ['Your team was rejected.', '- Unsupported format.']);
    return;
  }
  const mons = parsePackedTeam(conn.teamPacked);
  if (mons.length === 0) {
    popup(conn, ['Your team was rejected.', '- No team was provided.']);
    return;
  }
  const rawSets = String(conn.teamPacked)
    .split(']')
    .filter((entry) => entry.trim().length > 0);
  if (rawSets.length > 6) {
    popup(conn, [
      'Your team was rejected.',
      `- A team may have at most 6 Pokémon (got ${rawSets.length}).`,
    ]);
    return;
  }
  popup(conn, [`Your team is valid for ${FORMAT_NAMES[formatId]}.`]);
}

function handleClientText(conn, text) {
  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (line.startsWith('|/trn ')) {
      const [name, , assertion] = line.slice('|/trn '.length).split(',');
      if (!name || !assertion) continue;
      conn.user = name.trim();
      sendText(conn, `|updateuser|${conn.user}|1|||`);
      sendText(conn, formatsLine());
      sendUpdatesearch(conn, false);
      console.log(`[login] ${conn.user}`);
      continue;
    }
    if (line.startsWith('|/utm ')) {
      conn.teamPacked = line.slice('|/utm '.length);
      continue;
    }
    if (line.startsWith('|/vtm ')) {
      handleValidation(conn, line.slice('|/vtm '.length).trim().toLowerCase());
      continue;
    }
    if (line.startsWith('|/search ')) {
      handleQueue(conn, line.slice('|/search '.length).trim().toLowerCase());
      continue;
    }
    if (line === '|/cancelsearch') {
      if (conn.searchTimer) {
        clearTimeout(conn.searchTimer);
        conn.searchTimer = null;
      }
      conn.searching = false;
      sendUpdatesearch(conn, false);
      continue;
    }
    const separator = line.indexOf('|');
    if (separator > 0 && line.startsWith('battle-')) {
      handleBattleCommand(conn, line.slice(0, separator), line.slice(separator + 1));
    }
  }
}

function closeConn(conn) {
  if (conn.closed) return;
  conn.closed = true;
  conn.searching = false;
  if (conn.searchTimer) {
    clearTimeout(conn.searchTimer);
    conn.searchTimer = null;
  }
  try {
    sendFrame(conn, 0x08, Buffer.alloc(0));
    conn.socket.end();
  } catch {
    // socket already gone
  }
  connections.delete(conn);
}

function handleUpgrade(request, socket) {
  const key = request.headers['sec-websocket-key'];
  if (!key || request.url !== '/showdown/websocket') {
    socket.destroy();
    return;
  }
  const accept = createHash('sha1')
    .update(String(key) + WS_GUID)
    .digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const conn = {
    id: nextConnectionId++,
    socket,
    challstr: `practice-challstr-${nextConnectionId}-${Date.now()}`,
    user: null,
    teamPacked: null,
    searching: false,
    searchingFormat: null,
    searchTimer: null,
    battle: null,
    closed: false,
  };
  connections.add(conn);
  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    const { frames, rest } = decodeFrames(buffer);
    buffer = rest;
    for (const frame of frames) {
      if (frame.opcode === 0x01) {
        handleClientText(conn, frame.payload.toString('utf8'));
      } else if (frame.opcode === 0x08) {
        closeConn(conn);
      } else if (frame.opcode === 0x09) {
        sendFrame(conn, 0x0a, frame.payload);
      }
    }
  });
  socket.on('close', () => {
    conn.closed = true;
    if (conn.searchTimer) clearTimeout(conn.searchTimer);
    connections.delete(conn);
  });
  socket.on('error', () => {
    conn.closed = true;
    if (conn.searchTimer) clearTimeout(conn.searchTimer);
    connections.delete(conn);
  });
  sendText(conn, `|updateuser| Guest ${conn.id}|0|||\n|challstr|${conn.challstr}`);
}

function handleHttp(request, response) {
  if (request.method === 'GET' && (request.url === '/' || request.url === '/health')) {
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(
      [
        'Battle Lens local practice server',
        'WebSocket: ws://127.0.0.1:' + serverPort + '/showdown/websocket',
        'Login endpoint: http://127.0.0.1:' + serverPort + '/api/login',
        'Accepts any non-empty username and password.',
      ].join('\n'),
    );
    return;
  }
  if (request.method !== 'POST' || request.url !== '/api/login') {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found');
    return;
  }
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const name = (params.get('name') ?? '').trim();
    const pass = params.get('pass') ?? '';
    const challstr = (params.get('challstr') ?? '').trim();
    response.setHeader('content-type', 'application/json');
    if (!name || /[|,<>\s]/.test(name) || !pass || !challstr) {
      response.writeHead(200);
      response.end(']' + JSON.stringify({ actionerror: 'Enter a username and password.' }));
      return;
    }
    response.writeHead(200);
    response.end(
      ']' +
        JSON.stringify({
          status: 'signed-in',
          assertion: `assert-${challstr}`,
          curuser: { username: name, loggedin: true },
        }),
    );
  });
}

let serverPort = 0;
const portArgument = process.argv[2];
const parsedPort =
  portArgument === undefined ? Number(process.env.PRACTICE_PORT ?? 8000) : Number(portArgument);
if (!Number.isInteger(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
  console.error('Invalid port. Usage: node tools/practice-server.mjs [port]');
  process.exit(1);
}

const server = createServer(handleHttp);
server.on('upgrade', (request, socket) => handleUpgrade(request, socket));
server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(`Port ${parsedPort} is already in use. Try: node tools/practice-server.mjs 8010`);
  } else {
    console.error(error);
  }
  process.exit(1);
});
server.listen(parsedPort, HOST, () => {
  const address = server.address();
  serverPort = address && typeof address === 'object' ? address.port : parsedPort;
  console.log('Battle Lens local practice server (loopback only)');
  console.log(`  WebSocket URL:  ws://${HOST}:${serverPort}/showdown/websocket`);
  console.log(`  Login endpoint: http://${HOST}:${serverPort}/api/login`);
  console.log('Use any non-empty username and password. Press Ctrl+C to stop.');
});

function shutdown() {
  for (const conn of connections) closeConn(conn);
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
