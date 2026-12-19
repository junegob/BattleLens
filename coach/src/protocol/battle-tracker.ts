// Revealed-only battle state projection over @pkmn/client.

import { Battle as ClientBattle } from '@pkmn/client';
import { Generations } from '@pkmn/data';
import { Dex as PkmnDex, toID } from '@pkmn/dex';
import { Protocol } from '@pkmn/protocol';
import type { PokemonSet } from '@pkmn/sim';

import { canonicalSpeciesName, getDex } from '../dex';
import type {
  ActivePokemon,
  BattleProjection,
  BattleResult,
  OwnPokemonDetails,
  PartyPokemon,
  SideRef,
  Stat,
  TimerState,
} from './types';

type SideId = 'p1' | 'p2';
type ClientActivePokemon = NonNullable<ClientBattle['p1']['active'][number]>;

interface BattleTrackerOptions {
  /** Which side of the battle stream is the player; defaults to p1, refined from |player| name or |request|. */
  player?: SideId;
  /** Optional signed-in display name used to identify the player's side before the first request. */
  playerName?: string;
  /** Optional own team sets, so the player's own side is complete from the start. */
  ownTeam?: PokemonSet[];
}

const REFERENCE_STATS: Stat[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const HAZARD_IDS = new Set([
  'stealthrock',
  'spikes',
  'toxicspikes',
  'stickyweb',
  'gmaxsteelsurge',
  'gmaxcannonade',
  'gmaxvinelash',
  'gmaxwildfire',
]);
const SCREEN_IDS = new Set(['reflect', 'lightscreen', 'auroraveil']);

function emptyBoosts(): Record<Stat, number> {
  return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

function speciesFromDetails(details: string): string {
  return canonicalSpeciesName(details.split(',')[0]!.trim());
}

function nicknameFromIdent(ident: unknown): string {
  if (typeof ident !== 'string') return '';
  const colon = ident.indexOf(':');
  return colon >= 0 ? ident.slice(colon + 1).trim() : ident.trim();
}

function displayNickname(name: unknown, ident: unknown, species: string): string {
  const fromName = typeof name === 'string' ? name.trim() : '';
  if (fromName) return fromName;
  const fromIdent = nicknameFromIdent(ident);
  return fromIdent || species;
}

function statusFromPokemon(pokemon: { status?: string; fainted?: boolean }): string | null {
  if (pokemon.fainted) return null;
  return pokemon.status ?? null;
}

/**
 * Keep `@pkmn/client`'s serialized Pokemon keys aligned with the `, tera:<type>` suffix it adds
 * on `|-terastallize|`. Server requests carry the type in `terastallized` but omit it from
 * `details`, so an unmodified request makes the client fail to match a Terastallized active
 * Pokemon and replace it with an empty 0/0 fainted copy.
 */
function normalizeClientRequestLine(line: string): string {
  if (!line.startsWith('|request|')) return line;
  try {
    const request = JSON.parse(line.slice('|request|'.length)) as {
      side?: { pokemon?: unknown };
      ally?: { pokemon?: unknown };
    };
    let changed = false;
    for (const group of [request?.side, request?.ally]) {
      const list = group?.pokemon;
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const pokemon = raw as Record<string, unknown>;
        const tera = typeof pokemon.terastallized === 'string' ? pokemon.terastallized.trim() : '';
        if (!tera) continue;
        const details = typeof pokemon.details === 'string' ? pokemon.details : '';
        const base = details.replace(/,\s*tera:[a-z]+$/i, '').trim();
        const nextDetails = `${base}, tera:${tera}`;
        if (nextDetails !== details) {
          pokemon.details = nextDetails;
          changed = true;
        }
      }
    }
    return changed ? `|request|${JSON.stringify(request)}` : line;
  } catch {
    return line;
  }
}

export class BattleTracker {
  private readonly battle: ClientBattle;
  private readonly dex = getDex();
  private playerSideId: SideId;
  private readonly playerNameId: string | null;
  private readonly ownTeam?: PokemonSet[];

  private timer: TimerState | null = null;
  private result: BattleResult = null;

  private readonly revealed = {
    species: { p1: new Set<string>(), p2: new Set<string>() },
    ability: { p1: new Map<string, string>(), p2: new Map<string, string>() },
    item: { p1: new Map<string, string>(), p2: new Map<string, string>() },
    level: { p1: new Set<string>(), p2: new Set<string>() },
    tera: { p1: new Map<string, string>(), p2: new Map<string, string>() },
  };
  /** Items consumed, knocked off, or otherwise removed from a known holder. */
  private readonly removedItems = new Set<string>();
  /** Exact max HP disclosed by the player's own request conditions, keyed by side/species. */
  private readonly exactHpMax = { p1: new Map<string, number>(), p2: new Map<string, number>() };
  /** Complete own-side request details used by own-Pokemon hover and details views. */
  private ownRequestTeam: OwnPokemonDetails[] = [];
  /** Species currently occupying each active slot (a/b/c -> index 0/1/2) per side. */
  private readonly activeSlotSpecies: Record<SideId, Array<string | null>> = {
    p1: [],
    p2: [],
  };

  constructor(options: BattleTrackerOptions = {}) {
    this.playerSideId = options.player ?? 'p1';
    this.playerNameId = options.playerName ? toID(options.playerName) : null;
    this.ownTeam = options.ownTeam;
    const gens = new Generations(PkmnDex as never);
    // @pkmn/client applies a flat set array to p1. A nested array can target p2 explicitly.
    const sets =
      options.ownTeam && this.playerSideId === 'p2'
        ? ([undefined, options.ownTeam] as unknown as PokemonSet[][])
        : options.ownTeam;
    this.battle = new ClientBattle(gens, (this.playerNameId ?? this.playerSideId) as never, sets);
  }

  /** Feed a raw battle message line, a multi-line batch, or a room stream. */
  add(raw: string): void {
    for (const rawLine of raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
      const line = rawLine.trimEnd();
      if (!line || line.startsWith('>')) continue;
      if (!line.startsWith('|')) continue;
      this.trackLine(line);
      try {
        this.battle.add(normalizeClientRequestLine(line));
      } catch {
        // Unrecognised or malformed lines must never crash the visible state.
      }
    }
  }

  getProjection(): BattleProjection {
    const selfSideId = this.playerSideId;
    const opponentSideId: SideId = selfSideId === 'p1' ? 'p2' : 'p1';
    const selfRemaining = this.remainingPokemon(selfSideId, true);
    const opponentRemaining = this.remainingPokemon(opponentSideId, false);
    const selfSlots = this.activeSlotsProjection(selfSideId, true);
    const opponentSlots = this.activeSlotsProjection(opponentSideId, false);

    return {
      actives: {
        self: selfSlots.find((pokemon): pokemon is ActivePokemon => Boolean(pokemon)) ?? null,
        opponent:
          opponentSlots.find((pokemon): pokemon is ActivePokemon => Boolean(pokemon)) ?? null,
      },
      activeSlots: { self: selfSlots, opponent: opponentSlots },
      party: {
        self: this.partyPokemon(selfSideId, true),
        opponent: this.partyPokemon(opponentSideId, false),
      },
      ...(this.ownRequestTeam.length > 0
        ? {
            ownTeam: this.ownRequestTeam.map((pokemon) => ({
              ...pokemon,
              stats: pokemon.stats ? { ...pokemon.stats } : null,
              moves: [...pokemon.moves],
            })),
          }
        : {}),
      field: {
        weather: this.battle.field.weather ?? null,
        terrain: this.battle.field.terrain ?? null,
        pseudoWeather: Object.keys(this.battle.field.pseudoWeather).map(
          (id) => this.dex.conditions.get(id).name || id,
        ),
        hazards: {
          self: this.sideConditions(selfSideId, 'hazard'),
          opponent: this.sideConditions(opponentSideId, 'hazard'),
        },
        screens: {
          self: this.sideConditions(selfSideId, 'screen'),
          opponent: this.sideConditions(opponentSideId, 'screen'),
        },
        tailwind: {
          self: this.hasTailwind(selfSideId),
          opponent: this.hasTailwind(opponentSideId),
        },
      },
      remaining: {
        self: selfRemaining.map((entry) => entry.species),
        opponent: opponentRemaining.map((entry) => entry.species),
      },
      remainingShiny: {
        self: selfRemaining.map((entry) => entry.shiny),
        opponent: opponentRemaining.map((entry) => entry.shiny),
      },
      turn: typeof this.battle.turn === 'number' ? this.battle.turn : 0,
      timer: this.timer ? { ...this.timer } : null,
      result: this.result,
    };
  }

  private side(sideId: SideId) {
    return sideId === 'p1' ? this.battle.p1 : this.battle.p2;
  }

  private key(sideId: SideId, species: string): string {
    return `${sideId}:${species.trim().toLowerCase()}`;
  }

  private hpMaxKnownFor(sideId: SideId, species: string, hpMax: number): boolean {
    if (hpMax <= 0) return false;
    if (this.exactHpMax[sideId].get(this.key(sideId, species)) === hpMax) return true;
    // Gen 9 public HP lines use /100 percentage placeholders unless exact HP was reported;
    // any other denominator (or a request match above) carries the actual total.
    return hpMax !== 100;
  }

  private sideIdFromIdent(ident: string): SideId | null {
    const prefix = ident.slice(0, 2);
    return prefix === 'p1' || prefix === 'p2' ? prefix : null;
  }

  private parseSlottedIdent(ident: string): { sideId: SideId; slot: number } | null {
    const match = /^(p[12])([a-c]):/i.exec(ident.trim());
    if (!match) return null;
    return {
      sideId: match[1]!.toLowerCase() as SideId,
      slot: match[2]!.toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0),
    };
  }

  private setActiveSlotSpecies(sideId: SideId, slot: number, species: string | null): void {
    const slots = this.activeSlotSpecies[sideId];
    while (slots.length <= slot) slots.push(null);
    slots[slot] = species;
  }

  private speciesForIdent(ident: string): string {
    try {
      const pokemon = this.battle.getPokemon(ident as never);
      if (pokemon?.speciesForme) return canonicalSpeciesName(pokemon.speciesForme);
    } catch {
      // Fall through to the name embedded in the ident.
    }
    const colon = ident.indexOf(':');
    return canonicalSpeciesName(colon >= 0 ? ident.slice(colon + 1).trim() : ident.trim());
  }

  private trackLine(line: string): void {
    const parsedLine = Protocol.parseBattleLine(line) as unknown as {
      args: unknown[];
      kwArgs?: Record<string, unknown>;
    };
    const args = parsedLine.args.map((arg) => String(arg ?? ''));
    const kwArgs = parsedLine.kwArgs ?? {};
    const cmd = args[0];
    if (!cmd) return;

    if (cmd === 'player') {
      const sideId = String(args[1] ?? '');
      const name = String(args[2] ?? '');
      if (
        (sideId === 'p1' || sideId === 'p2') &&
        this.playerNameId &&
        toID(name) === this.playerNameId
      ) {
        this.playerSideId = sideId;
      }
      return;
    }

    if (cmd === 'request') {
      try {
        const request = JSON.parse(String(args[1] ?? '')) as {
          side?: { id?: string; pokemon?: Array<Record<string, unknown>> };
        };
        const sideId = request?.side?.id;
        if (sideId === 'p1' || sideId === 'p2') {
          this.playerSideId = sideId;
          const requestTeam: OwnPokemonDetails[] = [];
          const requestPokemon = request.side?.pokemon;
          for (const rawPokemon of requestPokemon ?? []) {
            const details = String(rawPokemon.details ?? '');
            const ident = String(rawPokemon.ident ?? '');
            const species =
              speciesFromDetails(details) ||
              canonicalSpeciesName(
                ident.includes(':') ? ident.slice(ident.indexOf(':') + 1).trim() : ident,
              );
            if (!species) continue;
            const condition = String(rawPokemon.condition ?? '');
            const slash = condition.indexOf('/');
            let maxhp: number | null = null;
            if (slash >= 0) {
              const parsedMax = Number.parseInt(condition.slice(slash + 1), 10);
              if (Number.isFinite(parsedMax) && parsedMax > 0) {
                maxhp = parsedMax;
                this.exactHpMax[sideId].set(this.key(sideId, species), parsedMax);
              }
            }
            const teraType = String(rawPokemon.teraType ?? '').trim();
            if (teraType) {
              this.revealed.tera[sideId].set(this.key(sideId, species), teraType);
            }
            const rawStats =
              rawPokemon.stats && typeof rawPokemon.stats === 'object'
                ? (rawPokemon.stats as Record<string, unknown>)
                : null;
            const stats: Partial<Record<Stat, number>> = {};
            let hasStats = false;
            if (rawStats) {
              for (const stat of ['atk', 'def', 'spa', 'spd', 'spe'] as const) {
                const value = Number(rawStats[stat]);
                if (Number.isFinite(value)) {
                  stats[stat] = value;
                  hasStats = true;
                }
              }
            }
            if (hasStats && maxhp !== null) {
              stats.hp = maxhp;
            } else if (!hasStats) {
              for (const stat of Object.keys(stats) as Stat[]) delete stats[stat];
            }
            const abilityId = String(rawPokemon.ability ?? rawPokemon.baseAbility ?? '').trim();
            const itemId = String(rawPokemon.item ?? '').trim();
            const rawMoves = Array.isArray(rawPokemon.moves)
              ? rawPokemon.moves
                  .map((move) => String(move ?? '').trim())
                  .filter((move) => move.length > 0)
              : [];
            const levelled = /,\s*L(\d+)/i.exec(details);
            requestTeam.push({
              species,
              nickname: nicknameFromIdent(ident) || null,
              level: levelled ? Number.parseInt(levelled[1] ?? '', 10) : 100,
              ability: abilityId ? this.dex.abilities.get(abilityId).name || abilityId : null,
              item: itemId ? this.dex.items.get(itemId).name || itemId : null,
              teraType: teraType || null,
              stats: hasStats ? stats : null,
              moves: rawMoves,
            });
          }
          if (Array.isArray(requestPokemon)) {
            this.ownRequestTeam = requestTeam;
          }
        }
      } catch {
        // Ignore malformed request JSON.
      }
    }

    if (cmd === 'poke') {
      const sideId = this.sideIdFromIdent(String(args[1] ?? ''));
      if (!sideId) return;
      const details = String(args[2] ?? '');
      const species = speciesFromDetails(details);
      if (!species) return;
      const key = this.key(sideId, species);
      this.revealed.species[sideId].add(key);
      if (/, L\d+/.test(details)) this.revealed.level[sideId].add(key);
      const tera = /tera:([a-z]+)/i.exec(details)?.[1];
      if (tera) this.revealed.tera[sideId].set(key, tera);
      return;
    }

    if (cmd === 'teampreview') {
      this.activeSlotSpecies.p1 = [];
      this.activeSlotSpecies.p2 = [];
    }

    if (cmd === 'faint') {
      // Keep the fainted species in its active slot so panels can still show the fainted
      // Pokemon (for example while choosing a doubles replacement).
      return;
    }

    if (cmd === 'swap') {
      const left = this.parseSlottedIdent(String(args[1] ?? ''));
      const right = this.parseSlottedIdent(String(args[2] ?? ''));
      if (left && right && left.sideId === right.sideId) {
        const slots = this.activeSlotSpecies[left.sideId];
        while (slots.length <= Math.max(left.slot, right.slot)) slots.push(null);
        const tmp = slots[left.slot] ?? null;
        slots[left.slot] = slots[right.slot] ?? null;
        slots[right.slot] = tmp;
      }
    }

    if (cmd === '-formechange') {
      const ident = String(args[1] ?? '');
      const details = String(args[2] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      const species = speciesFromDetails(details);
      if (!sideId || !species) return;
      const slotted = this.parseSlottedIdent(ident);
      if (slotted) this.setActiveSlotSpecies(slotted.sideId, slotted.slot, species);
      this.revealed.species[sideId].add(this.key(sideId, species));
      return;
    }

    if (
      cmd === 'switch' ||
      cmd === 'drag' ||
      cmd === 'replace' ||
      cmd === 'detailschange' ||
      cmd === 'updatepoke'
    ) {
      const ident = String(args[1] ?? '');
      const details = String(args[2] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      if (!sideId) return;
      const species = speciesFromDetails(details) || this.speciesForIdent(ident);
      if (!species) return;
      const slotted = this.parseSlottedIdent(ident);
      if (
        slotted &&
        (cmd === 'switch' || cmd === 'drag' || cmd === 'replace' || cmd === 'detailschange')
      ) {
        this.setActiveSlotSpecies(slotted.sideId, slotted.slot, species);
      }
      const key = this.key(sideId, species);
      this.revealed.species[sideId].add(key);
      // Switch/details lines disclose the level (absence of ", L##" means level 100).
      this.revealed.level[sideId].add(key);
      const tera = /tera:([a-z]+)/i.exec(details)?.[1];
      if (tera) this.revealed.tera[sideId].set(key, tera);
      return;
    }

    if (cmd === '-ability' || cmd === '-endability') {
      const ident = String(args[1] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      const ability = String(args[2] ?? '');
      if (sideId && ability && ability !== 'none') {
        this.setRevealedAbility(sideId, ident, ability);
      }
      const sourceAbilityFrom =
        typeof kwArgs.from === 'string' ? /^ability:\s*(.+)$/i.exec(kwArgs.from.trim()) : null;
      if (sourceAbilityFrom) {
        const sourceIdent =
          typeof kwArgs.of === 'string' && kwArgs.of.trim()
            ? kwArgs.of.trim()
            : String(args[1] ?? '');
        const sourceSideId = this.sideIdFromIdent(sourceIdent);
        const sourceAbility = (sourceAbilityFrom[1] ?? '').trim();
        if (sourceSideId && sourceAbility && sourceAbility !== 'none') {
          this.setRevealedAbility(sourceSideId, sourceIdent, sourceAbility);
        }
      }
      return;
    }

    if (cmd === '-enditem') {
      const ident = String(args[1] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      const item = String(args[2] ?? '').trim();
      if (!sideId) return;
      this.forgetRevealedItem(sideId, ident, item);
      return;
    }

    if (cmd === '-item') {
      const ident = String(args[1] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      const item = String(args[2] ?? '');
      if (!sideId || !item) return;
      this.setRevealedItem(sideId, ident, item, true);
      return;
    }

    if (cmd === '-activate' || cmd === '-block' || cmd === '-start') {
      const ident = String(args[1] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      const effect = String(args[2] ?? '');
      if (sideId && effect.startsWith('item: ')) {
        const item = effect.slice(6).trim();
        if (item) this.setRevealedItem(sideId, ident, item);
      } else if (sideId && effect.startsWith('ability: ')) {
        const ability = effect.slice(9).trim();
        if (ability && ability !== 'none') this.setRevealedAbility(sideId, ident, ability);
      }
      if (cmd === '-activate' || cmd === '-block') return;
    }

    const fromRaw = typeof kwArgs.from === 'string' ? kwArgs.from.trim() : '';
    const sourceIdent =
      typeof kwArgs.of === 'string' && kwArgs.of.trim() ? kwArgs.of.trim() : String(args[1] ?? '');
    const itemFrom = /^item:\s*(.+)$/i.exec(fromRaw);
    if (itemFrom) {
      const item = (itemFrom[1] ?? '').trim();
      const sideId = this.sideIdFromIdent(sourceIdent);
      if (sideId && item) this.setRevealedItem(sideId, sourceIdent, item);
    }
    const abilityFrom = /^ability:\s*(.+)$/i.exec(fromRaw);
    if (abilityFrom) {
      const ability = (abilityFrom[1] ?? '').trim();
      const sideId = this.sideIdFromIdent(sourceIdent);
      if (sideId && ability && ability !== 'none') {
        this.setRevealedAbility(sideId, sourceIdent, ability);
      }
    }

    if (cmd === '-terastallize') {
      const ident = String(args[1] ?? '');
      const sideId = this.sideIdFromIdent(ident);
      const teraType = String(args[2] ?? '');
      if (!sideId || !teraType) return;
      const species = this.speciesForIdent(ident);
      if (!species) return;
      this.revealed.tera[sideId].set(this.key(sideId, species), teraType);
      return;
    }

    if (cmd === 'win' || cmd === 'tie') {
      if (cmd === 'tie') {
        this.result = 'tie';
        return;
      }
      const winner = toID(String(args[1] ?? ''));
      const selfSide = this.side(this.playerSideId);
      const selfName = toID(selfSide.name || '');
      this.result = selfName && winner === selfName ? 'win' : 'loss';
      return;
    }

    if (cmd === 'inactive') {
      this.trackTimer(String(args[1] ?? ''));
      return;
    }

    if (cmd === 'inactiveoff') {
      this.timer = null;
      return;
    }
  }

  private setRevealedAbility(sideId: SideId, ident: string, ability: string): void {
    const species = this.speciesForIdent(ident);
    if (!species) return;
    this.revealed.ability[sideId].set(this.key(sideId, species), ability);
  }

  private setRevealedItem(sideId: SideId, ident: string, item: string, heldNow = false): void {
    const species = this.speciesForIdent(ident);
    if (!species) return;
    const key = this.key(sideId, species);
    if (!heldNow && this.removedItems.has(key)) return;
    this.removedItems.delete(key);
    this.revealed.item[sideId].set(key, item);
  }

  private forgetRevealedItem(sideId: SideId, ident: string, itemName = ''): void {
    const species = this.speciesForIdent(ident);
    if (!species) return;
    const key = this.key(sideId, species);
    const item = itemName.trim();
    // Keep the item name for the greyed-out item box, while marking it as no longer held.
    if (item) this.revealed.item[sideId].set(key, item);
    this.removedItems.add(key);
  }

  private trackTimer(message: string): void {
    const previous = this.timer;
    const leadingSeconds = (part: string | undefined): number | null => {
      const match = /^\s*(\d+)/.exec(part ?? '');
      if (!match) return null;
      const value = Number.parseInt(match[1] ?? '', 10);
      return Number.isFinite(value) ? value : null;
    };

    if (message.startsWith('Time left: ')) {
      // Current server: "Time left: 120 sec this turn | 300 sec total | 60 sec grace"
      // Legacy format:  "Time left: 120 | 300 | 0"
      const [timePart, totalPart, gracePart] = message.slice('Time left: '.length).split(' | ');
      const turn = leadingSeconds(timePart);
      const total = leadingSeconds(totalPart);
      const grace = leadingSeconds(gracePart);
      this.timer = {
        turnSecondsLeft: turn,
        totalSecondsLeft: total !== null && total !== turn ? total : null,
        inGrace: grace !== null && grace > 0,
      };
      return;
    }
    if (message.startsWith('You have ')) {
      const turn = leadingSeconds(message.slice('You have '.length));
      if (turn !== null) {
        this.timer = {
          turnSecondsLeft: turn,
          totalSecondsLeft: previous?.totalSecondsLeft ?? null,
          inGrace: previous?.inGrace ?? false,
        };
      } else if (!previous) {
        this.timer = { turnSecondsLeft: null, totalSecondsLeft: null, inGrace: false };
      }
      return;
    }
    // Public timer line: "<Player> has N seconds left." Only the player's own side updates the
    // displayed countdown; opponent/spectator timer lines must never fabricate a timer with
    // missing values (which previously rendered as "-s").
    const publicMatch = /^(.+?) has (\d+) seconds left\.$/.exec(message);
    if (publicMatch) {
      const name = publicMatch[1] ?? '';
      const turn = Number.parseInt(publicMatch[2] ?? '', 10);
      const selfName = this.side(this.playerSideId).name || '';
      if (selfName && toID(name) === toID(selfName) && Number.isFinite(turn)) {
        this.timer = {
          turnSecondsLeft: turn,
          totalSecondsLeft: previous?.totalSecondsLeft ?? null,
          inGrace: previous?.inGrace ?? false,
        };
      } else if (!previous) {
        // Timer is on (for example while waiting for the opponent), but the private
        // "Time left:" countdown has not arrived yet.
        this.timer = { turnSecondsLeft: null, totalSecondsLeft: null, inGrace: false };
      }
      return;
    }
    // Any remaining |inactive| notice (timer on/off requests, reconnect/activity notices) proves
    // the battle timer is active; keep known countdown values and mark unknown ones as pending.
    if (!previous) {
      this.timer = { turnSecondsLeft: null, totalSecondsLeft: null, inGrace: false };
    }
  }

  private activeSlotsProjection(sideId: SideId, isSelf: boolean): Array<ActivePokemon | null> {
    const side = this.side(sideId);
    const tracked = this.activeSlotSpecies[sideId];
    if (tracked.length > 0) {
      const clientActives = side.active.filter((pokemon): pokemon is ClientActivePokemon =>
        Boolean(pokemon),
      );
      const matchesTracked = (candidate: ClientActivePokemon, species: string): boolean => {
        if (canonicalSpeciesName(candidate.speciesForme) === species) return true;
        const baseSpecies = (candidate as unknown as { baseSpeciesForme?: string })
          .baseSpeciesForme;
        return typeof baseSpecies === 'string' && canonicalSpeciesName(baseSpecies) === species;
      };
      return tracked.map((species, slotIndex) => {
        // Prefer the live slot occupant so volatile form changes (for example Minior-Meteor or
        // a transformed Pokémon) never make an active panel disappear.
        const activeAtSlot = side.active[slotIndex];
        if (activeAtSlot) return this.activeProjection(sideId, isSelf, activeAtSlot);
        if (!species) return null;
        const pokemon =
          clientActives.find((candidate) => matchesTracked(candidate, species)) ??
          [...side.team].reverse().find((candidate) => matchesTracked(candidate, species));
        return pokemon ? this.activeProjection(sideId, isSelf, pokemon) : null;
      });
    }
    return side.active
      .filter((pokemon): pokemon is ClientActivePokemon => Boolean(pokemon))
      .map((pokemon) => this.activeProjection(sideId, isSelf, pokemon));
  }

  private activeProjection(
    sideId: SideId,
    isSelf: boolean,
    pokemon: ClientActivePokemon,
  ): ActivePokemon {
    const species = canonicalSpeciesName(pokemon.speciesForme);
    const key = this.key(sideId, species);
    const hpMax = pokemon.maxhp > 0 ? pokemon.maxhp : 0;
    const hpMaxKnown = this.hpMaxKnownFor(sideId, species, hpMax);
    const hp = Math.max(0, pokemon.hp);
    const hpPercent = hpMax > 0 ? Math.max(0, Math.min(100, Math.round((hp / hpMax) * 100))) : 0;

    const abilityId = pokemon.ability || '';
    const itemId = pokemon.item || '';
    const revealedAbility = this.revealed.ability[sideId].get(key);
    const revealedItem = this.revealed.item[sideId].get(key);

    let ability: string | null = null;
    if (revealedAbility) {
      ability = revealedAbility;
    } else if (isSelf && abilityId) {
      ability = this.dex.abilities.get(abilityId).name || abilityId;
    }

    let item: string | null = null;
    if (revealedItem) {
      item = revealedItem;
    } else if (isSelf && itemId) {
      item = this.dex.items.get(itemId).name || itemId;
    }
    const itemRemoved = item !== null && this.removedItems.has(key);

    let level: number | null = null;
    if (isSelf) {
      level = typeof pokemon.level === 'number' ? pokemon.level : null;
    } else if (this.revealed.level[sideId].has(key)) {
      level = typeof pokemon.level === 'number' ? pokemon.level : 100;
    }

    const revealedTera = this.revealed.tera[sideId].get(key);
    const pokemonTera =
      typeof (pokemon as unknown as { teraType?: string }).teraType === 'string'
        ? (pokemon as unknown as { teraType?: string }).teraType
        : undefined;
    let teraType: string | null = null;
    if (revealedTera) {
      teraType = revealedTera;
    } else if (isSelf && pokemonTera) {
      teraType = pokemonTera;
    }
    const terastallized = Boolean((pokemon as unknown as { terastallized?: string }).terastallized);

    const boosts = emptyBoosts();
    for (const stat of REFERENCE_STATS) {
      if (stat === 'hp') continue;
      const value = (pokemon.boosts as Record<string, number | undefined>)[stat];
      boosts[stat] = typeof value === 'number' ? value : 0;
    }

    const raw = pokemon as unknown as { name?: string; originalIdent?: string; ident?: string };
    const nickname = displayNickname(raw.name, raw.originalIdent ?? raw.ident, species);

    return {
      species,
      nickname,
      level,
      hp,
      hpMax,
      hpMaxKnown,
      hpPercent,
      status: statusFromPokemon(pokemon as unknown as { status?: string; fainted?: boolean }),
      boosts,
      ability,
      item,
      itemRemoved,
      teraType,
      terastallized,
      shiny: Boolean(pokemon.shiny),
      fainted: Boolean(pokemon.fainted) || hp <= 0,
      confusion:
        !pokemon.fainted &&
        hp > 0 &&
        Boolean(
          (pokemon as unknown as { volatiles?: Record<string, unknown> }).volatiles?.confusion,
        ),
      substitute:
        !pokemon.fainted &&
        hp > 0 &&
        Boolean(
          (pokemon as unknown as { volatiles?: Record<string, unknown> }).volatiles?.substitute,
        ),
    };
  }

  private sideConditions(sideId: SideId, kind: 'hazard' | 'screen'): string[] {
    const side = this.side(sideId);
    const out: string[] = [];
    for (const [id, condition] of Object.entries(side.sideConditions)) {
      const isHazard = HAZARD_IDS.has(id);
      const isScreen = SCREEN_IDS.has(id);
      if ((kind === 'hazard' && isHazard) || (kind === 'screen' && isScreen)) {
        out.push(condition.name || id);
      }
    }
    return out;
  }

  private hasTailwind(sideId: SideId): boolean {
    return Object.prototype.hasOwnProperty.call(this.side(sideId).sideConditions, 'tailwind');
  }

  private partyPokemon(sideId: SideId, isSelf: boolean): PartyPokemon[] {
    const side = this.side(sideId);
    const trackedActiveFor = (id: SideId): string[] =>
      this.activeSlotSpecies[id].filter((species): species is string => Boolean(species));
    const out: PartyPokemon[] = [];
    const seen = new Set<string>();

    const add = (pokemon: {
      speciesForme: string;
      name?: string;
      originalIdent?: string;
      ident?: string;
      shiny?: boolean;
      hp?: number;
      maxhp?: number;
      status?: string;
      fainted?: boolean;
    }) => {
      const species = canonicalSpeciesName(pokemon.speciesForme);
      const id = toID(species);
      if (!id || seen.has(id)) return;
      if (!isSelf && !this.revealed.species[sideId].has(this.key(sideId, species))) return;
      seen.add(id);
      const hpMax = typeof pokemon.maxhp === 'number' && pokemon.maxhp > 0 ? pokemon.maxhp : 0;
      const healthKnown = hpMax > 0;
      const hpMaxKnown = this.hpMaxKnownFor(sideId, species, hpMax);
      const hp = healthKnown
        ? Math.max(0, Math.min(hpMax, typeof pokemon.hp === 'number' ? pokemon.hp : 0))
        : null;
      const nickname = displayNickname(
        pokemon.name,
        pokemon.originalIdent ?? pokemon.ident,
        species,
      );
      out.push({
        species,
        nickname,
        shiny: Boolean(pokemon.shiny),
        hp,
        hpMax: healthKnown ? hpMax : null,
        hpMaxKnown,
        hpPercent:
          healthKnown && hp !== null
            ? Math.max(0, Math.min(100, Math.round((hp / hpMax) * 100)))
            : null,
        status: healthKnown ? (pokemon.status ?? null) : null,
        fainted: Boolean(pokemon.fainted),
        active:
          trackedActiveFor(sideId).length > 0
            ? trackedActiveFor(sideId).includes(species)
            : side.active.some((active) => active === pokemon),
        healthKnown,
      });
    };

    for (const pokemon of side.team) add(pokemon);

    if (isSelf && this.ownTeam) {
      for (const set of this.ownTeam) {
        const species = canonicalSpeciesName(set.species || set.name);
        if (!species) continue;
        const already = out.some((entry) => toID(entry.species) === toID(species));
        if (already) continue;
        add({
          speciesForme: species,
          name: set.name || species,
          shiny: Boolean(set.shiny),
          hp: 0,
          maxhp: 0,
          status: undefined,
          fainted: false,
        });
      }
    }

    return out;
  }

  private remainingPokemon(
    sideId: SideId,
    isSelf: boolean,
  ): Array<{ species: string; shiny: boolean }> {
    const side = this.side(sideId);
    const out: Array<{ species: string; shiny: boolean }> = [];
    const seen = new Set<string>();

    const add = (species: string, shiny: boolean) => {
      const id = toID(species);
      if (!id || seen.has(id)) return;
      seen.add(id);
      out.push({ species, shiny });
    };

    for (const pokemon of side.team) {
      if (pokemon.fainted) continue;
      const species = canonicalSpeciesName(pokemon.speciesForme);
      if (!isSelf) {
        const key = this.key(sideId, species);
        if (!this.revealed.species[sideId].has(key)) continue;
      }
      add(species, Boolean(pokemon.shiny));
    }

    if (isSelf && this.ownTeam) {
      // Fill in own members the battle state has not accounted for yet, but never re-add a
      // fainted member (the loop above skips fainted entries in side.team).
      const faintedIds = new Set(
        side.team.filter((pokemon) => pokemon.fainted).map((pokemon) => toID(pokemon.speciesForme)),
      );
      for (const set of this.ownTeam) {
        const species = canonicalSpeciesName(set.species || set.name);
        if (species && !faintedIds.has(toID(species))) add(species, Boolean(set.shiny));
      }
    }

    return out;
  }
}

export type { SideRef };
