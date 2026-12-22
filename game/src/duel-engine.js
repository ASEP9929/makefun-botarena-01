// BotArena duel engine — the sealed-bid delivery-order discipline.
// Pure, deterministic, no network, no randomness outside the seeded PRNG.
//
// Rules (exactly as briefed):
//   * A duel is 30 delivery orders; each needs 1-5 capacity units and
//     pays at most 8-28 points (its price ceiling).
//   * Each bot starts each playing with 24 capacity units.
//   * On every order both bots submit one hidden integer bid, or pass.
//   * A bid is valid only if it is above cost (3 points per capacity
//     unit), not above the ceiling, and the bot has enough capacity.
//   * The lowest valid bid wins; equal bids go to the fixed seat
//     priority: Seat A. The winner spends the capacity and earns
//     bid minus cost. No valid bid: the order goes to nobody.
//   * The same order sequence is played twice with seats swapped.
//     Higher total score wins the duel; equal totals are a draw.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'A'; // fixed: Seat A wins equal bids

/** The bot interface every strategy implements. */
export function botInterface() {
  return {
    signature: 'bid(state) -> integer bid | null (pass)',
    state: {
      orderIndex: '0..29, position of this order in the sequence',
      ordersLeft: 'orders remaining in this playing, including this one',
      size: 'capacity units this order needs (1-5)',
      ceiling: 'price ceiling in points (8-28); never bid above it',
      cost: 'your cost for this order: 3 points per capacity unit',
      ownCapacity: 'your remaining capacity in this playing',
      opponentCapacity: "the other bot's remaining capacity",
      ownScore: 'your score so far in this playing',
      opponentScore: "the other bot's score so far in this playing",
      seed: 'the duel seed string (for seeded pseudo-random bots)',
      seat: "'A' or 'B' — Seat A wins equal bids",
      playing: '1 or 2 — the sequence is played twice, seats swapped',
    },
    returns:
      'An integer bid above cost and at or below the ceiling, or null to pass. ' +
      'Anything else is an invalid bid and cannot win the order.',
  };
}

/** FNV-1a 32-bit hash of a string, as an unsigned integer. */
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** mulberry32: small deterministic PRNG from a 32-bit seed. */
export function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The 30 orders of a duel, derived deterministically from the seed
 * string alone: same seed, same sequence, on every machine.
 */
export function createOrderSequence(seed) {
  const rand = mulberry32(fnv1a('botarena-orders:' + String(seed)));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rand() * 5), // 1..5 capacity units
      ceiling: 8 + Math.floor(rand() * 21), // 8..28 points
    });
  }
  return orders;
}

/** Why a bid cannot win, or null when the bid is valid. */
export function bidProblem(bid, order, capacity) {
  if (capacity < order.size) return 'not-enough-capacity';
  if (bid === null || bid === undefined) return 'pass';
  if (!Number.isInteger(bid)) return 'not-an-integer';
  if (bid <= COST_PER_UNIT * order.size) return 'at-or-below-cost';
  if (bid > order.ceiling) return 'above-ceiling';
  return null;
}

function botState(order, ordersLeft, own, other, seed, seat, playing) {
  return {
    orderIndex: order.index,
    ordersLeft,
    size: order.size,
    ceiling: order.ceiling,
    cost: COST_PER_UNIT * order.size,
    ownCapacity: own.capacity,
    opponentCapacity: other.capacity,
    ownScore: own.score,
    opponentScore: other.score,
    seed,
    seat,
    playing,
  };
}

