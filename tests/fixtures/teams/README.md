# Team Fixture Corpus

Committed golden corpus for `tests/teambuilder/import-export.test.ts` and validation parity checks
(FR-035, SC-005).

## Provenance

- Source: documented test generator run against the pinned shared dex (`@pkmn/dex@0.11.3`,
  Gen 9) and checked with the pinned `@pkmn/sim@0.11.3` `TeamValidator` for `gen9monotype`.
- The generator selects species whose primary or secondary type matches the fixture's shared
  Monotype type, selects legal abilities and Gen 9 learnset moves from the shared dex, and uses
  neutral, non-personal nicknames. No fixture contains account names, credentials, or private
  notes.
- Canonical expected export text for each fixture lives in `golden/<fixture>` and was produced
  by the vendored upstream Showdown team serializer (`battle-teams.ts`, commit
  `1926a241109d15260626dbdb1aa3dd6edc976a54`).
- `edge-illegal.txt` is intentionally illegal for Monotype (Electric Pikachu in a Water team,
  Level 50 set, 2 moves) and is recorded here as an edge case for rejection parity.

## Fixtures

| Fixture | Shared type | Sets | Notes |
| --- | --- | --- | --- |
| `bug-01.txt` | Bug | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `dark-01.txt` | Dark | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `dark-02.txt` | Dark | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `dragon-01.txt` | Dragon | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `dragon-02.txt` | Dragon | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `electric-01.txt` | Electric | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `electric-02.txt` | Electric | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `fairy-01.txt` | Fairy | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `fairy-02.txt` | Fairy | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `fighting-01.txt` | Fighting | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `fire-01.txt` | Fire | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `fire-02.txt` | Fire | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `flying-01.txt` | Flying | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `flying-02.txt` | Flying | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `ghost-01.txt` | Ghost | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `ghost-02.txt` | Ghost | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `grass-01.txt` | Grass | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `ground-01.txt` | Ground | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `ground-02.txt` | Ground | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `ice-01.txt` | Ice | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `normal-01.txt` | Normal | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `poison-01.txt` | Poison | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `psychic-01.txt` | Psychic | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `psychic-02.txt` | Psychic | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `rock-01.txt` | Rock | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `steel-01.txt` | Steel | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `steel-02.txt` | Steel | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `water-01.txt` | Water | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `water-02.txt` | Water | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `water-03.txt` | Water | 6 | Legal Gen 9 Monotype team; exercises nicknames/gender/shiny/Tera/EV/IV/nature fields. |
| `edge-illegal.txt` | Water | 2 | Intentional illegality: Electric Pikachu on Water team; Level 50 Squirtle; 2-move set. |

All 18 Pokémon types are represented. Count: 30 legal fixtures plus 1 intentional edge fixture.
