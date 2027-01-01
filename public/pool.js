'use strict';
/* RTF Pool — 8-ball engine. Browser aur server dono yahi file use karte
   hain, isliye online shot ka result dono taraf ek jaisa aata hai.
   Table coordinates: 800 x 450, ball radius 11. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RTFPool = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const W = 800, H = 450, R = 11, POCKET_R = 24;
  const POCKETS = [
    { x: 34, y: 34 }, { x: W / 2, y: 26 }, { x: W - 34, y: 34 },
    { x: 34, y: H - 34 }, { x: W / 2, y: H - 26 }, { x: W - 34, y: H - 34 }
  ];
  const COLORS = {
    1: '#f7c948', 2: '#2456c8', 3: '#d93a2b', 4: '#6b2fa0', 5: '#f07d18',
    6: '#1d7a3a', 7: '#8a2b2b', 8: '#151515', 9: '#f7c948', 10: '#2456c8',
    11: '#d93a2b', 12: '#6b2fa0', 13: '#f07d18', 14: '#1d7a3a', 15: '#8a2b2b'
  };
  function groupOf(n) { return n === 0 ? 'cue' : n === 8 ? 'eight' : n < 8 ? 'solid' : 'stripe'; }
  function rack() {
    const balls = [{ n: 0, x: W * 0.25, y: H / 2, vx: 0, vy: 0, pocketed: false }];
    /* 8-ball beech me, kone par ek solid ek stripe — asli rack jaisa */
    const order = [1, 9, 2, 8, 10, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
    const apexX = W * 0.68, dx = R * 1.78, dy = R * 2.04;
    let i = 0;
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row <= col; row++) {
        balls.push({
          n: order[i++], x: apexX + col * dx,
          y: H / 2 + (row - col / 2) * dy, vx: 0, vy: 0, pocketed: false
        });
      }
    }
    return balls;
  }
  function newGame() {
    return {
      balls: rack(), turn: 0, groups: [null, null], ballInHand: false,
      over: false, winner: null, shotCount: 0, message: 'Break karo!'
    };
  }
  function clone(state) { return JSON.parse(JSON.stringify(state)); }
  function remaining(state, player) {
    const g = state.groups[player];
    if (!g) return state.balls.filter(b => b.n !== 0 && b.n !== 8 && !b.pocketed).length;
    return state.balls.filter(b => groupOf(b.n) === g && !b.pocketed).length;
  }
  function legalFirst(state, player) {
    const g = state.groups[player];
    if (!g) return state.balls.filter(b => b.n !== 0 && b.n !== 8 && !b.pocketed).map(b => b.n);
    if (remaining(state, player) === 0) return [8];
    return state.balls.filter(b => groupOf(b.n) === g && !b.pocketed).map(b => b.n);
  }
  /* Ek shot chalao. angle radian, power 0..1. cuePos sirf ball-in-hand
     par (warna null). Result me frames animation ke liye milte hain. */
  function shoot(stateIn, player, angle, power, cuePos) {
    const state = clone(stateIn);
    if (state.over || state.turn !== player) return { ok: false, msg: 'Abhi tumhari baari nahi hai.' };
    if (!isFinite(angle) || !isFinite(power)) return { ok: false, msg: 'Shot galat hai.' };
    power = Math.max(0.03, Math.min(1, power));
    const cue = state.balls[0];
    if (state.ballInHand && cuePos && isFinite(cuePos.x) && isFinite(cuePos.y)) {
      cue.x = Math.max(40, Math.min(W - 40, cuePos.x));
      cue.y = Math.max(40, Math.min(H - 40, cuePos.y));
      cue.pocketed = false;
    }
    if (cue.pocketed) { cue.x = W * 0.25; cue.y = H / 2; cue.pocketed = false; }
    const speed = 240 + Math.pow(power, 1.12) * 2150; /* full power = tez break */
    cue.vx = Math.cos(angle) * speed;
    cue.vy = Math.sin(angle) * speed;
    state.ballInHand = false;
    state.shotCount++;

    const pocketed = [];
    let firstContact = null, railAfterContact = false, scratch = false;
    const frames = [snapshot(state)];
    const dt = 1 / 240;
    let steps = 0;
    /* Awaaz ke event: cue lagna, goti-goti takkar, rail, pocket.
       f = animation frame number, v = taakat 0..1. UI usi frame par
       awaaz bajata hai, isliye takkar dikhte hi awaaz aati hai. */
    const events = [{ f: 0, type: 'cue', v: power }];
    const addEvent = (type, v) => {
      if (!(v >= 0.04)) return;
      const f = Math.floor(steps / 4);
      const last = events[events.length - 1];
      if (last && last.type === type && f - last.f <= 2) { last.v = Math.max(last.v, Math.min(1, v)); return; }
      if (events.length < 240) events.push({ f, type, v: Math.min(1, v) });
    };
    while (steps++ < 240 * 25) {
      let moving = false;
      for (const b of state.balls) {
        if (b.pocketed) continue;
        if (Math.abs(b.vx) > 4 || Math.abs(b.vy) > 4) moving = true;
        b.x += b.vx * dt; b.y += b.vy * dt;
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 0) {
          const ns = Math.max(0, sp - 105 * dt - sp * 0.34 * dt); /* kam friction, ball tez chalegi */
          b.vx *= ns / sp; b.vy *= ns / sp;
          if (ns < 5) { b.vx = 0; b.vy = 0; }
        }
        for (const p of POCKETS) {
          const pd = Math.hypot(b.x - p.x, b.y - p.y); const spd = Math.hypot(b.vx, b.vy); if (pd < POCKET_R - Math.min(7, spd / 220)) {
            addEvent('pocket', 0.45 + spd / 1600);
            b.pocketed = true; b.vx = 0; b.vy = 0;
            if (b.n === 0) scratch = true; else pocketed.push(b.n);
            break;
          }
        }
        if (b.pocketed) continue;
        const minX = 34 + R, maxX = W - 34 - R, minY = 34 + R, maxY = H - 34 - R;
        if (b.x < minX) { addEvent('rail', Math.abs(b.vx) / 1500); b.x = minX; b.vx = Math.abs(b.vx) * 0.82; if (firstContact !== null) railAfterContact = true; }
        if (b.x > maxX) { addEvent('rail', Math.abs(b.vx) / 1500); b.x = maxX; b.vx = -Math.abs(b.vx) * 0.82; if (firstContact !== null) railAfterContact = true; }
        if (b.y < minY) { addEvent('rail', Math.abs(b.vy) / 1500); b.y = minY; b.vy = Math.abs(b.vy) * 0.82; if (firstContact !== null) railAfterContact = true; }
        if (b.y > maxY) { addEvent('rail', Math.abs(b.vy) / 1500); b.y = maxY; b.vy = -Math.abs(b.vy) * 0.82; if (firstContact !== null) railAfterContact = true; }
      }
      for (let i = 0; i < state.balls.length; i++) {
        for (let j = i + 1; j < state.balls.length; j++) {
          const a = state.balls[i], b = state.balls[j];
          if (a.pocketed || b.pocketed) continue;
          let dx = b.x - a.x, dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          if (dist === 0) { dx = 0.01; dy = 0; dist = 0.01; }
          if (dist < R * 2) {
            const nx = dx / dist, ny = dy / dist, overlap = R * 2 - dist;
            a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
            b.x += nx * overlap / 2; b.y += ny * overlap / 2;
            const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
            if (rel > 0) {
              if (rel > 25) addEvent('ball', rel / 1400); /* goti par goti lagne ki awaaz */
              if (firstContact === null && (a.n === 0 || b.n === 0)) firstContact = a.n === 0 ? b.n : a.n;
              const impulse = rel * 0.96;
              a.vx -= impulse * nx; a.vy -= impulse * ny;
              b.vx += impulse * nx; b.vy += impulse * ny;
            }
          }
        }
      }
      if (steps % 4 === 0) frames.push(snapshot(state));
      if (!moving && steps > 10) break;
    }
    frames.push(snapshot(state));
    for (const b of state.balls) { b.vx = 0; b.vy = 0; }

    const other = 1 - player;
    const legal = legalFirst(stateIn, player);
    let foul = null;
    if (scratch) foul = 'Cue ball pocket me gaya — foul!';
    else if (firstContact === null) foul = 'Koi ball nahi laga — foul!';
    else if (!legal.includes(firstContact)) foul = 'Pehle galat ball laga — foul!';
    else if (!pocketed.length && !railAfterContact) foul = 'Ball ke baad rail nahi laga — foul!';

    const eightDown = pocketed.includes(8);
    const clearedBefore = stateIn.groups[player] && remaining(stateIn, player) === 0;
    if (eightDown && clearedBefore && !foul) {
      /* Apni saari ball khatm karke saaf 8 pocket = jeet */
      state.over = true;
      state.winner = player;
      state.message = '8-ball pocket! Jeet gaye! 🏆';
      return { ok: true, state, frames, pocketed, foul, firstContact, events };
    }
    if (eightDown) {
      /* ELON ka rule: 8-ball galat time par (ya foul ke saath) jaye to
         haar nahi — foul hai. 8-ball wapas table par rakho aur dusre
         ko ball-in-hand do, wo poori table me kahin bhi cue rakh kar
         360 degree nishana ghuma kar maar sakta hai. */
      foul = clearedBefore
        ? '8-ball ke saath foul! 8-ball wapas table par — dusre ko ball-in-hand, kahin bhi rakh kar maro.'
        : '8-ball galat time par gaya — foul! Haar nahi, 8-ball wapas table par — dusre ko ball-in-hand, kahin bhi rakh kar maro.';
      const eight = state.balls.find(b => b.n === 8);
      eight.pocketed = false; eight.vx = 0; eight.vy = 0;
      /* Foot spot par rakho; jagah bhari ho to aas-paas khali jagah dhundho */
      let placed = false;
      for (let ring = 0; ring < 12 && !placed; ring++) {
        for (let a = 0; a < 16 && !placed; a++) {
          const ang = a / 16 * Math.PI * 2;
          const x = W * 0.68 + Math.cos(ang) * ring * (R * 2.3);
          const y = H / 2 + Math.sin(ang) * ring * (R * 2.3);
          if (x < 45 || x > W - 45 || y < 45 || y > H - 45) continue;
          if (POCKETS.some(p => Math.hypot(p.x - x, p.y - y) < POCKET_R + R)) continue;
          if (state.balls.some(b => b.n !== 8 && !b.pocketed && Math.hypot(b.x - x, b.y - y) < R * 2.2)) continue;
          eight.x = x; eight.y = y; placed = true;
        }
      }
      if (!placed) { eight.x = W / 2; eight.y = H / 2; }
    }
    /* Open table par pehla pocket group tay karta hai (break ke baad bhi) */
    let assigned = false;
    if (!state.groups[player] && pocketed.length && !foul) {
      const g = groupOf(pocketed[0]);
      state.groups[player] = g;
      state.groups[other] = g === 'solid' ? 'stripe' : 'solid';
      assigned = true;
    }
    const ownPocketed = pocketed.filter(n =>
      state.groups[player] ? groupOf(n) === state.groups[player] : n !== 8);
    const keepTurn = !foul && ownPocketed.length > 0;
    state.turn = keepTurn ? player : other;
    state.ballInHand = !!foul;
    if (state.ballInHand) {
      const c = state.balls[0];
      c.pocketed = false; c.x = W * 0.25; c.y = H / 2;
      /* Dusri ball se takra raha ho to khali jagah dhundho */
      for (let tries = 0; tries < 40 && state.balls.some(b => b.n !== 0 && !b.pocketed && Math.hypot(b.x - c.x, b.y - c.y) < R * 2.2); tries++) {
        c.x += 26; if (c.x > W - 80) { c.x = 90; c.y += 34; }
      }
    }
    state.message = foul || (assigned
      ? 'Tum ' + (state.groups[player] === 'solid' ? 'Solid (1-7)' : 'Stripe (9-15)') + ' ho! Phir shot karo.'
      : keepTurn ? 'Pocket ho gaya! Phir tumhari baari.'
      : pocketed.length ? 'Dusre ki ball gayi, baari badal gayi.'
      : 'Baari badal gayi.');
    return { ok: true, state, frames, pocketed, foul, firstContact, events };
  }
  function snapshot(state) {
    return state.balls.map(b => [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, b.pocketed ? 1 : 0]);
  }
  /* Ball-in-hand par AI cue kahin bhi rakh sakta hai: sabse aasan
     target ball ke peeche, pocket ki seedh me jagah chuno taaki
     seedha shot lage. Jagah na mile to purani jagah hi rakho. */
  function aiCuePos(state, player) {
    const targets = legalFirst(state, player)
      .map(n => state.balls.find(b => b.n === n)).filter(Boolean);
    let best = null;
    for (const t of targets) {
      for (const p of POCKETS) {
        const pdx = p.x - t.x, pdy = p.y - t.y, pd = Math.hypot(pdx, pdy) || 1;
        for (const dist of [150, 110, 190, 80]) {
          const x = t.x - pdx / pd * dist, y = t.y - pdy / pd * dist;
          if (x < 45 || x > W - 45 || y < 45 || y > H - 45) continue;
          if (POCKETS.some(pk => Math.hypot(pk.x - x, pk.y - y) < POCKET_R + R)) continue;
          if (state.balls.some(b => b.n !== 0 && !b.pocketed && Math.hypot(b.x - x, b.y - y) < R * 2.2)) continue;
          const score = pd + dist * 0.3;
          if (!best || score < best.score) best = { score, x, y };
          break;
        }
      }
    }
    return best ? { x: best.x, y: best.y } : { x: state.balls[0].x, y: state.balls[0].y };
  }
  /* AI shot: ghost-ball hisaab se sabse aasan pocket wala shot chuno.
     Easy = zyada galti, Hard = bilkul sahi nishana. */
  function aiShot(state, player, level, rand) {
    rand = rand || Math.random;
    const cue = state.balls[0];
    const targets = legalFirst(state, player)
      .map(n => state.balls.find(b => b.n === n)).filter(Boolean);
    let best = null;
    for (const t of targets) {
      for (const p of POCKETS) {
        const pdx = p.x - t.x, pdy = p.y - t.y, pd = Math.hypot(pdx, pdy);
        const gx = t.x - pdx / pd * R * 2, gy = t.y - pdy / pd * R * 2;
        const cdx = gx - cue.x, cdy = gy - cue.y, cd = Math.hypot(cdx, cdy);
        const cut = Math.abs(Math.atan2(cdy, cdx) - Math.atan2(pdy, pdx));
        const cutNorm = Math.min(cut, Math.PI * 2 - cut);
        if (cutNorm > 1.35) continue;
        /* Raste me koi ball hai to shot mushkil */
        let blocked = 0;
        for (const b of state.balls) {
          if (b.pocketed || b.n === 0 || b.n === t.n) continue;
          const tproj = ((b.x - cue.x) * cdx + (b.y - cue.y) * cdy) / (cd * cd);
          if (tproj > 0.05 && tproj < 0.95) {
            const px = cue.x + cdx * tproj, py = cue.y + cdy * tproj;
            if (Math.hypot(b.x - px, b.y - py) < R * 2) blocked++;
          }
        }
        const score = cd + pd * 0.7 + cutNorm * 260 + blocked * 500;
        if (!best || score < best.score) {
          best = { score, angle: Math.atan2(cdy, cdx), dist: cd + pd };
        }
      }
    }
    const err = level === 'easy' ? 0.055 : level === 'normal' ? 0.02 : 0.004;
    const powerBase = level === 'easy' ? 0.30 : level === 'normal' ? 0.38 : 0.44;
    if (!best) {
      const t = targets[0] || state.balls[8];
      return { angle: Math.atan2(t.y - cue.y, t.x - cue.x) + (rand() - 0.5) * err * 2, power: 0.5 };
    }
    return {
      angle: best.angle + (rand() - 0.5) * 2 * err,
      power: Math.max(0.20, Math.min(0.75, powerBase + best.dist / 3200 + (rand() - 0.5) * 0.08))
    };
  }

  /* Aim guide: cue ka rasta, ghost ball, target ball kis taraf jayegi
     aur takkar ke baad cue kis taraf ghumega (deflection). */
  function aimGuide(state, angle, cuePos) {
    const cue = cuePos || state.balls[0];
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let best = null;
    for (const b of state.balls) {
      if (b.pocketed || b.n === 0) continue;
      const ox = b.x - cue.x, oy = b.y - cue.y;
      const t = ox * dx + oy * dy;
      if (t <= 0) continue;
      const px = cue.x + dx * t, py = cue.y + dy * t;
      const d = Math.hypot(b.x - px, b.y - py);
      if (d >= R * 2) continue;
      const back = Math.sqrt(R * R * 4 - d * d);
      const hitT = t - back;
      if (hitT <= 0) continue;
      if (!best || hitT < best.hitT) best = { ball: b, hitT };
    }
    const minX = 34 + R, maxX = W - 34 - R, minY = 34 + R, maxY = H - 34 - R;
    let wallT = Infinity;
    if (dx > 0.001) wallT = Math.min(wallT, (maxX - cue.x) / dx);
    if (dx < -0.001) wallT = Math.min(wallT, (minX - cue.x) / dx);
    if (dy > 0.001) wallT = Math.min(wallT, (maxY - cue.y) / dy);
    if (dy < -0.001) wallT = Math.min(wallT, (minY - cue.y) / dy);
    if (!best || wallT < best.hitT) {
      return { cueEnd: { x: cue.x + dx * wallT, y: cue.y + dy * wallT }, hit: null };
    }
    const gx = cue.x + dx * best.hitT, gy = cue.y + dy * best.hitT;
    const b = best.ball;
    let nx = b.x - gx, ny = b.y - gy;
    const nd = Math.hypot(nx, ny) || 1; nx /= nd; ny /= nd;
    /* Cue takkar ke baad side me ghumta hai: tangent direction */
    const dot = dx * nx + dy * ny;
    let tx = dx - dot * nx, ty = dy - dot * ny;
    const td = Math.hypot(tx, ty);
    if (td > 0.01) { tx /= td; ty /= td; } else { tx = 0; ty = 0; }
    return {
      cueEnd: { x: gx, y: gy }, hit: b.n,
      ghost: { x: gx, y: gy },
      targetDir: { x: nx, y: ny }, cueDeflect: { x: tx, y: ty },
      cut: Math.acos(Math.max(-1, Math.min(1, dot)))
    };
  }
  return { W, H, R, POCKETS, COLORS, groupOf, newGame, clone, remaining, legalFirst, shoot, aiShot, aiCuePos, aimGuide };
});
