// The "Inside" picture: a weapon cut open, its main parts pulled a little apart, the part being
// explained lit and the rest dimmed. Drawn with three.js, loaded only when the view opens.
//
// The drawing keeps to what a museum shows (app/data/anatomy.ts): the warheads, and the charge
// of a bomb, are closed pieces with nothing inside them; the stages show their case and their
// fuel, a jet engine its fan, discs and turbine as any encyclopaedia of engines does, and that is all.
// The picture is drawn only when something changes, so the view costs nothing while it rests.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Anatomy, AnatomyPart } from '../data/anatomy';

export interface FreeArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface InsideSceneOptions {
  theme: 'dark' | 'light';
  reducedMotion: boolean;
  /** A part was tapped or clicked in the picture. */
  onPick: (partId: string) => void;
  /** Called after each drawing, so the label can follow the lit part. */
  onDraw?: () => void;
}

export interface InsideSceneHandle {
  /** `warheads`: how many warheads to draw (the most the weapon was built for). */
  setAnatomy(anatomy: Anatomy, warheads: number): void;
  setHighlight(partId: string | null): void;
  /** The part of the canvas not covered by the panel, in CSS pixels from its top left. */
  setFreeArea(area: FreeArea | null): void;
  /**
   * Where the lit part's label points, in CSS pixels on the canvas, and on which side of the
   * weapon the label goes; null when none is lit.
   */
  anchor(): { x: number; y: number; side: 'up' | 'right' } | null;
  resize(): void;
  dispose(): void;
}

const PALETTE = {
  dark: { background: 0x16181b, dim: 0x262b31, grid: [0x2c3238, 0x22272c], hemisphere: 1.5, key: 2.7 },
  light: { background: 0xe7e4dc, dim: 0xc5c8cb, grid: [0xc9c6bd, 0xd8d5cd], hemisphere: 1.9, key: 2.4 },
} as const;
const AMBER = new THREE.Color(0xf5a524);

/** Colours of the parts (the same in both themes). */
const COLOR = {
  skin: 0xd8dcd6,
  band: 0x5d6757,
  cut: 0xb9bec2,
  bandCut: 0x9aa39a,
  fuel: 0xd9a35c,
  fuelCut: 0xe6b56f,
  metal: 0x8d959c,
  skirt: 0x4b5348,
  busSkin: 0x3f6f73,
  busCut: 0x9ab7b8,
  tankA: 0x4cc3b8,
  tankB: 0xe08a4b,
  guidanceSkin: 0x3c5f8e,
  guidanceCut: 0x9db4d3,
  box: 0x5aa2e6,
  gold: 0xd8b24a,
  warhead: 0x2b2e33,
  warheadBand: 0xc0453a,
  plate: 0x7b838a,
  nose: 0x6b5a45,
  noseCut: 0xb9a88f,
  // Cruise missiles.
  airframe: 0xc9cdc8,
  airframeCut: 0xa9b0b4,
  radome: 0x8f9a9e,
  wing: 0x9ea6a3,
  engineCase: 0x5e666d,
  fan: 0xb9c2c9,
  disc: 0x9aa3ab,
  hot: 0xc7743a,
  turbineDisc: 0xc9a24a,
  intake: 0x30363b,
  // Bombs.
  bombSkin: 0x6f7a6b,
  bombCut: 0xaab1a6,
  chute: 0xe08a4b,
  chuteBand: 0xe9e4d8,
  // A glider, a nuclear power unit, a torpedo.
  glider: 0x34383d,
  power: 0x2f5560,
  powerBand: 0xd8b24a,
  hull: 0x4f5a60,
  hullCut: 0x9aa6ab,
  blade: 0xb08d4a,
};

/** Width of the wedge cut out of each part, towards the viewer (radians). */
const OPEN = 2.15;
const A0 = OPEN / 2;
const SPAN = Math.PI * 2 - OPEN;

interface PartView {
  part: AnatomyPart;
  group: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  skins: Set<THREE.MeshStandardMaterial>;
  /** Bottom and top along the axis, before the parts are pulled apart. */
  y0: number;
  y1: number;
  radius: number;
  /** How far the part moves along the axis in the pulled-apart picture. */
  apart: number;
  /** Where its label points, when that is not the middle of its outer side (the warhead it carries). */
  mark?: { at: THREE.Vector3; reach: number };
  /** The wings: spread to both sides, in the plane of the picture, as a cutaway seen from above shows them. */
  turn?: THREE.Group;
}

