'use strict';
/* Mock test: public/index.html ke asli voice hisse ko nakli
   RTCPeerConnection / DOM / socket par chalata hai.
   Check: safed hi offer kare, kaala sirf rtc-ready bheje,
   transceiver hamesha sendrecv (inactive m-line wala bug na ho),
   Mic On/Off par renegotiate offer na jaye, autoplay roke to
   unlock button dikhe, permission error screen par aaye. */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const start = html.indexOf('/* ---- Mic voice (WebRTC) ----');
const end = html.indexOf('/* ===== START:');
if (start < 0 || end < 0) throw new Error('voice section nahi mila');
const code = html.slice(start, end);
if (/recvonly/.test(code)) throw new Error('FAIL: recvonly ab bhi hai (inactive m-line bug)');
let pass = 0;
function ok(c, m) { if (!c) throw new Error('FAIL: ' + m); pass++; console.log('✅', m); }

function makeWorld(color, opts = {}) {
  const els = {};
  const mkEl = () => ({
    textContent: '', innerHTML: '', style: {}, classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    setAttribute() {},
    srcObject: null, paused: true, muted: false, volume: 0,
    play: opts.playFails ? async () => { throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' }); }
                         : async function () { this.paused = false; }
  });
  const emitted = [];
  const statuses = [];
  class FakeTrack {
    constructor(kind) { this.kind = kind; this.enabled = true; this.muted = true; }
    stop() { this.stopped = true; }
  }
  class FakePC {
    constructor(cfg) {
      this.cfg = cfg; this.signalingState = 'stable';
      this.connectionState = 'new'; this.iceConnectionState = 'new';
      this.remoteDescription = null; this.localDescription = null;
      this.transceivers = []; this.offers = 0; this.iceAdded = 0;
      FakePC.last = this; FakePC.instances.push(this);
    }
    addTransceiver(kind, init) {
      const tr = {
        direction: init.direction,
        receiver: { track: new FakeTrack(kind) },
        sender: { track: null, replaceTrack: async t => { tr.sender.track = t; } }
      };
      this.transceivers.push(tr);
      return tr;
    }
    getTransceivers() { return this.transceivers; }
    async createOffer(o) { this.offers++; this.lastOfferOpts = o; return { type: 'offer', sdp: 'fake-offer' }; }
    async createAnswer() { return { type: 'answer', sdp: 'fake-answer' }; }
    async setLocalDescription(d) {
      if (d && d.type === 'rollback') { this.signalingState = 'stable'; this.localDescription = null; return; }
      this.localDescription = d;
      this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
    }
    async setRemoteDescription(d) { this.remoteDescription = d; if (d.type === 'answer') this.signalingState = 'stable'; }
    async addIceCandidate() { this.iceAdded++; }
    close() { this.connectionState = 'closed'; }
  }
  const fakeStream = { getAudioTracks: () => [new FakeTrack('audio')], getTracks: () => [new FakeTrack('audio')] };
  FakePC.instances = [];
  const world = {
    els, emitted, statuses, FakePC,
    run: new Function(
      '$', 'socket', 'RTCPeerConnection',
      'MediaStream', 'navigator', 'fetch', 'document', 'setOnlineStatus',
      "let roomCode='123456', myColor='" + color + "', onlineStarted=" + (opts.onlineStarted === false ? 'false' : 'true') + ';\n' +
      code + '\nreturn {startRtc, ensurePc, micOff, closeVoice, autoMicOn, handleRtcOffer, handleRtcReady, handleRtcIce, handleRtcAnswer,' +
      ' setOnlineStarted(v){onlineStarted=v;}, get pc(){return pc;}, get micOn(){return micOn;}};'
    )
  };
  const $ = id => els[id] || (els[id] = mkEl());
  const socket = { emit: (ev, data) => emitted.push({ ev, data }) };
  const navigatorStub = {
    mediaDevices: {
      getUserMedia: opts.micFails
        ? async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); }
        : async () => fakeStream
    }
  };
  const fetchStub = async () => {
    if (opts.fetchDelay) await new Promise(r => setTimeout(r, opts.fetchDelay));
    return { ok: true, json: async () => ({ iceServers: [{ urls: 'turn:staticauth.openrelay.metered.ca:443', username: '1', credential: 'x' }] }) };
  };
  world.api = world.run(
    $, socket, FakePC,
    class { constructor(tracks) { this.tracks = tracks; } },
    navigatorStub, fetchStub,
    { addEventListener() {} },
    s => statuses.push(s)
  );
  world.$ = $;
  return world;
}

