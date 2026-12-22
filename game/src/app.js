// BotArena app — five screens over one real duel engine:
// Arena (live duel), Replay (step a finished duel), Leaderboard
// (round-robin), Version compare (Taktik v1 vs v2), Developer
// (bot interface + duel-log export/import). No network, no eval,
// no cookies; every number on screen comes from duel-engine.js.

import {
  allEntries, botInterface, buildLeaderboard, compareBotVersions,
  explainEntry, runDuel, SEAT_PRIORITY, START_CAPACITY,
} from './duel-engine.js';
import { createTaktikBot, getBot, referenceBots } from './reference-bots.js';
import { exportDuelLog, importDuelLog } from './log-transfer.js';

const LEADERBOARD_SEEDS = ['arena-7', 'harbor-3', 'orbit-11'];
const COMPARE_SEEDS = ['arena-7', 'harbor-3', 'orbit-11'];

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get('screen') || 'arena',
  arena: null,
  replay: null,
  leaderboard: null,
  comparison: null,
  importMessage: '',
};

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function botOptions(selectedId) {
  return referenceBots.map((bot) =>
    `<option value="${bot.id}"${bot.id === selectedId ? ' selected' : ''}>${esc(bot.name)}</option>`,
  ).join('');
}

function makeDuelState(botAId, botBId, seed, step) {
  const log = runDuel(getBot(botAId), getBot(botBId), seed);
  return { botAId, botBId, seed, log, step: Math.max(0, Math.min(60, step || 0)), playing: false, timer: null, imported: false };
}

state.arena = makeDuelState(
  params.get('botA') || 'marge',
  params.get('botB') || 'taktik-v1',
  params.get('seed') || 'arena-7',
  Number(params.get('step') || 0),
);
state.replay = makeDuelState(
  params.get('botA') || 'marge',
  params.get('botB') || 'taktik-v1',
  params.get('seed') || 'arena-7',
  Number(params.get('step') || 60),
);

/** The big seed + log-hash banner: determinism you can read at a glance. */
function seedHashBanner(log, note) {
  return `<div class="seed-banner">
    <div class="seed-cell"><span class="seed-label">SEED</span><strong class="seed-value">${esc(log.seed)}</strong></div>
    <div class="seed-cell"><span class="seed-label">DUEL LOG HASH</span><strong class="seed-value hash">#${esc(log.hash)}</strong></div>
    <div class="banner-note">${esc(note)}</div>
  </div>`;
}

function bar(label, value, max, cls) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return `<div class="bar-row"><span>${label}</span>
    <div class="bar"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>
    <strong>${value}</strong></div>`;
}

/** Snapshot of a duel after `step` revealed entries (0..60). */
function snapshot(duel) {
  const entries = allEntries(duel.log);
  const step = duel.step;
  const entry = step > 0 ? entries[step - 1] : null;
  const playing = entry ? entry.playing : 1;
  const playingLog = duel.log.playings[playing - 1];
  const nameOf = (id) => (id === duel.log.botA.id ? duel.log.botA.name : duel.log.botB.name);
  const seatName = { A: nameOf(playingLog.seatA), B: nameOf(playingLog.seatB) };
  const capacity = entry ? entry.capacityAfter : { A: START_CAPACITY, B: START_CAPACITY };
  const score = entry ? entry.scoreAfter : { A: 0, B: 0 };
  let totalA = 0;
  let totalB = 0;
  for (let i = 0; i < step; i++) {
    if (entries[i].winnerBotId === duel.log.botA.id) totalA += entries[i].earn;
    if (entries[i].winnerBotId === duel.log.botB.id) totalB += entries[i].earn;
  }
  const order = entry || { ...duel.log.orders[0], orderIndex: 0, cost: duel.log.orders[0].size * 3 };
  return { entries, entry, playing, seatName, capacity, score, totalA, totalB, order };
}

