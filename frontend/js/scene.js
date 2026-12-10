// The 3D reel in the hero. Its three holes are the three critics: after a verdict
// each hole shows that model's call. Drag to spin it; it follows the cursor a little.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  Points,
  PointsMaterial,
  RoomEnvironment,
  Scene,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
  ACESFilmicToneMapping,
  Vector3,
  WebGLRenderer,
} from '../vendor/three.min.js';

const COLORS = {
  ink: new Color('#1b1824'),
  cream: new Color('#f6efe2'),
  coral: new Color('#ff5a36'),
  mint: new Color('#2bd4a4'),
  idle: new Color('#3a3448'),
};
const HOLE_ANGLES = [90, 210, 330].map((d) => MathUtils.degToRad(d));
const HOLE_RADIUS = 0.27;
const HOLE_DISTANCE = 0.58;

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

function reelShape() {
  const shape = new Shape();
  shape.absarc(0, 0, 1, 0, Math.PI * 2, false);
  for (const a of HOLE_ANGLES) {
    const hole = new Path();
    hole.absarc(Math.cos(a) * HOLE_DISTANCE, Math.sin(a) * HOLE_DISTANCE, HOLE_RADIUS, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const hub = new Path();
  hub.absarc(0, 0, 0.1, 0, Math.PI * 2, true);
  shape.holes.push(hub);
  return shape;
}

function sprocketTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#17141f';
  g.fillRect(0, 0, 64, 512);
  g.fillStyle = 'rgba(246,239,226,0.85)';
  for (let y = 6; y < 512; y += 32) {
    g.beginPath();
    g.roundRect(5, y, 9, 16, 3);
    g.roundRect(50, y, 9, 16, 3);
    g.fill();
  }
  for (let y = 0; y < 512; y += 128) {
    const grad = g.createLinearGradient(0, y, 0, y + 120);
    grad.addColorStop(0, 'rgba(255,90,54,0.35)');
    grad.addColorStop(1, 'rgba(43,212,164,0.25)');
    g.fillStyle = grad;
    g.fillRect(19, y + 6, 26, 114);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,214,170,0.55)');
  grad.addColorStop(0.45, 'rgba(255,140,90,0.14)');
  grad.addColorStop(1, 'rgba(255,140,90,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function beamTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  g.filter = 'blur(26px)';
  const grad = g.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, 'rgba(255,232,200,0.95)');
  grad.addColorStop(0.35, 'rgba(255,214,170,0.42)');
  grad.addColorStop(1, 'rgba(255,190,140,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(40, 256);
  g.lineTo(1000, 70);
  g.lineTo(1000, 442);
  g.closePath();
  g.fill();
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export function createScene(canvas, { onFallback, avoid, onLayout } = {}) {
  if (!webglAvailable()) {
    onFallback?.();
    return null;
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch {
    onFallback?.();
    return null;
  }
  // 1.5x is sharp enough for a soft, moving scene and draws ~27% fewer pixels than 1.75x.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.setClearColor('#14121c', 1);

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
  pmrem.dispose();

  // The theatre backdrop is drawn in the scene (an opaque canvas keeps additive light honest).
  const bgCanvas = document.createElement('canvas');
  const bgTexture = new CanvasTexture(bgCanvas);
  bgTexture.colorSpace = SRGBColorSpace;
  scene.background = bgTexture;
  function paintBackdrop(w, h, cx, cy) {
    const bw = Math.max(2, Math.round(w / 4));
    const bh = Math.max(2, Math.round(h / 4));
    if (bw !== bgCanvas.width || bh !== bgCanvas.height) {
      bgCanvas.width = bw;
      bgCanvas.height = bh;
      bgTexture.dispose(); // re-allocate at the new size instead of updating in place
    }
    const g = bgCanvas.getContext('2d');
    const sx = bgCanvas.width / w;
    g.fillStyle = '#14121c';
    g.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
    const grad = g.createRadialGradient(cx * sx, cy * sx, 0, cx * sx, cy * sx, Math.max(w, h) * 0.62 * sx);
    grad.addColorStop(0, '#33273f');
    grad.addColorStop(0.45, '#1d1828');
    grad.addColorStop(1, '#14121c');
    g.fillStyle = grad;
    g.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
    bgTexture.needsUpdate = true;
  }

  const camera = new PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 7.2);

  // Reel body, rim and hub.
  const reel = new Group();
  const body = new Mesh(
    new ExtrudeGeometry(reelShape(), {
      depth: 0.2,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.035,
      bevelSegments: 6,
      curveSegments: 96,
    }),
    new MeshPhysicalMaterial({
      color: COLORS.ink,
      metalness: 0.0,
      roughness: 0.5,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    }),
  );
  body.geometry.center();
  reel.add(body);

  const rim = new Mesh(
    new TorusGeometry(1.04, 0.028, 24, 160),
    new MeshStandardMaterial({ color: COLORS.cream, metalness: 1, roughness: 0.28 }),
  );
  reel.add(rim);

  // One disc per critic, sitting in its hole. Flat, untone-mapped colour, exactly like the logo.
  const discs = HOLE_ANGLES.map((a, i) => {
    const base = (i === 2 ? COLORS.coral : COLORS.idle).clone();
    const mat = new MeshBasicMaterial({ color: base.clone(), transparent: true, opacity: i === 2 ? 1 : 0, toneMapped: false });
    const disc = new Mesh(new CylinderGeometry(HOLE_RADIUS * 0.86, HOLE_RADIUS * 0.86, 0.12, 64), mat);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(Math.cos(a) * HOLE_DISTANCE, Math.sin(a) * HOLE_DISTANCE, 0);
    reel.add(disc);
    return { mesh: disc, mat, base, glowNow: 0, target: { color: base.clone(), opacity: mat.opacity, glow: 0 } };
  });
  const WHITE = new Color('#ffffff');

  const root = new Group();
  root.add(reel);
  scene.add(root);

  // Film strip unspooling from the reel's edge, waving gently.
  const STRIP_SEGMENTS = 90;
  const stripGeom = new PlaneGeometry(0.34, 1, 1, STRIP_SEGMENTS);
  const stripTex = sprocketTexture();
  stripTex.repeat.set(1, 3);
  stripTex.wrapT = RepeatWrapping;
  const strip = new Mesh(
    stripGeom,
    new MeshStandardMaterial({ map: stripTex, side: DoubleSide, roughness: 0.55, metalness: 0.1 }),
  );
  scene.add(strip);
  // One curve and a few scratch vectors, reused every frame (no per-frame allocation).
  const curve = new CatmullRomCurve3([0, 1, 2, 3, 4].map(() => new Vector3()));
  curve.arcLengthDivisions = 60;
  const cp = curve.points;
  const up = new Vector3(0, 0, 1);
  const p = new Vector3();
  const tan = new Vector3();
  const side = new Vector3();
  const stripPos = stripGeom.attributes.position;
  let stripFrame = 0;
  const updateStrip = (t) => {
    cp[0].set(0.62, -0.78, 0);
    cp[1].set(1.4, -1.45, 0.35 + Math.sin(t * 0.7) * 0.15);
    cp[2].set(2.5, -1.25 + Math.sin(t * 0.9) * 0.18, 0.1);
    cp[3].set(3.5, -1.9 + Math.sin(t * 0.6 + 1) * 0.2, -0.4);
    cp[4].set(4.8, -1.6 + Math.sin(t * 0.8 + 2) * 0.25, -0.9);
    curve.updateArcLengths();
    for (let i = 0; i <= STRIP_SEGMENTS; i += 1) {
      const u = i / STRIP_SEGMENTS;
      curve.getPointAt(u, p);
      curve.getTangentAt(u, tan);
      const twist = Math.sin(u * 5 + t * 1.2) * 0.5;
      side.crossVectors(tan, up).normalize().applyAxisAngle(tan, twist).multiplyScalar(0.17);
      // PlaneGeometry rows run top to bottom; map row i to u.
      const row = STRIP_SEGMENTS - i;
      stripPos.setXYZ(row * 2, p.x - side.x, p.y - side.y, p.z - side.z);
      stripPos.setXYZ(row * 2 + 1, p.x + side.x, p.y + side.y, p.z + side.z);
    }
    stripPos.needsUpdate = true;
    // Lighting on the strip changes slowly; normals every other frame are enough.
    stripFrame += 1;
    if (stripFrame % 2 === 0) stripGeom.computeVertexNormals();
  };

  // Projector beam from the top left, with a warm glow behind the reel.
  const beamMat = new MeshBasicMaterial({
    map: beamTexture(),
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
  const beam = new Mesh(new PlaneGeometry(1, 1), beamMat);
  beam.position.z = -1.2;
  scene.add(beam);
  let beamStrength = 0.16;
  function aimBeam(rx, ry, s) {
    // From a projector off the top-left corner to just past the reel.
    const sx = rx - 5.2 * s;
    const sy = ry + 3.6 * s;
    const dx = rx - sx;
    const dy = ry - sy;
    const len = Math.hypot(dx, dy) * 1.35;
    beam.scale.set(len, 2.6 * s, 1);
    beam.rotation.z = Math.atan2(dy, dx);
    beam.position.x = sx + (dx / Math.hypot(dx, dy)) * (len / 2);
    beam.position.y = sy + (dy / Math.hypot(dx, dy)) * (len / 2);
  }

  const glow = new Mesh(
    new PlaneGeometry(5.5, 5.5),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { map: { value: glowTexture() }, uStrength: { value: 0.7 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform sampler2D map; uniform float uStrength; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv) * uStrength; }',
    }),
  );
  glow.position.set(0, 0, -1.6);
  scene.add(glow);

  // Dust caught in the light; also used for the celebration burst.
  const dot = dotTexture();
  const DUST = 520;
  const dustGeom = new BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  const dustSeed = new Float32Array(DUST);
  for (let i = 0; i < DUST; i += 1) {
    dustPos[i * 3] = MathUtils.randFloatSpread(9);
    dustPos[i * 3 + 1] = MathUtils.randFloatSpread(6);
    dustPos[i * 3 + 2] = MathUtils.randFloat(-3, 1.5);
    dustSeed[i] = Math.random() * 100;
  }
  dustGeom.setAttribute('position', new BufferAttribute(dustPos, 3));
  const dust = new Points(
    dustGeom,
    new PointsMaterial({
      map: dot,
      size: 0.034,
      color: new Color('#ffe2c4'),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  scene.add(dust);

  const BURST = 160;
  const burstGeom = new BufferGeometry();
  const burstPos = new Float32Array(BURST * 3);
  const burstVel = new Float32Array(BURST * 3);
  burstGeom.setAttribute('position', new BufferAttribute(burstPos, 3));
  const burstMat = new PointsMaterial({
    map: dot,
    size: 0.11,
    color: COLORS.mint.clone(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const burst = new Points(burstGeom, burstMat);
  scene.add(burst);
  let burstLife = 0;

  // Layout in pixels: the reel takes the free space right of the text, or stacks above it.
  const layout = { x: 1.55, y: 0.15, scale: 1, stacked: false };
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    const canvasRect = canvas.getBoundingClientRect();
    const copy = avoid?.getBoundingClientRect();
    const copyRight = copy ? copy.right - canvasRect.left : w * 0.5;
    const copyTop = copy ? copy.top - canvasRect.top : 120;
    const side = w - copyRight - 32;
    let cx;
    let cy;
    let radius;
    if (side >= 300) {
      layout.stacked = false;
      radius = Math.min(side * 0.4, window.innerHeight * 0.27, 300);
      cx = copyRight + side * 0.5;
      cy = Math.max(copyTop + radius * 0.9, Math.min(window.innerHeight * 0.45, copyTop + 220));
    } else {
      layout.stacked = true;
      radius = Math.min(w * 0.2, 118);
      cx = w / 2;
      cy = 84 + radius;
    }
    const worldPerPx = (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * camera.position.z) / h;
    layout.x = (cx - w / 2) * worldPerPx;
    layout.y = -(cy - h / 2) * worldPerPx;
    layout.scale = radius * worldPerPx;
    root.position.set(layout.x, layout.y, 0);
    root.scale.setScalar(layout.scale);
    glow.position.set(layout.x, layout.y, -1.6);
    glow.scale.setScalar(layout.scale);
    strip.position.set(layout.x, layout.y, 0);
    strip.scale.setScalar(layout.scale);
    strip.visible = !layout.stacked;
    aimBeam(layout.x, layout.y, layout.scale);
    paintBackdrop(w, h, cx, cy);
    onLayout?.({ stacked: layout.stacked, reelBottom: cy + radius, cx, cy, radius });
  }

  // Motion state.
  const reduced = prefersReducedMotion();
  const pointer = { x: 0, y: 0 };
  let spin = 0; // radians
  let spinVel = reduced ? 0 : 0.35; // radians per second
  let baseVel = reduced ? 0 : 0.35;
  let dragging = false;
  let lastDragX = 0;
  let lastDragT = 0;
  let beamTarget = 0.16;
  let readingPulse = false;

  const onPointerMove = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
    if (dragging) {
      const now = performance.now();
      const dx = e.clientX - lastDragX;
      const dt = Math.max(1, now - lastDragT);
      spinVel = MathUtils.clamp((-dx / dt) * 9, -18, 18);
      spin -= dx * 0.012;
      lastDragX = e.clientX;
      lastDragT = now;
    }
  };
  // The page content sits above the canvas, so a press that reaches it is on open stage.
  const onPointerDown = (e) => {
    dragging = true;
    lastDragX = e.clientX;
    lastDragT = performance.now();
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* not an active pointer */
    }
    canvas.classList.add('is-grabbing');
  };
  const onPointerUp = () => {
    dragging = false;
    canvas.classList.remove('is-grabbing');
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('lostpointercapture', onPointerUp);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    onFallback?.();
  });

  // Render only while visible.
  let visible = true;
  let running = false;
  let last = performance.now();
  let elapsed = 0;
  // Stop drawing once less than a fifth of the stage is on screen (the reel is out of view by then).
  const io = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.2;
      if (visible) start();
    },
    { threshold: [0, 0.2, 0.4] },
  );
  io.observe(canvas);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  function tick() {
    if (!visible || document.hidden) {
      running = false;
      return;
    }
    requestAnimationFrame(tick);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    elapsed += dt;
    const t = elapsed;

    if (!dragging) {
      spinVel = MathUtils.damp(spinVel, baseVel, 1.6, dt);
      spin += spinVel * dt;
    }
    reel.rotation.z = -spin;
    // A gentle tilt toward the cursor.
    root.rotation.y = MathUtils.damp(root.rotation.y, reduced ? 0 : pointer.x * 0.35 - 0.18, 3, dt);
    root.rotation.x = MathUtils.damp(root.rotation.x, reduced ? 0 : pointer.y * 0.25 + 0.06, 3, dt);
    root.position.y = layout.y + (reduced ? 0 : Math.sin(t * 0.8) * 0.05 * layout.scale);

    discs.forEach((d, i) => {
      const pulse = readingPulse ? 0.5 + 0.5 * Math.sin(t * 7 - i * 2.1) : 0;
      d.base.lerp(d.target.color, 1 - Math.exp(-dt * 6));
      d.glowNow = MathUtils.damp(d.glowNow, d.target.glow + pulse * 0.6, 6, dt);
      d.mat.color.copy(d.base).lerp(WHITE, Math.min(0.3, d.glowNow * 0.12 + (readingPulse ? d.glowNow * 0.3 : 0)));
      d.mat.opacity = MathUtils.damp(d.mat.opacity, Math.max(d.target.opacity, readingPulse ? 0.3 + pulse * 0.6 : 0), 6, dt);
    });

    beamStrength = MathUtils.damp(beamStrength, beamTarget, 3, dt);
    beamMat.opacity = beamStrength * (reduced ? 1 : 0.94 + 0.06 * Math.sin(t * 23) * Math.sin(t * 7));

    if (!reduced) {
      for (let i = 0; i < DUST; i += 1) {
        const s = dustSeed[i];
        dustPos[i * 3] += Math.sin(t * 0.13 + s) * 0.0016;
        dustPos[i * 3 + 1] += 0.0009 + Math.cos(t * 0.11 + s) * 0.0011;
        if (dustPos[i * 3 + 1] > 3) dustPos[i * 3 + 1] = -3;
      }
      dustGeom.attributes.position.needsUpdate = true;
      if (strip.visible) updateStrip(t);
    }

    if (burstLife > 0) {
      burstLife -= dt;
      for (let i = 0; i < BURST; i += 1) {
        burstVel[i * 3 + 1] -= 2.2 * dt;
        burstPos[i * 3] += burstVel[i * 3] * dt;
        burstPos[i * 3 + 1] += burstVel[i * 3 + 1] * dt;
        burstPos[i * 3 + 2] += burstVel[i * 3 + 2] * dt;
      }
      burstGeom.attributes.position.needsUpdate = true;
      burstMat.opacity = Math.max(0, Math.min(1, burstLife / 1.2));
    }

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
  if (avoid) ro.observe(avoid);
  resize();
  updateStrip(0);
  start();

  return {
    reading() {
      readingPulse = true;
      baseVel = reduced ? 0 : 7.5;
      beamTarget = 0.34;
      discs.forEach((d) => Object.assign(d.target, { color: COLORS.cream.clone(), opacity: 0, glow: 0 }));
    },
    verdict(votes, { unanimous } = {}) {
      // votes: [lr, lstm, bert] as 'Positive' | 'Negative' | null
      readingPulse = false;
      baseVel = reduced ? 0 : 0.35;
      spinVel = reduced ? 0 : 2.5;
      beamTarget = 0.2;
      votes.forEach((v, i) => {
        const color = v === 'Positive' ? COLORS.mint : v === 'Negative' ? COLORS.coral : COLORS.idle;
        Object.assign(discs[i].target, { color: color.clone(), opacity: v ? 1 : 0.15, glow: v ? 0.55 : 0 });
      });
      if (unanimous && !reduced) {
        burstMat.color.copy(votes[0] === 'Positive' ? COLORS.mint : COLORS.coral);
        for (let i = 0; i < BURST; i += 1) {
          burstPos[i * 3] = layout.x;
          burstPos[i * 3 + 1] = layout.y;
          burstPos[i * 3 + 2] = 0.3;
          const a = Math.random() * Math.PI * 2;
          const sp = 1.2 + Math.random() * 2.6;
          burstVel[i * 3] = Math.cos(a) * sp;
          burstVel[i * 3 + 1] = Math.sin(a) * sp + 1.2;
          burstVel[i * 3 + 2] = MathUtils.randFloatSpread(1.5);
        }
        burstLife = 1.8;
      }
      start();
    },
    idle() {
      readingPulse = false;
      baseVel = reduced ? 0 : 0.35;
      beamTarget = 0.16;
      discs.forEach((d, i) =>
        Object.assign(d.target, {
          color: (i === 2 ? COLORS.coral : COLORS.idle).clone(),
          opacity: i === 2 ? 1 : 0,
          glow: i === 2 ? 0.35 : 0,
        }),
      );
    },
  };
}
