import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  OUTGOING_MESSAGE_INVENTORY,
  ShowdownProtocolClient,
  buildAcceptChallengeMessages,
  buildCancelChallengeMessage,
  buildChoiceActionsMessage,
  buildCancelSearchMessage,
  buildChallengeMessages,
  buildChatMessage,
  buildForfeitMessage,
  chatMessageError,
  buildJoinRoomMessage,
  buildMoveMessage,
  buildQueueMessages,
  buildRejectChallengeMessage,
  buildRoomInviteMessage,
  buildRoomLeaveMessage,
  buildSpectateListMessage,
  buildSwitchMessage,
  buildTeamChoiceMessage,
  buildTimerMessage,
  buildTrnMessage,
  buildUndoMessage,
  buildValidateMessages,
} from '../../app/src/net/showdown-client';
import { LobbyController } from '../../app/src/state/lobby';
import { createSettingsStore } from '../../app/src/state/settings';
import { createServerValidator } from '../../teambuilder/src/validation';
import { extractUserFacingStrings, readText, walkFiles } from './helpers';

const ALLOWED_PROTOCOL_COMMANDS = [
  'trn',
  'utm',
  'search',
  'cancelsearch',
  'vtm',
  'undo',
  'choose team',
  'choose move',
  'choose switch',
  'forfeit',
  'timer',
  'leave',
  'join',
  'pm',
  'challenge',
  'accept',
  'reject',
  'cancelchallenge',
  'cmd',
];

function protocolCommandsInStrings(strings: readonly string[]): string[] {
  const commands: string[] = [];
  for (const value of strings) {
    const matches = value.matchAll(/\|\/([a-z]+)((?:\s+[a-z]+)?)/gi);
    for (const match of matches) {
      const verb = match[1]!.toLowerCase();
      if (verb === 'choose') {
        const subcommand = (match[2] ?? '').trim().toLowerCase();
        commands.push(`${verb} ${subcommand}`.trim());
      } else {
        commands.push(verb);
      }
    }
  }
  return commands;
}

