// The light on a pool floor: the one moving picture on the site, behind whatever fills as you work.
// A surface made of eight waves bends the sunlight. Each cell of a fine grid is drawn where its light lands, and the
// smaller it gets there the brighter it shines: that makes the net of light you see in real water. Red, green and blue
// bend a little differently, so the brightest lines get thin coloured edges.
// App.water(host) puts it behind the host's content. There is one canvas for the whole site. It stands still when the
// device asks for less motion and rests when it is off the screen. The still picture (css/water.webp) stays when there is no
// graphics chip to draw it, and a device that turns out to be too slow keeps the last frame: the water never slows the page.
(function () {
  const App = window.App;
  // direction, length in px, how strongly it bends the light
  const WAVES = [[0.35, 205, 0.65], [1.55, 162, 0.68], [2.75, 133, 0.65], [0.95, 104, 0.57], [2.1, 81, 0.49], [-0.25, 61, 0.38], [1.25, 45, 0.25], [2.5, 34, 0.15]];
  const DEEP = [0.49, 0.745, 0.815], SUN = [0.18, 0.105, 0.082], CELL = 3.5, EDGE = 60, FRAME = 33;

  const VERTEX = 'attribute vec2 p;uniform vec2 size;uniform float t,bend;uniform vec4 w[8];varying vec2 from,to;' +
    'void main(){vec2 g=vec2(0.);for(int i=0;i<8;i++)g+=w[i].xy*w[i].z*cos(dot(w[i].xy,p)+w[i].w*t+float(i)*1.7);' +
    'from=p;to=p-bend*g;vec2 c=to/size*2.-1.;gl_Position=vec4(c.x,-c.y,0.,1.);}';
  const PIXEL = '#extension GL_OES_standard_derivatives:enable\nprecision highp float;varying vec2 from,to;uniform vec3 sun;' +
    'float area(vec2 v){vec2 a=dFdx(v),b=dFdy(v);return abs(a.x*b.y-a.y*b.x);}' +
    'void main(){gl_FragColor=vec4(sun*min(area(from)/max(area(to),1e-6),14.),1.);}';

  let canvas = null, gl = null, u = null, count = 0, w = 0, h = 0, host = null, raf = 0, shown = false, last = 0, before = 0, pace = 16, frames = 0, tested = false, seen, sized;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  function setup() {
    if (canvas) return !!gl;
    canvas = document.createElement('canvas');
    canvas.className = 'water'; canvas.setAttribute('aria-hidden', 'true');
    gl = canvas.getContext('webgl', { alpha: false, antialias: true, failIfMajorPerformanceCaveat: true });
    if (!gl || !gl.getExtension('OES_standard_derivatives')) { gl = null; return false; }
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, PIXEL]].forEach(([type, src]) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(program, s); });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl = null; return false; }
    gl.useProgram(program);
    u = {}; ['size', 't', 'bend', 'w', 'sun'].forEach(n => { u[n] = gl.getUniformLocation(program, n); });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    canvas.addEventListener('webglcontextlost', () => { gl = null; stop(); canvas.remove(); });
    return true;
  }

  function size() {
    if (!host || !gl) return;
    w = host.clientWidth; h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    // smaller waves in a small pool; longer waves travel faster, as on real water
    const all = new Float32Array(32), scale = w < 700 ? 0.7 : 1;
    WAVES.forEach((v, i) => { const k = 2 * Math.PI / (v[1] * scale); all.set([Math.cos(v[0]) * k, Math.sin(v[0]) * k, v[2] / (k * k), (i % 2 ? -1 : 1) * 3.3 * Math.sqrt(k)], i * 4); });
    gl.uniform4fv(u.w, all);
    const nx = Math.ceil((w + 2 * EDGE) / CELL), ny = Math.ceil((h + 2 * EDGE) / CELL), v = new Float32Array(nx * ny * 12);
    let k = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = i * CELL - EDGE, y = j * CELL - EDGE, X = x + CELL, Y = y + CELL;
      v.set([x, y, X, y, x, Y, X, y, X, Y, x, Y], k); k += 12;
    }
    count = k / 2;
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    draw(performance.now());
  }

  function draw(now) {
    if (!gl || !count) return;
    gl.clearColor(DEEP[0], DEEP[1], DEEP[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.size, w, h); gl.uniform1f(u.t, 40 + now / 1000);
    [0.94, 1, 1.06].forEach((bend, i) => { gl.uniform3f(u.sun, i === 0 ? SUN[0] : 0, i === 1 ? SUN[1] : 0, i === 2 ? SUN[2] : 0); gl.uniform1f(u.bend, bend); gl.drawArrays(gl.TRIANGLES, 0, count); });
  }
  // one frame, drawn twice, the second time with a watch: without a graphics chip it takes far too long
  function tooSlow() {
    const px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    draw(0); wait();
    const t = performance.now();
    draw(50); wait();
    return performance.now() - t > 20;
  }
  // and while it runs: when the last frames came at fewer than 20 a second, it stands still for good
  const tired = () => frames > 60 && pace > 50;
  const step = now => {
    if (now - before < 1000) { pace += (now - before - pace) / 20; frames++; }
    before = now;
    if (tired()) return stop();
    raf = requestAnimationFrame(step);
    if (now - last >= FRAME) { last = now; draw(now); }
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const run = () => { if (!raf && gl && shown && !tired() && !still.matches) raf = requestAnimationFrame(step); };
  still.addEventListener('change', () => still.matches ? stop() : run());

  App.water = el => {
    if (!el || !setup()) return;
    if (!seen) {
      seen = new IntersectionObserver(es => { shown = es[es.length - 1].isIntersecting; if (shown) run(); else stop(); });
      sized = new ResizeObserver(size);
      seen.observe(canvas);
    }
    stop();
    host = el; host.prepend(canvas);
    if (!tested) {
      tested = true; size();
      if (count && tooSlow()) { gl = null; canvas.remove(); return; }
    }
    sized.disconnect(); sized.observe(host);
    run();
    App.onLeave(() => { if (host === el) { stop(); sized.disconnect(); host = null; } });
  };
})();
