// BotArena reference bots — six deterministic strategies shipped with
// the app. Every bot is { id, name, tagline, bid(state) } where bid
// returns an integer bid or null to pass (see botInterface() in
// duel-engine.js). No bot reads the clock or Math.random: the same
// state always gets the same bid, so every duel replays exactly.

import { fnv1a, mulberry32 } from './duel-engine.js';

function clampBid(state, bid) {
  if (state.ownCapacity < state.size) return null;
  if (bid <= state.cost || bid > state.ceiling) return null;
  return bid;
}

/** Sprint — bids one point above cost to win volume. */
export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  tagline: 'Bids cost + 1 on everything it can carry. Volume over margin.',
  bid(state) {
    return clampBid(state, state.cost + 1);
  },
};

/** Marge — bids for a healthy share of the room, skips thin orders. */
export const margeBot = {
  id: 'marge',
  name: 'Marge',
  tagline: 'Bids cost plus ~45% of the room to the ceiling; passes thin orders.',
  bid(state) {
    const room = state.ceiling - state.cost;
    if (room < 4) return null;
    const margin = Math.max(3, Math.round(room * 0.45));
    return clampBid(state, Math.min(state.ceiling, state.cost + margin));
  },
};

/**
 * Taktik — adapts to remaining capacity and orders left. Two versions
 * ship so the comparison screen can diff them on identical tasks:
 * v1 guards capacity early, v2 spends earlier and hunts late orders.
 */
export function createTaktikBot(version) {
  // v2 learned the arena's lesson: a won order pays bid - cost, so
  // bidding near the ceiling on rich orders beats winning thin ones,
  // as long as capacity lasts until the rich orders arrive.
  const params = version === 2
    ? { roomShare: 0.62, lateRoomShare: 0.38, minRoom: 3, skipBigCeiling: 15 }
    : { roomShare: 0.35, lateRoomShare: 0.2, minRoom: 2, skipBigCeiling: 14 };
  return {
    id: 'taktik-v' + version,
    name: 'Taktik v' + version,
    tagline: version === 2
      ? 'Bids ~62% of the room on rich orders, adapts as capacity runs down.'
      : 'Bids ~35% of the room; guards capacity while orders are plentiful.',
    bid(state) {
      if (state.ownCapacity < state.size) return null;
      const room = state.ceiling - state.cost;
      if (room < params.minRoom) return null;
      // Big orders with a low ceiling rarely pay for their capacity.
      if (state.size >= 4 && state.ceiling < params.skipBigCeiling) return null;
      const capacityPerOrder = state.ownCapacity / Math.max(1, state.ordersLeft);
      const late = state.ordersLeft <= 8;
      let share = late ? params.lateRoomShare : params.roomShare;
      if (capacityPerOrder > 1.8) share *= 0.5; // capacity to burn: bid lower, win more
      if (capacityPerOrder < 0.5 && !late) share = Math.min(1, share * 1.4); // scarce: charge more
      const margin = Math.max(1, Math.round(room * share));
      return clampBid(state, Math.min(state.ceiling, state.cost + margin));
    },
  };
}

/** Zufall-fix — seeded pseudo-random: wild, but perfectly replayable. */
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'Seeded pseudo-random bids from seed + order index. Replays exactly.',
  bid(state) {
    if (state.ownCapacity < state.size) return null;
    const rand = mulberry32(fnv1a(
      'zufall:' + state.seed + ':' + state.playing + ':' + state.orderIndex + ':' + state.seat,
    ));
    const roll = rand();
    if (roll < 0.15) return null; // passes about one order in seven
    const room = state.ceiling - state.cost;
    if (room < 1) return null;
    return clampBid(state, state.cost + 1 + Math.floor(rand() * room));
  },
};

/** Sniper — only fires on small, rich orders; dumps capacity late. */
export const sniperBot = {
  id: 'sniper',
  name: 'Sniper',
  tagline: 'Waits for small orders with a fat ceiling, then bids into the room.',
  bid(state) {
    if (state.ownCapacity < state.size) return null;
    const room = state.ceiling - state.cost;
    if (state.size <= 3 && room >= 6) {
      return clampBid(state, state.cost + Math.max(2, Math.round(room * 0.35)));
    }
    if (state.ordersLeft <= 5 && state.ownCapacity >= state.ordersLeft) {
      return clampBid(state, state.cost + 1);
    }
    return null;
  },
};

/** Wall — bids the ceiling or nothing: maximum margin or pass. */
export const wallBot = {
  id: 'wall',
  name: 'Wall',
  tagline: 'Bids the full ceiling on rich orders. Rarely wins, earns big.',
  bid(state) {
    if (state.ceiling - state.cost < 8) return null;
    return clampBid(state, state.ceiling);
  },
};

/** The six bots in the arena and the round-robin leaderboard. */
export const referenceBots = [
  sprintBot,
  margeBot,
  createTaktikBot(1),
  zufallFixBot,
  sniperBot,
  wallBot,
];

export function getBot(id) {
  return referenceBots.find((bot) => bot.id === id) || referenceBots[0];
}
