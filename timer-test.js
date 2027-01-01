'use strict';
/* 60s per-move timer test — MOVE_TIMER_MS chhota (900ms) karke:
   time khatm par medium bot auto chaal, dusre ka timer reset,
   manual chaal par timer reset, disconnect/reconnect par sync,
   game end par timer band (koi auto chaal nahi). */
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const C = require('./public/chess.js');
const PORT = 3458, URL = 'http://localhost:' + PORT, TIMER = 900;
const wait = ms => new Promise(r => setTimeout(r, ms));
function once(sock, ev, ms = 6000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms);
    sock.once(ev, d => { clearTimeout(t); res(d); });
  });
}
/* Agli gameState jisme history kam se kam n ho (beech wali chhod do) */
function stateWith(sock, n, ms = 6000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { sock.off('gameState', h); rej(new Error('timeout history>=' + n)); }, ms);
    function h(d) { if ((d.history || []).length >= n) { clearTimeout(t); sock.off('gameState', h); res(d); } }
    sock.on('gameState', h);
  });
}
let pass = 0;
function ok(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); pass++; console.log('✅', msg); }

(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, MOVE_TIMER_MS: String(TIMER), MATCH_COUNTDOWN_MS: '300' }, stdio: 'pipe' });
  try {
    await wait(900);
    const health = await (await fetch(URL + '/health')).json();
    ok(health.version === 15 && health.moveTimerMs === TIMER, 'health v15, test timer ' + TIMER + 'ms');

    const a = io(URL), b = io(URL);
    await Promise.all([once(a, 'connect'), once(b, 'connect')]);
    a.emit('createRoom', { name: 'Host', token: 'tokTA' });
    const rc = await once(a, 'roomCreated');
    const joinP = Promise.all([once(a, 'matched'), once(b, 'matched')]);
    b.emit('joinRoom', { code: rc.code, name: 'Guest', token: 'tokTB' });
    const [ma, mb] = await joinP;
    ok(ma.color === 'w' && mb.color === 'b', 'room join, host safed');
    ok(ma.state.timer && ma.state.timer.active === false, 'countdown ke time chess timer band hai');
    const msP = Promise.all([once(a, 'matchStart'), once(b, 'matchStart')]);
    const gs0P = new Promise(res => { const h = d => { if (d.timer && d.timer.active) { b.off('gameState', h); res(d); } }; b.on('gameState', h); });
    a.emit('ready'); b.emit('ready');
    const [msa] = await msP;
    ok(msa.startAt > Date.now(), 'ready par 3-2-1 countdown mila');
    const gs0 = await gs0P;
    const t0 = gs0.timer;
    ok(t0 && t0.active && t0.perMoveMs === TIMER && t0.turn === 'w', 'countdown ke baad timer active, safed ki baari');
    ok(t0.remainingMs > 0 && t0.remainingMs <= TIMER && t0.deadlineAt > t0.serverNow, 'deadline/remaining server se sync ke liye mila');

    /* Safed chaal nahi chalta — time khatm, medium bot auto chaal */
    const gs1 = await stateWith(b, 1);
    ok(gs1.history.length === 1 && gs1.turn === 'b', 'time khatm par auto chaal lagi: ' + gs1.history[0]);
    ok(gs1.autoMove && gs1.autoMove.color === 'w' && gs1.autoMove.san === gs1.history[0] && gs1.autoMove.by === 'medium-bot',
      'autoMove medium-bot ke naam se mark hai');
    ok(gs1.timeouts && gs1.timeouts.w === 1 && gs1.timeouts.b === 0 && gs1.timeoutLimit === 4, 'timeout ginti server par 1/4 dikhi');
    ok(gs1.timer.active && gs1.timer.turn === 'b' && gs1.timer.remainingMs > TIMER - 400,
      'dusre (kaale) ka timer reset hokar shuru');

    /* Kaala time ke andar khud chaal chale — timer safed ke liye reset */
    const st = C.parseFEN(gs1.fen);
    const legal = C.legalMoves(st);
    const mv = legal.find(m => !m.promo) || legal[0];
    const gs2P = stateWith(a, 2);
    b.emit('move', { from: mv.from, to: mv.to, promo: mv.promo ? mv.promo.toUpperCase() : undefined });
    const gs2 = await gs2P;
    ok(gs2.history.length === 2 && gs2.turn === 'w' && !gs2.autoMove, 'manual chaal lagi, autoMove saaf');
    ok(gs2.timer.active && gs2.timer.turn === 'w' && gs2.timer.remainingMs > TIMER - 400,
      'manual chaal ke baad safed ka timer reset');

    /* Disconnect + reconnect: timer server par chalta rahe, sync mile */
    a.close();
    await wait(350);
    const a2 = io(URL);
    await once(a2, 'connect');
    const reP = once(a2, 'matched');
    a2.emit('rejoin', { code: rc.code, token: 'tokTA' });
    const re = await reP;
    ok(re.state.timeouts.w === 1, 'reconnect par timeout ginti bani rahi');
    ok(re.rejoined && re.color === 'w' && re.state.history.length === 2, 'reconnect par wahi seat/game mila');
    ok(re.state.timer.active && re.state.timer.turn === 'w' &&
       re.state.timer.remainingMs > 0 && re.state.timer.remainingMs < TIMER - 150,
      'reconnect par ghata hua remaining sync mila (' + re.state.timer.remainingMs + 'ms)');

    /* Reconnect ke baad bhi time khatm par auto chaal (safed) */
    const gs3 = await stateWith(b, 3);
    ok(gs3.history.length === 3 && gs3.autoMove && gs3.autoMove.color === 'w' && gs3.turn === 'b',
      'reconnect ke baad bhi auto chaal lagi: ' + gs3.history[2]);

    /* Game end: resign — timer band, uske baad koi auto chaal nahi */
    let extraStates = 0;
    b.on('gameState', d => { if ((d.history || []).length > 3) extraStates++; });
    const endP = stateWith(b, 3);
    a2.emit('resign');
    const end = await endP;
    ok(end.over && end.result === 'black-wins-resign', 'resign par game khatm');
    ok(end.timer && end.timer.active === false && end.timer.remainingMs === 0, 'game end par timer band payload me');
    await wait(TIMER + 500);
    ok(extraStates === 0, 'game end ke baad koi auto chaal nahi aayi');

    /* Rematch: naya game, safed ka timer phir shuru */
    const remP = Promise.all([once(a2, 'matched'), once(b, 'matched')]);
    a2.emit('rematch'); b.emit('rematch');
    const [rma] = await remP;
    ok(rma.state.timeouts.w === 0 && rma.state.timeouts.b === 0, 'rematch par timeout ginti zero');
    ok(rma.state.history.length === 0, 'rematch par board naya');
    const rmsP = Promise.all([once(a2, 'matchStart'), once(b, 'matchStart')]);
    a2.emit('ready'); b.emit('ready');
    await rmsP;
    ok(true, 'rematch par bhi ready 3-2-1 countdown aaya');
    const gsR = await stateWith(b, 1);
    ok(gsR.autoMove && gsR.autoMove.color === 'w', 'rematch game me bhi auto chaal lagi: ' + gsR.history[0]);

    a2.close(); b.close();
    console.log('\nTIMER SAB TEST PASS (' + pass + ')');
  } finally { srv.kill(); }
})().catch(e => { console.error(e.message); process.exit(1); });