function bidBadge(entry, seat) {
  if (!entry) return '<span class="bid hidden-bid">sealed</span>';
  const bid = seat === 'A' ? entry.bidA : entry.bidB;
  const valid = seat === 'A' ? entry.validA : entry.validB;
  const problem = seat === 'A' ? entry.problemA : entry.problemB;
  if (bid === null && problem === 'not-enough-capacity') return '<span class="bid invalid">NO CAPACITY</span>';
  if (bid === null) return '<span class="bid pass">PASS</span>';
  if (!valid) return `<span class="bid invalid">${bid} · invalid (${esc(problem)})</span>`;
  const won = entry.winnerSeat === seat;
  return `<span class="bid ${won ? 'winning' : ''}">${bid}${won ? ' · wins +' + entry.earn : ''}</span>`;
}

function botCard(duel, snap, seat) {
  const entry = snap.entry;
  const won = entry && entry.winnerSeat === seat;
  const total = snap.seatName[seat] === duel.log.botA.name ? snap.totalA : snap.totalB;
  return `<article class="bot-card ${seat === 'A' ? 'seat-a' : 'seat-b'} ${won ? 'won' : ''}">
    <div class="bot-head"><span class="seat-tag">SEAT ${seat}${seat === SEAT_PRIORITY ? ' · priority' : ''}</span>
    ${won ? '<span class="won-tag">ORDER WON</span>' : ''}</div>
    <h3>${esc(snap.seatName[seat])}</h3>
    <div class="bid-line">${bidBadge(entry, seat)}</div>
    ${bar('Capacity', snap.capacity[seat], START_CAPACITY, seat === 'A' ? 'amber' : 'teal')}
    ${bar('Playing score', snap.score[seat], 60, seat === 'A' ? 'amber' : 'teal')}
    <p class="bot-total">Duel total so far <strong>${total}</strong></p>
  </article>`;
}

function orderCard(snap) {
  const order = snap.order;
  const pips = Array.from({ length: 5 }, (_, i) =>
    `<span class="pip ${i < order.size ? 'on' : ''}"></span>`).join('');
  return `<article class="order-card">
    <span class="order-kicker">PLAYING ${snap.playing} OF 2 · SEATS ${snap.playing === 1 ? 'AS DRAWN' : 'SWAPPED'}</span>
    <h3>Order ${order.orderIndex + 1} <span class="of">/ 30</span></h3>
    <div class="pips" aria-label="size ${order.size}">${pips}</div>
    <dl>
      <div><dt>Size</dt><dd>${order.size} units</dd></div>
      <div><dt>Ceiling</dt><dd>${order.ceiling} pts</dd></div>
      <div><dt>Cost</dt><dd>${order.cost} pts</dd></div>
    </dl>
    <p class="order-note">Valid bid: above ${order.cost}, at most ${order.ceiling}, capacity permitting.</p>
  </article>`;
}

function timeline(duel, snap) {
  const cells = snap.entries.map((entry, i) => {
    const cls = i >= duel.step ? 'future'
      : entry.winnerBotId === null ? 'nobody'
      : entry.winnerBotId === duel.log.botA.id ? 'won-a' : 'won-b';
    return `<button class="tick ${cls} ${i === duel.step - 1 ? 'current' : ''}" data-step="${i + 1}"
      title="Playing ${entry.playing}, order ${entry.orderIndex + 1}"></button>`;
  }).join('');
  return `<div class="timeline-wrap">
    <div class="timeline-legend"><span class="dot won-a"></span>${esc(duel.log.botA.name)}
      <span class="dot won-b"></span>${esc(duel.log.botB.name)}
      <span class="dot nobody"></span>nobody <span class="timeline-hint">60 orders · click to jump</span></div>
    <div class="timeline">${cells}</div></div>`;
}

function resultLine(duel) {
  const { totals, winner } = duel.log;
  if (duel.step < 60) return '';
  const text = winner === 'draw'
    ? `Draw ${totals.A} – ${totals.B}`
    : `${winner === 'A' ? duel.log.botA.name : duel.log.botB.name} wins the duel ${totals.A} – ${totals.B}`;
  return `<div class="result-banner">${esc(text)}</div>`;
}