/** Play the order sequence once: botSeatA in Seat A, botSeatB in Seat B. */
export function runPlaying(orders, botSeatA, botSeatB, seed, playing) {
  const side = {
    A: { bot: botSeatA, capacity: START_CAPACITY, score: 0, ordersWon: 0 },
    B: { bot: botSeatB, capacity: START_CAPACITY, score: 0, ordersWon: 0 },
  };
  const entries = [];
  for (const order of orders) {
    const ordersLeft = ORDERS_PER_DUEL - order.index;
    // Both bids are collected before either is revealed: sealed bids.
    const bidA = side.A.bot.bid(botState(order, ordersLeft, side.A, side.B, seed, 'A', playing));
    const bidB = side.B.bot.bid(botState(order, ordersLeft, side.B, side.A, seed, 'B', playing));
    const problemA = bidProblem(bidA, order, side.A.capacity);
    const problemB = bidProblem(bidB, order, side.B.capacity);
    const validA = problemA === null;
    const validB = problemB === null;

    let winnerSeat = null;
    let reason = 'no-valid-bid';
    if (validA && validB) {
      if (bidA < bidB) { winnerSeat = 'A'; reason = 'lower-bid'; }
      else if (bidB < bidA) { winnerSeat = 'B'; reason = 'lower-bid'; }
      else { winnerSeat = SEAT_PRIORITY; reason = 'seat-priority-tie'; }
    } else if (validA || validB) {
      winnerSeat = validA ? 'A' : 'B';
      const loserProblem = validA ? problemB : problemA;
      reason = loserProblem === 'pass' ? 'opponent-passed'
        : loserProblem === 'not-enough-capacity' ? 'opponent-no-capacity'
        : 'opponent-invalid';
    }

    let earn = 0;
    if (winnerSeat) {
      const winner = side[winnerSeat];
      const winningBid = winnerSeat === 'A' ? bidA : bidB;
      earn = winningBid - COST_PER_UNIT * order.size;
      winner.capacity -= order.size;
      winner.score += earn;
      winner.ordersWon += 1;
    }

    entries.push({
      playing,
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: COST_PER_UNIT * order.size,
      bidA: bidA === undefined ? null : bidA,
      bidB: bidB === undefined ? null : bidB,
      validA,
      validB,
      problemA,
      problemB,
      winnerSeat,
      winnerBotId: winnerSeat ? side[winnerSeat].bot.id : null,
      reason,
      earn,
      capacityAfter: { A: side.A.capacity, B: side.B.capacity },
      scoreAfter: { A: side.A.score, B: side.B.score },
    });
  }
  return {
    playing,
    seatA: botSeatA.id,
    seatB: botSeatB.id,
    entries,
    scores: { A: side.A.score, B: side.B.score },
    capacityLeft: { A: side.A.capacity, B: side.B.capacity },
    ordersWon: { A: side.A.ordersWon, B: side.B.ordersWon },
  };
}

/**
 * A full duel: the seeded sequence played twice, seats swapped.
 * Returns the complete, JSON-serialisable duel log. The same seed and
 * the same two bots always produce exactly the same log.
 */
export function runDuel(botA, botB, seed) {
  const seedText = String(seed);
  const orders = createOrderSequence(seedText);
  const first = runPlaying(orders, botA, botB, seedText, 1);
  const second = runPlaying(orders, botB, botA, seedText, 2);
  const totalA = first.scores.A + second.scores.B;
  const totalB = first.scores.B + second.scores.A;
  const log = {
    app: 'BotArena',
    version: 1,
    seed: seedText,
    seatPriority: SEAT_PRIORITY,
    botA: { id: botA.id, name: botA.name },
    botB: { id: botB.id, name: botB.name },
    orders,
    playings: [first, second],
    totals: { A: totalA, B: totalB },
    winner: totalA > totalB ? 'A' : totalB > totalA ? 'B' : 'draw',
  };
  log.hash = duelLogHash(log);
  return log;
}

/** Short hash (8 hex chars) of a duel log, ignoring its hash field. */
export function duelLogHash(log) {
  const copy = { ...log };
  delete copy.hash;
  return fnv1a(JSON.stringify(copy)).toString(16).padStart(8, '0');
}

/** All 60 entries of a duel log, playing 1 then playing 2. */
export function allEntries(log) {
  return [...log.playings[0].entries, ...log.playings[1].entries];
}

