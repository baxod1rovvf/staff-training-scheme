(() => {
  'use strict';

  const T = window.TOUR;
  const $ = (s) => document.querySelector(s);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ICONS = {
    door: '<path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3"/><path d="M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z"/>',
    ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    fan: '<path d="M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618l1.45-5.412Z"/><path d="M12 12v.01"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    tv: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
    blinds: '<path d="M3 3h18"/><path d="M20 7H8"/><path d="M20 11H8"/><path d="M10 19h10"/><path d="M8 15h12"/><path d="M4 3v14"/><circle cx="4" cy="19" r="2"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    down: '<path d="m6 9 6 6 6-6"/>'
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ICONS.check}</svg>`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (v) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  const easeInOut = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);

  const store = {
    get(k) { try { return localStorage.getItem('edunest.' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('edunest.' + k, v); } catch (e) { /* private mode */ } }
  };

  // ---------- state ----------
  let lang = ['uz', 'ru', 'en'].includes(store.get('lang')) ? store.get('lang') : 'uz';
  let path = ['street', 'doors'];   // the current walk, one scene per step
  let door = null;                  // chosen entrance
  let stepPx = 1000, vw = 0, vh = 0, fw = 0, fh = 0;
  let anim = null, settleTimer = 0, touching = false, lastY = 0, lastDir = 1;
  let dotsScene = null, bgScene = null, bgFront = 'A', roomOpen = null;

  const maxSteps = Math.max(...Object.values(T.doors).filter(Boolean).map((p) => p.length)); // + one branch
  const t = (k) => (T.text[lang] && T.text[lang][k]) || T.text.en[k] || k;
  const loc = (o) => (o && (o[lang] || o.en || o.uz)) || '';

  // ---------- photo layers ----------
  const layers = {};
  const layerBox = $('#layers');
  Object.entries(T.scenes).forEach(([id, sc], i) => {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    if (i > 2) img.loading = 'eager';
    img.src = sc.photo;
    layerBox.appendChild(img);
    layers[id] = img;
  });

  // ---------- layout ----------
  function layout(force) {
    const w = window.innerWidth, h = window.innerHeight;
    const p = getP();
    const heightJump = Math.abs(h - vh) > 140; // ignore phone address-bar wobble
    if (!force && w === vw && !heightJump) return;
    vw = w; vh = h;
    // Photos are 3:4. Fill the height, but keep at least 86% of the photo's width on screen.
    fh = Math.min(vh, vw / (0.75 * 0.86));
    fw = fh * 0.75;
    const root = document.documentElement.style;
    root.setProperty('--fw', fw + 'px');
    root.setProperty('--fh', fh + 'px');
    const frame = $('#frame');
    frame.classList.toggle('fade-y', fh < vh - 2);
    frame.classList.toggle('fade-x', fw < vw - 2 && !(fh < vh - 2));
    stepPx = Math.round(Math.max(600, vh * 1.4));
    updateTrack();
    window.scrollTo(0, p * stepPx);
    render();
  }

  function updateTrack() {
    $('#track').style.height = ((path.length - 1) * stepPx + window.innerHeight) + 'px';
  }

  function getP() {
    if (!stepPx) return 0;
    return clamp(window.scrollY / stepPx, 0, path.length - 1);
  }

  // ---------- moves between photos ----------
  function moveFor(a, b) {
    const m = T.moves[a + '>' + b];
    if (m) return m;
    // a dot that leads from a to b: zoom toward it
    const dot = (T.dots[a] || []).find((d) => d.to === b);
    const w = 0.45;
    const x = dot ? dot.x : 0.5, y = dot ? dot.y : 0.5;
    return { zoom: [clamp(x - w / 2, 0, 1 - w), clamp(y - w / 2, 0, 1 - w), w] };
  }

  // Returns the photos to draw: position (fractions of the frame), scale, opacity.
  function layersAt(a, b, k) {
    if (!b || k <= 0) return [{ id: a, x: 0, y: 0, s: 1, o: 1 }];
    if (reduceMotion) return [{ id: a, x: 0, y: 0, s: 1, o: 1 }, { id: b, x: 0, y: 0, s: 1, o: smooth(k) }];
    const m = moveFor(a, b);
    if (m.turn) {
      const dir = m.turn === 'left' ? -1 : 1;
      const sa = 1 + 0.08 * k, sb = 1.08 - 0.08 * k;
      return [
        { id: a, x: -dir * 0.35 * k - (sa - 1) / 2, y: -(sa - 1) / 2, s: sa, o: 1 },
        { id: b, x: dir * 0.35 * (1 - k) - (sb - 1) / 2, y: -(sb - 1) / 2, s: sb, o: smooth((k - 0.15) / 0.6) }
      ];
    }
    const [rx, ry, rw] = m.zoom;
    const size = Math.pow(rw, k);            // part of photo A still on screen
    const fx = rx / (1 - rw), fy = ry / (1 - rw); // the point we walk toward stays put
    const ox = fx * (1 - size), oy = fy * (1 - size);
    return [
      { id: a, x: -ox / size, y: -oy / size, s: 1 / size, o: 1 },
      { id: b, x: (rx - ox) / size, y: (ry - oy) / size, s: rw / size, o: smooth((k - 0.4) / 0.45) }
    ];
  }

  // ---------- render ----------
  function render() {
    const p = getP();
    const n = path.length;
    let i = Math.floor(p), k = p - i;
    if (i >= n - 1) { i = n - 1; k = 0; }
    const a = path[i], b = path[i + 1];
    const list = layersAt(a, b, k);
    const shown = new Set(list.map((l) => l.id));
    for (const [id, img] of Object.entries(layers)) {
      if (!shown.has(id)) { img.style.visibility = 'hidden'; continue; }
    }
    list.forEach((l, idx) => {
      const img = layers[l.id];
      img.style.visibility = 'visible';
      img.style.zIndex = idx + 1;
      img.style.opacity = l.o.toFixed(3);
      img.style.transform = `translate3d(${(l.x * fw).toFixed(2)}px, ${(l.y * fh).toFixed(2)}px, 0) scale(${l.s.toFixed(4)})`;
    });

    const near = Math.round(p);
    const settled = Math.abs(p - near) < 0.02 && !anim;
    const scene = path[near];
    setBg(k < 0.5 ? a : (b || a));
    showDots(settled ? scene : null);

    // welcome text fades as soon as the walk starts
    const w = 1 - smooth(p / 0.35);
    const wel = $('#welcome');
    wel.style.opacity = w.toFixed(3);
    wel.style.visibility = w <= 0.01 ? 'hidden' : 'visible';

    // caption
    $('#sceneTitle').textContent = scene === 'street' ? '' : t(T.scenes[scene].title);
    setHint(hintFor(scene, near));
    $('.progress-fill').style.transform = `scaleY(${clamp(p / maxSteps, 0, 1).toFixed(4)})`;

    $('#backBtn').hidden = p < 0.5;
    const hubIdx = path.indexOf('hub');
    $('#skipBtn').hidden = hubIdx !== -1 && p > hubIdx - 0.5;
  }

  function hintFor(scene, idx) {
    const dots = T.dots[scene] || [];
    const atEnd = idx === path.length - 1;
    if (dots.some((d) => d.kind === 'room')) return 'pickRoom';
    if (dots.some((d) => d.kind === 'go') && atEnd) return 'whereTo';
    if (dots.some((d) => d.kind === 'door') && !door) return scene === 'street' ? 'scrollCue' : 'chooseDoor';
    return atEnd ? '' : (scene === 'street' ? 'scrollCue' : 'keepScrolling');
  }

  let hintKey = null;
  function setHint(key) {
    if (key === hintKey && setHint.lang === lang) return;
    hintKey = key; setHint.lang = lang;
    const el = $('#sceneHint');
    const arrow = key === 'scrollCue' || key === 'keepScrolling';
    el.innerHTML = key ? esc(t(key)) + (arrow ? `<span class="bounce">${icon('down')}</span>` : '') : '';
  }

  function setBg(scene) {
    if (scene === bgScene) return;
    bgScene = scene;
    const next = bgFront === 'A' ? 'B' : 'A';
    const img = $('#bg' + next);
    img.src = T.scenes[scene].photo;
    $('#bg' + next).classList.add('on');
    $('#bg' + bgFront).classList.remove('on');
    bgFront = next;
  }

  // ---------- dots ----------
  function showDots(scene) {
    const box = $('#dots');
    if (scene !== dotsScene || box.dataset.lang !== lang) {
      if (scene) buildDots(scene);
      if (scene) dotsScene = scene;
    }
    const on = !!scene && (T.dots[scene] || []).length > 0;
    box.classList.toggle('on', on);
    box.setAttribute('aria-hidden', on ? 'false' : 'true');
    box.querySelectorAll('button').forEach((b) => { b.tabIndex = on ? 0 : -1; });
  }

  function buildDots(scene) {
    const box = $('#dots');
    box.dataset.lang = lang;
    box.innerHTML = '';
    (T.dots[scene] || []).forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dot dot--' + d.kind;
      btn.style.left = (d.x * 100) + '%';
      btn.style.top = (d.y * 100) + '%';
      let label;
      if (d.kind === 'room') {
        const r = T.rooms[d.room] || {};
        label = loc(r.name) || t('room');
        btn.innerHTML = `<span class="pin"><span class="core">${icon('door')}</span></span><span class="tag">${esc(label)}</span>`;
        btn.addEventListener('click', () => openRoom(d.room, scene, d));
      } else {
        label = t(d.label);
        btn.innerHTML = `<span class="pin"></span><span class="tag">${esc(label)}</span>`;
        btn.addEventListener('click', () => (d.kind === 'door' ? chooseDoor(d.door) : goTo(d.to)));
      }
      btn.setAttribute('aria-label', label);
      box.appendChild(btn);
    });
  }

  function chooseDoor(which) {
    const route = T.doors[which];
    if (!route) { toast(t('doorSoon')); return; }
    door = which;
    path = route.slice();
    updateTrack();
    animateTo(Math.max(2, Math.round(getP()) + 1));
  }

  function goTo(sceneId) {
    const i = Math.round(getP());
    path = path.slice(0, i + 1).concat([sceneId]);
    updateTrack();
    animateTo(i + 1);
  }

  // ---------- scrolling ----------
  function animateTo(step, maxDur) {
    step = clamp(step, 0, path.length - 1);
    const from = window.scrollY, to = step * stepPx;
    const dist = Math.abs(to - from) / stepPx;
    if (dist < 0.002) { window.scrollTo(0, to); render(); return; }
    const dur = reduceMotion ? 1 : clamp(dist * 1100, 350, maxDur || 2600);
    const start = performance.now();
    const token = {};
    anim = token;
    const tick = (now) => {
      if (anim !== token) return;
      const k = clamp((now - start) / dur, 0, 1);
      window.scrollTo(0, from + (to - from) * easeInOut(k));
      if (k < 1) requestAnimationFrame(tick);
      else { anim = null; render(); }
    };
    requestAnimationFrame(tick);
  }

  function stopAnim() { if (anim) { anim = null; render(); } }

  function settle() {
    if (touching || anim) return;
    const p = getP();
    const lo = Math.floor(p), frac = p - lo;
    if (frac < 0.002 || frac > 0.998) { render(); return; }
    const target = lastDir > 0 ? (frac > 0.2 ? lo + 1 : lo) : (frac < 0.8 ? lo : lo + 1);
    animateTo(target, 900);
  }

  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y !== lastY) lastDir = y > lastY ? 1 : -1;
    lastY = y;
    render();
    if (!anim) { clearTimeout(settleTimer); settleTimer = setTimeout(settle, 170); }
  }, { passive: true });

  window.addEventListener('wheel', (e) => {
    stopAnim();
    // at the end of the walk: point at the dots instead of doing nothing
    if (e.deltaY > 0 && getP() >= path.length - 1 - 0.001) nudge();
  }, { passive: true });
  window.addEventListener('touchstart', () => { touching = true; stopAnim(); }, { passive: true });
  window.addEventListener('touchend', () => {
    touching = false;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 220);
  }, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (roomOpen) return;
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Home', 'End'].includes(e.key) && e.target === document.body) {
      e.preventDefault();
      const cur = Math.round(getP());
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        if (cur >= path.length - 1) nudge(); else animateTo(cur + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') animateTo(cur - 1);
      else if (e.key === 'Home') animateTo(0, 2600);
      else animateTo(path.length - 1, 2600);
    }
  });

  let nudgeTimer = 0;
  function nudge() {
    const cap = $('.caption');
    cap.classList.remove('flash');
    void cap.offsetWidth;
    cap.classList.add('flash');
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => cap.classList.remove('flash'), 900);
  }

  $('#backBtn').addEventListener('click', () => animateTo(Math.ceil(getP() - 0.01) - 1));
  $('#skipBtn').addEventListener('click', () => {
    if (!door) { door = 'right'; path = T.doors.right.slice(); updateTrack(); }
    const hub = path.indexOf('hub');
    animateTo(hub === -1 ? path.length - 1 : hub, 2400);
  });

  // ---------- toast ----------
  let toastTimer = 0;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
  }

  // ---------- room card ----------
  const dlg = $('#room');

  function openRoom(id, scene, dot) {
    roomOpen = { id, scene, dot };
    if (!dlg.open) dlg.showModal();
    fillRoom();
  }

  function fillRoom() {
    if (!roomOpen) return;
    const { id, scene, dot } = roomOpen;
    const r = T.rooms[id] || {};
    const hero = $('#roomHero');
    hero.style.backgroundImage = `url("${T.scenes[scene].photo}")`;
    placeHero(hero, dot);
    $('#roomName').textContent = loc(r.name) || t('room');

    const parts = [];
    const stats = [];
    if (r.size) stats.push(`<div class="stat"><div class="stat-label">${icon('ruler')}${esc(t('size'))}</div><div class="stat-value">${esc(r.size)} <small>m²</small></div></div>`);
    if (r.students) stats.push(`<div class="stat"><div class="stat-label">${icon('users')}${esc(t('capacity'))}</div><div class="stat-value">${esc(r.students)} <small>${esc(t('students'))}</small></div></div>`);
    if (stats.length) parts.push(`<div class="stats">${stats.join('')}</div>`);

    if (r.teachers && r.teachers.length) {
      const items = r.teachers.map((tc) => {
        const name = loc(tc.name);
        const chips = (tc.subjects || []).map((s) => `<span class="chip">${esc(loc(T.subjects[s]) || s)}</span>`).join('');
        return `<div class="teacher"><span class="avatar" aria-hidden="true">${esc(name.charAt(0))}</span><div><div class="teacher-name">${esc(name)}</div><div class="chips">${chips}</div></div></div>`;
      }).join('');
      parts.push(`<section class="room-section"><h3>${esc(t('teachers'))}</h3>${items}</section>`);
    }

    if (r.amenities && r.amenities.length) {
      const items = r.amenities.map((a) => {
        const am = T.amenities[a] || {};
        return `<li>${icon(am.icon)}${esc(loc(am) || a)}</li>`;
      }).join('');
      parts.push(`<section class="room-section"><h3>${esc(t('amenities'))}</h3><ul class="amenities">${items}</ul></section>`);
    }

    if (r.other) parts.push(`<section class="room-section"><p>${esc(loc(r.other))}</p></section>`);
    if (!parts.length) parts.push(`<p class="room-soon">${esc(t('roomSoon'))}</p>`);

    $('#roomContent').innerHTML = parts.join('');
    $('#roomClose').setAttribute('aria-label', t('close'));
  }

  // Centre the room's door in the card's top picture (until rooms have their own photos).
  function placeHero(hero, dot) {
    const w = hero.clientWidth || 390, h = hero.clientHeight || 180;
    const bw = Math.max(w * 2.2, h / 0.75), bh = bw / 0.75;
    const x = clamp(w / 2 - dot.x * bw, w - bw, 0);
    const y = clamp(h / 2 - dot.y * bh, h - bh, 0);
    hero.style.backgroundSize = `${bw}px ${bh}px`;
    hero.style.backgroundPosition = `${x}px ${y}px`;
  }

  $('#roomClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { roomOpen = null; });

  // ---------- language ----------
  function applyLang(next) {
    lang = next;
    store.set('lang', lang);
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
    document.querySelectorAll('[data-html]').forEach((el) => { el.innerHTML = t(el.dataset.html); }); // own texts from data.js
    document.querySelectorAll('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    dotsScene = null;
    render();
    fillRoom();
  }
  document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => applyLang(b.dataset.lang)));

  // ---------- start ----------
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('resize', () => layout(false));
  applyLang(lang);
  layout(true);
  window.scrollTo(0, 0);
  render();
})();
