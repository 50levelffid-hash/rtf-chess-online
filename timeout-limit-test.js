'use strict';
/* 4 timeout = haar test: dono chaal na chalein, timer 350ms.
   Sequence: w1 b1 w2 b2 w3 b3 (6 auto chaal), phir w ka 4th
   timeout — auto chaal nahi, kaala jeeta. Ginti har state me aaye. */
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const PORT = 3459, URL = 'http://localhost:' + PORT, TIMER = 350;
const wait = ms => new Promise(r => setTimeout(r, ms));
function once(sock, ev, ms = 8000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms);
    sock.once(ev, d => { clearTimeout(t); res(d); });
  });
}
let pass = 0;
function ok(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); pass++; console.log('✅', msg); }

(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, MOVE_TIMER_MS: String(TIMER), MATCH_COUNTDOWN_MS: '300' }, stdio: 'pipe' });
  try {
    await wait(900);
    const health = await (await fetch(URL + '/health')).json();
    ok(health.version === 15 && health.timeoutLimit === 4, 'health v15, timeoutLimit 4');

    const a = io(URL), b = io(URL);
    await Promise.all([once(a, 'connect'), once(b, 'connect')]);
    a.emit('createRoom', { name: 'Host', token: 'tokLA' });
    const rc = await once(a, 'roomCreated');
    const joinP = Promise.all([once(a, 'matched'), once(b, 'matched')]);
    b.emit('joinRoom', { code: rc.code, name: 'Guest', token: 'tokLB' });
    const [ma] = await joinP;
    ok(ma.state.timeouts.w === 0 && ma.state.timeouts.b === 0, 'shuruaat me ginti 0/4 dono ki');
    a.emit('ready'); b.emit('ready');

    const end = await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('game end timeout')), 15000);
      b.on('gameState', d => { if (d.over) { clearTimeout(t); res(d); } });
    });
    ok(end.result === 'black-wins-timeouts', 'safed ke 4 timeout par kaala jeeta: ' + end.result);
    ok(end.timeouts.w === 4 && end.timeouts.b === 3, 'ginti safed 4/4, kaala 3/4');
    ok(end.history.length === 6, '4th timeout par auto chaal nahi lagi (kul 6 chaal)');
    ok(end.timer.active === false, 'haar ke baad timer band');

    /* Rematch: ginti zero, rang badle */
    const remP = Promise.all([once(a, 'matched'), once(b, 'matched')]);
    a.emit('rematch'); b.emit('rematch');
    const [rma, rmb] = await remP;
    ok(rma.state.timeouts.w === 0 && rma.state.timeouts.b === 0, 'rematch par ginti zero');
    ok(rma.color === 'b' && rmb.color === 'w', 'rematch par rang badle');

    a.close(); b.close();
    console.log('\nTIMEOUT-LIMIT SAB TEST PASS (' + pass + ')');
  } finally { srv.kill(); }
})().catch(e => { console.error(e.message); process.exit(1); });
