'use strict';
/* Metro Dash test: lobby/screen wiring, key+revive hata hua, online 1v1
   race (matchmaking, room code, countdown start, coin progress, crash,
   coins se jeet, rematch, mic relay). Server asal me chala kar do
   socket client se khelta hai. */
const assert = require('assert');
const fs = require('fs');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
let pass = 0;
function ok(cond, msg) { assert(cond, msg); pass++; console.log('✅', msg); }

/* --- File wiring --- */
const idx = fs.readFileSync('public/index.html', 'utf8');
ok(idx.includes('id="pickMetro"') && idx.includes('id="metroCards"'), 'lobby me Metro Dash chunav + cards');
ok(idx.includes('id="cardMetroFree"') && idx.includes('id="cardMetroOnline"') && idx.includes('id="cardMetroFriend"'),
  'Metro: Free Play + 1v1 Online + Dost Room cards');
ok(idx.includes('id="metroFrame"') && idx.includes("f.setAttribute('src', 'metro.html')"),
  'metro.html iframe lazy-load hota hai');
ok(idx.includes('__metroBackToLobby') && idx.includes('metroWrap'), 'metro back-to-lobby wiring');
ok(idx.includes('jiske zyada coin'), 'screen par coin-jeet ka rule likha hai');

const metro = fs.readFileSync('public/metro.html', 'utf8');
ok(!metro.includes('revive') && !metro.includes('REVIVE'), 'metro: revive system hata diya');
ok(!metro.includes('keysCount') && !metro.includes('addKey') && !metro.includes('🔑'),
  'metro: key system hata diya');
ok(metro.includes('window.__metro=') && metro.includes('startVersus'), 'metro bridge (stats/startVersus) hai');
ok(metro.includes('if(versus&&!versusGo)return;'), '1v1 me akela RUN dabane se start nahi hota');
ok(metro.includes('if(versus)return; /* 1v1 race me pause nahi */'), '1v1 me pause band hai');

const PORT = 3461, URL = 'http://localhost:' + PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));
function once(sock, ev, ms = 6000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms);
    sock.once(ev, d => { clearTimeout(t); res(d); });
  });
}

(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT }, stdio: 'pipe' });
  try {
    await wait(900);
    const health = await (await fetch(URL + '/health')).json();
    ok(health.version === 14 && health.games.includes('metro'), 'health v14, games me metro');
    const page = await (await fetch(URL + '/metro.html')).text();
    ok(page.includes('Metro Dash 3D'), 'metro.html server se mil raha hai');

    /* --- matchmaking race --- */
    const a = io(URL), b = io(URL);
    await Promise.all([once(a, 'connect'), once(b, 'connect')]);
    a.emit('metroFindMatch', { name: 'ELON', token: 'mtokA' });
    const w = await once(a, 'metroWaiting');
    ok(!!w.msg, 'pehla metro player wait queue me');
    b.emit('metroFindMatch', { name: 'Dost', token: 'mtokB' });
    const [ma, mb] = await Promise.all([once(a, 'metroMatched'), once(b, 'metroMatched')]);
    ok(ma.seat !== mb.seat && ma.code === mb.code, 'metro match mila, seat alag');
    ok(ma.opponent === 'Dost' && mb.opponent === 'ELON', 'metro opponent naam sahi');

    /* mic signaling relay metro room me */
    const rtcP = once(b, 'rtc-offer');
    a.emit('rtc-offer', { sid: 'test', desc: { type: 'offer', sdp: 'x' } });
    const rtc = await rtcP;
    ok(rtc.sid === 'test', 'metro room me mic signaling relay hota hai');

    /* dono ready -> countdown start, same seed */
    a.emit('metroReady'); b.emit('metroReady');
    const [sa, sb] = await Promise.all([once(a, 'metroStart'), once(b, 'metroStart')]);
    ok(sa.seed === sb.seed && sa.startAt > Date.now(), 'dono ko ek saath countdown + same seed mila');
    ok(sa.raceMs === 180000, 'race ki had 3 minute hai');

    /* progress relay: A ke coin B ko dikhe */
    const oppP = once(b, 'metroOpponent');
    a.emit('metroProgress', { score: 500, distance: 300, coins: 25, over: false });
    const opp = await oppP;
    ok(opp.coins === 25 && opp.score === 500, 'dost ke coin/score live relay hote hain');

    /* A crash (score zyada par coin kam), B crash (coin zyada) -> B jeeta */
    a.emit('metroProgress', { score: 9000, distance: 2000, coins: 30, over: true });
    const resP = Promise.all([once(a, 'metroResult'), once(b, 'metroResult')]);
    b.emit('metroProgress', { score: 1000, distance: 800, coins: 45, over: true });
    const [ra, rb] = await resP;
    ok(ra.winner === mb.seat && rb.winner === mb.seat,
      'jeet coins se hui (45 coin wala jeeta, 9000 score wala nahi)');
    ok(ra.coins[ma.seat] === 30 && ra.coins[mb.seat] === 45, 'result me dono ke coin sahi');

    /* rematch: dono haan -> nayi race start */
    a.emit('metroRematch');
    const offer = await once(b, 'metroRematchOffer');
    ok(offer.by === ma.seat, 'rematch offer dost ko gaya');
    const start2P = Promise.all([once(a, 'metroStart'), once(b, 'metroStart')]);
    b.emit('metroRematch');
    const [s2a] = await start2P;
    ok(s2a.seed !== undefined, 'rematch par nayi race countdown shuru');
    a.close(); b.close();

    /* --- room code dost ke saath --- */
    const c = io(URL), d = io(URL);
    await Promise.all([once(c, 'connect'), once(d, 'connect')]);
    c.emit('metroCreateRoom', { name: 'ELON', token: 'mtokC' });
    const created = await once(c, 'metroRoomCreated');
    ok(/^\d{6}$/.test(created.code), 'metro room code 6-digit mila: ' + created.code);
    d.emit('metroJoinRoom', { code: '000000', name: 'Galat', token: 'x' });
    const err = await once(d, 'metroJoinError');
    ok(!!err.msg, 'galat code par join error');
    d.emit('metroJoinRoom', { code: created.code, name: 'Dost', token: 'mtokD' });
    const [mc, md] = await Promise.all([once(c, 'metroMatched'), once(d, 'metroMatched')]);
    ok(mc.seat === 0 && md.seat === 1, 'room code se dost join ho gaya');
    c.close(); d.close();

    console.log('\nMetro test: ' + pass + ' pass');
  } finally {
    srv.kill();
  }
})().catch(e => { console.error(e); process.exit(1); });
