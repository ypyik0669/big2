# SDD ledger — plan: docs/superpowers/plans/2026-12-18-big2-stage1.md

Setup: Ruling: no git repo, no commits, no worktree, no task-start/task-done scripts — the folder is not a git repository and the user has not asked for commits (plan Global Constraints) — each task's gate is a full `npm test` run recorded here by hand; cost if wrong: no per-task history to bisect, user must `git init` later.
Setup: Ruling: executing inline without asking the user to pick an execution method — the user approved the design with "就这样做" after being told work would start on their yes — cost if wrong: they wanted a per-task review gate; the final whole-project review still runs.

Pre-flight:
- Task 1 → 2: `Card`, `rankOf`, `suitOf` produced vs consumed by `classify` — consistent.
- Task 2 → 3: `Combo`, `Rules`, `classify`, `beats` vs `GameState.lastPlay.combo`, `playCards` — consistent.
- Task 3 → 4: `GameState`, `playCards`, `passTurn` vs `legalPlays`, `safeAutoMove`, `chooseBotMove` — consistent.
- Task 3/4/5 → 6: `shuffledDeck(nextByte)`, `Move`, `Ledger.post/balance/keysWithPrefix/hasPosting` vs server behaviour list — consistent.
- Task 6 → 7: `protocol.ts` types vs `net.ts` `ClientState` — consistent; `GameResult.startingHand` feeds `verifyDeal(seed, commit, seat, startingHand)`.

Task 1: complete (no commits, tests: npm test → exit 0 — 8 pass; typecheck clean)
Task 2: complete (no commits, tests: npm test → exit 0 — 29 pass; typecheck clean). Note: one test hand was not a full house (my typo), fixed the test data, not the code.
Task 3: complete (no commits, tests: npm test → exit 0 — 56 pass; typecheck clean)
Task 4: complete (no commits, tests: npm test → exit 0 — 80 pass incl. 3,000-game simulation; typecheck clean)
Task 5: complete (no commits, tests: npm test → exit 0 — 92 pass; typecheck clean)
Task 6: Ruling: fee/refund ledger keys carry a per-room seating number (`fee:<roomId>:<round>:<pid>:<n>`) — the plan's `fee:<roomId>:<round>:<pid>` would make a leave-then-rejoin in the same round a duplicate key, i.e. a free seat — cost if wrong: none, keys are internal.
Task 6: Ruling: a repeated `hello` on an already signed-in connection answers with `welcome` only (fresh chip balance), no room/game resync — a full resync there re-broadcast the room to the whole table for no product reason — cost if wrong: a client wanting a resync must reconnect.
Task 6: Ruling: a player who disconnects in a waiting room is removed (fee refunded) after a grace period, default 30 s (`waitingGraceMs`) — the plan was silent and an abandoned seat would otherwise hold 100 chips and block the room — cost if wrong: a slow reconnect loses the seat, not the chips.
Task 6: Ruling: `listen(port, host?)` takes an optional host and tests bind 127.0.0.1 — root cause of an intermittent test failure: a wildcard bind on port 0 was handed a port number another local program already listened on at 127.0.0.1, so test clients reached that program (lsof confirmed) — cost if wrong: none; default (no host) still serves every interface for LAN play.
Task 6: Ruling: `wss.on('error')` swallows the copy of HTTP server errors that `ws` re-emits — without it a port-in-use error crashed the process as an unhandled event instead of rejecting `listen` — cost if wrong: none, the original error still rejects `listen`.
Task 6: Ruling: test script runs with `--test-timeout=60000` — a hung test should fail, not stall the run.
Task 6: complete (no commits, tests: npm test → exit 0 — 145 pass, 40 consecutive green runs; typecheck clean)
Task 7: Ruling: scope change from the user mid-task (2026-12-18) — phone and iPad come first; the hand is a held fan with a moving focus (about 5–6 readable cards, the rest squeezed and dimmed) browsed by swipe or device tilt; animated dealing, picking, throwing and clearing; realistic detail sounds plus spoken hand names. Sound moves from "not in stage 1" into stage 1. Design doc and plan amended. — cost if wrong: none, this is the user's direction.
Task 7: Ruling: client state reducer lives in `state.ts` (pure, tested) and `net.ts` only owns the socket — the plan had both in `net.ts` — cost if wrong: none.
Task 7: Ruling: SHA-256 for the deal check is implemented in TypeScript (`sha256.ts`, tested against Node) instead of `crypto.subtle` — `crypto.subtle` does not exist on plain-HTTP pages, which is how phones on the same Wi-Fi reach the game — cost if wrong: 80 lines of code to maintain.
Task 7: Ruling: `?profile=name` in the URL keeps a separate saved identity — lets several players be tried in one browser — cost if wrong: one unused URL parameter.
Task 7: complete (no commits, tests: npm test → exit 0 — 217 pass; typecheck clean; vite build ok)
Task 7b: Ruling: `FanCard.readable` replaces the planned `isReadable(card)` — readability depends on the card width, which the layout already has — cost if wrong: none.
Task 7b: Ruling: the hand's card size comes from the screen (min of 23.5% of width and 21% of height, 64–140 px) and the hand is capped at 4.3 card widths — a hand as wide as a tablet shows every card and loses the "too many to see" effect; a hand sized from width alone pushed itself off a landscape phone — cost if wrong: tablet hands feel small; one constant to change.
Task 7b: Ruling: the foot of the hand runs behind the action bar and the hint sits above the hand — found by screenshot: text overlapped the cards — cost if wrong: none.
Task 7b: complete (no commits, tests: npm test → exit 0 — 217 pass; typecheck clean; build ok; checked in the browser at 375×812, 768×1024 and 812×375)
Task 8: browser check done — register, daily-bonus button present, host, start, slide across hand (focus moves, cards re-open), tap to pick, swipe up to play, full game vs bots to result with "Deal checked", next round, second player joins by invite link, two-human game ends with pool 200 paid to the human with fewer cards (+100 / −100), Traditional Chinese table and settings sheet. Not checked by me: sound by ear, device tilt, real touch on a phone.