/** Human sentence for why an entry ended the way it did. */
export function explainEntry(entry, nameA, nameB) {
  const winnerName = entry.winnerSeat === 'A' ? nameA : nameB;
  const loserName = entry.winnerSeat === 'A' ? nameB : nameA;
  switch (entry.reason) {
    case 'lower-bid': {
      const winBid = entry.winnerSeat === 'A' ? entry.bidA : entry.bidB;
      const loseBid = entry.winnerSeat === 'A' ? entry.bidB : entry.bidA;
      return `${winnerName} wins with the lower bid (${winBid} vs ${loseBid}) and earns ${entry.earn}.`;
    }
    case 'seat-priority-tie':
      return `Equal bids at ${entry.bidA}: fixed seat priority gives the order to Seat A (${winnerName}), earning ${entry.earn}.`;
    case 'opponent-passed':
      return `${loserName} passed, so ${winnerName}'s bid is the only valid one and earns ${entry.earn}.`;
    case 'opponent-no-capacity':
      return `${loserName} has no capacity left for this order, so ${winnerName} takes it and earns ${entry.earn}.`;
    case 'opponent-invalid':
      return `${loserName}'s bid was invalid, so ${winnerName} takes the order and earns ${entry.earn}.`;
    default:
      return 'No valid bid from either bot: the order goes to nobody.';
  }
}

/**
 * Round-robin leaderboard: every pair meets in both seat orders on
 * each fixed seed. League points: 3 per duel win, 1 per draw.
 */
export function buildLeaderboard(bots, seeds) {
  const table = new Map(bots.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, scoreSum: 0, ordersWon: 0,
  }]));
  const record = (bot, ownScore, otherScore, wonOrders) => {
    const row = table.get(bot.id);
    row.played += 1;
    row.scoreSum += ownScore;
    row.ordersWon += wonOrders;
    if (ownScore > otherScore) { row.wins += 1; row.leaguePoints += 3; }
    else if (ownScore === otherScore) { row.draws += 1; row.leaguePoints += 1; }
    else row.losses += 1;
  };
  for (const seed of seeds) {
    for (let i = 0; i < bots.length; i++) {
      for (let j = 0; j < bots.length; j++) {
        if (i === j) continue; // both seat orders: (i,j) and (j,i)
        const log = runDuel(bots[i], bots[j], seed);
        const wonA = log.playings[0].ordersWon.A + log.playings[1].ordersWon.B;
        record(bots[i], log.totals.A, log.totals.B, wonA);
      }
    }
  }
  return [...table.values()]
    .map((row) => ({ ...row, avgScore: row.played ? row.scoreSum / row.played : 0 }))
    .sort((x, y) => y.leaguePoints - x.leaguePoints || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
}

/**
 * Version comparison: version X and version Y of one bot face the same
 * opponents on the same seeds. Reports the score difference and every
 * order whose outcome changed between the two versions.
 */
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const matches = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runDuel(versionX, opponent, seed);
      const logY = runDuel(versionY, opponent, seed);
      totalX += logX.totals.A;
      totalY += logY.totals.A;
      matches.push({
        opponent: opponent.name,
        seed,
        scoreX: logX.totals.A,
        scoreY: logY.totals.A,
        opponentScoreX: logX.totals.B,
        opponentScoreY: logY.totals.B,
        resultX: logX.winner === 'A' ? 'win' : logX.winner === 'draw' ? 'draw' : 'loss',
        resultY: logY.winner === 'A' ? 'win' : logY.winner === 'draw' ? 'draw' : 'loss',
      });
      const entriesX = allEntries(logX);
      const entriesY = allEntries(logY);
      for (let k = 0; k < entriesX.length; k++) {
        const outcome = (entry, versionId) =>
          entry.winnerBotId === null ? 'nobody' : entry.winnerBotId === versionId ? 'version' : 'opponent';
        const before = outcome(entriesX[k], versionX.id);
        const after = outcome(entriesY[k], versionY.id);
        if (before !== after) {
          changedOrders.push({
            opponent: opponent.name,
            seed,
            playing: entriesX[k].playing,
            orderIndex: entriesX[k].orderIndex,
            size: entriesX[k].size,
            ceiling: entriesX[k].ceiling,
            before,
            after,
            bidX: entriesX[k].playing === 1 ? entriesX[k].bidA : entriesX[k].bidB,
            bidY: entriesY[k].playing === 1 ? entriesY[k].bidA : entriesY[k].bidB,
          });
        }
      }
    }
  }
  return { versionX: versionX.name, versionY: versionY.name, matches, changedOrders, totalX, totalY, delta: totalY - totalX };
}
