'use strict';
/* Pool test: engine rules + AI levels + online room/matchmaking/mic relay.
   Server asal me chala kar do socket client se khelta hai. */
const assert = require('assert');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const P = require('./public/pool.js');
let pass = 0;
function ok(cond, msg) { assert(cond, msg); pass++; console.log('✅', msg); }

/* --- Engine --- */
let s = P.newGame();
ok(s.balls.length === 16 && s.balls[0].n === 0, 'rack: cue + 15 ball');
ok(P.legalFirst(s, 0).length === 14, 'open table: 8 chhod kar sab legal');
let r = P.shoot(s, 0, 0, 0.95);
ok(r.ok && r.frames.length > 20, 'break shot chala, animation frames mile');
ok(r.state.balls.every(b => b.vx === 0 && b.vy === 0), 'shot ke baad sab ball ruke');
ok(!P.shoot(s, 1, 0, 0.5).ok, 'galat baari par shot reject');

/* Foul: cue seedha pocket ki taraf */
s = P.newGame();
s.balls.forEach(b => { if (b.n !== 0) { b.x = 600; b.y = 100 + b.n * 12; } });
r = P.shoot(s, 0, Math.atan2(28 - 225, 28 - 200), 0.8);
ok(!!r.foul && r.state.ballInHand && r.state.turn === 1, 'scratch/foul par dusre ko ball-in-hand: ' + r.foul);

/* Group assign + baari jaari */
s = P.newGame();
s.balls.forEach(b => { if (b.n !== 0) { b.pocketed = true; } });
const seven = s.balls.find(b => b.n === 7);
seven.pocketed = false; seven.x = 720; seven.y = 80;
s.balls[0].x = 620; s.balls[0].y = 140;
r = P.shoot(s, 0, P.aiShot(s, 0, 'hard', () => 0.5).angle, 0.6);
ok(r.pocketed.includes(7) && r.state.groups[0] === 'solid' && r.state.groups[1] === 'stripe',
  'pehla pocket: solid/stripe tay');
ok(r.state.turn === 0 && !r.foul, 'pocket par baari jaari');

/* 8-ball jeet aur jaldi 8 = haar */
s = P.newGame(); s.groups = ['solid', 'stripe'];
s.balls.forEach(b => { if (b.n >= 1 && b.n <= 7) b.pocketed = true; });
ok(P.remaining(s, 0) === 0 && P.legalFirst(s, 0).join() === '8', 'group khatm: sirf 8 legal');
const eight = s.balls.find(b => b.n === 8);
eight.x = 720; eight.y = 80; s.balls[0].x = 620; s.balls[0].y = 140;
s.balls.forEach(b => { if (b.n > 8) { b.x = 200; b.y = 60 + (b.n - 9) * 14; } });
r = P.shoot(s, 0, P.aiShot(s, 0, 'hard', () => 0.5).angle, 0.6);
ok(r.state.over && r.state.winner === 0, 'sahi time par 8 pocket = jeet');
s = P.newGame();
const e2 = s.balls.find(b => b.n === 8);
e2.x = 720; e2.y = 80; s.balls[0].x = 620; s.balls[0].y = 140;
s.balls.forEach(b => { if (b.n !== 0 && b.n !== 8) { b.x = 200; b.y = 50 + b.n * 11; } });
r = P.shoot(s, 0, Math.atan2(93 - 140, 707 - 620), 0.6);
ok(r.state.over && r.state.winner === 1, 'jaldi 8 pocket = haar');

/* AI teeno level shot deta hai, hard ka nishana easy se pakka */
for (const lvl of ['easy', 'normal', 'hard']) {
  const shot = P.aiShot(P.newGame(), 0, lvl, () => 0.5);
  ok(isFinite(shot.angle) && shot.power > 0 && shot.power <= 1, 'AI ' + lvl + ' shot taiyaar');
}
const hard = P.aiShot(P.newGame(), 0, 'hard', () => 0.5);
const easy = P.aiShot(P.newGame(), 0, 'easy', () => 0.99);
ok(Math.abs(easy.angle - hard.angle) > 0.01, 'easy AI hard se zyada galti karta hai');

