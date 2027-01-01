'use strict';
/* 2-client test: matchmaking, server-validated moves, illegal move reject,
   room code join, rtc signaling relay, resign + rematch */
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const PORT = 3457, URL = 'http://localhost:' + PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));
function once(sock, ev, ms = 5000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms);
    sock.once(ev, d => { clearTimeout(t); res(d); });
  });
}
let pass = 0;
function ok(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); pass++; console.log('✅', msg); }

(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, MATCH_COUNTDOWN_MS: '300' }, stdio: 'pipe' });
  try {
    await wait(900);
    const health = await (await fetch(URL + '/health')).json();
    ok(health.status === 'ok' && health.app === 'rtf-pro-league', 'health ok');
    const ice = await (await fetch(URL + '/api/ice')).json();
    const turn = (ice.iceServers || []).find(s => String(s.urls).startsWith('turn:'));
    ok(!!turn && /staticauth\.openrelay\.metered\.ca/.test(turn.urls), '/api/ice TURN relay mila');
    ok(/^\d+:rtfchess$/.test(turn.username) && +turn.username.split(':')[0] > Math.floor(Date.now() / 1000), 'TURN username expiry:label format, future expiry');
    ok(ice.iceServers.some(s => String(s.urls).startsWith('turns:')), '/api/ice me turns (TLS) relay bhi hai');
    ok(/^[A-Za-z0-9+/]+={0,2}$/.test(turn.credential) && turn.credential.length >= 20, 'TURN credential HMAC base64 hai');

    // --- matchmaking ---
    const a = io(URL), b = io(URL);
    await Promise.all([once(a, 'connect'), once(b, 'connect')]);
    a.emit('findMatch', { name: 'ELON', token: 'tokA' });
    const w = await once(a, 'waiting');
    ok(!!w.msg, 'pehla player wait queue me');
    b.emit('findMatch', { name: 'Dost', token: 'tokB' });
    const [ma, mb] = await Promise.all([once(a, 'matched'), once(b, 'matched')]);
    ok(ma.color !== mb.color, 'match mila, rang alag (' + ma.color + '/' + mb.color + ')');
    ok(ma.opponent === 'Dost' && mb.opponent === 'ELON', 'opponent naam sahi');
    const white = ma.color === 'w' ? a : b, black = ma.color === 'w' ? b : a;

    // ready 3-2-1: dono ready -> matchStart countdown, usse pehle chaal band
    white.emit('move', { from: 52, to: 36 });
    const rej0 = await once(white, 'moveRejected');
    ok(/countdown/.test(rej0.msg), 'countdown se pehle chaal roki gayi');
    const msP = Promise.all([once(a, 'matchStart'), once(b, 'matchStart')]);
    a.emit('ready'); b.emit('ready');
    const [msa, msb] = await msP;
    ok(msa.startAt === msb.startAt && msa.startAt > Date.now(), 'dono ko ek hi ready countdown startAt mila');
    await wait(Math.max(0, msa.startAt - Date.now()) + 60);

    // illegal: black pehle chale
    black.emit('move', { from: 12, to: 28 }); // e7-e5, safed ki baari hai
    const rej = await once(black, 'moveRejected');
    ok(!!rej.msg, 'galat baari ki chaal server ne roki');

    // e4
    let gsP = once(b, 'gameState');
    white.emit('move', { from: 52, to: 36 }); // e2-e4
    let gs = await gsP;
    ok(gs.history[0] === 'e4' && gs.turn === 'b', 'e4 server par lagi, baari kaale ki');

    // illegal move: e5 ke baad safed ka pawn 3 ghar
    gsP = once(a, 'gameState');
    black.emit('move', { from: 12, to: 28 }); // e7-e5
    gs = await gsP;
    ok(gs.history[1] === 'e5', 'e5 lagi');
    white.emit('move', { from: 51, to: 27 }); // d2-d5 illegal (3 ghar)
    const rej2 = await once(white, 'moveRejected');
    ok(!!rej2.msg, 'illegal chaal (d2-d5) server ne roki');

    // rtc signaling relay
    const offerP = once(b, 'rtc-offer');
    a.emit('rtc-offer', { type: 'offer', sdp: 'fake' });
    const offer = await offerP;
    ok(offer.sdp === 'fake', 'mic rtc-offer dost tak gaya');
    for (const ev of ['rtc-answer', 'rtc-ice', 'rtc-ready', 'rtc-restart', 'rtc-bye']) {
      const p = once(b, ev);
      a.emit(ev, { type: ev, candidate: 'x' });
      const got = await p;
      ok(got.type === ev, 'mic ' + ev + ' dost tak gaya');
    }

    // resign + rematch
    gsP = once(a, 'gameState');
    black.emit('resign');
    gs = await gsP;
    ok(gs.over && gs.result === 'white-wins-resign', 'resign par safed jeeta');
    const remP = Promise.all([once(a, 'matched'), once(b, 'matched')]);
    a.emit('rematch'); b.emit('rematch');
    const [ra, rb] = await remP;
    ok(ra.color !== ma.color && ra.state.history.length === 0, 'rematch: rang badle, board naya');
    a.close(); b.close();

    // --- room code ---
    const c = io(URL), d = io(URL);
    await Promise.all([once(c, 'connect'), once(d, 'connect')]);
    c.emit('createRoom', { name: 'Host', token: 'tokC' });
    const rc = await once(c, 'roomCreated');
    ok(/^\d{6}$/.test(rc.code), 'room code mila: ' + rc.code);
    d.emit('joinRoom', { code: '000000', name: 'X', token: 'tokX' });
    const je = await once(d, 'joinError');
    ok(!!je.msg, 'galat code par error');
    const joinP = Promise.all([once(c, 'matched'), once(d, 'matched')]);
    d.emit('joinRoom', { code: rc.code, name: 'Guest', token: 'tokD' });
    const [mc, md] = await joinP;
    ok(mc.color === 'w' && md.color === 'b', 'room code se dost join, host safed');
    c.close(); d.close();

    console.log('\nSAB TEST PASS (' + pass + ')');
  } finally { srv.kill(); }
})().catch(e => { console.error(e.message); process.exit(1); });