function duelControls(prefix, duel, extraButtons) {
  return `<div class="controls">
    <label>Bot A <select id="${prefix}-bot-a">${botOptions(duel.botAId)}</select></label>
    <label>Bot B <select id="${prefix}-bot-b">${botOptions(duel.botBId)}</select></label>
    <label>Seed <input id="${prefix}-seed" value="${esc(duel.seed)}" size="12"></label>
    <button id="${prefix}-load" class="btn primary">Load duel</button>
    ${extraButtons}
    <span class="step-readout">Step ${duel.step} / 60</span>
  </div>`;
}

function bindDuelControls(prefix, duel, rerender) {
  const root = document.getElementById('screen-' + prefix);
  root.querySelector(`#${prefix}-load`).addEventListener('click', () => {
    const fresh = makeDuelState(
      root.querySelector(`#${prefix}-bot-a`).value,
      root.querySelector(`#${prefix}-bot-b`).value,
      root.querySelector(`#${prefix}-seed`).value.trim() || 'arena-7',
      prefix === 'replay' ? 60 : 0,
    );
    Object.assign(duel, fresh);
    rerender();
  });
  root.querySelectorAll('.tick').forEach((tick) => {
    tick.addEventListener('click', () => { duel.step = Number(tick.dataset.step); rerender(); });
  });
}

// ---------------------------------------------------------------- Arena
function renderArena() {
  const duel = state.arena;
  const snap = snapshot(duel);
  const el = document.getElementById('screen-arena');
  el.innerHTML = `
    ${duelControls('arena', duel, `
      <button id="arena-back" class="btn">◀ Step back</button>
      <button id="arena-play" class="btn">${duel.playing ? '❚❚ Pause' : '▶ Play'}</button>
      <button id="arena-fwd" class="btn">Step forward ▶</button>`)}
    ${seedHashBanner(duel.log, 'Same seed + same bots = same log. Seat A priority on equal bids.')}
    ${resultLine(duel)}
    <div class="board">${botCard(duel, snap, 'A')}${orderCard(snap)}${botCard(duel, snap, 'B')}</div>
    <p class="explain">${snap.entry
      ? esc(explainEntry(snap.entry, snap.seatName.A, snap.seatName.B))
      : 'Bids are sealed. Press Play or Step forward to reveal order 1.'}</p>
    ${timeline(duel, snap)}`;
  bindDuelControls('arena', duel, renderArena);
  el.querySelector('#arena-back').addEventListener('click', () => { stopArena(); duel.step = Math.max(0, duel.step - 1); renderArena(); });
  el.querySelector('#arena-fwd').addEventListener('click', () => { stopArena(); duel.step = Math.min(60, duel.step + 1); renderArena(); });
  el.querySelector('#arena-play').addEventListener('click', () => {
    if (duel.playing) { stopArena(); renderArena(); return; }
    if (duel.step >= 60) duel.step = 0;
    duel.playing = true;
    duel.timer = setInterval(() => {
      duel.step += 1;
      if (duel.step >= 60) stopArena();
      renderArena();
    }, 750);
    renderArena();
  });
}
function stopArena() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

