# BotArena — a replayable duel arena for autonomous bots

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/ASEP9929/makefun-botarena-01/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/ASEP9929/makefun-botarena-01/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete browser app where two autonomous bot strategies bid on
delivery orders in sealed-bid duels. Watch a duel live, replay a loss order by
order, check the round-robin leaderboard, and compare two versions of your own
bot on identical tasks. Everything is deterministic: the same seed and the same
two bots always produce exactly the same duel log, identified by a short hash
shown big on the arena and replay screens.

## How to open

The app is plain static files under `game/` — no build step, no network
requests, no external fonts or scripts. Serve the folder with any static HTTP
server and open it in desktop Chrome:

```sh
python3 -m http.server --directory game 8080
# then open http://localhost:8080
```

(Chrome does not load ES modules from a `file://` double-click, hence the tiny
static server.) Deep links work too, e.g.
`?screen=replay&seed=arena-7&step=41&botA=marge&botB=taktik-v1`.

## The duel rules

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity units**
  and pays at most **8–28 points** (its price ceiling).
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the order size, the ceiling and their own
  remaining capacity, and submit one hidden **integer bid, or pass**.
- A bid is valid only if it is **above cost (3 points per capacity unit)**,
  **not above the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**; on equal bids the fixed seat priority decides:
  **Seat A**. The winner spends the capacity and earns **bid − cost**.
- An order with no valid bid goes to nobody.
- The same order sequence (derived deterministically from the seed) is played
  **twice with the seats swapped**. Higher total score wins; equal totals draw.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play / pause / step forward and
   back through the duel with both bids, the winner, capacity left and running
   score visible, plus the seed and log hash.
2. **Replay** — reopen any finished duel from its seed and step through every
   order, with the reason each order was won or lost (lower bid, seat-priority
   tie, pass, invalid bid, no capacity, no valid bid).
3. **Leaderboard** — round-robin of all six built-in bots: every pair in both
   seat orders on three fixed seeds, with W/D/L, league points (3 per win,
   1 per draw) and average score.
4. **Version compare** — Taktik v1 vs Taktik v2 against the same three
   opponents on the same seeds: score difference and every order whose winner
   changed between versions.
5. **Developer** — the bot interface, an example bot, and JSON export/import of
   a full duel log (download, paste or file; import validates structure and the
   log hash, then replays the imported duel).

## Bot interface

A bot is a plain JavaScript object with a `bid(state)` function that returns an
integer bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  tagline: 'What this strategy does.',
  bid(state) {
    if (state.ownCapacity < state.size) return null; // pass
    const margin = state.ordersLeft <= 6 ? 1 : 2;
    const bid = state.cost + margin;
    return bid <= state.ceiling ? bid : null;
  },
};
```

`state` contains: `orderIndex` (0–29), `ordersLeft`, `size`, `ceiling`,
`cost` (3 × size), `ownCapacity`, `opponentCapacity`, `ownScore`,
`opponentScore`, `seed`, `seat` (`'A'` wins ties) and `playing` (1 or 2).
Bots must be deterministic — derive any pseudo-randomness from
`state.seed` + `state.orderIndex` (see Zufall-fix), never from the clock.

## How to add a bot

1. Write your bot object in `game/src/reference-bots.js` (or import it there).
2. Add it to the `referenceBots` array.
3. Reload: it appears in the arena and replay pickers and joins the
   round-robin leaderboard automatically. To compare two versions of it, pass
   both to `compareBotVersions` in `game/src/duel-engine.js`.

## Built-in bots

- **Sprint** — bids cost + 1 on everything: volume over margin.
- **Marge** — bids cost plus ~45% of the room to the ceiling; passes thin orders.
- **Taktik v1 / v2** — adapts to remaining capacity and orders left; v2 bids a
  larger share of the room on rich orders (the version-compare pair).
- **Zufall-fix** — seeded pseudo-random bids from seed + order index.
- **Sniper** — waits for small, rich orders, then bids into the room.
- **Wall** — bids the full ceiling on rich orders: rarely wins, earns big.

## Repository layout

- `game/index.html` — the app shell (open this, via a static server).
- `game/src/duel-engine.js` — rules, seeded order sequence, `runDuel`,
  `duelLogHash`, `buildLeaderboard`, `compareBotVersions`, `botInterface`.
- `game/src/reference-bots.js` — the six deterministic reference bots.
- `game/src/log-transfer.js` — `exportDuelLog` / `importDuelLog` with validation.
- `game/src/app.js`, `game/src/style.css` — the five screens.
- `main.ts` — Node 22 program that copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
  (`MAKEFUN_OUTPUT_DIR=out node main.ts` to run it locally).
- `screenshots/` — real captures of the running app.

## License

MIT — see [LICENSE](LICENSE).
