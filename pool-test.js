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

/* Full power shot: cue poori table paar jaakar rack ko lage.
   (ELON ki shikayat: full par bhi ball dusri ball tak nahi ja rahi thi —
   wajah UI me slider reset thi, engine nahi.) */
r = P.shoot(P.newGame(), 0, 0, 1);
ok(r.firstContact !== null, 'full power break: cue rack tak pahuncha, pehla ball laga: ' + r.firstContact);
const fs = require('fs');
for (const f of ['public/pool-ui.js', 'public/index.html']) {
  const src = fs.readFileSync(f, 'utf8');
  ok(!src.includes('let v = 5;'), f + ': SHOT dabane par power slider reset nahi hota');
  ok(src.includes("Math.max(5, Math.min(100, +$('poolPower').value"), f + ': charging slider wali taakat se shuru hota hai');
}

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

/* 8-ball jeet; jaldi 8 = haar nahi, foul + dusre ko ball-in-hand */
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
ok(r.pocketed.includes(8) && !r.state.over && r.state.winner === null,
  'jaldi 8 pocket = haar nahi, game jaari');
ok(!!r.foul && /foul/i.test(r.foul) && r.state.ballInHand && r.state.turn === 1,
  'jaldi 8 = foul, dusre ko ball-in-hand: ' + r.foul);
const e2r = r.state.balls.find(b => b.n === 8);
ok(!e2r.pocketed && e2r.x > 45 && e2r.x < P.W - 45 && e2r.y > 45 && e2r.y < P.H - 45,
  '8-ball wapas table par rakha gaya: ' + Math.round(e2r.x) + ',' + Math.round(e2r.y));
ok(r.state.balls.every(b => b.n === 8 || b.pocketed ||
  Math.hypot(b.x - e2r.x, b.y - e2r.y) >= P.R * 2),
  'wapas rakha 8-ball kisi ball se takra nahi raha');
/* Ball-in-hand: dusra cue poori table me kahin bhi rakh kar maar sakta hai */
const placed = { x: 700, y: 360 };
r = P.shoot(r.state, 1, Math.PI, 0.35, placed);
ok(r.ok, 'ball-in-hand: dusre ne cue door kone me rakh kar shot mara');
/* AI ko ball-in-hand mile to wo bhi cue sahi jagah rakhta hai */
s = P.newGame(); s.groups = ['solid', 'stripe']; s.turn = 1; s.ballInHand = true;
s.balls.forEach(b => { if (b.n !== 0 && b.n !== 10) b.pocketed = true; });
const ten = s.balls.find(b => b.n === 10); ten.x = 720; ten.y = 80;
const aiPos = P.aiCuePos(s, 1);
ok(aiPos.x > 45 && aiPos.x < P.W - 45 && Math.hypot(aiPos.x - ten.x, aiPos.y - ten.y) > P.R * 2,
  'AI ball-in-hand: cue target ke peeche rakha ' + Math.round(aiPos.x) + ',' + Math.round(aiPos.y));

/* AI teeno level shot deta hai, hard ka nishana easy se pakka */
for (const lvl of ['easy', 'normal', 'hard']) {
  const shot = P.aiShot(P.newGame(), 0, lvl, () => 0.5);
  ok(isFinite(shot.angle) && shot.power > 0 && shot.power <= 1, 'AI ' + lvl + ' shot taiyaar');
}
const hard = P.aiShot(P.newGame(), 0, 'hard', () => 0.5);
const easy = P.aiShot(P.newGame(), 0, 'easy', () => 0.99);
ok(Math.abs(easy.angle - hard.angle) > 0.01, 'easy AI hard se zyada galti karta hai');

/* Awaaz event: cue, goti-goti takkar, rail/pocket — frame ke saath */
r = P.shoot(P.newGame(), 0, 0, 1);
ok(Array.isArray(r.events) && r.events[0].type === 'cue' && r.events[0].f === 0,
  'awaaz: shot shuru me cue lagne ka event');
ok(r.events.some(e => e.type === 'ball' && e.v > 0.1),
  'awaaz: goti par goti lagne ka event, taakat ke saath');
ok(r.events.every((e, i) => e.v >= 0 && e.v <= 1 && (i === 0 || e.f >= r.events[i - 1].f)),
  'awaaz: event frame kram me, taakat 0..1');
ok(r.events.length < 240, 'awaaz: event ginti seema me (' + r.events.length + ')');

/* UI: arrow speed kam + sirf apni dalni-wali ball number ke saath,
   AI/opponent ki ball meri screen par nahi dikhegi.
   Dono file (pool-ui.js aur index.html inline copy) sync honi chahiye. */
for (const f of ['public/pool-ui.js', 'public/index.html']) {
  const src = fs.readFileSync(f, 'utf8');
  ok(src.includes('Math.min(0.036, 0.006 + n * 0.0014)') && !src.includes('Math.min(0.055'),
    f + ': < > arrow speed kam (max 0.036 rad/step)');
  ok(src.includes('renderTargets') && src.includes('poolTarget') && src.includes('Dalni hai'),
    f + ': apni dalni-wali ball number ke saath dikhti hai');
  ok(src.includes('mySeat()') && src.includes('Uski ball uski screen par dikhegi'),
    f + ': opponent/AI ki ball meri screen par chhupi, uski screen par dikhegi');
  ok(src.includes('playPoolSound(events[ei].type, events[ei].v)'),
    f + ': takkar frame par pool awaaz bajti hai');
}
{
  const html = fs.readFileSync('public/index.html', 'utf8');
  ok(html.includes('function playPoolSound(type,v)') && html.includes("type==='ball'"),
    'index.html: goti takkar ki awaaz wala function hai');
  ok(html.includes('<title>RTF PRO LEAGUE') && html.includes('<h1>RTF PRO LEAGUE</h1>'),
    'index.html: screen par RTF PRO LEAGUE naam hai');
}
{
  const html = fs.readFileSync('public/index.html', 'utf8');
  ok(html.includes('id="poolTarget0"') && html.includes('id="poolTarget1"'),
    'index.html: pool target patti dono taraf (chess app me set)');
  ok(html.includes('id="pickPool"') && html.includes('id="poolCards"') && html.includes('id="poolWrap"'),
    'index.html: lobby me Chess/Pool chunav + pool screen set hai');
}

/* --- Online server test --- */
const PORT = 3199;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT), MATCH_COUNTDOWN_MS: '300' }, stdio: 'pipe' });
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
  ok(health.version === 15 && health.games.includes('pool'), 'health v15 RTF PRO LEAGUE, chess+pool');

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
  const pmsP = Promise.all([once(a, 'poolMatchStart'), once(b, 'poolMatchStart')]);
  a.emit('poolReady'); b.emit('poolReady');
  const [pmsa] = await pmsP;
  ok(pmsa.startAt > Date.now(), 'pool ready 3-2-1 countdown mila');
  await new Promise(r => setTimeout(r, Math.max(0, pmsa.startAt - Date.now()) + 60));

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
