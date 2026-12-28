# 过年开台

"The table is open for the New Year": twelve games that families in Malaysia and Singapore play at Chinese New Year, each person on their own phone: Chor Dai Di, In-Between, mahjong for three and for four, and eight more. (The first of them gave the folder and the database their name, `big2`.) A server decides everything that matters: the deal, which moves are legal, the turn clock and the chips. No game, table or way of playing ever has to be paid for.

## Run it

Needs Node.js 24 or newer.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open http://localhost:8722. Other devices on the same Wi-Fi can join at `http://<this computer's address>:8722`.

| Command | What it does |
| --- | --- |
| `npm start` | Game server, serving the built client from `dist/` |
| `npm run dev` | Server (restarts on change) plus the Vite dev server on port 5173 |
| `npm run build` | Builds the web client into `dist/` |
| `npm test` | All tests |
| `npm run typecheck` | TypeScript check, no output files. Then once more without the loose names a browser hangs on every page (`event`, `name`, `status`, `top`…), so that a forgotten variable is an error and not whatever the browser happens to keep there (`tools/globals.mjs`) |
| `npm run check:phone` | Checks the built client as a phone or tablet would show it (see below) |

Settings, as environment variables: `PORT` (default 8722), `DATA_DIR` (default `./data`, holds `big2.db`), `STATIC_DIR` (default `./dist`). Those for selling looks are under "Selling looks".

To try several players in one browser, give each tab its own identity: `http://localhost:8722/?profile=ann`, `?profile=ben`.