// ---------------------------------------------------------------- Replay
function renderReplay() {
  const duel = state.replay;
  const snap = snapshot(duel);
  const el = document.getElementById('screen-replay');
  const rows = snap.entries.map((entry, i) => {
    const playingLog = duel.log.playings[entry.playing - 1];
    const nameOf = (id) => (id === duel.log.botA.id ? duel.log.botA.name : duel.log.botB.name);
    const winner = entry.winnerBotId ? nameOf(entry.winnerBotId) : '— nobody';
    return `<tr data-step="${i + 1}" class="${i === duel.step - 1 ? 'current-row' : ''} ${i >= duel.step ? 'future-row' : ''}">
      <td>${entry.playing}.${entry.orderIndex + 1}</td><td>${entry.size}</td><td>${entry.ceiling}</td>
      <td>${entry.bidA === null ? 'pass' : entry.bidA}${entry.validA ? '' : ' ✗'}</td>
      <td>${entry.bidB === null ? 'pass' : entry.bidB}${entry.validB ? '' : ' ✗'}</td>
      <td>${esc(winner)}</td><td>${entry.earn || ''}</td>
      <td class="reason">${esc(entry.reason)}</td></tr>`;
  }).join('');
  el.innerHTML = `
    ${duelControls('replay', duel, `
      <button id="replay-back" class="btn">◀ Prev order</button>
      <button id="replay-fwd" class="btn">Next order ▶</button>
      <input id="replay-slider" type="range" min="0" max="60" value="${duel.step}" aria-label="Replay step">`)}
    ${seedHashBanner(duel.log, duel.imported
      ? 'Imported log — hash verified on import. Step through every order.'
      : 'Finished duel reopened from its seed. Step through every order.')}
    ${resultLine(duel)}
    <div class="board compact">${botCard(duel, snap, 'A')}${orderCard(snap)}${botCard(duel, snap, 'B')}</div>
    <p class="explain why"><strong>Why:</strong> ${snap.entry
      ? esc(explainEntry(snap.entry, snap.seatName.A, snap.seatName.B))
      : 'Step forward to the first order.'}</p>
    <div class="table-scroll" id="replay-table-wrap">
      <table class="data-table"><thead><tr>
        <th>Order</th><th>Size</th><th>Ceiling</th><th>Bid Seat A</th><th>Bid Seat B</th>
        <th>Winner</th><th>Earn</th><th>Reason</th></tr></thead>
        <tbody>${rows}</tbody></table>
    </div>`;
  bindDuelControls('replay', duel, renderReplay);
  el.querySelector('#replay-back').addEventListener('click', () => { duel.step = Math.max(0, duel.step - 1); renderReplay(); });
  el.querySelector('#replay-fwd').addEventListener('click', () => { duel.step = Math.min(60, duel.step + 1); renderReplay(); });
  el.querySelector('#replay-slider').addEventListener('input', (event) => { duel.step = Number(event.target.value); renderReplay(); });
  el.querySelectorAll('#replay-table-wrap tr[data-step]').forEach((row) => {
    row.addEventListener('click', () => { duel.step = Number(row.dataset.step); renderReplay(); });
  });
  const wrap = el.querySelector('#replay-table-wrap');
  const current = wrap.querySelector('.current-row');
  if (current) wrap.scrollTop = Math.max(0, current.offsetTop - 90);
}

// ---------------------------------------------------------------- Leaderboard
function renderLeaderboard() {
  if (!state.leaderboard) state.leaderboard = buildLeaderboard(referenceBots, LEADERBOARD_SEEDS);
  const rows = state.leaderboard.map((row, i) => `<tr class="${i === 0 ? 'leader-row' : ''}">
    <td class="rank">${i + 1}</td><td class="bot-name">${esc(row.name)}</td>
    <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
    <td><strong>${row.leaguePoints}</strong></td>
    <td>${row.avgScore.toFixed(1)}</td><td>${row.ordersWon}</td>
    <td class="points-bar"><div class="bar"><div class="bar-fill amber" style="width:${(row.leaguePoints / Math.max(1, state.leaderboard[0].leaguePoints)) * 100}%"></div></div></td>
  </tr>`).join('');
  const roster = referenceBots.map((bot) => `<article class="roster-card">
    <h3>${esc(bot.name)}</h3><p>${esc(bot.tagline)}</p></article>`).join('');
  document.getElementById('screen-leaderboard').innerHTML = `
    <div class="screen-head"><h2>Leaderboard — round-robin</h2>
    <p>Every pair meets in <strong>both seat orders</strong> on three fixed seeds
    (${LEADERBOARD_SEEDS.map(esc).join(', ')}): ${state.leaderboard[0].played} duels per bot.
    League points: <strong>3 per win, 1 per draw</strong>. Each duel is the 30-order
    sequence played twice with seats swapped, Seat A priority on ties.</p></div>
    <table class="data-table leaderboard-table"><thead><tr>
      <th>#</th><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th>
      <th>League pts</th><th>Avg score</th><th>Orders won</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>
    <h3 class="section-title">The field</h3>
    <div class="roster">${roster}</div>`;
}

