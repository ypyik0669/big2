# Many games: implementation plan

**Goal:** a family opens one table and plays any of twelve games on their own phones, starting with In-Between and mahjong.

**Architecture:** every game is a folder of pure functions behind one interface (`src/games/game.ts`). The server keeps rooms, clocks, reconnection and the chip ledger, and knows no game by name except Big 2, whose messages stay as they are. The page draws the new tables in 3D (three.js, loaded only when a table opens) with HTML on top.

**Spec:** `docs/superpowers/specs/2026-12-23-cny-games-design.md`

## Global constraints

- Nobody ever has to pay to play (the lawyer's condition). Chips are free and never bought, sent or exchanged. A table costs a fixed fee of 100 chips.
- Points count at one table only and end with the session. No prizes, no draws, nothing that turns points into money.
- No casino words or looks: no "bet", "casino", "jackpot", "cash", no green baize, chip stacks or currency signs. Points are shown as melon seeds.
- The server deals and decides. A seat is sent what it may know and nothing else.
- 18+, no free chat, three languages (English, 简体, 繁體).
- Phone first, upright and sideways; every gesture also has a plain tap; reduced motion respected.
- Tests before code; `npm test`, `npx tsc --noEmit` and `npm run check:phone` stay green.

## Files

| File | Holds |
| --- | --- |
| `src/games/game.ts` | the interface, the ids, helpers to read what players send |
| `src/games/check.ts` | plays any game out with bots and checks what must hold for all of them (tests only) |
| `src/games/<id>/` | one game: rules, `bot.ts`, `index.ts` (the `Game` object), tests |
| `src/games/index.ts` | the list of games that are ready |
| `src/server/rooms.ts` | rooms and clocks for any game; `src/server/table.ts`: one game being played |
| `src/shared/protocol.ts` | + `move`, `ready`, `table`, `tableOver`, `game` on a room |
| `src/web/stage/` | the 3D table: light, camera, tiles, cards, effects, sound |
| `src/web/tables/` | the screen of each game |
| `public/art/` | tile faces and lettering, drawn once by `tools/art/` |

## Tasks

- [x] **1. Interface.** `Game<S, M, O, V, E>` as in `src/games/game.ts`; `playOut(game, …)` in `check.ts`; `gate`, `my3`, `sg4` as `Game` objects. Proof: `playOut` passes for all three.
- [x] **2. The other rules**, one folder each, same proof plus tests for every rule: `banluck`, `niuniu`, `sangong`, `thirteen`, `turtle`, `fishprawn`, `pokdeng`, `poker`.
- [x] **3. Server.** Rooms hold any game. A question to a seat has a number (`ask`); an answer to an old question changes nothing; several seats can be asked at once, each with its own clock; bots answer for whoever left; the next deal comes after a pause or when everybody present is ready; the pool goes to the best-placed person still there. Proof: real connections play In-Between and mahjong to the end; all Big 2 tests unchanged.
- [x] **4. Page state.** `table` and `tableOver` folded in; moves shown at once and asked again after a lost connection; missed updates redraw without animation.
- [x] **5. Lobby and waiting room.** Pick a game, host or join, invite; seats and rules by game.
- [x] **6. In-Between table.** The gate, the slingshot, other people's shots, the tin, laps, the end.
- [x] **7. Mahjong tables** for three and four: rack, feeling a drawn tile, claims, flowers, kongs, the win and what it was worth, the next hand.
- [x] **8. Played through by touch** on phone sizes, on Safari's engine and in the iOS Simulator; `check:phone` covers the new screens.
- [x] **9. The tables of the other eight games**, pictures for the lobby, the checks `tables` and `evenings`.
- [ ] **10. Later:** the shop (looks only, priced in ringgit), washing the tiles together, more slams.

## Review focus

- A phone that loses its signal during somebody else's claim: it must not see that others were asked, nor answer an old question when it returns.
- Two people tapping claims at the same moment, the weaker first.
- Everybody leaving in the middle of a session with a deal pending: no timer may keep the table alive, and fees are refunded.
- A table of eight where five leave: bots play on and the pool still finds a person.
- An older page, still open on somebody's phone, that knows only Big 2.

Where each of these is checked: the first two in `src/server/games.test.ts` and `npm run check:phone -- evenings`, the third and fourth in `src/server/games.test.ts`, the last in "a page that knows only Big 2 is not let in to another game".
