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
    const speed = 180 + power * 1150;
    cue.vx = Math.cos(angle) * speed;
    cue.vy = Math.sin(angle) * speed;
    state.ballInHand = false;
    state.shotCount++;

    const pocketed = [];
    let firstContact = null, railAfterContact = false, scratch = false;
    const frames = [snapshot(state)];
    const dt = 1 / 240;
    let steps = 0;
    while (steps++ < 240 * 25) {
      let moving = false;
      for (const b of state.balls) {
        if (b.pocketed) continue;
        if (Math.abs(b.vx) > 4 || Math.abs(b.vy) > 4) moving = true;
        b.x += b.vx * dt; b.y += b.vy * dt;
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 0) {
          const ns = Math.max(0, sp - 150 * dt - sp * 0.55 * dt);
          b.vx *= ns / sp; b.vy *= ns / sp;
          if (ns < 5) { b.vx = 0; b.vy = 0; }
        }
        for (const p of POCKETS) {
          if (Math.hypot(b.x - p.x, b.y - p.y) < POCKET_R) {
            b.pocketed = true; b.vx = 0; b.vy = 0;
            if (b.n === 0) scratch = true; else pocketed.push(b.n);
            break;
          }
        }
        if (b.pocketed) continue;
        const minX = 34 + R, maxX = W - 34 - R, minY = 34 + R, maxY = H - 34 - R;
        if (b.x < minX) { b.x = minX; b.vx = Math.abs(b.vx) * 0.82; if (firstContact !== null) railAfterContact = true; }
        if (b.x > maxX) { b.x = maxX; b.vx = -Math.abs(b.vx) * 0.82; if (firstContact !== null) railAfterContact = true; }
        if (b.y < minY) { b.y = minY; b.vy = Math.abs(b.vy) * 0.82; if (firstContact !== null) railAfterContact = true; }
        if (b.y > maxY) { b.y = maxY; b.vy = -Math.abs(b.vy) * 0.82; if (firstContact !== null) railAfterContact = true; }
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
    if (eightDown) {
      state.over = true;
      state.winner = (clearedBefore && !foul) ? player : other;
      state.message = state.winner === player ? '8-ball pocket! Jeet gaye! 🏆' : '8-ball galat time par gaya — haar gaye!';
      return { ok: true, state, frames, pocketed, foul, firstContact };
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
    return { ok: true, state, frames, pocketed, foul, firstContact };
  }
  function snapshot(state) {
    return state.balls.map(b => [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, b.pocketed ? 1 : 0]);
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
    const powerBase = level === 'easy' ? 0.42 : level === 'normal' ? 0.52 : 0.58;
    if (!best) {
      const t = targets[0] || state.balls[8];
      return { angle: Math.atan2(t.y - cue.y, t.x - cue.x) + (rand() - 0.5) * err * 2, power: 0.65 };
    }
    return {
      angle: best.angle + (rand() - 0.5) * 2 * err,
      power: Math.max(0.25, Math.min(0.9, powerBase + best.dist / 2400 + (rand() - 0.5) * 0.08))
    };
  }
  return { W, H, R, POCKETS, COLORS, groupOf, newGame, clone, remaining, legalFirst, shoot, aiShot };
});