/* --- Online server test --- */
const PORT = 3199;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
function client() { return io('http://127.0.0.1:' + PORT, { transports: ['websocket'] }); }
function once(sock, ev, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout ' + ev)), ms || 6000);
    sock.once(ev, d => { clearTimeout(t); resolve(d); });
  });
}
(async () => {
  await new Promise(res => server.stdout.once('data', res));
  const health = await (await fetch('http://127.0.0.1:' + PORT + '/health')).json();
  ok(health.version === 8 && health.games.includes('pool'), 'health v8, chess+pool');

  /* Dost room code */
  const a = client(), b = client();
  await Promise.all([once(a, 'connect'), once(b, 'connect')]);
  a.emit('poolCreateRoom', { name: 'ELON', token: 'tok-a' });
  const created = await once(a, 'poolRoomCreated');
  ok(/^\d{6}$/.test(created.code), 'pool room code mila: ' + created.code);
  const aMatched = once(a, 'poolMatched');
  b.emit('poolJoinRoom', { code: created.code, name: 'Dost', token: 'tok-b' });
  const [ma, mb] = await Promise.all([aMatched, once(b, 'poolMatched')]);
  ok(ma.seat === 0 && mb.seat === 1 && ma.opponent === 'Dost', 'dost room: dono seat mile');

  /* Galat baari reject, sahi shot dono ko gaya */
  b.emit('poolShoot', { angle: 0, power: 0.5 });
  const rej = await once(b, 'poolRejected');
  ok(!!rej.msg, 'online galat baari reject');
  const shotA = once(a, 'poolShot'), shotB = once(b, 'poolShot');
  a.emit('poolShoot', { angle: 0, power: 0.9 });
  const [sa, sb] = await Promise.all([shotA, shotB]);
  ok(sa.by === 0 && sb.state.state.shotCount === 1, 'online break shot dono phone gaya');

  /* Mic signaling pool room me relay */
  const rtc = once(b, 'rtc-offer');
  a.emit('rtc-offer', { desc: { type: 'offer', sdp: 'x' }, sid: 's1' });
  ok((await rtc).sid === 's1', 'pool room me mic signal relay');

  /* Matchmaking */
  const c = client(), d = client();
  await Promise.all([once(c, 'connect'), once(d, 'connect')]);
  c.emit('poolFindMatch', { name: 'C', token: 'tok-c' });
  await once(c, 'poolWaiting');
  const cMatched = once(c, 'poolMatched');
  d.emit('poolFindMatch', { name: 'D', token: 'tok-d' });
  const [mc, md] = await Promise.all([cMatched, once(d, 'poolMatched')]);
  ok(mc.seat !== md.seat && mc.code === md.code, 'pool matchmaking: jodi ban gayi');

  /* Resign + rematch */
  const turnSeat = sa.state.state.turn;
  const loser = turnSeat === 0 ? a : b;
  const stA = once(a, 'poolState');
  loser.emit('poolResign');
  const endState = await stA;
  ok(endState.over && endState.state.winner === 1 - turnSeat, 'pool resign par dusra jeeta');
  const remA = once(a, 'poolMatched'), remB = once(b, 'poolMatched');
  a.emit('poolRematch'); b.emit('poolRematch');
  const [ra, rb] = await Promise.all([remA, remB]);
  ok(ra.seat !== ma.seat && ra.state.state.shotCount === 0, 'rematch: seat badli, naya rack');

  [a, b, c, d].forEach(x => x.close());
  server.kill();
  console.log('pool-test: ' + pass + ' pass');
})().catch(e => { console.error(e); server.kill(); process.exit(1); });