(async () => {
  // Safed: offer bhejta hai, sendrecv, TURN config ke saath
  const w = makeWorld('w');
  await w.api.startRtc();
  ok(w.emitted.some(e => e.ev === 'rtc-offer'), 'safed ne pehla offer bheja');
  ok(w.FakePC.last.transceivers[0].direction === 'sendrecv', 'transceiver sendrecv hai (inactive nahi)');
  ok(JSON.stringify(w.FakePC.last.cfg.iceServers).includes('staticauth'), 'TURN relay config pc me gaya');
  ok(/connect ho rahi/.test(w.$('micStatus').textContent), 'status screen par: connect ho rahi hai');

  // Mic On: track judta hai, naya offer NAHI jata (renegotiate bug fix)
  const offersBefore = w.emitted.filter(e => e.ev === 'rtc-offer').length;
  await w.$('micBtn').onclick();
  ok(w.api.micOn === true, 'mic on hua');
  ok(!!w.FakePC.last.transceivers[0].sender.track, 'mic track sender par juda');
  ok(w.emitted.filter(e => e.ev === 'rtc-offer').length === offersBefore, 'Mic On par renegotiate offer nahi gaya');
  // Mic Off: track hata, peer zinda, rtc-bye gaya
  await w.$('micBtn').onclick();
  ok(w.api.micOn === false && !w.FakePC.last.transceivers[0].sender.track, 'mic off par track hata');
  ok(w.FakePC.last.connectionState !== 'closed', 'mic off par peer band nahi hua (sunna jaari)');
  ok(w.emitted.some(e => e.ev === 'rtc-bye'), 'rtc-bye dost ko gaya');

  // Kaala: offer nahi, sirf rtc-ready
  const b = makeWorld('b');
  await b.api.startRtc();
  ok(!b.emitted.some(e => e.ev === 'rtc-offer'), 'kaala offer nahi bhejta (glare nahi)');
  ok(b.emitted.some(e => e.ev === 'rtc-ready'), 'kaala rtc-ready bhejta hai');

  // Autoplay roka: unlock button dikhta hai, dabane par chalu
  const u = makeWorld('w', { playFails: true });
  await u.api.startRtc();
  const pcU = u.FakePC.last;
  pcU.ontrack({ streams: [{ id: 'remote' }], track: { kind: 'audio', muted: false } });
  await new Promise(r => setTimeout(r, 10));
  ok(u.$('audioUnlockBtn').style.display !== 'none', 'autoplay roka to unlock button dikha');
  ok(/Awaaz Chalu Karo/.test(u.$('micStatus').textContent), 'status me unlock ka ishara hai');

  // Permission nahi mili: error screen par, mic on nahi dikhaya
  const p = makeWorld('w', { micFails: true });
  await p.api.startRtc();
  await p.$('micBtn').onclick();
  ok(p.api.micOn === false, 'permission fail par mic on nahi hua');
  ok(/permission nahi mili/.test(p.$('micStatus').textContent), 'permission error status me dikha');

  // Race: matched + mic tap + ICE ek saath ensurePc bulaye to EK hi pc bane
  const r = makeWorld('w', { fetchDelay: 60 });
  await Promise.all([r.api.ensurePc(), r.api.ensurePc(), r.api.startRtc()]);
  ok(r.FakePC.instances.length === 1, 'concurrent ensurePc par ek hi PeerConnection bana');
  ok(r.emitted.filter(e => e.ev === 'rtc-offer').length === 1, 'race me ek hi offer gaya');
  ok(!!r.emitted.find(e => e.ev === 'rtc-offer').data.sid, 'signaling me session id jata hai');

  // Reload: dost ka sid badla to purana pc band, naya pc + fresh offer
  const rl = makeWorld('w');
  await rl.api.startRtc();
  await rl.api.handleRtcReady({ sid: 'purana-sid' });
  const pcBefore = rl.FakePC.instances.length;
  const offersBefore2 = rl.emitted.filter(e => e.ev === 'rtc-offer').length;
  await rl.api.handleRtcReady({ sid: 'naya-sid-reload' });
  ok(rl.FakePC.instances.length === pcBefore + 1, 'dost reload par naya PeerConnection bana');
  ok(rl.emitted.filter(e => e.ev === 'rtc-offer').length > offersBefore2, 'dost reload par fresh offer gaya');

  // Offer matched se pehle aaye to khoye nahi, matched par jawab jaye
  const po = makeWorld('b', { onlineStarted: false });
  await po.api.handleRtcOffer({ sid: 'dost-sid', desc: { type: 'offer', sdp: 'fake' } });
  ok(!po.emitted.some(e => e.ev === 'rtc-answer'), 'matched se pehle jawab nahi gaya (offer queue me)');
  po.api.setOnlineStarted(true);
  await po.api.startRtc();
  ok(po.emitted.some(e => e.ev === 'rtc-answer'), 'matched hote hi queue wale offer ka jawab gaya');

  // ICE candidate remote description se pehle aaye to queue, phir flush
  const iq = makeWorld('b');
  await iq.api.handleRtcIce({ sid: 'dost-sid', candidate: { candidate: 'cand1' } });
  await iq.api.handleRtcOffer({ sid: 'dost-sid', desc: { type: 'offer', sdp: 'fake' } });
  ok(iq.FakePC.last.iceAdded === 1, 'pehle aaya ICE candidate queue se flush hua');

  // Purane page ka answer ignore ho
  const st = makeWorld('w');
  await st.api.startRtc();
  await st.api.handleRtcReady({ sid: 'sahi-sid' });
  await st.api.handleRtcAnswer({ sid: 'purana-sid', desc: { type: 'answer', sdp: 'fake' } });
  ok(!st.FakePC.last.remoteDescription, 'purane session ka answer ignore hua');

  // Auto mic: game shuru par khud ON, user off kare to dobara khud ON nahi
  const am = makeWorld('w');
  await am.api.startRtc();
  am.api.autoMicOn();
  await new Promise(r => setTimeout(r, 20));
  ok(am.api.micOn === true, 'game shuru par mic khud ON hua');
  await am.$('micBtn').onclick(); /* user khud off */
  ok(am.api.micOn === false, 'user ne mic off kiya');
  am.api.autoMicOn();
  await new Promise(r => setTimeout(r, 20));
  ok(am.api.micOn === false, 'user off ke baad auto-on dobara nahi hua');
  ok(am.FakePC.last.connectionState !== 'closed', 'mic off par bhi sunna jaari (peer zinda)');

  console.log('\nSAB VOICE MOCK TEST PASS (' + pass + ')');
})().catch(e => { console.error(e.message); process.exit(1); });
