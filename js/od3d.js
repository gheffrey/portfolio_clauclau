// 3D model viewer for the ODON case study: the visitor can only rotate the model.
// Loaded on demand by the page; three.js comes from the import map in index.html.
// Each model is a small JSON made from the Blender export: positions (int16 over the bounds),
// normals (int8) and triangle indices, all base64, either as one mesh or as named parts.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Materials. The FBX files carry no colour: each model takes the colours it has in the game
// (or of the real instrument, for steel).
const MATS = {
  latex: { color: 0x2cc4d4, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, sheen: 1, sheenRoughness: 0.45, sheenColor: 0xd2fbff },
  steel: { color: 0xb2b8be, metalness: 1, roughness: 0.32 },
  tooth: { color: 0xf2ecdf, roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.2 },
  gum: { color: 0xd9767e, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4, sheen: 0.5, sheenRoughness: 0.5, sheenColor: 0xffc9cd },
  tongue: { color: 0xc65a63, roughness: 0.55, sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffb3b8 },
  wall: { color: 0xeeedea, roughness: 0.9 },
  floor: { color: 0x6e4b33, roughness: 0.65 },
  wood: { color: 0xd9c4a0, roughness: 0.6 },
  darkwood: { color: 0x4e3527, roughness: 0.55 },
  unit: { color: 0xf1f1ef, roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.25 },
  sink: { color: 0xc9ccd0, metalness: 0.25, roughness: 0.35 },
  navy: { color: 0x22344f, roughness: 0.6 },
  plastic: { color: 0xe4e5e3, roughness: 0.45 }
};
// Stand a model up when its file lies it flat: the file's x, y and z axes become these.
const STAND = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];

// How each model is shown: material(s), pose, and what the visitor sees first.
export const LOOKS = {
  // the sheet lies flat in the file: stand it up, face to the camera.
  // latex, not a panel: a soft rest curve, a slow ripple, and a springy lag when the visitor turns it
  // (fractions of the sheet's half-width)
  digue: { mat: 'latex', basis: STAND, yaw: 0.55, pitch: 0.38, soft: { bulge: 0.13, sag: 0.08, ripple: 0.05, lag: 0.5 } },
  // the U lies flat in the file, opening along x: stand it up, curve at the bottom, pins toward the camera
  cadre: { mat: 'steel', basis: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], yaw: -0.5, pitch: 0.3 },
  // lower jaw, incisors toward the camera: seen from above, as the dentist sees it
  dents: { mat: { Teeth: 'tooth', Gums: 'gum', Tongue: 'tongue' }, yaw: 0.35, pitch: 0.62 },
  pince: { mat: 'steel', basis: STAND, yaw: 0.45, pitch: 0.3 },
  crampon: { mat: 'steel', yaw: 0.6, pitch: 0.5 },
  // the practice: an L of two walls on the floor, seen from its open corner.
  // a wall fades when the visitor turns the room so that it stands between them and the room
  cabinet: {
    mat: { sol: 'floor', 'mur-g': 'wall', 'mur-f': 'wall', armoire_murale: 'wood', tiroir_bas_droit: 'wood', tiroir_bas_gauche: 'wood',
      bureau: 'darkwood', fauteil_dentaire: 'unit', lavabo: 'sink', chaises: 'navy', tabouret: 'navy', 'split.001': 'plastic' },
    walls: { 'mur-g': [-1, 0, 0], 'mur-f': [0, 0, 1] },
    yaw: -2.36, pitch: 0.55
  }
};
const SWAY = 0.45;   // how far the model sways either side of its pose until the visitor takes over

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Bends a thin sheet (flat in x/z, thickness along y) along its thickness, from its own coordinates.
function softSheet(geo, o) {
  const pos = geo.attributes.position, base = pos.array.slice(), n = pos.count;
  geo.computeBoundingBox();
  const bb = geo.boundingBox, hx = (bb.max.x - bb.min.x) / 2, hz = (bb.max.z - bb.min.z) / 2, h = Math.max(hx, hz);
  const cx = (bb.max.x + bb.min.x) / 2, cz = (bb.max.z + bb.min.z) / 2;
  const U = new Float32Array(n), V = new Float32Array(n), W = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = (base[i * 3] - cx) / hx, v = (base[i * 3 + 2] - cz) / hz;
    U[i] = u; V[i] = v; W[i] = (1 - u * u) * (1 - v * v);
  }
  // t: time, a/b: lag across and along the sheet (springs driven by the turn)
  return (t, a, b) => {
    const arr = pos.array;
    for (let i = 0; i < n; i++) {
      const u = U[i], v = V[i], w = W[i];
      const d = o.bulge * w                                   // stretched, slightly domed
        + o.sag * (v * v - 0.35) * (1 - 0.4 * u * u)          // edges curl a little, like a loose sheet
        + o.ripple * w * Math.sin(t * 1.7 + u * 2.6 + v * 1.9) // slow ripple across the latex
        + a * u * Math.abs(u) + b * v * Math.abs(v);          // flaps lag behind the turn
      arr[i * 3 + 1] = base[i * 3 + 1] + d * h;
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };
}
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
// one mesh's geometry; center and half come from the whole model
function geometry(d, center, half) {
  const q = new Int16Array(bytes(d.position)), n = new Int8Array(bytes(d.normal));
  const p = new Float32Array(q.length), m = new Float32Array(n.length);
  for (let i = 0; i < q.length; i++) {
    const a = i % 3;
    p[i] = center[a] + (q[i] / 32767) * half[a];
    m[i] = n[i] / 127;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m, 3));
  g.setIndex(new THREE.BufferAttribute(d.index32 ? new Uint32Array(bytes(d.index)) : new Uint16Array(bytes(d.index)), 1));
  return g;
}
function material(name) {
  const o = MATS[name] || MATS.steel;
  return new THREE.MeshPhysicalMaterial({
    color: o.color, metalness: o.metalness || 0, roughness: o.roughness,
    clearcoat: o.clearcoat || 0, clearcoatRoughness: o.clearcoatRoughness || 0,
    sheen: o.sheen || 0, sheenRoughness: o.sheenRoughness || 1, sheenColor: new THREE.Color(o.sheenColor || 0x000000),
    side: THREE.DoubleSide
  });
}

