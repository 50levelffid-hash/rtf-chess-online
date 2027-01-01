'use strict';
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const C = require('./public/chess.js');
const Pool = require('./public/pool.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.use(express.static(__dirname + '/public'));
app.get('/health', (req, res) => res.json({
  status: 'ok', app: 'rtf-pro-league', version: 15, games: ['chess','pool','metro'], moveTimerMs: MOVE_TIMER_MS, timeoutLimit: TIMEOUT_LIMIT,
  rooms: rooms.size, waiting: waiting ? 1 : 0
}));
/* Mic awaaz ke ICE server. Mobile network (CGNAT) par bina TURN relay
   awaaz connect nahi hoti. Purana fixed openrelay username/credential
   ab kaam nahi karta, isliye Open Relay ke documented static-auth se
   time-limited credential banta hai: username = expiry time,
   credential = base64(HMAC-SHA1(secret, username)). Apna TURN ho to
   TURN_SECRET / TURN_HOST env se badal sakte ho. */
app.get('/api/ice', (req, res) => {
  const secret = process.env.TURN_SECRET || 'openrelayprojectsecret';
  const host = process.env.TURN_HOST || 'staticauth.openrelay.metered.ca';
  const expiry = Math.floor(Date.now() / 1000) + 6 * 3600;
  /* Canonical TURN REST format: "<expiry>:<label>" — coturn expiry ko
     colon se pehle wale hisse se padhta hai, label bina kuch server
     credential reject kar sakte hain. */
  const username = expiry + ':rtfchess';
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  res.set('Cache-Control', 'no-store');
  res.json({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'turn:' + host + ':80', username, credential },
      { urls: 'turn:' + host + ':80?transport=tcp', username, credential },
      { urls: 'turn:' + host + ':443', username, credential },
      { urls: 'turn:' + host + ':443?transport=tcp', username, credential },
      { urls: 'turns:' + host + ':443?transport=tcp', username, credential }
    ]
  });
});

const rooms = new Map();      // code -> room
let waiting = null;           // {socket, name, token}
const GRACE_MS = 60000;
/* Online 1v1 per-move timer: har chaal ke liye 60 second, server hi
   authoritative hai. Time khatm ho to usi player ki taraf se medium
   bot chaal chal deta hai (best nahi — medium engine galti bhi karta
   hai), phir dusre player ka 60 second shuru. Test ke liye env se
   chhota kar sakte ho: MOVE_TIMER_MS=900. AI/offline mode client par
   chalta hai, wahan ye timer nahi lagta. */
const MOVE_TIMER_MS = Math.max(250, parseInt(process.env.MOVE_TIMER_MS, 10) || 60000);
/* Ek match me kul 4 timeout = haar. Ginti server par rehti hai,
   refresh/rejoin se nahi mit ti, rematch par zero ho jati hai. */
const TIMEOUT_LIMIT = 4;
/* Match milne ke baad ready 3-2-1 countdown. Dono client ready bhejte
   hain, phir server ek hi startAt deta hai — chess ka 60s timer
   countdown ke BAAD shuru hota hai, pehle nahi. Purana client ready
   na bheje to fallback se game atakega nahi. */
const MATCH_COUNTDOWN_MS = Math.max(0, parseInt(process.env.MATCH_COUNTDOWN_MS, 10) || 3200);
const READY_FALLBACK_MS = Math.max(MATCH_COUNTDOWN_MS + 500, parseInt(process.env.READY_FALLBACK_MS, 10) || 7000);