describe('compliance: outgoing protocol message call-site inventory audit (FR-015, FR-048, SC-012)', () => {
  it('builds only documented message forms and never queues another format', () => {
    expect(buildTrnMessage('Alice', 'assert')).toMatch(/^\|\/trn Alice,0,assert$/);
    expect(buildQueueMessages('PACKED')).toEqual(['|/utm PACKED', '|/search gen9monotype']);
    expect(buildCancelSearchMessage()).toBe('|/cancelsearch');
    expect(buildValidateMessages('PACKED')).toEqual(['|/utm PACKED', '|/vtm gen9monotype']);
    expect(buildUndoMessage('battle-gen9monotype-1', 12)).toBe('battle-gen9monotype-1|/undo |12');
    expect(() => buildUndoMessage('battle-gen9monotype-1', -1)).toThrow(/rqid/i);
    expect(buildTeamChoiceMessage('battle-gen9monotype-1', [2, 1, 3, 4, 5, 6])).toMatch(
      /^battle-gen9monotype-1\|\/choose team [1-6]{6}$/,
    );
    expect(buildMoveMessage('battle-gen9monotype-1', 2)).toMatch(
      /^battle-gen9monotype-1\|\/choose move [1-4]$/,
    );
    expect(buildSwitchMessage('battle-gen9monotype-1', 4)).toMatch(
      /^battle-gen9monotype-1\|\/choose switch [1-6]$/,
    );
    expect(
      buildChoiceActionsMessage('battle-gen9monotype-1', [
        { kind: 'move', moveIndex: 1, mega: 'mega' },
      ]),
    ).toBe('battle-gen9monotype-1|/choose move 1 mega');
    expect(
      buildChoiceActionsMessage('battle-gen9monotype-1', [
        { kind: 'move', moveIndex: 2, targetLoc: -2, mega: 'megax' },
      ]),
    ).toBe('battle-gen9monotype-1|/choose move 2 -2 megax');
    expect(
      buildChoiceActionsMessage('battle-gen9monotype-1', [
        { kind: 'move', moveIndex: 3, mega: 'megay' },
      ]),
    ).toBe('battle-gen9monotype-1|/choose move 3 megay');
    expect(() =>
      buildChoiceActionsMessage('battle-gen9monotype-1', [
        { kind: 'move', moveIndex: 1, mega: 'bogus' as never },
      ]),
    ).toThrow(/mega_choice_invalid/);
    expect(buildForfeitMessage('battle-gen9monotype-1')).toBe('battle-gen9monotype-1|/forfeit');
    expect(buildTimerMessage('battle-gen9monotype-1', 'start')).toBe(
      'battle-gen9monotype-1|/timer start',
    );
    expect(buildTimerMessage('battle-gen9monotype-1', 'stop')).toBe(
      'battle-gen9monotype-1|/timer stop',
    );
    expect(() => buildTimerMessage('battle-gen9monotype-1', 'pause' as never)).toThrow(
      /timer_action_invalid/i,
    );
    expect(buildRoomLeaveMessage('battle-gen9monotype-1')).toBe('battle-gen9monotype-1|/leave');
    expect(buildChatMessage('battle-gen9monotype-1', '  Good luck!  ')).toBe(
      'battle-gen9monotype-1|Good luck!',
    );
    expect(chatMessageError('Good luck!')).toBeNull();
    expect(chatMessageError('  ')).toMatch(/enter a chat message/i);
    expect(chatMessageError('/forfeit')).toMatch(/slash/i);
    expect(chatMessageError('line1\nline2')).toMatch(/single line/i);
    expect(chatMessageError('x'.repeat(301))).toMatch(/300/);
    expect(() => buildChatMessage('battle-gen9monotype-1', '')).toThrow(/chat_message_required/);
    expect(() => buildChatMessage('battle-gen9monotype-1', '/forfeit')).toThrow(
      /chat_command_not_allowed/,
    );
    expect(() => buildChatMessage('battle-gen9monotype-1', 'line1\nline2')).toThrow(
      /chat_message_invalid/,
    );
    expect(() => buildChatMessage('battle-gen9monotype-1', 'x'.repeat(301))).toThrow(
      /chat_message_too_long/,
    );

    // Room join and room invite use the official Showdown global /join and DM /invite forms.
    expect(buildJoinRoomMessage('Lobby')).toBe('|/join lobby');
    expect(buildJoinRoomMessage('battle-gen9monotype-1234')).toBe(
      '|/join battle-gen9monotype-1234',
    );
    expect(buildRoomInviteMessage('lobby', 'Alice')).toBe('|/pm Alice, /invite lobby');
    expect(buildRoomInviteMessage(' Monotype ', 'Bob')).toBe('|/pm Bob, /invite monotype');
    expect(() => buildJoinRoomMessage('bad room')).toThrow(/room_id_invalid/);
    expect(() => buildJoinRoomMessage('')).toThrow(/room_id_invalid/);
    expect(() => buildJoinRoomMessage('line1\nline2')).toThrow(/room_id_invalid/);
    expect(() => buildRoomInviteMessage('bad room', 'Alice')).toThrow(/room_id_invalid/);
    expect(() => buildRoomInviteMessage('lobby', 'Bad,Name')).toThrow(/username_invalid/);
    expect(() => buildRoomInviteMessage('lobby', 'Bad|Name')).toThrow(/username_invalid/);
    expect(() => buildRoomInviteMessage('lobby', 'Line\nBreak')).toThrow();

    // Friend challenge flow: upload a packed team (or null for random formats), then send the
    // documented challenge/response command.
    expect(buildChallengeMessages('PACKED', 'gen9monotype', 'Alice')).toEqual([
      '|/utm PACKED',
      '|/challenge Alice, gen9monotype',
    ]);
    expect(buildChallengeMessages('', 'gen9randombattle', ' Alice ')).toEqual([
      '|/utm null',
      '|/challenge Alice, gen9randombattle',
    ]);
    expect(buildAcceptChallengeMessages('PACKED', 'Alice')).toEqual([
      '|/utm PACKED',
      '|/accept Alice',
    ]);
    expect(buildAcceptChallengeMessages('', 'Alice')).toEqual(['|/utm null', '|/accept Alice']);
    expect(buildRejectChallengeMessage('Alice')).toBe('|/reject Alice');
    expect(buildCancelChallengeMessage('Alice')).toBe('|/cancelchallenge Alice');
    expect(() => buildChallengeMessages('PACKED', 'bad format', 'Alice')).toThrow(/format/i);
    expect(() => buildChallengeMessages('PACKED', 'gen9monotype', 'Bad,Name')).toThrow(
      /username_invalid/,
    );
    expect(() => buildAcceptChallengeMessages('line1\nline2', 'Alice')).toThrow();
    expect(() => buildAcceptChallengeMessages('PACKED', 'Bad|Name')).toThrow(/username_invalid/);
    expect(() => buildRejectChallengeMessage('')).toThrow(/username_/);
    expect(() => buildCancelChallengeMessage('Bad/Name')).toThrow(/username_invalid/);

    // Spectate battle-list query uses the official client's /cmd roomlist form.
    expect(buildSpectateListMessage()).toBe('|/cmd roomlist ,,');
    expect(
      buildSpectateListMessage({
        format: ' gen9monotype ',
        minElo: '1500',
        usernamePrefix: ' Ali,ce ',
      }),
    ).toBe('|/cmd roomlist gen9monotype,1500,alice');
    expect(
      buildSpectateListMessage({ format: '[Gen 9] OU', minElo: 1300, usernamePrefix: 'Bad|Name' }),
    ).toBe('|/cmd roomlist gen9ou,1300,badname');
    expect(() => buildSpectateListMessage({ minElo: '1500;evil' })).toThrow(/elo_filter_invalid/);
    expect(() => buildSpectateListMessage({ minElo: 123456 })).toThrow(/elo_filter_invalid/);

    expect(buildQueueMessages('PACKED', 'gen9ou')).toEqual(['|/utm PACKED', '|/search gen9ou']);
    expect(buildValidateMessages('PACKED', 'gen9ou')).toEqual(['|/utm PACKED', '|/vtm gen9ou']);
    expect(buildQueueMessages('', 'gen9randombattle')).toEqual([
      '|/utm null',
      '|/search gen9randombattle',
    ]);
    expect(() => buildQueueMessages('PACKED', 'bad format!')).toThrow(/format/i);
    expect(() => buildValidateMessages('PACKED', 'bad format!')).toThrow(/format/i);
    expect(() => buildTrnMessage('Alice', 'bad\n|/search gen9ou')).toThrow();
    expect(() => buildQueueMessages('line1\nline2')).toThrow();
    expect(() => buildTeamChoiceMessage('battle-1', [1, 2, 3, 3, 4, 5])).toThrow();
    expect(() => buildMoveMessage('battle-1', 0)).toThrow();
    expect(() => buildSwitchMessage('battle-1', 7)).toThrow();
  });

  it('lists every outgoing message form in the audited inventory and the desktop IPC contract', () => {
    const inventory = OUTGOING_MESSAGE_INVENTORY.join('\n');
    for (const token of [
      '/trn',
      '/utm',
      '/search <format>',
      '/cancelsearch',
      '/vtm <format>',
      '/undo |<rqid>',
      '/choose team',
      '/choose move',
      '/choose switch',
      '/forfeit',
      '/timer start',
      '/leave',
      '<battleId>|<message text>',
      '/join <roomId>',
      '/pm <username>, /invite <roomId>',
      '<roomId>|<message text>',
      '/challenge <username>, <format>',
      '/accept <username>',
      '/reject <username>',
      '/cancelchallenge <username>',
      '/cmd roomlist <format>,<minElo>,<usernamePrefix>',
    ]) {
      expect(inventory).toContain(token);
    }
    expect(inventory).toContain('mega/megax/megay');
    expect(OUTGOING_MESSAGE_INVENTORY).toHaveLength(22);
    const contract = readFileSync(
      resolve('specs/001-monotype-learning-client/contracts/desktop-ipc.md'),
      'utf8',
    );
    const section = contract.slice(contract.indexOf('## Outgoing protocol message inventory'));
    for (const token of [
      '/trn',
      '/utm',
      '/search <format>',
      '/cancelsearch',
      '/vtm <format>',
      '/undo |<rqid>',
      '/choose team',
      '/choose move',
      '/choose switch',
      '/forfeit',
      '/timer start',
      '/leave',
      '<battleId>|<message text>',
      '/join <roomId>',
      '/pm <username>, /invite <roomId>',
      '<roomId>|<message text>',
      '/challenge <username>, <format>',
      '/accept <username>',
      '/reject <username>',
      '/cancelchallenge <username>',
      '/cmd roomlist <format>,<minElo>,<usernamePrefix>',
    ]) {
      expect(section, `contract inventory missing ${token}`).toContain(token);
    }
  });

  it('contains only documented protocol commands in app/coach/teambuilder source', () => {
    const files = [
      ...walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('coach/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('teambuilder/src'), ['.ts', '.tsx', '.js']),
    ];
    const findings: string[] = [];
    const allowedFiles = [
      resolve('app/src/net/showdown-client.ts'),
      resolve('teambuilder/src/validation.ts'),
    ];
    for (const file of files) {
      const strings = extractUserFacingStrings(file);
      const commands = protocolCommandsInStrings(strings);
      for (const command of commands) {
        if (!ALLOWED_PROTOCOL_COMMANDS.includes(command)) {
          findings.push(`${file}: undocumented protocol command /${command}`);
        }
      }
      if (commands.length > 0 && !allowedFiles.includes(file)) {
        findings.push(`${file}: protocol command literal outside audited builder modules`);
      }
    }
    expect(findings).toEqual([]);
  });

  it('builds team validation messages in the documented builder location only', () => {
    const validation = readText(resolve('teambuilder/src/validation.ts'));
    expect(validation).toContain('await this.options.send(`|/utm ${packed}`);');
    expect(validation).toContain('await this.options.send(`|/vtm ${formatInfo.id}`);');
    // Validation runs automatically only after the explicit Save action in TeamEditor.
    const editor = readText(resolve('app/src/screens/TeamEditor.tsx'));
    expect(editor).toContain('runServerValidation');
    expect(editor).toContain('void runServerValidation(toSave)');
    expect(editor).not.toContain('Validate with server');
    // No timer in validation calls send: the timeout only resolves an error result.
    const timeoutStart = validation.indexOf('setTimeout(() => {');
    expect(timeoutStart).toBeGreaterThan(-1);
    const timeoutEnd = validation.indexOf('}, timeoutMs)', timeoutStart);
    expect(timeoutEnd).toBeGreaterThan(timeoutStart);
    const timeoutCallback = validation.slice(timeoutStart, timeoutEnd);
    expect(timeoutCallback).not.toMatch(/\bsend\s*\(|\bwsSend\s*\(|\|[/]/);
  });

  it('has no timers or background loops that send messages, and never auto-sends on construction', async () => {
    const appFiles = walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']);
    for (const file of appFiles) {
      const source = readText(file);
      if (!file.endsWith('showdown-client.ts')) {
        const strings = extractUserFacingStrings(file);
        expect(
          strings.some((value) => value.includes('/trn') || value.includes('/search')),
          `${file} carries raw protocol strings`,
        ).toBe(false);
      }
      if (file !== resolve('app/src/state/update-manager.ts')) {
        expect(source, `${file} must not schedule gameplay actions`).not.toMatch(
          /\bsetInterval\s*\(/,
        );
      }
      expect(source, `${file} must not schedule gameplay actions`).not.toMatch(/\bsetTimeout\s*\(/);
    }

    const sent: string[] = [];
    const client = new ShowdownProtocolClient(async (message) => {
      sent.push(message);
    });
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9monotype'],
    });
    const validator = createServerValidator({
      send: async (message) => {
        sent.push(message);
      },
      isSignedIn: () => true,
      isConnected: () => true,
    });
    const settings = createSettingsStore({
      async read() {
        return null;
      },
      async write() {},
    });
    await settings.load();
    await settings.update({ serverMode: 'official' });
    await Promise.resolve();
    expect(sent).toEqual([]);
    expect(client).toBeDefined();
    expect(lobby.isQueued()).toBe(false);
    expect(validator).toBeDefined();

    // Each explicit client method emits only its documented command(s).
    await client.joinQueue('PACKED');
    await client.cancelQueue();
    await client.validateTeam('PACKED');
    await client.chooseTeam('battle-gen9monotype-2', [1, 2, 3, 4, 5, 6]);
    await client.chooseMove('battle-gen9monotype-2', 1);
    await client.chooseSwitch('battle-gen9monotype-2', 3);
    await client.forfeit('battle-gen9monotype-2');
    await client.setBattleTimer('battle-gen9monotype-2', 'start');
    await client.leaveRoom('battle-gen9monotype-2');
    await client.sendChat('battle-gen9monotype-2', 'Good luck!');
    await client.joinRoom('lobby');
    await client.inviteToRoom('lobby', 'Alice');
    await client.sendChat('lobby', 'Hello room');
    await client.leaveRoom('lobby');
    await client.challenge('PACKED', 'gen9monotype', 'Alice');
    await client.acceptChallenge('PACKED', 'Bob');
    await client.rejectChallenge('Carol');
    await client.cancelChallenge('Dave');
    await client.spectateList({ format: '', minElo: '', usernamePrefix: '' });
    expect(sent).toEqual([
      '|/utm PACKED',
      '|/search gen9monotype',
      '|/cancelsearch',
      '|/utm PACKED',
      '|/vtm gen9monotype',
      'battle-gen9monotype-2|/choose team 123456',
      'battle-gen9monotype-2|/choose move 1',
      'battle-gen9monotype-2|/choose switch 3',
      'battle-gen9monotype-2|/forfeit',
      'battle-gen9monotype-2|/timer start',
      'battle-gen9monotype-2|/leave',
      'battle-gen9monotype-2|Good luck!',
      '|/join lobby',
      '|/pm Alice, /invite lobby',
      'lobby|Hello room',
      'lobby|/leave',
      '|/utm PACKED',
      '|/challenge Alice, gen9monotype',
      '|/utm PACKED',
      '|/accept Bob',
      '|/reject Carol',
      '|/cancelchallenge Dave',
      '|/cmd roomlist ,,',
    ]);
  });

  it('keeps wsSend call sites limited to the transport/IPC boundary and audited action paths', () => {
    const appFiles = walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']);
    const wsSendCallers: string[] = [];
    for (const file of appFiles) {
      const source = readText(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n');
      if (/\bwsSend\s*\(/.test(source)) {
        wsSendCallers.push(file.replace(resolve('.'), '').replace(/\\/g, '/'));
      }
    }
    expect(wsSendCallers.sort()).toEqual([
      '/app/src/main.tsx',
      '/app/src/net/ipc.ts',
      '/app/src/state/session.ts',
    ]);
    // Components/screens never call wsSend directly.
    const screenFiles = walkFiles(resolve('app/src/screens'), ['.ts', '.tsx']);
    const componentFiles = walkFiles(resolve('app/src/components'), ['.ts', '.tsx']);
    for (const file of [...screenFiles, ...componentFiles]) {
      expect(readText(file), `${file} should not call wsSend`).not.toMatch(/\bwsSend\s*\(/);
    }
  });

  it('keeps local server settings changes free of automatic reconnect or sign-in calls', () => {
    const main = readText(resolve('app/src/main.tsx'));
    const start = main.indexOf('const onSaveSettings');
    expect(start).toBeGreaterThan(-1);
    const end = main.indexOf('const onSignIn', start);
    expect(end).toBeGreaterThan(start);
    const block = main.slice(start, end);
    expect(block).toContain('sessionStore.setServer');
    expect(block).not.toMatch(
      /restoreOnLaunch|reconnect\s*\(|signIn\s*\(|wsConnect\s*\(|ipcLogin\s*\(/,
    );
  });
});