Only one server may use a data folder at a time. A second one refuses to start, in one line and with exit code 1 (it would otherwise treat the first one's held table fees as abandoned and refund them). The claim is the file `data/big2.db.lock`, which holds the server's process id and when that process started; a lock left by a crashed server is taken over automatically, and if the server still refuses, its message names the file to delete. This works on one computer: it cannot keep two containers apart that share one volume. Another program that writes to the databases (`scripts/orders.ts`, a backup) is waited for up to 2 seconds.

## From a phone, over the internet

Browsing the hand by tilting needs an HTTPS page, and a plain `http://192.168…` address is not one. For a temporary public HTTPS address, start the server, then run this in a second terminal:

```bash
cloudflared tunnel --url http://localhost:8722
```

It prints an `https://….trycloudflare.com` address. An iPhone or iPad asks about motion access once, at the table of Big 2, where leaning is used: when the player closes "How to play" there or first taps the table.

- The address is new every time the tunnel starts, and works only while the server and the tunnel are both running on this computer.
- Anyone who has the address can join. One connection is limited to 20 requests at once and 2 a second after that; moves at a table to 12 at once and 4 a second; what a finger shows the others (the sling, a hand over a neighbour's cards) to 40 a second. Whatever comes on top of that gets no answer, a connection that keeps at it or does not read what it is sent is closed, and nothing sent in can make the server wait or grow. Nothing limits how many connections someone opens, though, so do not post the address publicly.
- This is for testing on real devices, not for hosting the game.

Added to the home screen, the game opens without the browser's bars, which leaves the most room for the cards. An iPhone or iPad gives every icon an empty store of its own, so the page there does not know the player yet. A transfer code takes them along: "Move to another phone" at the foot of the lobby shows one, and "I have a transfer code" on the first screen takes it. It works once and for 15 minutes, a new one makes the last worthless, and the server keeps only its hash. Both devices stay signed in, one of them at a time.

## How it is put together

| Folder | Role |
| --- | --- |
| `src/engine` | The rules of Big 2 as pure functions: cards, combinations, the game state machine, legal moves, the bot. Shared by server and client. |
| `src/games` | The rules of the other eleven games and their bots, behind one interface (`game.ts`). |
| `src/server` | HTTP and WebSocket server, rooms, turn timers, bots, the chip ledger (SQLite). It knows no game by name except Big 2, whose messages are older than the others. |
| `src/shared` | The messages the server and client exchange, and what there is in the shop. |
| `src/web` | React client: lobby, the held-fan hand of Big 2, synthesised sound, three languages. |
| `src/web/stage` | The 3D table (three.js, loaded when a table opens): light, camera, cards, tiles, seeds, and all looks. |
| `src/web/tables` | One screen for each of the other games. |
| `public/art`, `tools/art` | Pictures, and the scripts that draw them. |

The client never receives another player's cards before a game ends and never writes a balance. The server packs code with gzip, keeps the files of the page in memory, and answers 304 for pictures a phone already has. Every chip movement is a double-entry ledger posting with an idempotency key; balances are sums of postings.

## The other games

| Folder in `src/games` | Game | People | At the table |
| --- | --- | --- | --- |
| `gate` | In-Between, 射龙门 | 3–8 | Two cards stand as gate posts; the third is shot between them with a slingshot. How far it is pulled is how much is at stake: every ten while there is little in the tin, round figures when there is a lot (`stakesFor` in `src/web/tables/gate-scene.ts`), and pulled all the way is the whole tin. |
| `mahjong` (`my3`) | Mahjong for three, with fei | 3 | A rack of two rows. A drawn tile lies face down: a thumb feels its carving before it is turned over. |
| `mahjong` (`sg4`) | Singapore mahjong, with animals | 4 | The same rack, three other walls. |
| `banluck` | 21点, Ban Luck | 3–8 | The last card is peeled up slowly from its edge. The banker opens the others one at a time or all at once. |
| `niuniu` | 牛牛 | 2–8 | Everybody looks for three cards that make ten at the same time. |
| `sangong` | 三公 | 2–8 | Two cards open, one hidden: once or twice the points? |
| `thirteen` | 十三张 | 2–4 | Three rows; two taps change two cards. |
| `turtle` | 抽乌龟, Old Maid | 3–8 | A finger wanders over a neighbour's cards, and they can see where it is. |
| `fishprawn` | 鱼虾蟹 | 2–8 | Three markers each, and everybody takes a turn at lifting the bowl. |
| `pokdeng` | 89点, Pok Deng | 3–8 | As for 21点. |
| `poker` | Texas hold'em | 2–8 | Two cards to peel; seeds go into the middle. |

A session has a fixed number of rounds, and points count at that table only. Whoever has most in the end gets the pool of table fees; if that is a bot, the best-placed person does. Where the rules come from is in `docs/research_notes/`, and what was decided where the sources differ, in `docs/superpowers/specs/2026-12-23-cny-games-design.md`.

- The server puts a numbered question to every seat that has to answer, each with a clock of its own, and an answer to an old question changes nothing. Nobody is told who else is being asked when that would give a hand away.
- Clocks start once the tables have shown what has just happened (`shows` in each game), and bots wait for that too.
- A page shows one update after the other (`src/web/tables/playback.ts`). If it falls behind, was asleep or has missed something, the table is put as it is now, without animation.
- What draws a table is built anew for every game (`tableKey` in `src/web/state.ts`): between two games people may leave or join, so seats and their number change. A page that slept through the end is told the result alone, and then shows the table as it ended.
- Every gesture has a plain button beside it, and every button works with keys and screen readers. Cards are named in words, what is called out is said aloud for those who listen, and every sheet behaves the same way (`src/web/dialog.ts`): the focus goes into it, Tab stays in it, Escape closes it, and the focus is back where it was afterwards.
- With "reduce motion" on, nothing swings, jumps or flies, but what tells the player something still shows for its usual time, and the clock still runs (`src/web/calm.ts`). At the 3D tables that means calmer, not faster: a thing is where it goes within a fifth of a second, the camera stays where it is and time never slows down, but every pause and every movement keeps its length, so nobody at the table is ahead of the others (`moved` in `src/web/stage/stage.ts`).
- A finger is followed all over the page, not only on the table (`src/web/tables/finger.ts`): a busy iPhone hands the end of a touch to whatever lies under it by then, and a table that listened only to itself would wait for that finger for ever.
- Phones that cannot keep up get a less sharp picture, never a jerky one (`src/web/stage/ladder.ts`). Late is late against the screen's own rhythm, learnt while nothing is drawn, so a phone that shows thirty pictures a second to save its battery is not taken for a slow one; and what one table has learnt, the next begins with.
- A table is drawn at three rates: every frame while something moves, some twenty times a second where something sways by itself (the lanterns over the gate), and twice a second, with its shadows left as they are, when nothing does. So whatever moves has to say so: `stage.wake()`, or `stage.sway()`.
- What is made once and used at every table (printed cards, painted cloths, shapes) is handed to `src/web/stage/shared.ts`. three.js writes on everything it draws which renderer drew it, so without that the first card would hold on to a closed table, and all the memory of its graphics, for good. A test opens and closes four tables and sees all four collected.
- What takes a moment the first time it is drawn (a slam, a celebration, the card that is peeled) is got ready ahead with `Stage.prepare`, one lot along with each of the next pictures, and a large picture is handed to the graphics card in a frame of its own (`Stage.hand`). The first picture of a table comes without its shadows and the second brings them: that halves the longest moment of opening one.
- A phone that is short of memory takes the picture of a table away. Mostly it gives it back at once, and the table is drawn again. If it has not after four seconds in sight, the table is built anew, which gets it another (`Stage.onGone`, `tablePictureLost` in `src/web/state.ts`); should that one go too within a minute, the player is told and can load the page again (`src/web/stage/afresh.ts`).
- The stage and the scenes are tested in node, against a pretend browser and graphics card (`src/web/stage/pretend.ts`) with a clock of its own: how long a shot takes, how often an idle table is drawn, what is left on the graphics card after ten gates.
- Safari has no filters on a canvas, so blurs are drawn small and enlarged (`soften` in `src/web/stage/draw.ts`).

The lobby puts the game a player sat down to last in front (kept on the phone, `src/web/last-game.ts`).

To add a game: its folder with a `Game` object and tests (`check.ts` plays it out with bots and checks what holds for all of them), a line in `src/games/index.ts`, its people and choices in `src/web/game-options.ts`, its words in `src/web/i18n-games.ts`, its screen in `src/web/tables/`, its picture in `tools/art/poster-scenes.js`, and in `tools/phone/check/hands.mjs` what a player's fingers do there. Everything else, the server and the checks included, goes by the list.

`tools/art/draw.mjs` draws the mahjong tiles, the dice and the lettering, and `tools/art/posters.mjs` the pictures in the lobby from the same 3D things as at the tables. Two of its pictures are not for the lobby: `home`, the laid table on the first page, and `icon`, which becomes the icons for a phone's home screen in `public/` (one of them with more room around it, for phones that cut their icons into circles):

```bash
node tools/art/draw.mjs
```

```bash
node tools/art/posters.mjs
```

```bash
node tools/art/posters.mjs public/art home icon
```

The name stands in three places: `brand.name` in `src/web/i18n.ts` (the first page and the browser tab), `index.html` and `public/manifest.webmanifest` (the home screen).

### Trying it out in one page

```bash
npx vite build --config tools/trial/vite.config.ts
```

puts the whole game into `dist-trial/`, the server's own code included: rooms, deals, rules and bots run inside the page (`tools/trial/server.ts` stands in for the network and the database). It works from any place that shows a page, for one person against bots. Every look can be used there, and chips that run low are filled up again.

## Looks

Everybody can dress their cards and tiles, their table, how they slam it and how they celebrate. It changes nothing about a deal, a clock or what anybody may know, and nothing in it is ever needed to play. What there is stands in one list, `src/shared/shop.ts`: some is free, some comes with a number of sessions played or won, and the rest has a price in ringgit and in Singapore dollars. No tokens, no random goods, nothing that runs out of time.

- Cards and tiles have the back of whoever holds them, and one that changes hands takes the back of its new owner, or it could be followed. The cloth on a phone is its owner's; somebody who has laid none sees the host's.
- `src/games/slams.ts` decides who slams the table over what: the best hand of what has just happened by the game's own ranking, if it has won and paid nobody, at most one at a time; of two equal hands now one seat and now the other. It is for now and then: the bars are set so that somebody slams in about a quarter of the rounds at a table of four and in fewer than half at a full one (a test holds them there). At the gate a goal is worth one when fifty or more was risked for it; at mahjong the winning tile always comes down hard, and a slam that somebody owns follows it. The server waits 0.8 seconds longer for it, whatever it looks like. The whole effect is shown once for each person and session, then a short one. Everybody can have other people's shortened or turned off ("Sound and controls").
- Effects live in a group of their own that is emptied whenever a table is put as it is, so nothing is left lying about (`check:phone -- breaks` asks). Whatever is drawn for the first time holds up the picture for a moment, so effects are gone through unseen while the table is being laid (`rehearse` in `src/web/stage/effects.ts`).
- Big 2 has a flat table. Its backs and cloth come from the same painters, and slams and celebrations fall on a table that cannot be seen, over the page (`src/web/stage/overlay.ts`).
- The shop is the player's own table: whatever is touched on the shelf is on it at once, sound included, and all of it can be tried without having it.

To add something: a line in `src/shared/shop.ts`, its name in `src/web/i18n-shop.ts`, how it looks in `backs.ts`, `cloths.ts`, `slams.ts` or `parties.ts` under `src/web/stage/`, and its small picture:

```bash
node tools/art/looks.mjs public/art durian
```

To look at things while drawing them, run `npx vite` and open `/tools/look/backs.html`, `/tools/look/cloths.html`, `/tools/look/skins.html` (every back on every cloth), `/tools/look/effects.html?slam=durian` or `?party=lion` (a strip of pictures), or `/tools/look/lion.html`.

### Selling looks

Nothing is for sale until all of these are set, because the law in Malaysia wants a seller on the internet to show who they are. Until then the shop is open for trying, and says so.

| Variable | What it is |
| --- | --- |
| `SELLER_NAME`, `SELLER_EMAIL`, `SELLER_PHONE`, `SELLER_ADDRESS` | Shown before every purchase |
| `PUBLIC_URL` | The address of the game, for coming back from paying |
| `HITPAY_KEY` | The API key of the HitPay account |
| `HITPAY_SALT` | The salt of the webhook, which goes to `<PUBLIC_URL>/pay/hitpay` for the event `payment_request.completed` |
| `HITPAY_API` | `https://api.sandbox.hit-pay.com` for trying it without real money. Leave it out for the real thing |

Keep the last three out of files that are shared. The payment page is HitPay's own: the game never sees a card or an account, and HitPay is told the item ("Table look: …", by the English name the shop shows), the price and an order number, and nothing about the player. An item is given for a signed notice with the right order, amount and currency, once; somebody who is back before the notice does not have to wait for it, because the server asks, and a notice that was lost altogether is made up for when the buyer next opens the game (open orders of the last 24 hours are asked about, at most once a minute each).

Something unused can be given back for 24 hours, each thing once: a thing that was given back and bought again stays. "Used" means worn at a table while a game was on, whether it was put on before the start or in the middle. HitPay cannot refund DuitNow, so that money has to be sent by hand:

```bash
node scripts/orders.ts
```

lists what has been sold and what is owed, and `node scripts/orders.ts refunded <order>` marks one as sent.

Two things the server cannot see, and the seller has to look for in HitPay's dashboard: a refund that timed out is listed as owed by hand although HitPay may have carried it out (look before paying it again), and a chargeback or a refund made in the dashboard takes nothing away from the player.

It has been tested against stand-ins that answer as HitPay's documentation says (read on 23 December 2026), and not against HitPay itself. Before selling: try it in their sandbox, and have their written consent to a game with these names in it.

## The rules of Big 2

- 4 seats, 13 cards each; bots fill empty seats.
- 3 is lowest, then up to K, A, 2. Suits rank ♦ < ♣ < ♥ < ♠.
- The holder of 3♦ leads and must include it.
- Singles, pairs, triples and five-card hands. Straight < flush < full house < four of a kind + 1 < straight flush.
- Straights run from A-2-3-4-5 (lowest) to 10-J-Q-K-A (highest) and never wrap through the 2. Equal straights are split by the suit of the last card in the sequence (the 5 of A-2-3-4-5).
- House-rule switches: flushes compared suit first (default) or highest card first; a pass that lets you play again in the same trick (default) or locks you out until it ends.
- Turn timer of 20, 30 or 45 seconds. When it runs out the server passes for you, or leads your lowest single.
- Connections are pinged every 5 seconds; one that stops answering counts as disconnected. The table waits no more than 5 seconds for a disconnected player's move, but one who is back before that has the rest of the full turn.
- A seat in a waiting room is kept for 5 minutes. While the host is away, anyone else at the table can start the game.
- The server keeps a player's last result until their page says it has been on the screen, or until their next game begins, so a phone that was asleep or without a signal still shows how the game ended.
- An invite link (`?room=ABC234`) seats the player as soon as they have a name, even if the connection drops on the way. If the table is gone or full they land in the lobby, with the reason.
- The first player out wins the whole pool: 100 chips from each human at the table. If a bot goes out first, the pool goes to the human with the fewest cards left.

## Chips

Chips are free play tokens: 1,000 on sign-up, 100 a day, 100 held per seat and refunded if the game never starts. They cannot be bought, sold, transferred or exchanged for anything, looks included, and nothing in this codebase should ever change that.

Nobody is ever short of chips for a seat. Whoever has fewer than 100, and none held at a table, is filled up to 1,000 again: when they come to the lobby, open or join a table, before the next game at a table, and after leaving one (`refill` in `src/server/rooms.ts`; the page says so once). So chips are a score and nothing else: they can pile up without limit, which is harmless only as long as they buy nothing.

## Checking a deal

Before play the server publishes `deckCommit`, the SHA-256 of a 32-byte seed. After the game it reveals the seed. To reproduce the deal:

(This is for Big 2. The other games deal several times in a session from one keystream; the result sheet checks the seed against the commitment.)

1. Keystream: block `c` (0, 1, 2 …) is SHA-256(seed ‖ `c` as 4 bytes big-endian); use the bytes in order.
2. Start with cards 0–51 in order. For `i` from 51 down to 1: let `n = i + 1` and `limit = 256 − (256 mod n)`; read bytes until one is below `limit`; swap card `i` with card `byte mod n`.
3. Deal card `k` to seat `k mod 4`.

A card number is `rank × 4 + suit`, with rank 0 = 3 … 12 = 2 and suit 0 = ♦, 1 = ♣, 2 = ♥, 3 = ♠. The result screen runs this check for your own hand.

## The hand, sound and tilt

- The hand is held as a fan with a moving focus. Slide a finger across it, or lean the device left and right, and the cards under the focus open up while the rest squeeze aside. Tap an open card to pick it; push the device forward, swipe up, or press Play, to play.
- The table is drawn as seen from the player's own seat: the top lies away from them, the other three players' hands stand around it (one card back per card they still hold), and played cards are thrown onto it from where their player sits.
- On a phone the hand is wider than the screen. Five cards around the focus are open enough to read; the end away from the focus hangs off the side, and whichever card is focused is always fully on the screen. A hand small enough to be read whole (six cards or so) stays on the screen, in the middle.
- Sounds are synthesised with Web Audio (`src/web/sound.ts` for Big 2, `src/web/stage/sfx.ts` for the 3D tables); there are no audio files. The two with the most in them, washing the tiles and a thump on the table, play pieces of one stretch of knocking that is worked out once (`src/web/stage/bed.ts`): a few sound nodes each instead of several hundred. Hand names are spoken with the device's own speech voices in English, Mandarin or Cantonese. To move to recorded samples, replace a recipe in `sound.ts`: callers only name a cue.
- A phone's loudspeaker gives back next to nothing below about 350 Hz, so a thump that is all bass is silent there. Every sound is therefore measured as a phone would play it: run `npx vite` and open `/tools/look/sounds.html` for the table (how loud each is with and without its bass, how loud it should be for what it is: a touch, a move, an event, a big moment), and `npm run check:phone -- sound` fails for any that is outside. The last stage of the output rounds off what would otherwise clip (`src/web/rounding.ts`). Nobody has listened to them on a phone yet: the numbers say they can be heard, not that they sound right.
- Motion uses the device's sensors, which browsers expose only on HTTPS pages (and on iOS only after the player allows it). iOS shows its question only from inside a real tap, not at the end of a slide, so it is asked when "How to play" is closed, or at the next tap on the table. An iPhone keeps a no until the whole browser app is closed; closing the tab does not bring the question back, and the game says so. Over plain `http://` on a local network, sliding still works and motion stays off. "Sound and controls" says whether readings are arriving.
- A lean is measured from the way the phone was held a moment ago, not from level, so it works sitting, standing or lying down (`src/web/motion.ts`). A throw goes by how fast the phone moves away from the player, not by one hard jolt.
- A play shows on the table at once and is confirmed by the server afterwards (`src/web/state.ts`). If the server says no, or the play never got there and the game has gone on, the cards go back into the hand with the reason.
- Anything else the player asks for (a seat, the start, the daily chips) is kept until its own answer has come: something else that is heard meanwhile may have been on its way before the line went. If the answer does not come, the server is asked who the player is, which it always answers; if the connection turns out to be dead, the request is made again on the next one, as long as the tap is less than 20 seconds old and what it asks for has not happened yet (`src/web/requests.ts`). A second tap in the meantime counts for nothing. Buying and giving back wait for the payment company and are given more time.
- A page that cannot be seen does not reconnect until it can, or an old tab would take the player away from the one in front.
- A tap within 0.4 seconds of a change of screen is ignored: it was meant for the screen before.
- Heights go by `--screen` in `styles.css`, not by `dvh` directly: opened from the home screen, an iPhone reports a `dvh` that is short by the height of its clock.
- A browser with its own bars shows far less than the phone is tall: some 660 pixels of an iPhone's 844, 550 on a small one. The button to go in has to be on that first screen, so the picture on the first page gives way on low screens (`src/web/screens/welcome.css`). When judging a page, look at it at 390×664 and 375×548 too, not only at the whole screen.
- A phone keeps a page asleep for days, and what wakes up is the game as it was then. So a page that is looked at again asks whether there is a newer one, and starts over if there is (`src/web/fresh.ts`). The server has the table, so nothing is lost.
- Suits are drawn (`src/web/components/CardView.tsx`), not written: Safari searches every font on the phone for the text form of ♠, and the first deal stood still for it.
- A table code of six W's is as wide as a phone, and a name can be 16 letters without a space. No page may take its width from either.
- During a game the screen stays lit, and on Android a slide in from the edge does not leave the table but asks first.
- Safari cuts cards that pass through one another in a shared 3D space, so the table is flat and every card in play has a perspective of its own. Judge changes to the throw in Safari, not only in Chrome.

## Not in this stage

Identity checks (eKYC, Singpass), ranks and leaderboards, avatars, voice chat, and deployment to Google Cloud (Postgres, Valkey, Cloud Run). Table state lives in memory: restarting the server ends running games and refunds their table fees on the next start.

## Checking the phone experience

```bash
npm run check:phone
```

takes about nine minutes and needs no server running: it brings its own, and touches no player data. It checks the client in `dist/`, so build first. `npm run check:phone -- fingers` runs one part.

| Part | What it asks |
| --- | --- |
| `table` | Does anything on the table cover anything else, get cut short or run off the screen? 21 sizes, five positions each, with the widest table code, what the others call out and the notice about motion. |
| `screens` | Can every button and field on the other screens be reached and pressed, down to a 320-pixel phone, with the widest table code and the longest names? Is "How to play" seen whole? |
| `fingers` | Taps, flicks, slides, two thumbs at once, a lost connection, a refused play. |
| `motion` | Leaning looks through the hand; a push forward throws; trembling, handling and a sideways shake do not. Is the player told, once, when it does not work? |
| `signal` | No signal, a dead connection, two quick taps, two tabs, a host who is gone, a page from before an update: is every tap carried out once, and every result seen? |
| `friends` | Two phones and the real server code: an invite, a game, a phone that falls asleep, another round. |
| `tables` | All the 3D tables on eight screens, with as many people as can sit there, the longest names, another back for everybody and another cloth on every screen: is everything on the screen, large enough, and free of anything on top of it? The positions are real ones, played out by the bots. |
| `breaks` | Every movement at the 3D tables, with every slam and celebration, is broken off at some moment, as when somebody answers a message. Is the table then exactly as for somebody who has just opened the page, with nothing left lying about? |
| `evenings` | Two people dress in the shop and play every game to its end by touch, with the real server code. One of them loads the page again in the middle of it, and later loses the signal. Do both see the same result, and what the other wears? |
| `shop` | Everything on the shelves tried by touch; using, paying on the page of a payment company that is made up here, coming back before the notice, giving back, a present for playing, and moving to another phone. |
| `sound` | Every sound, played as a phone's loudspeaker would: is each as loud as what it stands for, and none so loud that it is bent? (It reads the source through Vite, not `dist/`.) |

All but `friends`, `evenings` and `shop` use a stand-in for the server (`tools/phone/check/stand-in.mjs`), which puts the table into any position at once. `signal` also puts the real server code behind a line that can be slow, cut or silent (`tools/phone/check/line.mjs`).

`table` and `screens` use Safari's engine if Playwright has it (`npx playwright install webkit`), else the installed Google Chrome.

The checks press buttons by what is written on them in Chinese, so a change of wording has to be made in `tools/phone/check/` as well.

Three scripts play in Chrome against a running server and leave pictures in `tools/phone/shots/`: `play.mjs` (a whole game by touch; `SIZE=375x667`, `TURNS=3`), `look.mjs` (sliding through the hand) and `motion.mjs` (leaning and throwing). They sign up test players, so give them a server with its own data:

```bash
PORT=8750 DATA_DIR=/tmp/big2-test npm start
```

```bash
BASE=http://localhost:8750 node tools/phone/play.mjs
```

None of this is a phone in a hand: it cannot tell how the lean and the throw feel. For that there is a recorder. With the game server running, start the recorder and point the tunnel at it instead of at the game:

```bash
node tools/phone/lab.mjs
```

```bash
cloudflared tunnel --url http://localhost:8723
```

Every phone that opens the address then sends back what it did (touches, sensor readings, slow frames, sound, permissions, errors), one file per visit in `tools/phone/logs/`. `curl 127.0.0.1:8724/devices` lists the phones that are connected. Tell the people who play that they are being recorded, and keep the logs out of anything you share.
