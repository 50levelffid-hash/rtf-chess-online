'use strict';
/* RTF Pool screen — chess wale socket/mic system ko hi use karta hai.
   Chess code bilkul same hai, ye alag file hai. */
(function () {
  const P = window.RTFPool;
  const canvas = $('poolCanvas'), ctx = canvas.getContext('2d');
  let poolMode = null;            // 'ai' | 'online'
  let poolState = P.newGame();
  let poolSeat = 0, poolStarted = false, poolOpponent = 'Dost';
  let aimAngle = 0, animating = false, cuePlace = null, poolDiff = 'normal';
  let poolHandlersOn = false;

  /* ---- Lobby me Chess / Pool chunav ---- */
  $('pickChess').onclick = () => pickGame('chess');
  $('pickPool').onclick = () => pickGame('pool');
  function pickGame(g) {
    $('pickChess').classList.toggle('on', g === 'chess');
    $('pickPool').classList.toggle('on', g === 'pool');
    $('chessCards').classList.toggle('hidden', g !== 'chess');
    $('poolCards').classList.toggle('hidden', g !== 'pool');
    playMoveSound('move', false);
  }
  $('cardPoolOnline').onclick = () => enterPool('online', false);
  $('cardPoolFriend').onclick = () => enterPool('online', true);
  $('cardPoolAI').onclick = () => enterPool('ai', false);

  function enterPool(m, friendFirst) {
    ensureName();
    leaveOnline(); /* chess room/voice saaf */
    poolMode = m; mode = m === 'ai' ? 'pool-ai' : 'pool-online';
    if (!navInGame) { try { history.pushState({ screen: 'game', mode: 'pool-' + m }, '', '#pool'); } catch (e) {} navInGame = true; }
    $('lobby').classList.add('hidden');
    $('gameWrap').classList.add('hidden');
    $('poolWrap').classList.remove('hidden');
    $('poolMicBtn').style.display = m === 'online' ? '' : 'none';
    $('poolAiPanel').style.display = m === 'ai' ? '' : 'none';
    $('poolOnlinePanel').style.display = m === 'online' ? '' : 'none';
    $('poolSub').textContent = m === 'ai' ? '🤖 AI se 8-Ball khelo' : '🌐 Online 8-Ball — mic par baat karte hue';
    window.scrollTo(0, 0);
    if (m === 'ai') { poolSeat = 0; poolOpponent = 'AI (' + poolDiff + ')'; newAiGame(); }
    else {
      poolState = P.newGame(); poolStarted = false; poolSeat = 0;
      connectPool();
      setPoolOnlineStatus(friendFirst
        ? '🏠 Room Banao dabao, code dost ko bhejo. Ya dost ka code daal kar Join karo.'
        : '🔍 Match Dhundho dabao, ya Room Banao karke code dost ko bhejo.');
      draw(); updatePoolUI();
    }
  }
  window.__poolBackToLobby = function () {
    navInGame = false;
    if (socket) socket.emit('poolCancelWait');
    poolStarted = false; onlineStarted = false;
    try { localStorage.removeItem('rtfPoolRoom'); } catch (e) {}
    closeVoice();
    $('poolWrap').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    refreshNameUI(); window.scrollTo(0, 0);
  };
  $('poolBackBtn').onclick = () => {
    if (navInGame) { try { history.back(); return; } catch (e) {} }
    window.__poolBackToLobby();
  };

  /* Mic/Sound button chess wale hi hain, pool wale unhi ko dabate hain
     aur unka ON/OFF dikhate hain. */
  $('poolMicBtn').onclick = () => { const b = $('micBtn'); if (b && b.onclick) b.onclick(); };
  $('poolSoundBtn').onclick = () => { $('soundBtn').click(); syncTopBtns(); };
  function syncTopBtns() {
    const m = $('micBtn'), pm = $('poolMicBtn');
    if (m && pm) { pm.innerHTML = m.innerHTML; pm.className = m.className; }
    const s = $('soundBtn'), ps = $('poolSoundBtn');
    if (s && ps) { ps.innerHTML = s.innerHTML; ps.className = s.className; }
    const ms = $('micStatus'), pms = $('poolMicStatus');
    if (ms && pms && poolMode === 'online' && ms.textContent) pms.textContent = ms.textContent;
    const au = $('audioUnlockBtn'), pau = $('poolAudioUnlock');
    if (au && pau) pau.style.display = au.style.display;
  }
  setInterval(syncTopBtns, 700);
  $('poolAudioUnlock').onclick = () => { const b = $('audioUnlockBtn'); if (b) b.click(); };

  /* ---- Drawing ---- */
  function draw(frame) {
    const W = P.W, H = P.H;
    ctx.clearRect(0, 0, W, H);
    /* Lakdi kinara + hara table */
    ctx.fillStyle = '#5a3a1a'; roundRect(0, 0, W, H, 26); ctx.fill();
    const grad = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 520);
    grad.addColorStop(0, '#128a52'); grad.addColorStop(1, '#0a5c36');
    ctx.fillStyle = grad; roundRect(30, 30, W - 60, H - 60, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W * 0.25, 34); ctx.lineTo(W * 0.25, H - 34); ctx.stroke();
    ctx.beginPath(); ctx.arc(W * 0.25, H / 2, 52, 0, Math.PI * 2); ctx.stroke();
    for (const p of P.POCKETS) {
      ctx.fillStyle = '#0a0a0a'; ctx.beginPath(); ctx.arc(p.x, p.y, 23, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c9a24b'; ctx.lineWidth = 3; ctx.stroke();
    }
    const balls = poolState.balls;
    /* Nishana line */
    if (!animating && myPoolTurn() && !poolState.over) {
      const cue = cueDrawPos(frame);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2; ctx.setLineDash([8, 7]);
      ctx.beginPath(); ctx.moveTo(cue.x, cue.y);
      ctx.lineTo(cue.x + Math.cos(aimAngle) * 230, cue.y + Math.sin(aimAngle) * 230); ctx.stroke();
      ctx.setLineDash([]);
      /* Cue stick peeche */
      const pull = 26 + (+$('poolPower').value) * 0.55;
      ctx.strokeStyle = '#d9a45b'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cue.x - Math.cos(aimAngle) * pull, cue.y - Math.sin(aimAngle) * pull);
      ctx.lineTo(cue.x - Math.cos(aimAngle) * (pull + 190), cue.y - Math.sin(aimAngle) * (pull + 190));
      ctx.stroke(); ctx.restore();
    }
    balls.forEach((b, i) => {
      const pos = frame ? frame[i] : null;
      const x = pos ? pos[0] : (b.n === 0 && cuePlace ? cuePlace.x : b.x);
      const y = pos ? pos[1] : (b.n === 0 && cuePlace ? cuePlace.y : b.y);
      const gone = pos ? pos[2] : b.pocketed;
      if (gone) return;
      drawBall(x, y, b.n);
    });
  }
  function cueDrawPos(frame) {
    if (cuePlace) return cuePlace;
    const c = poolState.balls[0];
    return frame ? { x: frame[0][0], y: frame[0][1] } : c;
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawBall(x, y, n) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(x + 3, y + 5, P.R, P.R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    const stripe = n > 8;
    ctx.fillStyle = n === 0 || stripe ? '#fffdf5' : P.COLORS[n];
    ctx.beginPath(); ctx.arc(x, y, P.R, 0, Math.PI * 2); ctx.fill();
    if (stripe) {
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, P.R, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = P.COLORS[n]; ctx.fillRect(x - P.R, y - P.R * 0.55, P.R * 2, P.R * 1.1);
      ctx.restore();
    }
    if (n !== 0) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 6.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = 'bold 8.5px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(n), x, y + 0.5);
    } else {
      ctx.fillStyle = '#d93a2b'; ctx.beginPath(); ctx.arc(x + 4, y - 3, 2, 0, Math.PI * 2); ctx.fill();
    }
    const shine = ctx.createRadialGradient(x - 4, y - 5, 1, x, y, P.R);
    shine.addColorStop(0, 'rgba(255,255,255,.75)'); shine.addColorStop(0.45, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine; ctx.beginPath(); ctx.arc(x, y, P.R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function myPoolTurn() {
    if (poolState.over) return false;
    if (poolMode === 'ai') return poolState.turn === 0;
    return poolStarted && poolState.turn === poolSeat;
  }
  function groupLabel(player) {
    const g = poolState.groups[player];
    if (!g) return 'Open';
    const left = P.remaining(poolState, player);
    return (g === 'solid' ? 'Solid 1-7' : 'Stripe 9-15') + ' • ' + left + ' bachi' + (left === 0 ? ' • 8-ball!' : '');
  }
  function updatePoolUI(msg) {
    const names = poolMode === 'ai'
      ? [ensureName(), '🤖 AI ' + poolDiff]
      : poolSeat === 0 ? [ensureName(), poolOpponent] : [poolOpponent, ensureName()];
    $('poolP0').textContent = (poolState.turn === 0 && !poolState.over ? '▶ ' : '') + names[0] + ' (' + groupLabel(0) + ')';
    $('poolP1').textContent = (poolState.turn === 1 && !poolState.over ? '▶ ' : '') + names[1] + ' (' + groupLabel(1) + ')';
    $('poolP0').className = poolState.turn === 0 ? 'turn' : '';
    $('poolP1').className = poolState.turn === 1 ? 'turn' : '';
    $('poolGroups').textContent = poolState.over
      ? '🏆 ' + names[poolState.winner] + ' jeeta!'
      : poolState.ballInHand && myPoolTurn() ? 'Ball-in-hand: tap karke cue rakho' : '8-Ball Pool';
    $('poolStatus').textContent = msg || poolState.message ||
      (myPoolTurn() ? 'Tumhari baari — nishana lagao!' : 'Dusre ki baari…');
    $('poolShootBtn').disabled = animating || !myPoolTurn();
    $('poolShootBtn').style.opacity = $('poolShootBtn').disabled ? .45 : 1;
  }
  function setPoolOnlineStatus(s) { $('poolOnlineStatus').textContent = s; }

  /* ---- Nishana: table par drag ---- */
  function canvasPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * P.W / r.width, y: (e.clientY - r.top) * P.H / r.height };
  }
  let aiming = false;
  canvas.addEventListener('pointerdown', e => {
    if (!myPoolTurn() || animating) return;
    const pos = canvasPos(e);
    if (poolState.ballInHand) { cuePlace = pos; draw(); updatePoolUI('Cue yahan rakha. Ab nishana lagao, phir SHOT dabao.'); return; }
    aiming = true; aimAt(pos);
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  });
  canvas.addEventListener('pointermove', e => { if (aiming) aimAt(canvasPos(e)); });
  canvas.addEventListener('pointerup', () => { aiming = false; });
  function aimAt(pos) {
    const cue = cuePlace || poolState.balls[0];
    aimAngle = Math.atan2(pos.y - cue.y, pos.x - cue.x);
    draw();
  }
  $('poolAimL').onclick = () => { aimAngle -= 0.012; draw(); };
  $('poolAimR').onclick = () => { aimAngle += 0.012; draw(); };
  $('poolPower').addEventListener('input', () => draw());

  function animateShot(res, done) {
    animating = true; updatePoolUI('Ball chal rahi hai…');
    const frames = res.frames;
    let i = 0;
    const step = () => {
      draw(frames[Math.min(i, frames.length - 1)]);
      i += 2;
      if (i < frames.length) requestAnimationFrame(step);
      else {
        animating = false;
        poolState = res.state; cuePlace = null;
        if (res.pocketed && res.pocketed.length) playMoveSound('capture', true);
        else playMoveSound('move', false);
        draw(); updatePoolUI();
        if (done) done();
      }
    };
    requestAnimationFrame(step);
  }

  /* ---- AI mode ---- */
  function newAiGame() {
    poolState = P.newGame(); cuePlace = null; aimAngle = 0;
    draw(); updatePoolUI('Break karo! Nishana lagao aur SHOT dabao.');
  }
  $('poolNewAi').onclick = newAiGame;
  document.querySelectorAll('#poolDiffRow button').forEach(b => b.onclick = () => {
    poolDiff = b.dataset.d;
    document.querySelectorAll('#poolDiffRow button').forEach(x => x.classList.toggle('on', x === b));
    newAiGame();
  });
  function aiTurn() {
    if (poolMode !== 'ai' || poolState.over || poolState.turn !== 1) return;
    updatePoolUI('🤖 AI soch raha hai…');
    setTimeout(() => {
      const shot = P.aiShot(poolState, 1, poolDiff);
      const cuePos = poolState.ballInHand ? { x: poolState.balls[0].x, y: poolState.balls[0].y } : null;
      const res = P.shoot(poolState, 1, shot.angle, shot.power, cuePos);
      if (res.ok) animateShot(res, () => setTimeout(aiTurn, 500));
    }, 750);
  }

  $('poolShootBtn').onclick = () => {
    if (!myPoolTurn() || animating) return;
    const power = (+$('poolPower').value) / 100;
    if (poolMode === 'ai') {
      const res = P.shoot(poolState, 0, aimAngle, power, cuePlace);
      if (res.ok) animateShot(res, () => setTimeout(aiTurn, 500));
    } else if (socket && poolStarted) {
      socket.emit('poolShoot', { angle: aimAngle, power, cuePos: cuePlace });
      updatePoolUI('Shot gaya…');
    }
  };

  /* ---- Online ---- */
  function connectPool() {
    if (!connectOnline()) { setPoolOnlineStatus('❌ Online wala hissa load nahi hua. Page refresh karo.'); return false; }
    if (poolHandlersOn) return true;
    poolHandlersOn = true;
    socket.on('connect', () => {
      const saved = localStorage.getItem('rtfPoolRoom');
      if (saved && poolMode === 'online') socket.emit('poolRejoin', { code: saved, token: myToken });
    });
    socket.on('poolWaiting', d => setPoolOnlineStatus('⏳ ' + d.msg));
    socket.on('poolRoomCreated', d => {
      try { localStorage.setItem('rtfPoolRoom', d.code); } catch (e) {}
      setPoolOnlineStatus('🏠 Pool room code: ' + d.code + ' — dost ko bhejo, wo Join karega. Wait ho raha hai…');
    });
    socket.on('poolJoinError', d => setPoolOnlineStatus('❌ ' + d.msg));
    socket.on('poolMatched', d => {
      poolSeat = d.seat; poolOpponent = d.opponent || 'Dost'; poolStarted = true;
      onlineStarted = true;               /* mic system ke liye */
      myColor = d.seat === 0 ? 'w' : 'b'; /* pehla player offer bhejta hai */
      try { localStorage.setItem('rtfPoolRoom', d.code); } catch (e) {}
      $('poolRematch').style.display = 'none';
      poolState = d.state.state; cuePlace = null;
      setPoolOnlineStatus('✅ Pool match mil gaya! Dost: ' + poolOpponent + ' | ' +
        (poolSeat === 0 ? 'Pehla break tumhara hai.' : 'Pehla break dost ka hai.') +
        ' Mic khud ON ho raha hai, Allow mange to Allow karo.');
      draw(); updatePoolUI();
      startRtc(); autoMicOn(); syncTopBtns();
    });
    socket.on('poolShot', d => {
      const res = P.shoot(d.before, d.by, d.angle, d.power, d.cuePos);
      if (res.ok) animateShot({ frames: res.frames, pocketed: d.pocketed, state: d.state.state }, () => {
        if (d.state.state.over) $('poolRematch').style.display = '';
      });
      else { poolState = d.state.state; draw(); updatePoolUI(); }
    });
    socket.on('poolState', d => {
      poolState = d.state; draw(); updatePoolUI();
      if (d.over) { $('poolRematch').style.display = ''; setPoolOnlineStatus('Game khatm. Phir Khelo dabao to naya game.'); }
    });
    socket.on('poolRejected', d => setPoolOnlineStatus('❌ ' + d.msg));
    socket.on('poolOpponentLeft', d => setPoolOnlineStatus('⚠️ ' + d.msg));
    socket.on('poolRematchOffer', () => setPoolOnlineStatus('🔁 Dost phir khelna chahta hai — Phir Khelo dabao.'));
    return true;
  }
  function poolLeaveSoft() {
    if (poolStarted) closeVoice();
    poolStarted = false; onlineStarted = false;
    if (socket) socket.emit('poolCancelWait');
  }
  $('poolFind').onclick = () => { if (!connectPool()) return; poolLeaveSoft(); setPoolOnlineStatus('🔍 Pool match dhundh raha hun…'); socket.emit('poolFindMatch', { name: ensureName(), token: myToken }); };
  $('poolCreate').onclick = () => { if (!connectPool()) return; poolLeaveSoft(); setPoolOnlineStatus('🏠 Pool room ban raha hai…'); socket.emit('poolCreateRoom', { name: ensureName(), token: myToken }); };
  $('poolJoin').onclick = () => {
    const code = $('poolJoinCode').value.trim();
    if (code.length !== 6) { setPoolOnlineStatus('❌ 6-digit code dalo.'); return; }
    if (!connectPool()) return; poolLeaveSoft();
    setPoolOnlineStatus('🚪 Pool room join ho raha hai…');
    socket.emit('poolJoinRoom', { code, name: ensureName(), token: myToken });
  };
  $('poolResign').onclick = () => { if (socket && poolStarted) socket.emit('poolResign'); };
  $('poolRematch').onclick = () => { if (socket) socket.emit('poolRematch'); setPoolOnlineStatus('🔁 Dost ke haan ka wait hai…'); };

  draw();
})();