/** A lathe whose corners stay sharp along the profile and smooth around it. */
function hardLathe(points: THREE.Vector2[], segments: number, phiStart: number, phiLength: number): THREE.BufferGeometry {
  const n = points.length;
  const positions: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = points[j]!;
      const b = points[j + 1]!;
      const dr = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dr, dy) || 1;
      const vertex = (step: number, point: THREE.Vector2): void => {
        const phi = phiStart + (step / segments) * phiLength;
        positions.push(point.x * Math.sin(phi), point.y, point.x * Math.cos(phi));
        normals.push((dy / length) * Math.sin(phi), -dr / length, (dy / length) * Math.cos(phi));
      };
      vertex(i, a);
      vertex(i + 1, a);
      vertex(i + 1, b);
      vertex(i, a);
      vertex(i + 1, b);
      vertex(i, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

export function createInsideScene(canvas: HTMLCanvasElement, options: InsideSceneOptions): InsideSceneHandle | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  const colors = PALETTE[options.theme];
  const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(colors.background);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight(0xdfe8f2, 0x2a2622, colors.hemisphere));
  const key = new THREE.DirectionalLight(0xfff1dd, colors.key);
  key.position.set(-6, 12, 16);
  const rim = new THREE.DirectionalLight(0x8fb8e6, 1.5);
  rim.position.set(8, 6, -10);
  const fill = new THREE.DirectionalLight(0xffffff, 0.7);
  fill.position.set(6, -3, 14);
  scene.add(key, rim, fill);

  // The weapon lies along x, nose to the right; its own axis is y, tail at 0.
  const lying = new THREE.Group();
  lying.rotation.z = -Math.PI / 2;
  const roll = new THREE.Group();
  const body = new THREE.Group();
  roll.add(body);
  lying.add(roll);
  scene.add(lying);
  let grid: THREE.GridHelper | null = null;

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = false;
  controls.rotateSpeed = 0.6;

  const dim = new THREE.Color(colors.dim);
  let views: PartView[] = [];
  let gas: THREE.Mesh[] = [];
  let ghosts: THREE.MeshStandardMaterial[] = [];
  let length = 1;
  let radius = 0.5;
  /** How far anything reaches out from the axis (the wings): the floor stays below it. */
  let reach = 0.5;
  let lit: string | null = null;
  let free: FreeArea | null = null;
  let upright = false;
  let width = 1;
  let height = 1;

  // --- building ----------------------------------------------------------------------------

  function material(view: PartView, hex: number, { metal = 0.1, rough = 0.62, skin = false } = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: hex, metalness: metal, roughness: rough, side: THREE.DoubleSide });
    m.userData.base = new THREE.Color(hex);
    m.userData.metal = metal;
    view.materials.push(m);
    if (skin) view.skins.add(m);
    return m;
  }

  function mesh(view: PartView, geometry: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    const out = new THREE.Mesh(geometry, m);
    out.position.set(x, y, z);
    out.userData.part = view.part.id;
    view.group.add(out);
    return out;
  }

  /** A turned body with a wedge cut out towards the viewer, and its two cut faces. */
  function turned(view: PartView, profile: Array<[number, number]>, skin: THREE.Material, cut: THREE.Material): void {
    const points = [...profile, profile[0]!].map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
    mesh(view, hardLathe(points, 60, A0, SPAN), skin);
    const shape = new THREE.Shape(profile.map(([r, y]) => new THREE.Vector2(r, y)));
    for (const phi of [A0, A0 + SPAN]) {
      const face = mesh(view, new THREE.ShapeGeometry(shape), cut);
      face.rotation.y = phi - Math.PI / 2;
    }
  }

  const tube = (r: number, y0: number, y1: number, wall: number): Array<[number, number]> => [
    [r - wall, y0],
    [r, y0],
    [r, y1],
    [r - wall, y1],
  ];

  function nozzle(view: PartView, x: number, z: number, y: number, size: number, m: THREE.Material): void {
    const points: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      points.push(new THREE.Vector2(size * (0.2 + 0.8 * Math.pow(u, 0.62)) * (u < 0.02 ? 1.25 : 1), -u * size * 2.35));
    }
    mesh(view, new THREE.LatheGeometry(points, 40), m, x, y, z);
    mesh(view, new THREE.CylinderGeometry(size * 0.3, size * 0.24, size * 0.7, 24), m, x, y + size * 0.3, z);
  }

  /** Solid fuel fills the case, with a hollow channel down the middle. */
  function solidFuel(view: PartView, r: number, y0: number, y1: number): void {
    const fuel = material(view, COLOR.fuel, { rough: 0.85 });
    const fuelCut = material(view, COLOR.fuelCut, { rough: 0.9 });
    const f = r * 0.94;
    const bore = r * 0.22;
    const dome = Math.min(r * 0.42, (y1 - y0) * 0.3);
    const inset = Math.min(0.06 * r, (y1 - y0) * 0.05);
    const profile: Array<[number, number]> = [[bore, y0 + inset]];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      profile.push([bore + (f - bore) * Math.sin(a), y0 + inset + dome * (1 - Math.cos(a))]);
    }
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      profile.push([bore + (f - bore) * Math.cos(a), y1 - inset - dome * (1 - Math.sin(a))]);
    }
    turned(view, profile.filter((q, i) => i === 0 || Math.hypot(q[0] - profile[i - 1]![0], q[1] - profile[i - 1]![1]) > 1e-4), fuel, fuelCut);
  }

  /** Liquid fuel: two closed tanks, one above the other. */
  function liquidTanks(view: PartView, r: number, y0: number, y1: number): void {
    const span = y1 - y0;
    const tankR = r * 0.9;
    for (const [k, hex] of [
      [0, COLOR.tankB],
      [1, COLOR.tankA],
    ] as const) {
      const a = y0 + span * (k === 0 ? 0.06 : 0.52);
      const h = span * 0.42;
      const straight = Math.max(0.001, h - 2 * tankR);
      const tank = mesh(view, new THREE.CapsuleGeometry(tankR, straight, 8, 40), material(view, hex, { metal: 0.35, rough: 0.35 }), 0, a + h / 2, 0);
      if (h < 2 * tankR) tank.scale.y = h / (2 * tankR + straight);
    }
  }

  function buildStage(view: PartView, number: number, upper: number, ratio: number): void {
    const { y0, y1 } = view;
    const span = y1 - y0;
    const r = view.radius;
    const wall = Math.max(0.02, r * 0.045);
    const skin = material(view, COLOR.skin, { rough: 0.5, skin: true });
    const cut = material(view, COLOR.cut, { metal: 0.5, rough: 0.4 });
    const band = material(view, COLOR.band, { skin: true });
    const bandCut = material(view, COLOR.bandCut, { metal: 0.4 });
    let caseBottom = y0;
    let caseTop = y1;
    if (number === 1 && ratio < 0.999) {
      // The ring that joins the wide first stage to the narrower ones above it.
      caseTop = y0 + span * 0.81;
      turned(view, [[r - wall, caseTop], [r, caseTop], [upper + 0.005, y1], [upper - wall, y1]], band, bandCut);
    }
    if (number > 1) {
      // The ring under an upper stage holds its nozzle.
      caseBottom = y0 + span * 0.2;
      turned(view, tube(r, y0, caseBottom, wall), band, bandCut);
      nozzle(view, 0, 0, caseBottom - span * 0.035, r * 0.5, material(view, COLOR.metal, { metal: 0.75, rough: 0.35 }));
    }
    turned(view, tube(r, caseBottom, caseTop, wall), skin, cut);
    if (view.part.propellant === 'liquid') liquidTanks(view, r - wall, caseBottom, caseTop);
    else solidFuel(view, r - wall, caseBottom, caseTop);
  }

  function buildNozzles(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const wall = Math.max(0.02, r * 0.045);
    turned(view, tube(r, y0 + (y1 - y0) * 0.08, y1, wall), material(view, COLOR.skirt, { skin: true }), material(view, COLOR.bandCut, { metal: 0.4 }));
    mesh(view, new THREE.CylinderGeometry(r - wall * 1.5, r - wall * 1.5, Math.max(0.03, r * 0.07), 60), material(view, 0x6d747a, { metal: 0.5 }), 0, y1 - r * 0.06, 0);
    const n = Math.max(1, view.part.count ?? 1);
    const metal = material(view, COLOR.metal, { metal: 0.75, rough: 0.35 });
    const spots: Array<[number, number]> =
      n === 1 ? [[0, 0]] : n === 4 ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, z]) => [x! * 0.43 * r, z! * 0.43 * r]) : Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + Math.PI / 4;
        return [Math.sin(a) * 0.52 * r, Math.cos(a) * 0.52 * r];
      });
    const size = n === 1 ? 0.55 * r : n === 4 ? 0.377 * r : Math.min(0.38 * r, Math.sin(Math.PI / n) * 0.52 * r * 0.95);
    const top = y1 - (y1 - y0) * 0.2;
    for (const [x, z] of spots) nozzle(view, x, z, top, size, metal);
    // The rush of hot gas, shown while the nozzles are explained.
    for (const [x, z] of spots) {
      for (const [len, w, hex, opacity] of [
        [3.2 * size * 2.35, size * 1.1, 0xff7a1c, 0.26],
        [2 * size * 2.35, size * 0.75, 0xffc061, 0.5],
      ] as const) {
        const g = new THREE.CylinderGeometry(w, w * 0.12, len, 28, 12, true);
        g.translate(0, -len / 2, 0);
        const p = g.attributes.position!;
        const shade: number[] = [];
        for (let i = 0; i < p.count; i++) {
          const k = 1 - Math.abs(p.getY(i)) / len;
          shade.push(k * k, k * k, k * k);
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
        const m = new THREE.MeshBasicMaterial({ color: hex, vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        const flame = new THREE.Mesh(g, m);
        flame.position.set(x, top - size * 2.35, z);
        flame.visible = false;
        flame.userData.opacity = opacity;
        flame.userData.flame = view.part.id;
        view.group.add(flame);
        gas.push(flame);
      }
    }
  }

  /** A soft glow of hot gas behind a part, shown while that part is explained. */
  function plume(view: PartView, y: number, size: number, length: number, hex: number, opacity: number): void {
    const g = new THREE.CylinderGeometry(size, size * 0.2, length, 28, 10, true);
    g.translate(0, -length / 2, 0);
    const p = g.attributes.position!;
    const shade: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = 1 - Math.abs(p.getY(i)) / length;
      shade.push(k * k, k * k, k * k);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    const m = new THREE.MeshBasicMaterial({ color: hex, vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const flame = new THREE.Mesh(g, m);
    flame.position.set(0, y, 0);
    flame.visible = false;
    flame.userData.opacity = opacity;
    flame.userData.flame = view.part.id;
    view.group.add(flame);
    gas.push(flame);
  }

  function buildBus(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const wall = Math.max(0.02, r * 0.045);
    turned(view, tube(r, y0, y1, wall), material(view, COLOR.busSkin, { skin: true }), material(view, COLOR.busCut, { metal: 0.4 }));
    const a = material(view, COLOR.tankA, { metal: 0.35, rough: 0.35 });
    const b = material(view, COLOR.tankB, { metal: 0.35, rough: 0.35 });
    const tankR = Math.min(r * 0.2, span * 0.3);
    for (const [k, m] of [[0.2, a], [1.77, b], [3.34, a], [4.91, b]] as const) {
      const t = mesh(view, new THREE.CapsuleGeometry(tankR, Math.max(0.01, span * 0.6 - 2 * tankR), 8, 24), m, Math.sin(k) * r * 0.6, y0 + span * 0.57, Math.cos(k) * r * 0.6);
      t.rotation.y = k;
    }
    nozzle(view, 0, 0, y0 + span * 0.55, Math.min(r * 0.23, span * 0.3), material(view, 0x9aa1a8, { metal: 0.75, rough: 0.35 }));
    mesh(view, new THREE.CylinderGeometry(r - wall, r - wall, Math.max(0.02, span * 0.06), 48), material(view, 0x6d8587, { metal: 0.4 }), 0, y1 - span * 0.05, 0);
  }

  function buildGuidance(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const wall = Math.max(0.02, r * 0.045);
    turned(view, tube(r, y0, y1, wall), material(view, COLOR.guidanceSkin, { skin: true }), material(view, COLOR.guidanceCut, { metal: 0.4 }));
    const box = material(view, COLOR.box, { metal: 0.3, rough: 0.4 });
    const gold = material(view, COLOR.gold, { metal: 0.6, rough: 0.35 });
    const mid = (y0 + y1) / 2;
    const s = Math.min(r * 0.41, span * 0.64);
    for (let i = 0; i < 7; i++) {
      const k = i * ((Math.PI * 2) / 7) + 0.3;
      const m = mesh(view, new THREE.BoxGeometry(s, s, s * 0.74), i % 3 ? box : gold, Math.sin(k) * r * 0.67, mid, Math.cos(k) * r * 0.67);
      m.rotation.y = k;
    }
    mesh(view, new THREE.SphereGeometry(s * 0.63, 32, 20), gold, 0, mid, 0);
    mesh(view, new THREE.CylinderGeometry(r - wall, r - wall, Math.max(0.02, span * 0.08), 48), material(view, 0x55606c, { metal: 0.4 }), 0, y0 + span * 0.07, 0);
  }

  /** The warheads: closed cones on a plate. Nothing of their inside is drawn. */
  function buildWarheads(view: PartView, count: number, today: number | null): void {
    const { y0 } = view;
    const r = view.radius;
    const noseLength = view.y1 - y0;
    mesh(view, new THREE.CylinderGeometry(r * 0.94, r * 0.94, Math.max(0.02, r * 0.1), 60), material(view, COLOR.plate, { metal: 0.55, rough: 0.4 }), 0, y0 + 0.04, 0);
    const ring = count === 1 ? 0 : count <= 3 ? r * 0.49 : r * 0.6;
    const base = count === 1 ? r * 0.42 : count <= 3 ? r * 0.4 : Math.min(r * 0.4, Math.sin(Math.PI / count) * ring * 0.95);
    const tall = Math.min(noseLength * 0.55, base * 6.3);
    for (let i = 0; i < count; i++) {
      const k = i * ((Math.PI * 2) / count) + Math.PI / 3;
      const shell = material(view, COLOR.warhead, { metal: 0.25, rough: 0.45 });
      const stripe = material(view, COLOR.warheadBand, { rough: 0.5 });
      const profile = [[0, 0], [base, 0], [base, tall * 0.03], [base * 0.13, tall * 0.964], [0, tall]].map(([x, y]) => new THREE.Vector2(x, y));
      const cone = mesh(view, hardLathe(profile, 44, 0, Math.PI * 2), shell, Math.sin(k) * ring, y0 + 0.08, Math.cos(k) * ring);
      if (i === 0) view.mark = { at: new THREE.Vector3(Math.sin(k) * ring, y0 + 0.08 + tall * 0.32, Math.cos(k) * ring), reach: base * 0.8 };
      const band = mesh(view, new THREE.CylinderGeometry(base * 0.836, base * 0.893, tall * 0.054, 44, 1, true), stripe, Math.sin(k) * ring, y0 + 0.08 + tall * 0.18, Math.cos(k) * ring);
      // The ones a missile no longer carries today turn faint while the warheads are explained.
      if (today !== null && i >= today) {
        ghosts.push(shell, stripe);
        cone.renderOrder = band.renderOrder = 1;
      }
    }
  }

  /** A pointed nose, cut open: the cone over the warheads, or the front of a cruise missile. */
  function buildNose(view: PartView, skinHex = COLOR.nose, cutHex = COLOR.noseCut): void {
    const { y0, y1 } = view;
    const base = y0;
    const r = view.radius;
    const span = y1 - y0;
    const wall = Math.max(0.025, r * 0.07);
    const outside: Array<[number, number]> = [];
    const inside: Array<[number, number]> = [];
    for (let i = 0; i <= 26; i++) {
      const u = i / 26;
      const y = base + u * (y1 - base);
      const rr = r * Math.pow(1 - Math.pow(u, 1.55), 0.86);
      outside.push([rr, y]);
      if (u < 0.955) inside.push([Math.max(rr - wall, 0), y - (u > 0.9 ? span * 0.01 : 0)]);
    }
    turned(view, [...outside, ...inside.reverse()], material(view, skinHex, { rough: 0.7, skin: true }), material(view, cutHex, { rough: 0.7 }));
  }

  /** A single warhead that is itself the front of the missile: one closed cone, never cut open. */
  function buildFrontWarhead(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const shell = material(view, COLOR.warhead, { metal: 0.25, rough: 0.45, skin: true });
    const stripe = material(view, COLOR.warheadBand, { rough: 0.5, skin: true });
    const profile: THREE.Vector2[] = [new THREE.Vector2(0, y0), new THREE.Vector2(r, y0)];
    for (let i = 1; i <= 24; i++) {
      const u = i / 24;
      profile.push(new THREE.Vector2(Math.max(r * Math.pow(1 - Math.pow(u, 1.25), 0.9), u === 1 ? 0 : r * 0.05), y0 + u * span));
    }
    mesh(view, hardLathe(profile, 60, 0, Math.PI * 2), shell);
    mesh(view, new THREE.CylinderGeometry(r * 0.93, r * 0.99, span * 0.05, 60, 1, true), stripe, 0, y0 + span * 0.16, 0);
    view.mark = { at: new THREE.Vector3(0, y0 + span * 0.42, 0), reach: r * 0.62 };
  }

  // --- cruise missiles ------------------------------------------------------------------------

  /** The front of a cruise missile: its nose cut open, and the boxes of its guidance inside. */
  function buildCruiseNose(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    buildNose(view, COLOR.radome, COLOR.airframeCut);
    const box = material(view, COLOR.box, { metal: 0.3, rough: 0.4 });
    const gold = material(view, COLOR.gold, { metal: 0.6, rough: 0.35 });
    const s = Math.min(r * 0.42, span * 0.16);
    for (let i = 0; i < 3; i++) {
      const y = y0 + span * (0.14 + i * 0.17);
      const w = r * (0.8 - i * 0.18);
      mesh(view, new THREE.BoxGeometry(w, s, w * 0.8), i === 1 ? gold : box, 0, y, 0);
    }
  }

  /** A plain section of the body, cut open. */
  function bodyTube(view: PartView, skinHex = COLOR.airframe, cutHex = COLOR.airframeCut): number {
    const r = view.radius;
    const wall = Math.max(0.012, r * 0.05);
    turned(view, tube(r, view.y0, view.y1, wall), material(view, skinHex, { rough: 0.5, skin: true }), material(view, cutHex, { metal: 0.45, rough: 0.4 }));
    return r - wall;
  }

  /** A closed rounded piece, the warhead of a cruise missile or the charge of a bomb. Nothing inside it is drawn. */
  function closedCharge(view: PartView, r: number, y0: number, y1: number): void {
    const shell = material(view, COLOR.warhead, { metal: 0.25, rough: 0.45 });
    const stripe = material(view, COLOR.warheadBand, { rough: 0.5 });
    const length = Math.max(r * 2.05, y1 - y0);
    const straight = Math.max(0.001, length - 2 * r);
    mesh(view, new THREE.CapsuleGeometry(r, straight, 10, 40), shell, 0, (y0 + y1) / 2, 0);
    mesh(view, new THREE.CylinderGeometry(r * 1.015, r * 1.015, Math.max(0.01, length * 0.06), 40, 1, true), stripe, 0, (y0 + y1) / 2 + straight * 0.3, 0);
    view.mark = { at: new THREE.Vector3(0, (y0 + y1) / 2, 0), reach: r * 0.9 };
  }

  function buildWarheadSection(view: PartView, hull = false): void {
    const inner = hull ? bodyTube(view, COLOR.hull, COLOR.hullCut) : bodyTube(view);
    const span = view.y1 - view.y0;
    closedCharge(view, Math.min(inner * 0.84, span * 0.34), view.y0 + span * 0.1, view.y1 - span * 0.1);
  }

  function buildFuelTank(view: PartView, rocket: boolean): void {
    const inner = bodyTube(view);
    const span = view.y1 - view.y0;
    if (rocket) {
      // A rocket engine burns two liquids: two tanks.
      liquidTanks(view, inner, view.y0, view.y1);
      return;
    }
    const r = inner * 0.9;
    const tank = mesh(view, new THREE.CapsuleGeometry(r, Math.max(0.001, span * 0.9 - 2 * r), 8, 40), material(view, COLOR.tankA, { metal: 0.35, rough: 0.35 }), 0, (view.y0 + view.y1) / 2, 0);
    if (span * 0.9 < 2 * r) tank.scale.y = (span * 0.9) / (2 * r);
  }

  /** A thin flat panel of the given outline (x out from the body, y along it), for wings and fins. */
  function panel(outline: Array<[number, number]>, thickness: number): THREE.BufferGeometry {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    g.translate(0, 0, -thickness / 2);
    return g;
  }

  /** The wings, on the part they are fixed to, spread to both sides just behind the cut. */
  function buildWings(view: PartView, wingspan: number): void {
    const r = view.radius;
    const span = view.y1 - view.y0;
    const out = Math.max(r * 1.5, wingspan / 2 - r * 0.6);
    const root = Math.min(span * 0.62, r * 4.2);
    const tip = root * 0.48;
    const sweep = root * 0.36;
    const top = view.y0 + span * 0.5 + root / 2;
    const m = material(view, COLOR.wing, { metal: 0.35, rough: 0.45, skin: true });
    const group = new THREE.Group();
    for (const side of [1, -1]) {
      const g = panel([[0, 0], [out, -sweep], [out, -sweep - tip], [0, -root]], Math.max(0.01, r * 0.07));
      const wing = new THREE.Mesh(g, m);
      wing.scale.x = side;
      wing.position.set(side * r * 0.86, top, -r * 0.3);
      wing.userData.part = view.part.id;
      group.add(wing);
    }
    view.group.add(group);
    view.turn = group;
    view.mark = { at: new THREE.Vector3(0, top - root * 0.45, 0), reach: Math.min(out * 0.62, r + out * 0.5) };
  }

  /** Four fins at the tail end of the part they are fixed to, set at 45 degrees so the cut stays in view. */
  function buildTailFins(view: PartView): void {
    const r = view.radius;
    const span = view.y1 - view.y0;
    const root = Math.min(span * 0.45, r * 2.4);
    const height = r * 1.25;
    const m = material(view, COLOR.wing, { metal: 0.35, rough: 0.45, skin: true });
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const fin = mesh(view, panel([[0, 0], [height, root * 0.55], [height, root * 0.9], [0, root]], Math.max(0.008, r * 0.06)), m, 0, view.y0, 0);
      fin.position.set(Math.sin(a) * r * 0.92, view.y0, Math.cos(a) * r * 0.92);
      fin.rotation.y = a - Math.PI / 2;
    }
    view.mark = { at: new THREE.Vector3(0, view.y0 + root * 0.6, 0), reach: r + height * 0.6 };
  }

  /** A small jet engine, cut open: the air comes in, the fan and the discs squeeze it, it burns, the turbine turns. */
  function buildTurbine(view: PartView): void {
    const inner = bodyTube(view);
    const { y0, y1 } = view;
    const span = y1 - y0;
    const r = view.radius;
    const re = inner * 0.78;
    const wall = Math.max(0.008, re * 0.06);
    // The engine's own case, cut open the same way as the body.
    turned(view, tube(re, y0 + span * 0.08, y1 - span * 0.1, wall), material(view, COLOR.engineCase, { metal: 0.55, rough: 0.4 }), material(view, COLOR.disc, { metal: 0.6, rough: 0.35 }));
    const metal = material(view, COLOR.disc, { metal: 0.75, rough: 0.3 });
    const fanM = material(view, COLOR.fan, { metal: 0.8, rough: 0.25 });
    const hot = material(view, COLOR.hot, { metal: 0.5, rough: 0.4 });
    const gold = material(view, COLOR.turbineDisc, { metal: 0.75, rough: 0.3 });
    const front = y1 - span * 0.16;
    // The shaft that joins the turbine to the fan.
    mesh(view, new THREE.CylinderGeometry(re * 0.09, re * 0.09, span * 0.68, 16), metal, 0, y0 + span * 0.5, 0);
    // The fan: a ring of blades at the front.
    mesh(view, new THREE.CylinderGeometry(re * 0.2, re * 0.2, span * 0.035, 24), fanM, 0, front, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const blade = mesh(view, new THREE.BoxGeometry(re * 0.72, span * 0.03, re * 0.12), fanM, Math.sin(a) * re * 0.55, front, Math.cos(a) * re * 0.55);
      blade.rotation.set(0.5, a + Math.PI / 2, 0, 'YXZ');
    }
    // The compressor: discs that squeeze the air.
    for (let i = 0; i < 4; i++) {
      mesh(view, new THREE.CylinderGeometry(re * (0.8 - i * 0.07), re * (0.8 - i * 0.07), span * 0.022, 36), metal, 0, front - span * (0.1 + i * 0.05), 0);
    }
    // Where the fuel burns with the air.
    const burn = front - span * 0.4;
    mesh(view, new THREE.TorusGeometry(re * 0.5, re * 0.16, 14, 36), hot, 0, burn, 0).rotation.x = Math.PI / 2;
    // The turbine: discs the hot gas turns, which turn the fan.
    for (let i = 0; i < 2; i++) {
      mesh(view, new THREE.CylinderGeometry(re * 0.66, re * 0.66, span * 0.03, 36), gold, 0, burn - span * (0.11 + i * 0.06), 0);
    }
    // The exhaust cone at the back.
    mesh(view, new THREE.ConeGeometry(re * 0.36, span * 0.16, 28), metal, 0, y0 + span * 0.12, 0).rotation.x = Math.PI;
    // The air intake under the body.
    const scoop = mesh(view, new THREE.BoxGeometry(r * 0.42, span * 0.32, r * 0.7), material(view, COLOR.intake, { rough: 0.6, skin: true }), r * 0.98, y1 - span * 0.22, 0);
    scoop.rotation.z = 0.08;
    plume(view, y0, re * 0.42, span * 0.9, 0xffa24a, 0.22);
    view.mark = { at: new THREE.Vector3(0, burn - span * 0.12, 0), reach: re * 0.7 };
  }

  /** A ramjet: no fan and no turbine, only the intakes, the room where the fuel burns, and the nozzle. */
  function buildRamjet(view: PartView): void {
    const inner = bodyTube(view);
    const { y0, y1 } = view;
    const span = y1 - y0;
    const r = view.radius;
    const hot = material(view, COLOR.hot, { metal: 0.5, rough: 0.4 });
    const metal = material(view, COLOR.disc, { metal: 0.7, rough: 0.3 });
    turned(view, tube(inner * 0.86, y0 + span * 0.12, y1 - span * 0.12, Math.max(0.006, inner * 0.06)), hot, material(view, COLOR.disc, { metal: 0.5, rough: 0.4 }));
    // The ring that holds the flame.
    mesh(view, new THREE.TorusGeometry(inner * 0.5, inner * 0.07, 10, 32), metal, 0, y1 - span * 0.2, 0).rotation.x = Math.PI / 2;
    nozzle(view, 0, 0, y0 + span * 0.12, inner * 0.42, metal);
    // Two intakes on the sides.
    const intake = material(view, COLOR.intake, { rough: 0.6, skin: true });
    for (const side of [1, -1]) mesh(view, new THREE.BoxGeometry(r * 0.55, span * 0.55, r * 0.75), intake, side * r * 1.05, y1 - span * 0.3, 0);
    plume(view, y0, inner * 0.5, span * 1.3, 0xffa24a, 0.26);
  }

  /** A rocket engine at the back of a cruise missile: the chamber where the fuel burns, and its nozzle. */
  function buildRocketEngine(view: PartView): void {
    const inner = bodyTube(view);
    const { y0, y1 } = view;
    const span = y1 - y0;
    const metal = material(view, COLOR.metal, { metal: 0.75, rough: 0.35 });
    const size = Math.min(inner * 0.5, span * 0.18);
    mesh(view, new THREE.CylinderGeometry(size * 0.75, size * 0.75, span * 0.3, 32), material(view, COLOR.hot, { metal: 0.5, rough: 0.4 }), 0, y0 + span * 0.62, 0);
    mesh(view, new THREE.CylinderGeometry(inner * 0.12, inner * 0.12, span * 0.2, 16), metal, 0, y0 + span * 0.85, 0);
    nozzle(view, 0, 0, y0 + span * 0.45, size, metal);
    plume(view, y0 - span * 0.04, inner * 0.5, span * 1.2, 0xffb35c, 0.34);
  }

  /** The booster at the tail: solid fuel for the first seconds, then it falls away. */
  function buildBooster(view: PartView): void {
    const inner = bodyTube(view, COLOR.band, COLOR.bandCut);
    const { y0, y1 } = view;
    const span = y1 - y0;
    solidFuel(view, inner, y0 + span * 0.24, y1);
    nozzle(view, 0, 0, y0 + span * 0.22, inner * 0.55, material(view, COLOR.metal, { metal: 0.75, rough: 0.35 }));
    plume(view, y0 - span * 0.05, inner * 0.7, span * 2.6, 0xff7a1c, 0.32);
  }

  /**
   * A nuclear power unit: one closed piece, like a warhead. Nothing inside it is drawn; the
   * body around it is cut open to show where it sits. A missile has its air intake under it.
   */
  function buildClosedPropulsion(view: PartView, intake: boolean): void {
    const inner = bodyTube(view, intake ? COLOR.airframe : COLOR.hull, intake ? COLOR.airframeCut : COLOR.hullCut);
    const { y0, y1 } = view;
    const span = y1 - y0;
    const r = Math.min(inner * 0.82, span * 0.36);
    const shell = material(view, COLOR.power, { metal: 0.3, rough: 0.45 });
    const band = material(view, COLOR.powerBand, { metal: 0.5, rough: 0.4 });
    const length = Math.max(r * 2.05, span * 0.8);
    const straight = Math.max(0.001, length - 2 * r);
    const middle = (y0 + y1) / 2;
    mesh(view, new THREE.CapsuleGeometry(r, straight, 10, 40), shell, 0, middle, 0);
    for (const k of [-0.3, 0.3]) mesh(view, new THREE.CylinderGeometry(r * 1.015, r * 1.015, Math.max(0.01, length * 0.04), 40, 1, true), band, 0, middle + straight * k, 0);
    if (intake) {
      const scoop = mesh(view, new THREE.BoxGeometry(view.radius * 0.42, span * 0.3, view.radius * 0.7), material(view, COLOR.intake, { rough: 0.6, skin: true }), view.radius * 0.98, y1 - span * 0.2, 0);
      scoop.rotation.z = 0.08;
    }
    view.mark = { at: new THREE.Vector3(0, middle, 0), reach: r * 0.9 };
  }

  /** The glider under the nose cone: one closed, flat, pointed piece that carries the warhead. */
  function buildGlider(view: PartView): void {
    const { y0, y1 } = view;
    const span = y1 - y0;
    const r = view.radius * 0.78;
    const tall = span * 0.78;
    const base = y0 + span * 0.05;
    const shell = material(view, COLOR.glider, { metal: 0.3, rough: 0.42 });
    const stripe = material(view, COLOR.warheadBand, { rough: 0.5 });
    // A cone flattened from above: a wide, thin, pointed body, as photographs of such gliders show.
    const profile = [[0, 0], [r, 0], [r * 0.96, tall * 0.06], [r * 0.08, tall * 0.97], [0, tall]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = mesh(view, hardLathe(profile, 48, 0, Math.PI * 2), shell, 0, base, 0);
    body.scale.set(1, 1, 0.34);
    const band = mesh(view, new THREE.CylinderGeometry(r * 0.83, r * 0.87, tall * 0.04, 48, 1, true), stripe, 0, base + tall * 0.17, 0);
    band.scale.set(1, 1, 0.345);
    mesh(view, new THREE.CylinderGeometry(view.radius * 0.94, view.radius * 0.94, Math.max(0.02, view.radius * 0.1), 60), material(view, COLOR.plate, { metal: 0.55, rough: 0.4 }), 0, y0 + 0.04, 0);
    view.mark = { at: new THREE.Vector3(0, base + tall * 0.3, 0), reach: r * 0.7 };
  }

  /** The rounded front of a torpedo, cut open: what listens and steers, in boxes. */
  function buildTorpedoNose(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const wall = Math.max(0.025, r * 0.06);
    const outside: Array<[number, number]> = [];
    const inside: Array<[number, number]> = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const y = y0 + u * span;
      // Straight for the first half, then a full round front.
      const rr = u < 0.45 ? r : r * Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.45) / 0.55, 2)));
      outside.push([rr, y]);
      if (u < 0.96) inside.push([Math.max(rr - wall, 0), y]);
    }
    turned(view, [...outside, ...inside.reverse()], material(view, COLOR.hull, { rough: 0.55, skin: true }), material(view, COLOR.hullCut, { metal: 0.4, rough: 0.45 }));
    const box = material(view, COLOR.box, { metal: 0.3, rough: 0.4 });
    const gold = material(view, COLOR.gold, { metal: 0.6, rough: 0.35 });
    for (let i = 0; i < 3; i++) {
      const w = r * (1.05 - i * 0.22);
      mesh(view, new THREE.BoxGeometry(w, span * 0.13, w * 0.8), i === 1 ? gold : box, 0, y0 + span * (0.14 + i * 0.2), 0);
    }
  }

  /** The tail of a torpedo: the body narrows, and a ring of blades in a duct pushes it through the water. */
  function buildPropeller(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const wall = Math.max(0.02, r * 0.05);
    const outside: Array<[number, number]> = [];
    const inside: Array<[number, number]> = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      const rr = r * (0.42 + 0.58 * Math.pow(u, 0.7));
      outside.push([rr, y0 + span * 0.25 + u * span * 0.75]);
      inside.push([Math.max(rr - wall, 0.001), y0 + span * 0.25 + u * span * 0.75]);
    }
    turned(view, [...outside, ...inside.reverse()], material(view, COLOR.hull, { rough: 0.55, skin: true }), material(view, COLOR.hullCut, { metal: 0.4, rough: 0.45 }));
    const metal = material(view, COLOR.metal, { metal: 0.75, rough: 0.35 });
    const blade = material(view, COLOR.blade, { metal: 0.7, rough: 0.3 });
    const hub = r * 0.42;
    const at = y0 + span * 0.16;
    mesh(view, new THREE.CylinderGeometry(hub * 0.5, hub * 0.75, span * 0.3, 28), metal, 0, at, 0);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const b = mesh(view, new THREE.BoxGeometry(hub * 1.2, span * 0.07, hub * 0.22), blade, Math.sin(a) * hub * 0.95, at, Math.cos(a) * hub * 0.95);
      b.rotation.set(0.45, a + Math.PI / 2, 0, 'YXZ');
    }
    // The duct around the blades.
    turned(view, tube(hub * 1.75, y0, y0 + span * 0.3, Math.max(0.015, hub * 0.12)), material(view, COLOR.engineCase, { metal: 0.55, rough: 0.4, skin: true }), material(view, COLOR.disc, { metal: 0.6, rough: 0.35 }));
    view.mark = { at: new THREE.Vector3(0, at, 0), reach: hub * 1.6 };
  }

  /** Meshes a builder adds, moved off the axis: a booster strapped beside the core. */
  function beside(view: PartView, x: number, z: number, draw: () => void): void {
    const before = view.group.children.length;
    draw();
    for (const child of view.group.children.slice(before)) {
      child.position.x += x;
      child.position.z += z;
    }
  }

  /** Boosters strapped around the core: each a long cone that narrows to its top, cut open the same way. */
  function buildStrapOns(view: PartView, count: number): number {
    const { y0, y1 } = view;
    const core = view.radius;
    const span = y1 - y0;
    const rb = core * 0.92;
    const tall = span * 0.6;
    const out = core + rb * 0.96;
    const wall = Math.max(0.02, rb * 0.05);
    for (let i = 0; i < count; i++) {
      const a = Math.PI / 4 + (i * Math.PI * 2) / count;
      beside(view, Math.sin(a) * out, Math.cos(a) * out, () => {
        const skin = material(view, COLOR.skin, { rough: 0.5, skin: true });
        const cut = material(view, COLOR.cut, { metal: 0.5, rough: 0.4 });
        const outside: Array<[number, number]> = [];
        const inside: Array<[number, number]> = [];
        for (let k = 0; k <= 12; k++) {
          const u = k / 12;
          const rr = u < 0.55 ? rb * (1 - u * 0.25) : rb * (0.86 - (u - 0.55) * 1.7);
          outside.push([Math.max(rr, 0.001), y0 + u * tall]);
          inside.push([Math.max(rr - wall, 0.001), y0 + u * tall]);
        }
        turned(view, [...outside, ...inside.reverse()], skin, cut);
        liquidTanks(view, rb * 0.82 - wall, y0 + tall * 0.04, y0 + tall * 0.62);
        nozzle(view, 0, 0, y0, rb * 0.42, material(view, COLOR.metal, { metal: 0.75, rough: 0.35 }));
      });
      if (i === 0) view.mark = { at: new THREE.Vector3(Math.sin(a) * out, y0 + tall * 0.35, Math.cos(a) * out), reach: rb * 0.8 };
    }
    return out + rb;
  }

  // --- bombs ------------------------------------------------------------------------------------

  /** The outline of a bomb's case from its back (u = 0) to its nose (u = 1), as a share of the radius. */
  function caseRadius(shape: string, u: number, nose: number): number {
    if (shape === 'egg') return Math.sqrt(Math.max(0, 1 - u * u));
    if (u < 1 - nose) return 1;
    // 0 where the nose starts, 1 at its tip. Rounding can put the tip a hair past 1, and a power
    // of a negative number is not a number: the tip is held at 1.
    const v = Math.min(1, (u - (1 - nose)) / nose);
    if (shape === 'round') return Math.sqrt(Math.max(0, 1 - v * v));
    if (shape === 'blunt') return Math.pow(Math.max(0, 1 - Math.pow(v, 4)), 0.25);
    return Math.pow(Math.max(0, 1 - Math.pow(v, 1.6)), 0.8);
  }

  /** The front and middle of a bomb's case, cut open. */
  function buildCase(view: PartView): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const shape = view.part.shape ?? 'ogive';
    const nose = Math.min(0.62, (shape === 'round' ? r * 1.05 : shape === 'blunt' ? r * 0.9 : r * 2.4) / span);
    const wall = Math.max(0.012, r * 0.06);
    const outside: Array<[number, number]> = [];
    const inside: Array<[number, number]> = [];
    for (let i = 0; i <= 36; i++) {
      const u = i / 36;
      const rr = r * caseRadius(shape, u, nose);
      outside.push([Math.max(rr, u === 1 ? 0 : 0.0005), y0 + u * span]);
      if (u < 0.965) inside.push([Math.max(rr - wall, 0.0005), y0 + u * span]);
    }
    turned(view, [...outside, ...inside.reverse()], material(view, COLOR.bombSkin, { rough: 0.55, skin: true }), material(view, COLOR.bombCut, { metal: 0.45, rough: 0.4 }));
  }

  /** The charge of a bomb, inside its case: one closed piece. */
  function buildBombCharge(view: PartView, host: PartView): void {
    const span = host.y1 - host.y0;
    const shape = host.part.shape ?? 'ogive';
    const r = host.radius * (shape === 'egg' ? 0.66 : 0.6);
    const back = host.y0 + span * (shape === 'egg' ? 0.05 : 0.12);
    const front = Math.min(host.y0 + span * (shape === 'egg' ? 0.62 : 0.66), back + r * 4.5);
    closedCharge(view, r, back, front);
  }

  function buildParachute(view: PartView): void {
    const inner = bodyTube(view, COLOR.bombSkin, COLOR.bombCut);
    const { y0, y1 } = view;
    const span = y1 - y0;
    const r = inner * 0.82;
    const a = material(view, COLOR.chute, { rough: 0.9 });
    const b = material(view, COLOR.chuteBand, { rough: 0.9 });
    const bands = 5;
    for (let i = 0; i < bands; i++) {
      const h = (span * 0.78) / bands;
      mesh(view, new THREE.CylinderGeometry(r, r, h * 0.98, 40), i % 2 ? b : a, 0, y0 + span * 0.1 + h * (i + 0.5), 0);
    }
    mesh(view, new THREE.SphereGeometry(r, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), a, 0, y0 + span * 0.88, 0).scale.y = 0.35;
  }

  /** The tail of a bomb: its case narrows, and the fins keep it steady; joined by a box on some. */
  function buildBombTail(view: PartView, shape: string): void {
    const { y0, y1 } = view;
    const r = view.radius;
    const span = y1 - y0;
    const wall = Math.max(0.012, r * 0.06);
    const outside: Array<[number, number]> = [];
    const inside: Array<[number, number]> = [];
    const end = shape === 'egg' ? 0.5 : 0.42;
    for (let i = 0; i <= 20; i++) {
      const u = i / 20; // 0 at the back, 1 where it meets the case
      const rr = shape === 'egg' ? r * Math.sqrt(Math.max(0, 1 - Math.pow(1 - u, 2) * (1 - end * end))) : r * (end + (1 - end) * Math.pow(Math.min(1, u * 1.35), 0.7));
      outside.push([rr, y0 + span * 0.35 + u * span * 0.65]);
      inside.push([Math.max(0.0005, rr - wall), y0 + span * 0.35 + u * span * 0.65]);
    }
    turned(view, [...outside, ...inside.reverse()], material(view, COLOR.bombSkin, { rough: 0.55, skin: true }), material(view, COLOR.bombCut, { metal: 0.45, rough: 0.4 }));
    const m = material(view, COLOR.wing, { metal: 0.35, rough: 0.45, skin: true });
    const box = view.part.style === 'box';
    const height = box ? r * 0.75 : r * 0.95;
    const chord = span * 0.62;
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const fin = mesh(view, panel([[0, 0], [height, chord * 0.1], [height, chord], [0, chord]], Math.max(0.008, r * 0.05)), m, 0, 0, 0);
      fin.position.set(Math.sin(a) * r * end, y0, Math.cos(a) * r * end);
      fin.rotation.y = a - Math.PI / 2;
    }
    if (box) {
      // The box that joins the fin tips.
      const reach = r * end + height;
      const side = reach * Math.SQRT2;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        const plate = mesh(view, new THREE.BoxGeometry(side, chord * 0.9, Math.max(0.008, r * 0.04)), m, Math.sin(a) * reach * Math.SQRT1_2, y0 + chord * 0.55, Math.cos(a) * reach * Math.SQRT1_2);
        plate.rotation.y = a;
      }
    }
    view.mark = { at: new THREE.Vector3(0, y0 + chord * 0.5, 0), reach: r * end + height * 0.8 };
  }

  function clear(): void {
    body.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        (Array.isArray(object.material) ? object.material : [object.material]).forEach((m: THREE.Material) => m.dispose());
      }
    });
    body.clear();
    views = [];
    gas = [];
    ghosts = [];
    if (grid) {
      scene.remove(grid);
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      grid = null;
    }
  }

  function build(anatomy: Anatomy, warheads: number): void {
    clear();
    length = anatomy.lengthM;
    const r1 = anatomy.diameterM / 2;
    const ballistic = anatomy.template === 'ballistic' || anatomy.template === 'glide';
    // Boosters strapped around a core: the core is drawn narrow, as in photographs of such rockets.
    const strapped = anatomy.parts.some((p) => p.kind === 'stage' && p.on !== undefined);
    const ratio = strapped ? 0.29 : ballistic ? (anatomy.upperRatio ?? 1) : 1;
    const upper = r1 * ratio;
    radius = r1;
    // From the tail up: each part takes its share of the length.
    const order = [...anatomy.parts].reverse();
    let y = 0;
    const stages = order.filter((p) => p.kind === 'stage');
    const placed = new Map<string, PartView>();
    const view = (part: AnatomyPart, y0: number, y1: number, r: number): PartView => ({ part, group: new THREE.Group(), materials: [], skins: new Set(), y0, y1, radius: r, apart: 0 });
    for (const part of order) {
      if (part.inside || part.on) continue;
      const span = part.share * length;
      const number = stages.indexOf(part) + 1;
      const wide = !ballistic || (part.kind === 'nozzle' && !strapped) || (part.kind === 'stage' && number === 1);
      placed.set(part.id, view(part, y, y + span, wide ? r1 : upper));
      y += span;
    }
    // A part drawn inside another (the warheads in the nose cone) or on it (the wings) shares its place.
    for (const part of anatomy.parts) {
      const host = placed.get(part.inside ?? part.on ?? '');
      if (host) placed.set(part.id, view(part, host.y0, host.y1, host.radius));
    }
    // Pulled apart: each part a little further from the middle, the nose cone furthest, so
    // that the warheads come out from under it. What is fixed on a part moves with it.
    const outer = order.filter((p) => !p.inside && !p.on);
    const step = length * 0.04;
    outer.forEach((part, i) => {
      placed.get(part.id)!.apart = (i - (outer.length - 1) / 2) * step;
    });
    for (const part of anatomy.parts) {
      const host = placed.get(part.inside ?? '');
      const inner = placed.get(part.id);
      if (part.inside && host && inner) {
        inner.apart = host.apart;
        host.apart += length * 0.075;
      }
    }
    for (const part of anatomy.parts) {
      const host = placed.get(part.on ?? '');
      const fixed = placed.get(part.id);
      if (part.on && host && fixed) fixed.apart = host.apart;
    }
    const wingspan = anatomy.wingspanM ?? Math.min(anatomy.diameterM * 5, length * 0.62);
    let around = 0;
    for (const part of anatomy.parts) {
      const v = placed.get(part.id);
      if (!v) continue;
      const host = placed.get(part.inside ?? part.on ?? '');
      switch (part.kind) {
        case 'stage':
          if (part.on) around = buildStrapOns(v, part.count ?? 4);
          else buildStage(v, stages.indexOf(part) + 1, upper, strapped ? 1 : ratio);
          break;
        case 'glider':
          buildGlider(v);
          break;
        case 'propulsion':
          buildClosedPropulsion(v, anatomy.template === 'cruise');
          break;
        case 'propeller':
          buildPropeller(v);
          break;
        case 'nozzle':
          buildNozzles(v);
          break;
        case 'bus':
          buildBus(v);
          break;
        case 'guidance':
          if (ballistic) buildGuidance(v);
          else if (anatomy.template === 'torpedo') buildTorpedoNose(v);
          else buildCruiseNose(v);
          break;
        case 'warhead':
          if (anatomy.template === 'bomb' && host) buildBombCharge(v, host);
          else if (anatomy.template === 'cruise' || anatomy.template === 'torpedo') buildWarheadSection(v, anatomy.template === 'torpedo');
          else if (part.inside) buildWarheads(v, Math.max(1, warheads), anatomy.warheadsToday ?? null);
          else buildFrontWarhead(v);
          break;
        case 'nose':
          buildNose(v);
          break;
        case 'fuel':
          buildFuelTank(v, anatomy.parts.some((p) => p.kind === 'engine'));
          break;
        case 'wing':
          buildWings(v, wingspan);
          break;
        case 'fin':
          if (anatomy.template === 'bomb') buildBombTail(v, anatomy.parts.find((p) => p.kind === 'casing')?.shape ?? 'ogive');
          else buildTailFins(v);
          break;
        case 'turbine':
          buildTurbine(v);
          break;
        case 'ramjet':
          buildRamjet(v);
          break;
        case 'engine':
          buildRocketEngine(v);
          break;
        case 'booster':
          buildBooster(v);
          break;
        case 'casing':
          buildCase(v);
          break;
        case 'parachute':
          buildParachute(v);
          break;
      }
      v.group.position.y = v.apart * shown;
      body.add(v.group);
      views.push(v);
    }
    body.position.y = -length / 2;
    reach = Math.max(radius, around, anatomy.template === 'cruise' && anatomy.parts.some((p) => p.kind === 'wing') ? wingspan / 2 : radius);
    grid = new THREE.GridHelper(length * 4.4, 80, colors.grid[0], colors.grid[1]);
    scene.add(grid);
    scene.fog = new THREE.Fog(colors.background, length * 1.2, length * 3.9);
    orient();
  }

  /** The floor sits under the weapon: below its side when it lies, below its tail when it stands. */
  function placeGrid(): void {
    if (!grid) return;
    const tail = views.length ? Math.min(...views.map((v) => v.y0 + v.apart)) - length / 2 : -length / 2;
    grid.position.y = upright ? tail - radius * 1.2 : -Math.max(radius * 3.7, length * 0.17, reach * 1.25);
  }

  /** In a tall free area (a phone held upright) the weapon stands, nose up; otherwise it lies, nose right. */
  function orient(): void {
    const area = free ?? { left: 0, top: 0, width, height };
    upright = area.height > area.width * 1.15;
    lying.rotation.z = upright ? 0 : -Math.PI / 2;
    placeGrid();
  }

  // --- the camera ----------------------------------------------------------------------------

  /** The point on the axis the camera looks at (metres from the middle), and how far away it stands. */
  interface Shot {
    s: number;
    distance: number;
  }

  const vfov = THREE.MathUtils.degToRad(camera.fov);
  function fit(spanX: number, spanY: number): number {
    const area = free ?? { left: 0, top: 0, width, height };
    const aspect = Math.max(0.2, area.width / Math.max(1, area.height));
    // The camera's frame is the whole canvas; the part not under the panel is what counts.
    const share = Math.max(0.2, area.height / Math.max(1, height));
    const byHeight = spanY / (2 * Math.tan(vfov / 2) * share);
    const byWidth = spanX / (2 * Math.tan(vfov / 2) * aspect * share);
    return Math.max(byHeight, byWidth);
  }

  const probe = new THREE.PerspectiveCamera();
  const corner = new THREE.Vector3();

  /**
   * The corners of the box round each part as drawn, pulled apart, in the scene's space: from its
   * meshes, so that wings and fins count, and the hot gas (hidden while the picture rests) does not.
   */
  function corners(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const box = new THREE.Box3();
    const piece = new THREE.Box3();
    const inverse = new THREE.Matrix4();
    const relative = new THREE.Matrix4();
    for (const view of views) {
      if (view.part.inside) continue;
      const before = view.group.position.y;
      view.group.position.y = view.apart;
      lying.updateMatrixWorld(true);
      inverse.copy(view.group.matrixWorld).invert();
      box.makeEmpty();
      view.group.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || object.userData.flame) return;
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
        relative.multiplyMatrices(inverse, object.matrixWorld);
        box.union(piece.copy(object.geometry.boundingBox!).applyMatrix4(relative));
      });
      if (!box.isEmpty()) {
        for (const x of [box.min.x, box.max.x]) {
          for (const y of [box.min.y, box.max.y]) {
            for (const z of [box.min.z, box.max.z]) out.push(view.group.localToWorld(new THREE.Vector3(x, y, z)));
          }
        }
      }
      view.group.position.y = before;
    }
    lying.updateMatrixWorld(true);
    return out;
  }

  /** Where the corners fall on the canvas, in pixels, seen from a shot. */
  function seen(points: THREE.Vector3[], shot: Shot): { left: number; right: number; top: number; bottom: number; behind: boolean } {
    probe.copy(camera);
    onAxis(shot.s, corner);
    cameraAt(shot, probe.position);
    probe.lookAt(corner);
    probe.updateMatrixWorld(true);
    const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, behind: false };
    for (const point of points) {
      corner.copy(point).project(probe);
      if (corner.z > 1 || corner.z < -1) box.behind = true;
      const x = ((corner.x + 1) / 2) * width;
      const y = ((1 - corner.y) / 2) * height;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
    return box;
  }

  /**
   * The whole weapon, pulled apart, as large as the free area allows with a margin, its middle
   * in the middle of that area. Measured on the drawn corners, so that the end nearer the camera,
   * which looks larger, and the nose cone moved furthest out are both inside the picture.
   */
  function wholeShot(): Shot {
    const area = free ?? { left: 0, top: 0, width, height };
    const points = corners();
    const outer = views.filter((v) => !v.part.inside);
    if (!points.length || !outer.length) return { s: 0, distance: fit(length, length) };
    // A little room at every side. (The free area already ends above the words, the hint and
    // the button that brings the panel back.)
    const side = Math.max(12, area.width * 0.05);
    const edge = Math.max(8, area.height * 0.06);
    const room = {
      left: area.left + side,
      right: area.left + area.width - side,
      top: area.top + edge,
      bottom: area.top + area.height - edge,
    };
    const fits = (shot: Shot): boolean => {
      const box = seen(points, shot);
      return !box.behind && box.left >= room.left && box.right <= room.right && box.top >= room.top && box.bottom <= room.bottom;
    };
    const lo = Math.min(...outer.map((v) => v.y0 + v.apart));
    const hi = Math.max(...outer.map((v) => v.y1 + v.apart));
    const shot: Shot = { s: (lo + hi) / 2 - length / 2, distance: 1 };
    const farthest = camera.far * 0.9;
    const nearest = radius * 2;
    for (let round = 0; round < 4; round++) {
      let near = nearest;
      let far = farthest;
      for (let i = 0; i < 30; i++) {
        shot.distance = (near + far) / 2;
        if (fits(shot)) far = shot.distance;
        else near = shot.distance;
      }
      shot.distance = far;
      if (round === 3) break;
      // Move along the axis until the drawn weapon sits in the middle of the room.
      const box = seen(points, shot);
      const perPixel = (2 * shot.distance * Math.tan(vfov / 2)) / height;
      if (upright) shot.s -= ((box.top + box.bottom) / 2 - (room.top + room.bottom) / 2) * perPixel;
      else shot.s += ((box.left + box.right) / 2 - (room.left + room.right) / 2) * perPixel;
    }
    return shot;
  }

  function shotFor(partId: string | null): Shot {
    const view = partId ? views.find((v) => v.part.id === partId) : undefined;
    if (!view) return wholeShot();
    const span = view.y1 - view.y0;
    const mid = (view.y0 + view.y1) / 2 + view.apart - length / 2;
    const along = Math.max(span * 1.6, radius * 4.5);
    const across = radius * 2 * 3;
    return { s: mid, distance: upright ? fit(across, along) : fit(along, across) };
  }

  /** A point on the weapon's axis, `s` metres from its middle. */
  function onAxis(s: number, out: THREE.Vector3): THREE.Vector3 {
    return upright ? out.set(0, s, 0) : out.set(s, 0, 0);
  }

  /** Where the camera stands for a shot: a little from the right and above. */
  function cameraAt(shot: Shot, out: THREE.Vector3): THREE.Vector3 {
    const d = shot.distance;
    onAxis(shot.s, out);
    return upright ? out.add(new THREE.Vector3(d * 0.22, d * 0.1, d * 0.965)) : out.add(new THREE.Vector3(d * 0.17, d * 0.2, d * 0.965));
  }

  function applyViewOffset(): void {
    const area = free;
    if (!area || area.width <= 0 || area.height <= 0) {
      camera.clearViewOffset();
      return;
    }
    const dx = area.left + area.width / 2 - width / 2;
    const dy = area.top + area.height / 2 - height / 2;
    camera.setViewOffset(width, height, -dx, -dy, width, height);
  }

  // --- drawing and moving -------------------------------------------------------------------

  let frame = 0;
  let shown = 0; // 0 assembled, 1 pulled apart
  const move = {
    from: { target: new THREE.Vector3(), camera: new THREE.Vector3(), apart: 0, light: new Map<string, number>() },
    to: { target: new THREE.Vector3(), camera: new THREE.Vector3(), apart: 1, light: new Map<string, number>() },
    start: 0,
    duration: 0,
  };
  const light = new Map<string, number>();

  function requestDraw(): void {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function paint(): void {
    const any = Math.max(0, ...light.values());
    for (const view of views) {
      const w = light.get(view.part.id) ?? 0;
      const fade = any * (1 - w) * 0.72;
      for (const m of view.materials) {
        m.color.copy(m.userData.base as THREE.Color).lerp(dim, fade);
        m.metalness = (m.userData.metal as number) * (1 - fade);
        m.emissive.copy(AMBER).multiplyScalar(w * (view.skins.has(m) ? 0.05 : 0.014));
      }
      view.group.position.y = view.apart * shown;
    }
    const warheads = views.find((v) => v.part.kind === 'warhead');
    const faint = warheads ? (light.get(warheads.part.id) ?? 0) : 0;
    for (const m of ghosts) {
      m.transparent = faint > 0;
      m.opacity = 1 - 0.84 * faint;
      m.depthWrite = faint < 0.5;
    }
    for (const flame of gas) {
      const burn = light.get(flame.userData.flame as string) ?? 0;
      flame.visible = burn > 0.01;
      (flame.material as THREE.MeshBasicMaterial).opacity = (flame.userData.opacity as number) * burn;
    }
  }

  const ease = (x: number): number => x * x * (3 - 2 * x);

  function tick(now: number): void {
    frame = 0;
    if (move.duration > 0) {
      const k = Math.min(1, (now - move.start) / move.duration);
      const e = ease(k);
      controls.target.lerpVectors(move.from.target, move.to.target, e);
      camera.position.lerpVectors(move.from.camera, move.to.camera, e);
      shown = move.from.apart + (move.to.apart - move.from.apart) * e;
      placeGrid();
      for (const view of views) {
        const id = view.part.id;
        light.set(id, (move.from.light.get(id) ?? 0) + ((move.to.light.get(id) ?? 0) - (move.from.light.get(id) ?? 0)) * e);
      }
      camera.lookAt(controls.target);
      paint();
      if (k >= 1) move.duration = 0;
      else frame = requestAnimationFrame(tick);
    }
    // The floor fades out behind the weapon, however far the camera stands.
    if (scene.fog instanceof THREE.Fog) {
      const away = camera.position.distanceTo(controls.target);
      scene.fog.near = away + length * 0.6;
      scene.fog.far = away + length * 3.2;
    }
    renderer.render(scene, camera);
    options.onDraw?.();
  }

  /** Moves the camera to a shot and lights a part, smoothly unless motion is to be gentle. */
  function go(partId: string | null, apart: number, duration: number): void {
    const shot = shotFor(partId);
    move.from.target.copy(controls.target);
    move.from.camera.copy(camera.position);
    move.from.apart = shown;
    move.from.light = new Map(light);
    onAxis(shot.s, move.to.target);
    cameraAt(shot, move.to.camera);
    move.to.apart = apart;
    move.to.light = new Map(views.map((v) => [v.part.id, v.part.id === partId ? 1 : 0]));
    move.start = performance.now();
    move.duration = options.reducedMotion ? 1 : duration;
    requestDraw();
  }

  // --- picking a part -------------------------------------------------------------------------

  const ray = new THREE.Raycaster();
  let down: { x: number; y: number } | null = null;
  const onPointerDown = (event: PointerEvent): void => {
    down = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent): void => {
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) {
      down = null;
      return;
    }
    down = null;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(body.children, true).find((h) => h.object.visible && typeof h.object.userData.part === 'string');
    if (hit) options.onPick(hit.object.userData.part as string);
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  controls.addEventListener('change', requestDraw);

  // --- size -------------------------------------------------------------------------------------

  function resize(): void {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    applyViewOffset();
    camera.updateProjectionMatrix();
    const before = upright;
    orient();
    controls.minDistance = radius * 3;
    controls.maxDistance = Math.max(length * 6, shotFor(null).distance * 1.6);
    if (move.duration === 0 || before !== upright) {
      // Keep the shot, at the distance that now fits.
      move.duration = 0;
      const shot = shotFor(lit);
      onAxis(shot.s, controls.target);
      cameraAt(shot, camera.position);
      camera.lookAt(controls.target);
    }
    requestDraw();
  }

  let lastSize = '';
  const observer = new ResizeObserver(() => {
    const size = `${canvas.clientWidth}x${canvas.clientHeight}`;
    if (size === lastSize) return;
    lastSize = size;
    resize();
  });
  observer.observe(canvas);

  const anchorPoint = new THREE.Vector3();
  return {
    setAnatomy(anatomy, warheads) {
      build(anatomy, warheads);
      lit = null;
      light.clear();
      shown = 0;
      resize();
      // Open: the whole weapon, then its parts move a little apart.
      const whole = shotFor(null);
      onAxis(whole.s, controls.target);
      cameraAt(whole, camera.position);
      camera.lookAt(controls.target);
      paint();
      go(null, 1, 1400);
    },
    setHighlight(partId) {
      if (partId === lit) return;
      lit = partId;
      go(partId, 1, 900);
    },
    setFreeArea(area) {
      free = area;
      resize();
    },
    anchor() {
      const view = lit ? views.find((v) => v.part.id === lit) : undefined;
      if (!view || (light.get(view.part.id) ?? 0) < 0.05) return null;
      // The upper side of a lying weapon, the right side of a standing one, in the middle of the part.
      const lift = view.apart * shown;
      if (view.turn && view.mark) {
        // The wing tip that shows best: above the body when it lies, right of it when it stands.
        let best: { x: number; y: number } | null = null;
        for (const side of [1, -1]) {
          const tip = view.turn.localToWorld(new THREE.Vector3(side * view.mark.reach, view.mark.at.y, 0)).project(camera);
          if (tip.z > 1) continue;
          const point = { x: ((tip.x + 1) / 2) * width, y: ((1 - tip.y) / 2) * height };
          if (!best || (upright ? point.x > best.x : point.y < best.y)) best = point;
        }
        return best ? { ...best, side: upright ? 'right' : 'up' } : null;
      }
      if (view.mark) {
        const { at, reach } = view.mark;
        anchorPoint.set(at.x + (upright ? reach : -reach), at.y + lift, at.z);
      } else {
        const r = view.part.kind === 'nose' ? view.radius * 0.8 : view.radius;
        anchorPoint.set(upright ? r : -r, (view.y0 + view.y1) / 2 + lift, 0);
      }
      body.localToWorld(anchorPoint);
      anchorPoint.project(camera);
      if (anchorPoint.z > 1) return null;
      return { x: ((anchorPoint.x + 1) / 2) * width, y: ((1 - anchorPoint.y) / 2) * height, side: upright ? 'right' : 'up' };
    },
    resize,
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      clear();
      renderer.dispose();
      // The browser keeps only about 16 WebGL contexts and drops the oldest past that, which is the
      // map's: give this one back now instead of waiting for the garbage collector.
      renderer.forceContextLoss();
    },
  };
}