export function mount(box) {
  const canvas = box.querySelector('canvas');
  const look = LOOKS[box.dataset.m3d] || LOOKS.cadre;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (e) {
    return () => {};
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(2, 3, 4);
  scene.add(key, new THREE.HemisphereLight(0xffffff, 0x8a8f96, 0.6));

  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  const spin = new THREE.Group();   // yaw, turned by the visitor
  const tip = new THREE.Group();    // pitch, turned by the visitor
  tip.add(spin);
  scene.add(tip);

  const mats = new Map();   // one material per preset, and one per wall so each can fade alone
  const matFor = (preset, own) => {
    if (own) { const m = material(preset); m.transparent = true; return m; }
    if (!mats.has(preset)) mats.set(preset, material(preset));
    return mats.get(preset);
  };

  let model = null, raf = 0, visible = false, dead = false;
  let yaw = look.yaw, pitch = look.pitch, vYaw = 0, vPitch = 0, dragging = false, touched = false, last = 0, phase = 0;
  // elastic sheet state: time, and two damped springs for the lag
  let bend = null, st = 0, la = 0, lva = 0, lb = 0, lvb = 0, yPrev = yaw, pPrev = pitch;
  const walls = [];   // { mesh, out } for walls that fade when they come between the visitor and the room
  const tmp = new THREE.Vector3(), eye = new THREE.Vector3();

  const frame = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // fit a unit sphere whatever the box's shape
    const fov = THREE.MathUtils.degToRad(camera.fov) / 2;
    const fit = Math.min(Math.tan(fov), Math.tan(fov) * camera.aspect);
    camera.position.set(0, 0, 1.08 / fit);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  };

  // returns true while a wall is still fading
  const fadeWalls = (dt) => {
    if (!walls.length) return false;
    scene.updateMatrixWorld(true);
    eye.copy(camera.position).normalize();
    let busy = false;
    for (const w of walls) {
      tmp.copy(w.out).transformDirection(w.mesh.matrixWorld);
      const target = tmp.dot(eye) > 0.08 ? 0.1 : 1;
      const m = w.mesh.material;
      const k = dt ? Math.min(1, dt * 7) : 1;
      m.opacity += (target - m.opacity) * k;
      if (Math.abs(target - m.opacity) < 0.01) m.opacity = target; else busy = true;
      m.depthWrite = m.opacity > 0.95;
      w.mesh.renderOrder = m.opacity < 1 ? 1 : 0;
    }
    return busy;
  };

  const draw = (dt) => {
    spin.rotation.y = yaw;
    tip.rotation.x = pitch;
    const fading = fadeWalls(dt);
    renderer.render(scene, camera);
    return fading;
  };

  const tick = (now) => {
    raf = 0;
    if (dead || !visible) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    if (!dragging) {
      yaw += vYaw; pitch += vPitch;
      vYaw *= 0.92; vPitch *= 0.92;
      if (!touched && !RM) { phase += dt * 0.55; yaw = look.yaw + SWAY * Math.sin(phase); }   // gentle sway until the visitor takes over
    }
    pitch = Math.max(-1.1, Math.min(1.1, pitch));
    let springing = false;
    if (bend && !RM) {
      // the turn's angular speed pulls each spring; it overshoots and settles like latex
      const wy = (yaw - yPrev) / dt, wp = (pitch - pPrev) / dt, K = 70, C = 4.2, lag = look.soft.lag;
      lva += (K * (Math.max(-1, Math.min(1, -wy * 0.18)) * lag - la) - C * lva) * dt; la += lva * dt;
      lvb += (K * (Math.max(-1, Math.min(1, wp * 0.18)) * lag - lb) - C * lvb) * dt; lb += lvb * dt;
      st += dt;
      bend(st, la, lb);
      springing = Math.abs(lva) + Math.abs(lvb) > 2e-3 || Math.abs(la) + Math.abs(lb) > 2e-3;
    }
    yPrev = yaw; pPrev = pitch;
    const fading = draw(RM ? 0 : dt);
    const moving = dragging || springing || fading || Math.abs(vYaw) > 1e-4 || Math.abs(vPitch) > 1e-4 || (!touched && !RM);
    if (moving) raf = requestAnimationFrame(tick); else last = 0;
  };
  const wake = () => { if (!raf && visible && !dead) raf = requestAnimationFrame(tick); };

  fetch(box.dataset.src).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
    if (dead) return;
    const presetOf = (name) => typeof look.mat === 'string' ? look.mat : (look.mat[name] || 'steel');
    if (d.parts) {
      model = new THREE.Group();
      for (const p of d.parts) {
        const out = look.walls && look.walls[p.name];
        const mesh = new THREE.Mesh(geometry(p, d.center, d.half), matFor(presetOf(p.name), !!out));
        model.add(mesh);
        if (out) walls.push({ mesh, out: new THREE.Vector3(...out) });
      }
    } else {
      model = new THREE.Mesh(geometry(d, d.center, d.half), matFor(presetOf('')));
      if (look.soft) { bend = softSheet(model.geometry, look.soft); bend(0, 0, 0); model.geometry.computeBoundingBox(); }
    }
    if (look.basis) {
      const [bx, by, bz] = look.basis.map((v) => new THREE.Vector3(...v));
      model.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(bx, by, bz));
    }
    model.updateMatrixWorld(true);
    const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    const holder = new THREE.Group();
    holder.add(model);
    model.position.sub(sphere.center);
    holder.scale.setScalar(1 / sphere.radius);
    spin.add(holder);
    frame();
    draw(0);
    box.classList.add('ready');
    wake();
  }).catch(() => box.classList.add('failed'));

  // rotation only: drag, or arrow keys
  let px = 0, py = 0, id = null;
  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true; touched = true; id = e.pointerId; px = e.clientX; py = e.clientY; vYaw = vPitch = 0;
    box.classList.add('on');
    try { canvas.setPointerCapture(id); } catch (err) {}
    wake();
  };
  const move = (e) => {
    if (!dragging || e.pointerId !== id) return;
    const dx = e.clientX - px, dy = e.clientY - py;
    px = e.clientX; py = e.clientY;
    vYaw = dx * 0.009; vPitch = dy * 0.006;
    yaw += vYaw; pitch += vPitch;
  };
  const up = (e) => {
    if (e.pointerId !== id) return;
    dragging = false; id = null;
    box.classList.remove('on');
    wake();
  };
  const keys = (e) => {
    const k = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[e.key];
    if (!k) return;
    e.preventDefault();
    touched = true; yaw += k[0]; pitch += k[1]; wake();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  box.addEventListener('keydown', keys);

  const ro = new ResizeObserver(() => { frame(); if (model) draw(0); });
  ro.observe(canvas);
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) wake(); }, { rootMargin: '80px 0px' });
  io.observe(box);
  const lost = (e) => { e.preventDefault(); box.classList.add('failed'); };
  canvas.addEventListener('webglcontextlost', lost);

  return () => {
    dead = true;
    cancelAnimationFrame(raf);
    ro.disconnect(); io.disconnect();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('webglcontextlost', lost);
    box.removeEventListener('keydown', keys);
    model && model.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material.transparent) o.material.dispose(); } });
    mats.forEach((m) => m.dispose());
    env.dispose(); pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