// ---------------------------------------------------------------- Compare
function renderCompare() {
  if (!state.comparison) {
    state.comparison = compareBotVersions(
      createTaktikBot(1), createTaktikBot(2),
      [getBot('sprint'), getBot('marge'), getBot('sniper')],
      COMPARE_SEEDS,
    );
  }
  const cmp = state.comparison;
  const matchRows = cmp.matches.map((m) => `<tr>
    <td>${esc(m.opponent)}</td><td class="mono">${esc(m.seed)}</td>
    <td>${m.scoreX} <span class="dim">(${m.resultX})</span></td>
    <td>${m.scoreY} <span class="dim">(${m.resultY})</span></td>
    <td class="${m.scoreY - m.scoreX >= 0 ? 'delta-up' : 'delta-down'}">${m.scoreY - m.scoreX >= 0 ? '+' : ''}${m.scoreY - m.scoreX}</td>
  </tr>`).join('');
  const changedRows = cmp.changedOrders.slice(0, 12).map((c) => `<tr>
    <td>${esc(c.opponent)}</td><td class="mono">${esc(c.seed)}</td>
    <td>${c.playing}.${c.orderIndex + 1}</td><td>${c.size} / ${c.ceiling}</td>
    <td>${c.bidX === null ? 'pass' : c.bidX} → ${c.bidY === null ? 'pass' : c.bidY}</td>
    <td>${esc(c.before)} → <strong>${esc(c.after)}</strong></td></tr>`).join('');
  document.getElementById('screen-compare').innerHTML = `
    <div class="screen-head"><h2>Version comparison — Taktik v1 vs Taktik v2</h2>
    <p>Both versions face the <strong>same three opponents</strong> (Sprint, Marge, Sniper)
    on the <strong>same seeds</strong> (${COMPARE_SEEDS.map(esc).join(', ')}).
    v2 bids a larger share of the room on rich orders; v1 bids cautiously.
    Identical tasks, so every difference is the version change.</p></div>
    <div class="compare-hero">
      <div class="compare-cell"><span>TAKTIK V1 TOTAL</span><strong>${cmp.totalX}</strong></div>
      <div class="compare-cell delta"><span>DIFFERENCE (V2 − V1)</span>
        <strong class="${cmp.delta >= 0 ? 'delta-up' : 'delta-down'}">${cmp.delta >= 0 ? '+' : ''}${cmp.delta}</strong></div>
      <div class="compare-cell"><span>TAKTIK V2 TOTAL</span><strong>${cmp.totalY}</strong></div>
      <div class="compare-cell"><span>ORDERS CHANGED</span><strong>${cmp.changedOrders.length}</strong></div>
    </div>
    <div class="compare-grid">
      <div><h3 class="section-title">Match by match</h3>
        <table class="data-table"><thead><tr><th>Opponent</th><th>Seed</th><th>v1</th><th>v2</th><th>Δ</th></tr></thead>
        <tbody>${matchRows}</tbody></table></div>
      <div><h3 class="section-title">Orders whose winner changed (first ${Math.min(12, cmp.changedOrders.length)} of ${cmp.changedOrders.length})</h3>
        <table class="data-table"><thead><tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Size/Ceil</th><th>Bid v1→v2</th><th>Winner</th></tr></thead>
        <tbody>${changedRows}</tbody></table></div>
    </div>`;
}

