// "How it works" hero: the three critics as three objects, each shaped by how it reads.
//   Statistician  — a faceted gem that turns in discrete ticks (it counts).
//   Sequentialist — a ring with a bead running round it (it reads in order, with memory).
//   Contextualist — a sphere of points laced with links (every word looks at every other).
// While a review is read, its words stream in from the sample card to all three; after the
// verdict each object glows with its call. Built only from the parts in vendor/three.min.js.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  Points,
  PointsMaterial,
  RoomEnvironment,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from '../vendor/three.min.js';

const C = {
  mint: new Color('#2bd4a4'),
  coral: new Color('#ff5a36'),
  sun: new Color('#ffc53d'),
  lilac: new Color('#b9aee6'),
  cream: new Color('#f6efe2'),
  black: new Color('#000000'),
};
const KEYS = ['lr', 'lstm', 'bert'];

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// A unit icosahedron with flat faces (non-indexed, so each face gets its own normal).
function gemGeometry() {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map(([x, y, z]) => new Vector3(x, y, z).normalize());
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const pos = new Float32Array(f.length * 9);
  f.forEach((tri, i) => tri.forEach((k, j) => pos.set([v[k].x, v[k].y, v[k].z], i * 9 + j * 3)));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function fibonacciSphere(n, r) {
  const out = new Float32Array(n * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i += 1) {
    const y = 1 - (i / (n - 1)) * 2;
    const rr = Math.sqrt(1 - y * y);
    const th = golden * i;
    out.set([Math.cos(th) * rr * r, y * r, Math.sin(th) * rr * r], i * 3);
  }
  return out;
}

// Dotted great-circle arcs between points on the sphere: the "attention" links.
function linkPoints(pairs, r, steps) {
  const out = [];
  const a = new Vector3();
  const b = new Vector3();
  for (const [p, q] of pairs) {
    a.set(...p).normalize();
    b.set(...q).normalize();
    const ang = a.angleTo(b);
    for (let i = 0; i <= steps; i += 1) {
      const s = i / steps;
      const w1 = Math.sin((1 - s) * ang) / Math.sin(ang);
      const w2 = Math.sin(s * ang) / Math.sin(ang);
      const lift = r * (1 + 0.18 * Math.sin(Math.PI * s));
      out.push((a.x * w1 + b.x * w2) * lift, (a.y * w1 + b.y * w2) * lift, (a.z * w1 + b.z * w2) * lift);
    }
  }
  return new Float32Array(out);
}

export function createCritics(canvas, { copy, labels, source, onLayout, onFallback } = {}) {
  if (!webglAvailable()) {
    onFallback?.();
    return null;
  }
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    onFallback?.();
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const camera = new PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 12);
  const dot = dotTexture();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const panel = new Group();
  scene.add(panel);

  // Statistician: the gem.
  const gemMat = new MeshPhysicalMaterial({ color: C.lilac, metalness: 0.1, roughness: 0.18, clearcoat: 1, flatShading: true, emissive: C.black });
  const gem = new Mesh(gemGeometry(), gemMat);
  const gemWrap = new Group();
  gemWrap.add(gem);

  // Sequentialist: the ring and its bead.
  const ringMat = new MeshPhysicalMaterial({ color: C.cream, metalness: 0.35, roughness: 0.22, clearcoat: 1, emissive: C.black });
  const ring = new Mesh(new TorusGeometry(0.82, 0.16, 28, 96), ringMat);
  const beadMat = new MeshPhysicalMaterial({ color: C.sun, emissive: C.sun, emissiveIntensity: 0.6, roughness: 0.3, flatShading: true });
  const bead = new Mesh(gemGeometry(), beadMat);
  bead.scale.setScalar(0.17);
  const ringWrap = new Group();
  const ringTilt = new Group();
  ringTilt.add(ring, bead);
  ringTilt.rotation.set(0.55, 0.45, 0);
  ringWrap.add(ringTilt);

  // Contextualist: a sphere of points with dotted links.
  const shellGeom = new BufferGeometry();
  shellGeom.setAttribute('position', new BufferAttribute(fibonacciSphere(340, 0.95), 3));
  const shellMat = new PointsMaterial({ map: dot, size: 0.09, color: C.cream, transparent: true, depthWrite: false, opacity: 0.95 });
  const shell = new Points(shellGeom, shellMat);
  const pairs = [[[1, 0.4, 0.2], [-0.6, 0.5, 0.6]], [[-0.8, -0.3, 0.4], [0.5, -0.6, 0.6]], [[0.2, 0.9, -0.3], [0.3, -0.9, 0.2]],
    [[0.9, -0.2, -0.4], [-0.4, 0.2, -0.9]], [[-0.2, 0.6, 0.8], [0.7, 0.1, 0.7]], [[-0.9, 0.1, -0.3], [0.1, 0.3, 1]]];
  const linkGeom = new BufferGeometry();
  linkGeom.setAttribute('position', new BufferAttribute(linkPoints(pairs, 0.95, 26), 3));
  const linkMat = new PointsMaterial({ map: dot, size: 0.07, color: C.sun, transparent: true, depthWrite: false, opacity: 0.8, blending: AdditiveBlending });
  const links = new Points(linkGeom, linkMat);
  const coreMat = new MeshPhysicalMaterial({ color: new Color('#2a2238'), roughness: 0.6, transparent: true, opacity: 0.55, emissive: C.black });
  const core = new Mesh(gemGeometry(), coreMat);
  core.scale.setScalar(0.62);
  const netWrap = new Group();
  netWrap.add(shell, links, core);

  const critics = [
    { key: 'lr', wrap: gemWrap, mats: [gemMat], glow: 0, target: null },
    { key: 'lstm', wrap: ringWrap, mats: [ringMat], glow: 0, target: null },
    { key: 'bert', wrap: netWrap, mats: [coreMat], glow: 0, target: null, points: shellMat },
  ];
  critics.forEach((c) => panel.add(c.wrap));

  // Words streaming in from the sample card.
  const STREAM = 210;
  const sPos = new Float32Array(STREAM * 3).fill(-100);
  const sT = new Float32Array(STREAM);
  const sTo = new Uint8Array(STREAM);
  const sLane = new Float32Array(STREAM);
  for (let i = 0; i < STREAM; i += 1) {
    sT[i] = -Math.random();
    sTo[i] = i % 3;
    sLane[i] = (Math.random() - 0.5) * 2;
  }
  const streamGeom = new BufferGeometry();
  streamGeom.setAttribute('position', new BufferAttribute(sPos, 3));
  const streamMat = new PointsMaterial({ map: dot, size: 0.12, color: C.sun, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.9 });
  const stream = new Points(streamGeom, streamMat);
  stream.frustumCulled = false;
  scene.add(stream);
  const srcWorld = new Vector3(-6, 0, 0);

  // ---- Layout in pixels -> world ----
  const layout = { stacked: false, radiusPx: 70, centers: [] };
  let worldPerPx = 0.01;
  function toWorld(x, y, w, h) {
    return new Vector3((x - w / 2) * worldPerPx, -(y - h / 2) * worldPerPx, 0);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    worldPerPx = (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * camera.position.z) / h;
    const cr = canvas.getBoundingClientRect();
    const box = copy?.getBoundingClientRect();
    const copyRight = box ? box.right - cr.left : w * 0.5;
    const side = w - copyRight - 40;
    let pts;
    if (side >= 380) {
      layout.stacked = false;
      const r = Math.min(side * 0.12, h * 0.095, 80);
      const cx = copyRight + 40 + side / 2;
      const cy = Math.min(h * 0.48, 440);
      const dx = Math.min(side * 0.3, r * 2.4);
      // A triangle: gem upper left, ring upper right, net below between them.
      pts = [[cx - dx, cy - r * 1.2], [cx + dx, cy - r * 1.2], [cx, cy + r * 1.9]];
      layout.radiusPx = r;
    } else {
      layout.stacked = true;
      const r = Math.min(w * 0.085, 46);
      const cy = 100 + r;
      pts = [[w / 2 - r * 3.1, cy], [w / 2, cy], [w / 2 + r * 3.1, cy]];
      layout.radiusPx = r;
    }
    layout.centers = pts;
    const scale = layout.radiusPx * worldPerPx;
    critics.forEach((c, i) => {
      c.wrap.position.copy(toWorld(pts[i][0], pts[i][1], w, h));
      c.wrap.scale.setScalar(scale);
    });
    const src = source?.getBoundingClientRect();
    if (src && !layout.stacked) srcWorld.copy(toWorld(src.right - cr.left - 20, src.top - cr.top + src.height * 0.45, w, h));
    else srcWorld.set(-100, -100, 0);
    placeLabels();
    // Bottom of the lowest label (placed radius * 1.25 + 8 below a centre, about 44px tall).
    const bottom = Math.max(...pts.map((p) => p[1])) + layout.radiusPx * 1.25 + 8 + 44;
    onLayout?.({ stacked: layout.stacked, bottom });
  }

  function placeLabels() {
    if (!labels) return;
    labels.hidden = false;
    for (const el of labels.children) {
      const i = KEYS.indexOf(el.dataset.critic);
      const p = layout.centers[i];
      if (!p) continue;
      el.style.setProperty('--x', `${Math.round(p[0])}px`);
      el.style.setProperty('--y', `${Math.round(p[1] + layout.radiusPx * 1.25 + 8)}px`);
    }
    labels.classList.toggle('is-compact', layout.stacked);
    labels.classList.add('is-placed');
  }

  // ---- Motion ----
  const pointer = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });
  let reading = false;
  let speed = 1;
  let visible = true;
  let running = false;
  let last = performance.now();
  let elapsed = 0;
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting && e.intersectionRatio >= 0.15;
    if (visible) start();
  }, { threshold: [0, 0.15, 0.4] });
  io.observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFallback?.(); });

  const tmp = new Color();
  const ctrl = new Vector3();
  function tick() {
    if (!visible || document.hidden) {
      running = false;
      return;
    }
    requestAnimationFrame(tick);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    elapsed += reduced ? 0 : dt;
    const t = elapsed;
    speed = MathUtils.damp(speed, reading ? 3.2 : 1, 2.5, dt);

    panel.rotation.y = MathUtils.damp(panel.rotation.y, reduced ? 0 : pointer.x * 0.18, 3, dt);
    panel.rotation.x = MathUtils.damp(panel.rotation.x, reduced ? 0 : pointer.y * 0.12, 3, dt);

    // Gem: turns a fifth of a revolution at a time, like a counter clicking over.
    const tickPhase = (t * 0.8 * speed) % 1;
    const step = Math.floor(t * 0.8 * speed);
    const ease = tickPhase < 0.35 ? 1 - (1 - tickPhase / 0.35) ** 3 : 1;
    gem.rotation.y = (step + ease) * (Math.PI * 2 / 5);
    gem.rotation.x = 0.35 + Math.sin(t * 0.4) * 0.1;
    // Ring: the bead runs round; the ring sways.
    const a = t * 1.6 * speed;
    bead.position.set(Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0);
    ringTilt.rotation.z = t * 0.25;
    ringWrap.rotation.y = Math.sin(t * 0.5) * 0.35;
    // Net: slow spin, links pulse.
    netWrap.rotation.y = t * 0.35 * speed;
    netWrap.rotation.x = Math.sin(t * 0.3) * 0.25;
    linkMat.opacity = reading ? 0.55 + 0.45 * Math.sin(t * 9) : 0.75 + 0.2 * Math.sin(t * 1.5);
    // Gentle float, out of step with each other.
    critics.forEach((c, i) => {
      c.wrap.position.z = Math.sin(t * 0.9 + i * 2.1) * 0.15;
      const target = c.target || null;
      c.glow = MathUtils.damp(c.glow, target ? 1 : 0, 4, dt);
      const col = target === 'Positive' ? C.mint : target === 'Negative' ? C.coral : C.sun;
      for (const m of c.mats) {
        m.emissive.copy(tmp.copy(col)).multiplyScalar(c.glow * (reading ? 0.4 + 0.3 * Math.sin(t * 8 + i) : 0.85));
      }
      if (c.points) c.points.color.copy(C.cream).lerp(col, c.glow * 0.85);
      if (reading && !target) {
        for (const m of c.mats) m.emissive.copy(C.sun).multiplyScalar(0.18 + 0.18 * Math.sin(t * 7 + i * 2));
      }
    });

    // Stream: words fly from the card to each critic while reading.
    const sp = stream.geometry.attributes.position.array;
    for (let i = 0; i < STREAM; i += 1) {
      // New flights only start while reading; ones in the air finish.
      if (sT[i] < 0 && !reading) { sp[i * 3 + 2] = -100; continue; }
      sT[i] += dt * 0.9;
      if (sT[i] > 1) {
        if (reading) sT[i] = -Math.random() * 0.6;
        sp[i * 3 + 2] = -100;
        continue;
      }
      if (sT[i] < 0) { sp[i * 3 + 2] = -100; continue; }
      const s = Math.min(1, sT[i]);
      const to = critics[sTo[i]].wrap.position;
      ctrl.set((srcWorld.x + to.x) / 2, Math.max(srcWorld.y, to.y) + 1.2 + sLane[i] * 0.6, 0.6);
      const u = 1 - s;
      sp[i * 3] = u * u * srcWorld.x + 2 * u * s * ctrl.x + s * s * to.x;
      sp[i * 3 + 1] = u * u * srcWorld.y + 2 * u * s * ctrl.y + s * s * to.y + sLane[i] * 0.15 * Math.sin(s * Math.PI);
      sp[i * 3 + 2] = u * u * 0 + 2 * u * s * ctrl.z + s * s * to.z;
    }
    stream.geometry.attributes.position.needsUpdate = true;
    stream.visible = !reduced && !layout.stacked;

    renderer.render(scene, camera);
  }
  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    tick();
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  if (copy) ro.observe(copy);
  resize();
  start();

  return {
    reading() {
      reading = true;
      critics.forEach((c) => { c.target = null; });
      for (let i = 0; i < STREAM; i += 1) if (sT[i] > 1) sT[i] = -Math.random() * 0.8;
    },
    verdict(models) {
      reading = false;
      critics.forEach((c) => {
        const label = models?.[c.key]?.label;
        c.target = label === 'Positive' || label === 'Negative' ? label : null;
      });
      start();
    },
    idle() {
      reading = false;
      critics.forEach((c) => { c.target = null; });
    },
  };
}
