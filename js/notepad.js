// One small notepad that floats over the page (step 2 of the Reading and Listening analysis): drag it by its top bar,
// pull any edge or corner to change its size. Its place and size are kept on this device only — a phone and a laptop
// need different ones; the text belongs to the page that opened it.
(function () {
  const App = window.App, esc = App.esc;
  const KEY = 'ielts-daily.notepad', MIN_W = 220, MIN_H = 150, STEP = 16, EDGE = 8;
  const saved = () => { try { const g = JSON.parse(localStorage.getItem(KEY)); return g && [g.x, g.y, g.w, g.h].every(Number.isFinite) ? g : null; } catch (e) { return null; } };
  const between = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

  // the part of the window you can see (on a phone that is only what is above the keyboard), with a little space at its edges
  const area = () => {
    const v = window.visualViewport, W = document.documentElement.clientWidth;
    const a = v && v.scale < 1.01 ? { x: v.offsetLeft, y: v.offsetTop, w: Math.min(W, v.width), h: v.height } : { x: 0, y: 0, w: W, h: window.innerHeight };
    return { x: a.x + EDGE, y: a.y + EDGE, w: a.w - 2 * EDGE, h: a.h - 2 * EDGE };
  };
  // until you move it: at the bottom right (on a phone across the bottom, above the menu)
  const firstPlace = a => {
    const bar = App.$('.topbar'), r = bar && bar.getBoundingClientRect(), bottom = r && r.height && r.top > a.h / 2 ? r.top - EDGE : a.y + a.h;
    const small = a.w <= 760, gap = small ? 0 : EDGE, w = small ? a.w : 300, h = between(a.h * (small ? .3 : .42), 190, 360);
    return { x: a.x + a.w - w - gap, y: bottom - h - gap, w, h };
  };

  // o: { text, placeholder, onInput(text), onChange() } → { el, focus(), text(), foot(message) }
  App.notepad = o => {
    const el = document.createElement('section');
    el.className = 'floatpad';
    el.setAttribute('aria-label', 'Notepad');
    el.innerHTML = '<div class="fp-head" tabindex="0" role="button" aria-label="Move the notepad: drag it or press the arrow keys. Shift and the arrow keys change its size" title="Drag to move">Notepad</div>' +
      '<textarea aria-label="Your notes" autocapitalize="none" placeholder="' + esc(o.placeholder || '') + '"></textarea><p class="fp-foot" aria-live="polite"></p>' +
      ['n', 's', 'e', 'w', 'ne', 'sw', 'nw', 'se'].map(d => '<i class="fp-h" data-dir="' + d + '" aria-hidden="true"></i>').join('');
    const area$ = App.$('textarea', el), head = App.$('.fp-head', el), foot = App.$('.fp-foot', el);
    let want = saved(), box = null;      // where you put it; where it is now (a smaller window pushes it inside)

    // (never past the right edge, also in the moment a window gets smaller)
    const show = b => { box = b; el.style.left = 'min(' + b.x + 'px, 100% - ' + (b.w + EDGE) + 'px)'; el.style.top = b.y + 'px'; el.style.width = b.w + 'px'; el.style.height = b.h + 'px'; };
    const place = () => {
      const a = area(), g = want || firstPlace(a), w = between(g.w, Math.min(MIN_W, a.w), a.w), h = between(g.h, Math.min(MIN_H, a.h), a.h);
      show({ x: between(g.x, a.x, a.x + a.w - w), y: between(g.y, a.y, a.y + a.h - h), w, h });
    };
    const keep = () => { want = box; try { localStorage.setItem(KEY, JSON.stringify(box)); } catch (e) { /* storage full: it stays for this visit */ } };
    // dir '' moves it; 'n', 'se', … move those edges
    const change = (from, dir, dx, dy) => {
      const a = area();
      if (!dir) { show({ x: between(from.x + dx, a.x, a.x + a.w - from.w), y: between(from.y + dy, a.y, a.y + a.h - from.h), w: from.w, h: from.h }); return; }
      let l = from.x, t = from.y, r = l + from.w, b = t + from.h;
      if (dir.includes('w')) l = between(l + dx, a.x, r - MIN_W);
      if (dir.includes('e')) r = between(r + dx, l + MIN_W, a.x + a.w);
      if (dir.includes('n')) t = between(t + dy, a.y, b - MIN_H);
      if (dir.includes('s')) b = between(b + dy, t + MIN_H, a.y + a.h);
      show({ x: l, y: t, w: r - l, h: b - t });
    };
    const grab = (h, dir) => {
      h.addEventListener('mousedown', e => e.preventDefault());   // (the cursor stays in your notes, and no text gets selected)
      h.addEventListener('pointerdown', e => {
        if (e.button) return;
        const from = box, x = e.clientX, y = e.clientY;
        const move = ev => { if (ev.pointerId === e.pointerId) change(from, dir, ev.clientX - x, ev.clientY - y); };
        const end = ev => {
          if (ev.pointerId !== e.pointerId) return;
          h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', end); h.removeEventListener('pointercancel', end);
          el.classList.remove('moving');
          if (box !== from) keep();
        };
        h.setPointerCapture(e.pointerId);
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
        el.classList.add('moving');
      });
    };
    grab(head, '');
    App.$$('.fp-h', el).forEach(h => grab(h, h.dataset.dir));
    head.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
      if (!d) return;
      e.preventDefault();
      if (e.shiftKey) { want = { x: box.x, y: box.y, w: Math.max(MIN_W, box.w + d[0]), h: Math.max(MIN_H, box.h + d[1]) }; place(); } else change(box, '', d[0], d[1]);
      keep();
    });

    area$.value = o.text || '';
    area$.oninput = () => o.onInput && o.onInput(area$.value);
    area$.onchange = () => o.onChange && o.onChange();
    // stays inside when the window, or the space above the keyboard, changes; stops once the page has gone
    const v = window.visualViewport, onSize = () => {
      if (el.isConnected) { place(); return; }
      window.removeEventListener('resize', onSize);
      if (v) { v.removeEventListener('resize', onSize); v.removeEventListener('scroll', onSize); }
    };
    window.addEventListener('resize', onSize);
    if (v) { v.addEventListener('resize', onSize); v.addEventListener('scroll', onSize); }
    place();
    return { el, text: () => area$.value, focus: () => area$.focus({ preventScroll: true }), foot: t => { if (foot.textContent !== t) foot.textContent = t; } };
  };
})();