// ---------------------------------------------------------------- Developer
function renderDeveloper() {
  const spec = botInterface();
  const stateRows = Object.entries(spec.state).map(([key, meaning]) =>
    `<tr><td class="mono">${esc(key)}</td><td>${esc(meaning)}</td></tr>`).join('');
  const example = `// A bot is a plain object with a bid(state) function.
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  bid(state) {
    if (state.ownCapacity < state.size) return null; // pass
    const margin = state.ordersLeft <= 6 ? 1 : 2;
    const bid = state.cost + margin;
    return bid <= state.ceiling ? bid : null;
  },
};
// Add it to referenceBots in src/reference-bots.js and it
// appears in the arena, replay and leaderboard at once.`;
  const el = document.getElementById('screen-developer');
  el.innerHTML = `
    <div class="screen-head"><h2>Developer — bot interface &amp; duel logs</h2>
    <p><code class="mono">${esc(spec.signature)}</code> — ${esc(spec.returns)}</p></div>
    <div class="compare-grid">
      <div><h3 class="section-title">State your bot sees</h3>
        <table class="data-table"><tbody>${stateRows}</tbody></table></div>
      <div><h3 class="section-title">Example bot</h3>
        <pre class="code">${esc(example)}</pre>
        <p class="dim">Bots must be deterministic: derive any pseudo-randomness from
        <span class="mono">state.seed</span> + <span class="mono">state.orderIndex</span>
        (see Zufall-fix), never from the clock.</p></div>
    </div>
    <h3 class="section-title">Export / import a full duel log (JSON)</h3>
    <div class="compare-grid">
      <div>
        <label class="field-label">Current arena duel — seed ${esc(state.arena.log.seed)}, hash #${esc(state.arena.log.hash)}</label>
        <textarea id="export-text" rows="10" readonly>${esc(exportDuelLog(state.arena.log))}</textarea>
        <button id="export-download" class="btn primary">Download duel log JSON</button>
      </div>
      <div>
        <label class="field-label">Paste a duel log, or choose a file — it is validated, hash included</label>
        <textarea id="import-text" rows="10" placeholder='{"app":"BotArena", ...}'></textarea>
        <div class="controls">
          <input id="import-file" type="file" accept=".json,application/json">
          <button id="import-run" class="btn primary">Import &amp; replay</button>
        </div>
        <p id="import-message" class="import-message">${esc(state.importMessage)}</p>
      </div>
    </div>`;
  el.querySelector('#export-download').addEventListener('click', () => {
    const blob = new Blob([exportDuelLog(state.arena.log)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'botarena-' + state.arena.log.seed + '-' + state.arena.log.hash + '.json';
    link.click();
    URL.revokeObjectURL(url);
  });
  el.querySelector('#import-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (file) el.querySelector('#import-text').value = await file.text();
  });
  el.querySelector('#import-run').addEventListener('click', () => {
    try {
      const log = importDuelLog(el.querySelector('#import-text').value);
      state.replay = {
        botAId: log.botA.id, botBId: log.botB.id, seed: log.seed,
        log, step: 60, playing: false, timer: null, imported: true,
      };
      state.importMessage = 'Imported and hash-verified: seed ' + log.seed + ', hash #' + log.hash + '.';
      showScreen('replay');
    } catch (err) {
      state.importMessage = err.message;
      renderDeveloper();
    }
  });
}

// ---------------------------------------------------------------- Shell
const renderers = {
  arena: renderArena,
  replay: renderReplay,
  leaderboard: renderLeaderboard,
  compare: renderCompare,
  developer: renderDeveloper,
};

function showScreen(name) {
  if (!renderers[name]) name = 'arena';
  if (name !== 'arena') stopArena();
  state.screen = name;
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.screen === name);
  });
  document.querySelectorAll('.screen').forEach((section) => {
    section.classList.toggle('visible', section.id === 'screen-' + name);
  });
  renderers[name]();
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => showScreen(tab.dataset.screen));
});
showScreen(state.screen);