function toFEN(st) {
  let rows = [];
  for (let r = 0; r < 8; r++) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = st.board[r * 8 + f];
      if (p === '.') empty++;
      else { if (empty) row += empty; empty = 0; row += p; }
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/') + ' ' + st.turn + ' ' + (st.castling || '-') + ' ' +
    (st.ep >= 0 ? C.sqName(st.ep) : '-') + ' ' + st.half + ' ' + st.full;
}
function posKey(st) { return st.board.join('') + st.turn + st.castling + st.ep; }
function newCode() {
  let code;
  do { code = String(Math.floor(100000 + Math.random() * 900000)); } while (rooms.has(code));
  return code;
}
function cleanName(n) { return String(n || 'Player').replace(/[<>&"]/g, '').trim().slice(0, 20) || 'Player'; }

function makeRoom() {
  const room = {
    code: newCode(),
    state: C.parseFEN(C.START_FEN),
    history: [], historyUCI: [], posCounts: {},
    players: { w: null, b: null },   // {id, name, token, connected, timer}
    started: false, over: false, result: null, lastMove: null, rematch: {},
    turnDeadline: null, turnTimer: null, turnSeq: 0, lastAutoMove: null,
    timeouts: { w: 0, b: 0 },
    ready: { w: false, b: false }, begun: false, beginAt: 0, beginTimers: []
  };
  room.posCounts[posKey(room.state)] = 1;
  rooms.set(room.code, room);
  return room;
}
function timerPayload(room) {
  const now = Date.now();
  const active = !!(room.started && !room.over && room.turnDeadline);
  return {
    perMoveMs: MOVE_TIMER_MS,
    turn: room.state.turn,
    active,
    deadlineAt: active ? room.turnDeadline : null,
    serverNow: now,
    remainingMs: active ? Math.max(0, room.turnDeadline - now) : 0
  };
}
function payload(room) {
  return {
    code: room.code, fen: toFEN(room.state),
    history: room.history, historyUCI: room.historyUCI,
    lastMove: room.lastMove, turn: room.state.turn,
    over: room.over, result: room.result,
    names: { w: room.players.w && room.players.w.name, b: room.players.b && room.players.b.name },
    connected: { w: !!(room.players.w && room.players.w.connected), b: !!(room.players.b && room.players.b.connected) },
    timer: timerPayload(room),
    timeouts: { w: room.timeouts.w, b: room.timeouts.b },
    timeoutLimit: TIMEOUT_LIMIT,
    autoMove: room.lastAutoMove
  };
}
function seatOf(room, socket) {
  for (const c of ['w', 'b']) if (room.players[c] && room.players[c].id === socket.id) return c;
  return null;
}
function joinSeat(socket, room, color, name, token) {
  room.players[color] = { id: socket.id, name: cleanName(name), token: token || '', connected: true, timer: null };
  socket.join(room.code);
  socket.data.room = room.code; socket.data.color = color;
}
function clearTurnTimer(room) {
  if (room.turnTimer) clearTimeout(room.turnTimer);
  room.turnTimer = null;
  room.turnDeadline = null;
  room.turnSeq++;
}
function startTurnTimer(room) {
  clearTurnTimer(room);
  if (!room.started || room.over) return;
  const seq = room.turnSeq;
  room.turnDeadline = Date.now() + MOVE_TIMER_MS;
  room.turnTimer = setTimeout(() => onTurnTimeout(room, seq), MOVE_TIMER_MS);
  if (room.turnTimer.unref) room.turnTimer.unref();
}
function applyMove(room, m, auto) {
  const san = C.moveToSAN(room.state, m);
  const color = room.state.turn;
  room.state = C.makeMove(room.state, m);
  room.history.push(san);
  room.historyUCI.push(C.moveToUCI(m));
  room.lastMove = { from: m.from, to: m.to };
  room.lastAutoMove = auto ? { color, san, ply: room.history.length, by: 'medium-bot' } : null;
  room.posCounts[posKey(room.state)] = (room.posCounts[posKey(room.state)] || 0) + 1;
  if (!checkEnd(room)) {
    startTurnTimer(room);           // dusre player ka 60 second shuru
    io.to(room.code).emit('gameState', payload(room));
  }
}
function onTurnTimeout(room, seq) {
  if (seq !== room.turnSeq || !room.started || room.over) return;
  if (!rooms.has(room.code)) return;
  const color = room.state.turn;
  room.timeouts[color]++;
  if (room.timeouts[color] >= TIMEOUT_LIMIT) {
    /* Chautha timeout: auto chaal nahi, wahi player haar gaya */
    room.lastAutoMove = null;
    endGame(room, color === 'w' ? 'black-wins-timeouts' : 'white-wins-timeouts');
    return;
  }
  /* Medium bot: depth kam + kabhi top-chaalon me se dusri chaal, taaki
     auto chaal best/tagdi na ho. Book bhi band (history ki jagah
     nakli entry), warna shuruaat me book ki pakki chaal aa jati. */
  let m = null;
  try {
    const res = C.findBestMove(room.state, 'medium', ['__auto__']);
    if (res && res.move) m = res.move;
  } catch (e) { /* neeche fallback hai */ }
  if (!m) {
    const legal = C.legalMoves(room.state);
    if (!legal.length) { checkEnd(room); return; }
    m = legal[Math.floor(Math.random() * legal.length)];
  }
  applyMove(room, m, true);
}
function clearBeginTimers(room) {
  (room.beginTimers || []).forEach(t => clearTimeout(t));
  room.beginTimers = [];
}
function beginChess(room) {
  if (room.begun || room.over || !room.started) return;
  room.begun = true;
  clearBeginTimers(room);
  room.beginAt = Date.now() + MATCH_COUNTDOWN_MS;
  io.to(room.code).emit('matchStart', { game: 'chess', startAt: room.beginAt, serverNow: Date.now() });
  const t = setTimeout(() => {
    if (room.over || !rooms.has(room.code)) return;
    startTurnTimer(room);           // countdown khatm, safed ka 60 second ab shuru
    io.to(room.code).emit('gameState', payload(room));
  }, MATCH_COUNTDOWN_MS);
  if (t.unref) t.unref();
  room.beginTimers.push(t);
}
function armReadyFallback(room, beginFn) {
  const t = setTimeout(() => beginFn(room), READY_FALLBACK_MS);
  if (t.unref) t.unref();
  room.beginTimers.push(t);
}
function startIfReady(room) {
  if (!room.players.w || !room.players.b || room.started) return;
  room.started = true;
  room.begun = false; room.beginAt = 0; room.ready = { w: false, b: false };
  armReadyFallback(room, beginChess);
  for (const c of ['w', 'b']) {
    const p = room.players[c];
    io.to(p.id).emit('matched', {
      code: room.code, color: c,
      opponent: room.players[c === 'w' ? 'b' : 'w'].name,
      state: payload(room)
    });
  }
}
function endGame(room, result) {
  if (room.over) return;
  clearTurnTimer(room);             // game khatm, timer band
  room.over = true; room.result = result;
  io.to(room.code).emit('gameState', payload(room));
}
function checkEnd(room) {
  const st = room.state, white = st.turn === 'w';
  if (C.legalMoves(st).length === 0) {
    if (C.inCheck(st, white)) endGame(room, white ? 'black-wins-checkmate' : 'white-wins-checkmate');
    else endGame(room, 'draw-stalemate');
    return true;
  }
  if (st.half >= 100) { endGame(room, 'draw-fifty'); return true; }
  if (C.insufficientMaterial(st.board)) { endGame(room, 'draw-material'); return true; }
  if ((room.posCounts[posKey(st)] || 0) >= 3) { endGame(room, 'draw-repetition'); return true; }
  return false;
}
function leaveQueue(socket) { if (waiting && waiting.socket.id === socket.id) waiting = null; }


/* ================= POOL (dusra section) =================
   Chess rooms se alag pool rooms. Server hi shot simulate karke
   result bhejta hai, dono phone wahi animation chalate hain. */
const poolRooms = new Map();
let poolWaiting = null;
function poolPayload(room) {
  return {
    code: room.code, state: room.state, over: room.state.over,
    names: room.players.map(p => p && p.name),
    connected: room.players.map(p => !!(p && p.connected))
  };
}
function makePoolRoom() {
  let code;
  do { code = String(Math.floor(100000 + Math.random() * 900000)); }
  while (poolRooms.has(code) || rooms.has(code));
  const room = { code, state: Pool.newGame(), players: [null, null], started: false, rematch: [false, false], ready: [false, false], begun: false, beginAt: 0, beginTimers: [] };
  poolRooms.set(code, room);
  return room;
}
function poolSeatOf(room, socket) {
  for (let i = 0; i < 2; i++) if (room.players[i] && room.players[i].id === socket.id) return i;
  return -1;
}
function poolJoinSeat(socket, room, seat, name, token) {
  room.players[seat] = { id: socket.id, name: cleanName(name), token: token || '', connected: true, timer: null };
  socket.join('pool:' + room.code);
  socket.data.poolRoom = room.code; socket.data.poolSeat = seat;
}
function beginPool(room) {
  if (room.begun || room.state.over || !room.started) return;
  room.begun = true;
  clearBeginTimers(room);
  room.beginAt = Date.now() + MATCH_COUNTDOWN_MS;
  io.to('pool:' + room.code).emit('poolMatchStart', { game: 'pool', startAt: room.beginAt, serverNow: Date.now() });
  const t = setTimeout(() => {
    if (!poolRooms.has(room.code)) return;
    io.to('pool:' + room.code).emit('poolState', poolPayload(room));
  }, MATCH_COUNTDOWN_MS);
  if (t.unref) t.unref();
  room.beginTimers.push(t);
}
function poolStartIfReady(room) {
  if (!room.players[0] || !room.players[1] || room.started) return;
  room.started = true;
  room.begun = false; room.beginAt = 0; room.ready = [false, false];
  armReadyFallback(room, beginPool);
  for (let i = 0; i < 2; i++) {
    io.to(room.players[i].id).emit('poolMatched', {
      code: room.code, seat: i, opponent: room.players[1 - i].name, state: poolPayload(room)
    });
  }
}
function poolLeaveQueue(socket) { if (poolWaiting && poolWaiting.socket.id === socket.id) poolWaiting = null; }

/* ================= METRO DASH 1v1 (teesra section) =================
   Dono player apne phone par runner chalate hain. Server countdown
   sync karta hai, score progress relay karta hai aur result deta hai.
   Crash = us player ke coin wahi ruk gaye. Race ki had 3 minute —
   jiske zyada coin, wahi jeeta (coin barabar ho to score). */
const metroRooms = new Map();
let metroWaiting = null;
const METRO_RACE_MS = Math.max(5000, parseInt(process.env.METRO_RACE_MS, 10) || 180000);
function metroPayload(room) {
  return {
    code: room.code, started: room.started, over: room.over, winner: room.winner,
    names: room.players.map(p => p && p.name),
    connected: room.players.map(p => !!(p && p.connected)),
    scores: room.players.map(p => p ? p.score : 0),
    coins: room.players.map(p => p ? p.coins : 0),
    distances: room.players.map(p => p ? p.distance : 0)
  };
}
function makeMetroRoom() {
  let code;
  do { code = String(Math.floor(100000 + Math.random() * 900000)); }
  while (metroRooms.has(code) || poolRooms.has(code) || rooms.has(code));
  const room = {
    code, players: [null, null], started: false, over: false, winner: null,
    ready: [false, false], rematch: [false, false], raceTimer: null, seed: 1
  };
  metroRooms.set(code, room);
  return room;
}
function metroSeatOf(room, socket) {
  for (let i = 0; i < 2; i++) if (room.players[i] && room.players[i].id === socket.id) return i;
  return -1;
}
function metroJoinSeat(socket, room, seat, name, token) {
  room.players[seat] = {
    id: socket.id, name: cleanName(name), token: token || '', connected: true,
    timer: null, score: 0, distance: 0, coins: 0, finished: false
  };
  socket.join('metro:' + room.code);
  socket.data.metroRoom = room.code; socket.data.metroSeat = seat;
}
function metroStartIfReady(room) {
  if (!room.players[0] || !room.players[1] || room.started) return;
  room.started = true;
  for (let i = 0; i < 2; i++) {
    io.to(room.players[i].id).emit('metroMatched', {
      code: room.code, seat: i, opponent: room.players[1 - i].name, state: metroPayload(room)
    });
  }
}
function metroBeginRace(room) {
  room.over = false; room.winner = null; room.rematch = [false, false];
  room.seed = (Math.random() * 4294967296) >>> 0;
  for (const p of room.players) { p.score = 0; p.distance = 0; p.coins = 0; p.finished = false; }
  if (room.raceTimer) clearTimeout(room.raceTimer);
  const startAt = Date.now() + MATCH_COUNTDOWN_MS;
  io.to('metro:' + room.code).emit('metroStart', { startAt, seed: room.seed, raceMs: METRO_RACE_MS, serverNow: Date.now() });
  room.raceTimer = setTimeout(() => metroFinish(room), MATCH_COUNTDOWN_MS + METRO_RACE_MS);
  if (room.raceTimer.unref) room.raceTimer.unref();
}
function metroFinish(room) {
  if (room.over || !room.started) return;
  room.over = true;
  if (room.raceTimer) { clearTimeout(room.raceTimer); room.raceTimer = null; }
  const [a, b] = room.players;
  /* Jeet coins se: jiske zyada coin, wahi jeeta. Coin barabar ho to score, phir distance. */
  room.winner = a.coins !== b.coins ? (a.coins > b.coins ? 0 : 1)
    : a.score !== b.score ? (a.score > b.score ? 0 : 1)
    : a.distance !== b.distance ? (a.distance > b.distance ? 0 : 1) : -1;
  io.to('metro:' + room.code).emit('metroResult', metroPayload(room));
}
function metroLeaveQueue(socket) { if (metroWaiting && metroWaiting.socket.id === socket.id) metroWaiting = null; }

/* Ek socket ek time par ek hi game me rahe. Pehle chess khel kar metro
   me aane par purana chess room socket.data me reh jata tha aur mic
   signaling wahi purane room me chala jata tha — metro me awaaz isiliye
   nahi hoti thi. Naya game join karte hi baki game ke seat saaf. */
function clearOtherGameSeats(socket, keep) {
  if (keep !== 'chess' && socket.data.room) {
    const r = rooms.get(socket.data.room);
    if (r && r.started && !r.over) io.to(r.code).emit('opponentLeft', { msg: 'Dost dusre game me chala gaya.' });
    socket.leave(socket.data.room); socket.data.room = null; socket.data.color = null;
  }
  if (keep !== 'pool' && socket.data.poolRoom) {
    const r = poolRooms.get(socket.data.poolRoom);
    if (r && r.started && !r.state.over) io.to('pool:' + r.code).emit('poolOpponentLeft', { msg: 'Dost dusre game me chala gaya.' });
    socket.leave('pool:' + socket.data.poolRoom); socket.data.poolRoom = null; socket.data.poolSeat = null;
  }
  if (keep !== 'metro' && socket.data.metroRoom) {
    const r = metroRooms.get(socket.data.metroRoom);
    if (r && r.started && !r.over) io.to('metro:' + r.code).emit('metroOpponentLeft', { msg: 'Dost dusre game me chala gaya.' });
    socket.leave('metro:' + socket.data.metroRoom); socket.data.metroRoom = null; socket.data.metroSeat = null;
  }
  if (keep !== 'chess') leaveQueue(socket);
  if (keep !== 'pool') poolLeaveQueue(socket);
  if (keep !== 'metro') metroLeaveQueue(socket);
}

io.on('connection', socket => {
  socket.on('findMatch', ({ name, token } = {}) => {
    clearOtherGameSeats(socket, 'chess'); leaveQueue(socket);
    if (waiting && waiting.socket.connected && waiting.socket.id !== socket.id) {
      const other = waiting; waiting = null;
      const room = makeRoom();
      const firstWhite = Math.random() < 0.5;
      joinSeat(other.socket, room, firstWhite ? 'w' : 'b', other.name, other.token);
      joinSeat(socket, room, firstWhite ? 'b' : 'w', name, token);
      startIfReady(room);
    } else {
      waiting = { socket, name: cleanName(name), token: token || '' };
      socket.emit('waiting', { msg: 'Dusre player ka wait ho raha hai…' });
    }
  });

  socket.on('createRoom', ({ name, token } = {}) => {
    clearOtherGameSeats(socket, 'chess'); leaveQueue(socket);
    const room = makeRoom();
    joinSeat(socket, room, 'w', name, token);
    socket.emit('roomCreated', { code: room.code });
  });

  socket.on('joinRoom', ({ code, name, token } = {}) => {
    clearOtherGameSeats(socket, 'chess'); leaveQueue(socket);
    const room = rooms.get(String(code || '').trim());
    if (!room) return socket.emit('joinError', { msg: 'Room nahi mila. Code check karo.' });
    if (room.players.b) return socket.emit('joinError', { msg: 'Room full hai, game chal raha hai.' });
    joinSeat(socket, room, 'b', name, token);
    startIfReady(room);
  });

  socket.on('cancelWait', () => {
    leaveQueue(socket);
    const room = rooms.get(socket.data.room || '');
    if (room && !room.started) { rooms.delete(room.code); socket.leave(room.code); socket.data.room = null; }
    /* Game chal raha ho to seat/room mat todo: warna rtc signaling relay
       aur disconnect notice dono band ho jate hain. Wapas aane par rejoin
       wahi seat sambhal lega. */
  });

  socket.on('rejoin', ({ code, token } = {}) => {
    const room = rooms.get(String(code || ''));
    if (!room || !token) return;
    for (const c of ['w', 'b']) {
      const p = room.players[c];
      if (p && p.token === token) {
        if (p.timer) clearTimeout(p.timer);
        p.id = socket.id; p.connected = true;
        socket.join(room.code); socket.data.room = room.code; socket.data.color = c;
        socket.emit('matched', { code: room.code, color: c, opponent: room.players[c === 'w' ? 'b' : 'w']?.name || '', state: payload(room), rejoined: true });
        io.to(room.code).emit('gameState', payload(room));
        return;
      }
    }
  });

  socket.on('ready', () => {
    const room = rooms.get(socket.data.room || '');
    if (!room || !room.started || room.over) return;
    const color = seatOf(room, socket);
    if (!color) return;
    room.ready[color] = true;
    io.to(room.code).emit('opponentReady', { by: color });
    if (room.ready.w && room.ready.b) beginChess(room);
  });

  socket.on('move', ({ from, to, promo } = {}) => {
    const room = rooms.get(socket.data.room || '');
    if (!room || !room.started || room.over) return;
    const color = seatOf(room, socket);
    if (!room.begun || Date.now() < room.beginAt) return socket.emit('moveRejected', { msg: 'Ready 3-2-1 countdown chal raha hai…' });
    if (!color || room.state.turn !== color) return socket.emit('moveRejected', { msg: 'Abhi tumhari chaal nahi hai.' });
    const legal = C.legalMoves(room.state);
    const m = legal.find(x => x.from === from && x.to === to &&
      (!x.promo || (promo && x.promo.toUpperCase() === String(promo).toUpperCase())));
    if (!m) return socket.emit('moveRejected', { msg: 'Ye chaal galat hai.' });
    applyMove(room, m, false);
  });

  socket.on('resign', () => {
    const room = rooms.get(socket.data.room || '');
    if (!room || !room.started || room.over) return;
    const color = seatOf(room, socket);
    if (color) endGame(room, color === 'w' ? 'black-wins-resign' : 'white-wins-resign');
  });

  socket.on('rematch', () => {
    const room = rooms.get(socket.data.room || '');
    if (!room || !room.over) return;
    const color = seatOf(room, socket);
    if (!color) return;
    room.rematch[color] = true;
    io.to(room.code).emit('rematchOffer', { by: color });
    if (room.rematch.w && room.rematch.b) {
      const w = room.players.w, b = room.players.b;
      room.players.w = b; room.players.b = w;               // rang badal jayenge
      room.state = C.parseFEN(C.START_FEN);
      room.history = []; room.historyUCI = []; room.posCounts = {};
      room.posCounts[posKey(room.state)] = 1;
      room.over = false; room.result = null; room.lastMove = null; room.rematch = {};
      room.lastAutoMove = null;
      room.timeouts = { w: 0, b: 0 };   // rematch par ginti zero
      room.begun = false; room.beginAt = 0; room.ready = { w: false, b: false };
      armReadyFallback(room, beginChess); // ready 3-2-1 ke baad timer shuru
      for (const c of ['w', 'b']) {
        const p = room.players[c];
        const s = io.sockets.sockets.get(p.id);
        if (s) s.data.color = c;
        io.to(p.id).emit('matched', { code: room.code, color: c, opponent: room.players[c === 'w' ? 'b' : 'w'].name, state: payload(room), rematch: true });
      }
    }
  });


  /* ---- Pool online / dost room ---- */
  socket.on('poolFindMatch', ({ name, token } = {}) => {
    clearOtherGameSeats(socket, 'pool'); poolLeaveQueue(socket);
    if (poolWaiting && poolWaiting.socket.connected && poolWaiting.socket.id !== socket.id) {
      const other = poolWaiting; poolWaiting = null;
      const room = makePoolRoom();
      const first = Math.random() < 0.5 ? 0 : 1;
      poolJoinSeat(other.socket, room, first, other.name, other.token);
      poolJoinSeat(socket, room, 1 - first, name, token);
      poolStartIfReady(room);
    } else {
      poolWaiting = { socket, name: cleanName(name), token: token || '' };
      socket.emit('poolWaiting', { msg: 'Pool player ka wait ho raha hai…' });
    }
  });
  socket.on('poolCreateRoom', ({ name, token } = {}) => {
    clearOtherGameSeats(socket, 'pool'); poolLeaveQueue(socket);
    const room = makePoolRoom();
    poolJoinSeat(socket, room, 0, name, token);
    socket.emit('poolRoomCreated', { code: room.code });
  });
  socket.on('poolJoinRoom', ({ code, name, token } = {}) => {
    clearOtherGameSeats(socket, 'pool'); poolLeaveQueue(socket);
    const room = poolRooms.get(String(code || '').trim());
    if (!room) return socket.emit('poolJoinError', { msg: 'Pool room nahi mila. Code check karo.' });
    if (room.players[1]) return socket.emit('poolJoinError', { msg: 'Pool room full hai.' });
    poolJoinSeat(socket, room, 1, name, token);
    poolStartIfReady(room);
  });
  socket.on('poolCancelWait', () => {
    poolLeaveQueue(socket);
    const room = poolRooms.get(socket.data.poolRoom || '');
    if (room && !room.started) { poolRooms.delete(room.code); socket.leave('pool:' + room.code); socket.data.poolRoom = null; }
  });
  socket.on('poolRejoin', ({ code, token } = {}) => {
    const room = poolRooms.get(String(code || ''));
    if (!room || !token) return;
    for (let i = 0; i < 2; i++) {
      const p = room.players[i];
      if (p && p.token === token) {
        if (p.timer) clearTimeout(p.timer);
        p.id = socket.id; p.connected = true;
        socket.join('pool:' + room.code); socket.data.poolRoom = room.code; socket.data.poolSeat = i;
        socket.emit('poolMatched', { code: room.code, seat: i, opponent: room.players[1 - i]?.name || '', state: poolPayload(room), rejoined: true });
        io.to('pool:' + room.code).emit('poolState', poolPayload(room));
        return;
      }
    }
  });
  socket.on('poolReady', () => {
    const room = poolRooms.get(socket.data.poolRoom || '');
    if (!room || !room.started || room.state.over) return;
    const seat = poolSeatOf(room, socket);
    if (seat < 0) return;
    room.ready[seat] = true;
    io.to('pool:' + room.code).emit('poolOpponentReady', { by: seat });
    if (room.ready[0] && room.ready[1]) beginPool(room);
  });
  socket.on('poolShoot', ({ angle, power, cuePos } = {}) => {
    const room = poolRooms.get(socket.data.poolRoom || '');
    if (!room || !room.started || room.state.over) return;
    const seat = poolSeatOf(room, socket);
    if (!room.begun || Date.now() < room.beginAt) return socket.emit('poolRejected', { msg: 'Ready 3-2-1 countdown chal raha hai…' });
    if (seat < 0 || room.state.turn !== seat) return socket.emit('poolRejected', { msg: 'Abhi tumhari baari nahi hai.' });
    const before = Pool.clone(room.state);
    const res = Pool.shoot(room.state, seat, Number(angle), Number(power), cuePos);
    if (!res.ok) return socket.emit('poolRejected', { msg: res.msg });
    room.state = res.state;
    io.to('pool:' + room.code).emit('poolShot', {
      by: seat, angle: Number(angle), power: Number(power), cuePos: cuePos || null,
      before, pocketed: res.pocketed, foul: res.foul, state: poolPayload(room)
    });
  });
  socket.on('poolResign', () => {
    const room = poolRooms.get(socket.data.poolRoom || '');
    if (!room || !room.started || room.state.over) return;
    const seat = poolSeatOf(room, socket);
    if (seat < 0) return;
    room.state.over = true; room.state.winner = 1 - seat;
    room.state.message = 'Haar maan li.';
    io.to('pool:' + room.code).emit('poolState', poolPayload(room));
  });
  socket.on('poolRematch', () => {
    const room = poolRooms.get(socket.data.poolRoom || '');
    if (!room || !room.state.over) return;
    const seat = poolSeatOf(room, socket);
    if (seat < 0) return;
    room.rematch[seat] = true;
    io.to('pool:' + room.code).emit('poolRematchOffer', { by: seat });
    if (room.rematch[0] && room.rematch[1]) {
      room.players.reverse();
      room.state = Pool.newGame(); room.rematch = [false, false];
      room.begun = false; room.beginAt = 0; room.ready = [false, false];
      armReadyFallback(room, beginPool);
      for (let i = 0; i < 2; i++) {
        const s2 = io.sockets.sockets.get(room.players[i].id);
        if (s2) s2.data.poolSeat = i;
        io.to(room.players[i].id).emit('poolMatched', {
          code: room.code, seat: i, opponent: room.players[1 - i].name,
          state: poolPayload(room), rematch: true
        });
      }
    }
  });

  /* ---- Metro Dash online / dost room ---- */
  socket.on('metroFindMatch', ({ name, token } = {}) => {
    clearOtherGameSeats(socket, 'metro'); metroLeaveQueue(socket);
    if (metroWaiting && metroWaiting.socket.connected && metroWaiting.socket.id !== socket.id) {
      const other = metroWaiting; metroWaiting = null;
      const room = makeMetroRoom();
      const first = Math.random() < 0.5 ? 0 : 1;
      metroJoinSeat(other.socket, room, first, other.name, other.token);
      metroJoinSeat(socket, room, 1 - first, name, token);
      metroStartIfReady(room);
    } else {
      metroWaiting = { socket, name: cleanName(name), token: token || '' };
      socket.emit('metroWaiting', { msg: 'Metro player ka wait ho raha hai…' });
    }
  });
  socket.on('metroCreateRoom', ({ name, token } = {}) => {
    clearOtherGameSeats(socket, 'metro'); metroLeaveQueue(socket);
    const room = makeMetroRoom();
    metroJoinSeat(socket, room, 0, name, token);
    socket.emit('metroRoomCreated', { code: room.code });
  });
  socket.on('metroJoinRoom', ({ code, name, token } = {}) => {
    clearOtherGameSeats(socket, 'metro'); metroLeaveQueue(socket);
    const room = metroRooms.get(String(code || '').trim());
    if (!room) return socket.emit('metroJoinError', { msg: 'Metro room nahi mila. Code check karo.' });
    if (room.players[1]) return socket.emit('metroJoinError', { msg: 'Metro room full hai.' });
    metroJoinSeat(socket, room, 1, name, token);
    metroStartIfReady(room);
  });
  socket.on('metroCancelWait', () => {
    metroLeaveQueue(socket);
    const room = metroRooms.get(socket.data.metroRoom || '');
    if (room && !room.started) { metroRooms.delete(room.code); socket.leave('metro:' + room.code); socket.data.metroRoom = null; }
  });
  socket.on('metroRejoin', ({ code, token } = {}) => {
    const room = metroRooms.get(String(code || ''));
    if (!room || !token) return;
    for (let i = 0; i < 2; i++) {
      const p = room.players[i];
      if (p && p.token === token) {
        if (p.timer) clearTimeout(p.timer);
        p.id = socket.id; p.connected = true;
        socket.join('metro:' + room.code); socket.data.metroRoom = room.code; socket.data.metroSeat = i;
        socket.emit('metroMatched', { code: room.code, seat: i, opponent: room.players[1 - i]?.name || '', state: metroPayload(room), rejoined: true });
        io.to('metro:' + room.code).emit('metroState', metroPayload(room));
        return;
      }
    }
  });
  socket.on('metroReady', () => {
    const room = metroRooms.get(socket.data.metroRoom || '');
    if (!room || !room.started || room.over) return;
    const seat = metroSeatOf(room, socket);
    if (seat < 0) return;
    room.ready[seat] = true;
    if (room.ready[0] && room.ready[1]) { room.ready = [false, false]; metroBeginRace(room); }
  });
  socket.on('metroProgress', ({ score, distance, coins, over } = {}) => {
    const room = metroRooms.get(socket.data.metroRoom || '');
    if (!room || !room.started || room.over) return;
    const seat = metroSeatOf(room, socket);
    if (seat < 0) return;
    const p = room.players[seat];
    if (p.finished) return;
    const num = v => Math.max(0, Math.min(10000000, Math.floor(Number(v) || 0)));
    p.score = Math.max(p.score, num(score));
    p.distance = Math.max(p.distance, num(distance));
    p.coins = Math.max(p.coins, num(coins));
    if (over) p.finished = true;
    socket.to('metro:' + room.code).emit('metroOpponent', {
      score: p.score, distance: p.distance, coins: p.coins, finished: p.finished
    });
    if (room.players[0].finished && room.players[1].finished) metroFinish(room);
  });
  socket.on('metroRematch', () => {
    const room = metroRooms.get(socket.data.metroRoom || '');
    if (!room || !room.over) return;
    const seat = metroSeatOf(room, socket);
    if (seat < 0) return;
    room.rematch[seat] = true;
    io.to('metro:' + room.code).emit('metroRematchOffer', { by: seat });
    if (room.rematch[0] && room.rematch[1]) metroBeginRace(room);
  });

  // WebRTC mic signaling — sirf usi room ke dusre player ko
  for (const ev of ['rtc-offer', 'rtc-answer', 'rtc-ice', 'rtc-ready', 'rtc-restart', 'rtc-bye']) {
    socket.on(ev, data => {
      /* Client game tag bhejta hai — signal sirf usi game ke room me
         jaye, purane game ke room me kabhi nahi (metro mic bug). */
      const game = data && data.game;
      if (game === 'metro' || (!game && socket.data.metroRoom && !socket.data.room && !socket.data.poolRoom)) {
        const mroom = metroRooms.get(socket.data.metroRoom || '');
        if (mroom && metroSeatOf(mroom, socket) >= 0) socket.to('metro:' + mroom.code).emit(ev, data || {});
        return;
      }
      if (game === 'pool' || (!game && socket.data.poolRoom && !socket.data.room)) {
        const proom = poolRooms.get(socket.data.poolRoom || '');
        if (proom && poolSeatOf(proom, socket) >= 0) socket.to('pool:' + proom.code).emit(ev, data || {});
        return;
      }
      if (game === 'chess' || !game) {
        const room = rooms.get(socket.data.room || '');
        if (room && seatOf(room, socket)) { socket.to(room.code).emit(ev, data || {}); return; }
        if (game) return;
        const proom = poolRooms.get(socket.data.poolRoom || '');
        if (proom && poolSeatOf(proom, socket) >= 0) { socket.to('pool:' + proom.code).emit(ev, data || {}); return; }
        const mroom = metroRooms.get(socket.data.metroRoom || '');
        if (mroom && metroSeatOf(mroom, socket) >= 0) socket.to('metro:' + mroom.code).emit(ev, data || {});
      }
    });
  }

  socket.on('disconnect', () => {
    leaveQueue(socket);
    poolLeaveQueue(socket);
    metroLeaveQueue(socket);
    const mroom = metroRooms.get(socket.data.metroRoom || '');
    if (mroom) {
      const mseat = metroSeatOf(mroom, socket);
      if (mseat >= 0) {
        const mp = mroom.players[mseat];
        mp.connected = false;
        if (!mroom.started) metroRooms.delete(mroom.code);
        else {
          io.to('metro:' + mroom.code).emit('metroOpponentLeft', { msg: 'Dost ka connection gaya, 60 second wait karo…' });
          io.to('metro:' + mroom.code).emit('metroState', metroPayload(mroom));
          if (!mroom.over) {
            mp.timer = setTimeout(() => {
              if (!mp.connected && !mroom.over) {
                mp.finished = true;
                if (mroom.players[1 - mseat].finished) metroFinish(mroom);
                else { mroom.over = true; mroom.winner = 1 - mseat;
                  if (mroom.raceTimer) clearTimeout(mroom.raceTimer);
                  io.to('metro:' + mroom.code).emit('metroResult', metroPayload(mroom)); }
              }
            }, GRACE_MS);
          }
        }
      }
    }
    const proom = poolRooms.get(socket.data.poolRoom || '');
    if (proom) {
      const pseat = poolSeatOf(proom, socket);
      if (pseat >= 0) {
        const pp = proom.players[pseat];
        pp.connected = false;
        if (!proom.started) poolRooms.delete(proom.code);
        else {
          io.to('pool:' + proom.code).emit('poolOpponentLeft', { msg: 'Dost ka connection gaya, 60 second wait karo…' });
          io.to('pool:' + proom.code).emit('poolState', poolPayload(proom));
          if (!proom.state.over) {
            pp.timer = setTimeout(() => {
              if (!pp.connected && !proom.state.over) {
                proom.state.over = true; proom.state.winner = 1 - pseat;
                proom.state.message = 'Dost ka connection gaya.';
                io.to('pool:' + proom.code).emit('poolState', poolPayload(proom));
              }
            }, GRACE_MS);
          }
        }
      }
    }
    const room = rooms.get(socket.data.room || '');
    if (!room) return;
    const color = seatOf(room, socket);
    if (!color) return;
    const p = room.players[color];
    p.connected = false;
    if (!room.started) { rooms.delete(room.code); return; }
    io.to(room.code).emit('opponentLeft', { msg: 'Dost ka connection gaya, 60 second wait karo…' });
    io.to(room.code).emit('gameState', payload(room));
    if (!room.over) {
      p.timer = setTimeout(() => {
        if (!p.connected && !room.over) endGame(room, color === 'w' ? 'black-wins-disconnect' : 'white-wins-disconnect');
      }, GRACE_MS);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('RTF PRO LEAGUE chal raha hai port ' + PORT));