Final review: fresh reviewer (subagent), report received 2026-12-18. Re-graded by effect before the fix pass:
- Critical 1.1 (second server on the same data file refunds live fees): stands as Critical — the README tells the owner to run `npm start`, which does exactly this while another instance is up.
- Important 2.1–2.5: all stand.
- Reviewer "Minor" raised to Important by effect: fan transition permanently on (lags the signature interaction); the winning play is never shown or heard; unguarded timer callbacks (a throw kills the server); novelty system voices picked for callouts (the owner's stated priority is sound quality); "Copy invite link" silently does nothing over plain HTTP (the owner's only way to test on a phone today); pull-to-refresh on the table (CSS one-liner).
- Reviewer "Minor" raised to fix because it is one line with a test: a mid-game reload replays the deal.
Final: fixed Critical 1.1 second server refunds live fees — "a second server on the same data file refuses to start and leaves held fees alone" RED→GREEN (+ lock released on close, stale lock taken over, lock dropped when the port cannot be bound), suite 224/224. Recovery now runs only after the lock is held and the port is bound.
Final: fixed Important 2.3 (server half) no liveness check — "a connection that stops answering is treated as disconnected" RED→GREEN, suite 224/224. Ping every 5 s; a connection silent for one interval is dropped.
Final: fixed Important 2.2 waiting-room grace too short — default raised from 30 s to 5 min, pinned by "a player waiting at a table gets five minutes to come back by default" RED→GREEN. This overturns my earlier 30 s ruling; the reviewer was right that a lone host on a phone lost the room while sharing the code.
Final: fixed (raised to Important) unguarded timer callbacks — "an error while a game is being settled is reported instead of taking the server down" RED→GREEN, suite 224/224.
Final: fixed Important 2.1 result screen hides a newly started game — "a new deal clears the result of the game before, so the new game is not hidden behind it" RED→GREEN, suite 239/239. With the result gone once a game starts, its Leave button can only be pressed in a waiting room, where leaving refunds.
Final: fixed Important 2.4 deal check trusted the end-of-game message — "the result carries the commitment and the hand the player saw at the deal…" and "a player who arrives mid-game knows the commitment but not their starting hand" RED→GREEN, suite 239/239. Checked in the browser on a fresh round: "Deal checked".
Final: fixed Important 2.5 sound never unlocking on iOS (unconfirmed on a device) — "unlocking is retried on every touch, click and key until it succeeds, then stops" RED→GREEN; speech priming now latches only when an utterance starts; a paused audio context is resumed. Still not heard on a real iPhone.
Final: fixed (raised to Important) novelty voices used for callouts — "a natural voice is chosen over the novelty voices that come first on Apple devices" and four more voice tests RED→GREEN.
Final: fixed (raised to Important) winning play never shown or heard — inbox tests RED→GREEN; in the browser the table stayed 1,509 ms on the final position before the result.
Final: fixed (raised) mid-game reload replays the deal — "arriving at a game already under way… is a plain redraw and not a deal" RED→GREEN.
Final: fixed (raised to Important) fan glide never ending, so browsing lagged the finger — no automated test: component tests need a JSX-capable runner this project does not have. Verified in the browser both ways: with the old trigger `.fan` still had `settling` 4 s after the deal; with the fix it was gone.
Final: fixed Important 2.3 (client half) — on return from the background or on `online`, the client asks the server something and reconnects if nothing answers in 4 s. No automated test (socket and document events); logic kept to one function in `net.ts`. Not exercised on a real phone.
Final: fixed (raised to Important) "Copy invite link" doing nothing on plain HTTP — falls back to selecting the field and `execCommand('copy')`, and says so if even that fails. Verified in the browser on the LAN address: "Invite link copied". Pull-to-refresh: `overscroll-behavior: none` on the root element (CSS only, unverified on iOS).
Final: Ruling: the ledger is kept, not deleted — the skill deletes it once git history is the record, and there is no git history here — cost if wrong: one stray folder (`.superpowers/`, git-ignored).
Final: Ruling: all humans disconnecting (not leaving) lets the game play out and can pay an absent player — the spec cancels only when players actively leave, and an absent player may be about to reconnect — cost if wrong: someone who walked away for good can still receive the pool.
Final: Ruling: a player offline when the game ends is dropped from the table and does not see the result — chips are still right; holding seats for absent players would block the next round — cost if wrong: they must rejoin by code and never see the final hands.
Final: Ruling: reconnecting during your own turn leaves at most the 5 s away-timer — restoring the full timer would let a player stall forever by reconnecting — cost if wrong: an honest player returning mid-turn may be auto-passed once.
Final: Ruling: when a leaver's seat (played by a bot) goes out first, the pool goes to whoever stayed, by fewest cards — a player who left cannot be paid — cost if wrong: none identified.
Final: Ruling: chips can move between two accounts of one person through play, and registration is unlimited — inherent to stage 1's device-token identity; chips have no value and the identity stage (eKYC) closes it — cost if wrong: leaderboards built on these chips before that stage would be gameable.
Final: minor (deferred): double-tapping Pass can show a "too fast" toast; Play clears the selection even if the move is refused or the socket is down.
Final: minor (deferred): the invite link is built from the page address, so a host who opened the game as `localhost` shares a link that only works on that computer.
Final: minor (deferred): no rate limit on register, createRoom, leaveRoom or claimDaily; per-player maps are never pruned. Needed before any public exposure.
Final: minor (deferred): a socket being replaced is still served until its close completes; a `hello` from it can take the session back (needs a custom client).
Final: minor (deferred): an unknown-token reply erases the saved token at once, so pointing a device at a server with a different data folder orphans its account.
Final: minor (deferred): accessibility — pile cards have no spoken label, "Your turn" is not announced, sheets do not trap focus or close on Escape, segmented choices have no arrow keys, the language switch is 34 px tall.
Final: minor (deferred): wording — `table.clear` is unused, "1 cards", `err.insufficient_chips` hardcodes 100.
Final: minor (deferred): the static server has no MIME type for `.woff` and answers missing assets with the app shell (200).
Final: minor (deferred): a player can call themselves "Bot 1" or copy another player's name.
Final: minor (deferred): tests — the bot simulation cannot catch a rules error (bot and referee share the same code); one deal test compares a function with itself; one bot test only asserts "not 4♦"; nothing covers React components, `net.ts`, or switching identity on one socket.
Final: suite 239/239 over 12 consecutive runs; typecheck clean; build ok.
