// BotArena duel-log transfer — export a full duel log as JSON and
// import one back for replay. Import validates the structure and the
// log hash, so a tampered or truncated log is rejected with a reason
// instead of replaying nonsense.

import { duelLogHash, ORDERS_PER_DUEL } from './duel-engine.js';

/** Serialise a duel log to pretty JSON text for download or copy. */
export function exportDuelLog(log) {
  return JSON.stringify(log, null, 2);
}

function fail(message) {
  throw new Error('Invalid duel log: ' + message);
}

/**
 * Parse and validate duel-log JSON text. Returns the log object, ready
 * to replay, or throws an Error naming the first problem found.
 */
export function importDuelLog(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    fail('not valid JSON.');
  }
  if (!log || typeof log !== 'object') fail('top level must be an object.');
  if (log.app !== 'BotArena') fail('app must be "BotArena".');
  if (typeof log.seed !== 'string' || log.seed.length === 0) fail('seed must be a non-empty string.');
  for (const key of ['botA', 'botB']) {
    if (!log[key] || typeof log[key].id !== 'string' || typeof log[key].name !== 'string') {
      fail(key + ' must have string id and name.');
    }
  }
  if (!Array.isArray(log.orders) || log.orders.length !== ORDERS_PER_DUEL) {
    fail('orders must list exactly ' + ORDERS_PER_DUEL + ' orders.');
  }
  for (const order of log.orders) {
    if (!Number.isInteger(order.size) || order.size < 1 || order.size > 5) fail('every order size must be 1-5.');
    if (!Number.isInteger(order.ceiling) || order.ceiling < 8 || order.ceiling > 28) fail('every ceiling must be 8-28.');
  }
  if (!Array.isArray(log.playings) || log.playings.length !== 2) fail('playings must hold the two seat-swapped playings.');
  for (const playing of log.playings) {
    if (!Array.isArray(playing.entries) || playing.entries.length !== ORDERS_PER_DUEL) {
      fail('each playing must hold ' + ORDERS_PER_DUEL + ' entries.');
    }
    for (const entry of playing.entries) {
      for (const bidKey of ['bidA', 'bidB']) {
        if (entry[bidKey] !== null && !Number.isInteger(entry[bidKey])) fail(bidKey + ' must be an integer or null.');
      }
      if (![null, 'A', 'B'].includes(entry.winnerSeat)) fail('winnerSeat must be "A", "B" or null.');
    }
  }
  if (!log.totals || !Number.isInteger(log.totals.A) || !Number.isInteger(log.totals.B)) {
    fail('totals must hold integer scores for A and B.');
  }
  if (!['A', 'B', 'draw'].includes(log.winner)) fail('winner must be "A", "B" or "draw".');
  if (typeof log.hash !== 'string' || duelLogHash(log) !== log.hash) {
    fail('hash does not match the log contents (edited or corrupted log).');
  }
  return log;
}
