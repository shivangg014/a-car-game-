// Shape of the code-built car: bodywork, glass, trim and interior.
//
// The shell is a grid of cross-sections along the car (z), each running from one sill,
// over the top, to the other. Change the curves in SHAPE to restyle the car: every
// detail is projected onto the result, so it moves with the bodywork.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PartCollector, SurfaceProjector, curve, quad, tube } from './geometryTools.js';

const SHAPE = {
  tail: -2.2,
  nose: 2.2,
  halfWidth: curve([[-2.2, 0.87], [-1.9, 0.935], [-1.3, 0.98], [-0.6, 0.925], [0, 0.905], [0.6, 0.92], [1.3, 0.96], [1.8, 0.905], [2.2, 0.7]]),
  sill: curve([[-2.2, 0.36], [-1.9, 0.27], [-1.6, 0.18], [0, 0.17], [1.8, 0.17], [2.2, 0.17]]),
  shoulder: curve([[-2.2, 0.86], [-1.9, 0.91], [-1.3, 0.935], [-0.6, 0.85], [0, 0.79], [0.6, 0.785], [1.25, 0.82], [1.8, 0.72], [2.2, 0.57]]),
  deck: curve([[-2.2, 0.89], [-1.8, 0.905], [-1.0, 0.89], [-0.4, 0.84], [0.4, 0.8], [0.9, 0.775], [1.4, 0.71], [1.9, 0.615], [2.2, 0.53]]),
  scoop: curve([[-1.0, 0], [-0.45, 0.06], [0.2, 0.045], [0.9, 0]]), // hollow in the doors
  // Roof and windows
  cabinFront: 1.0,
  cabinRear: -1.75,
  roof: curve([[-1.75, 0.885], [-1.3, 1.0], [-0.75, 1.135], [-0.25, 1.185], [0.12, 1.16], [0.55, 0.995], [1.0, 0.765]]),
  cabinWidth: curve([[-1.75, 0.56], [-1.2, 0.68], [-0.5, 0.77], [0.3, 0.775], [1.0, 0.71]]),
  cabinBase: curve([[-1.75, 0.86], [-1.2, 0.84], [-0.6, 0.79], [0, 0.765], [1.0, 0.745]]),
  windowBow: curve([[-1.75, -0.16], [-0.7, 0], [0.1, 0], [1.0, 0.24]]),
};
const SIDE_ROWS = 18;
const TOP_ROWS = 12;
const HALF = SIDE_ROWS + TOP_ROWS;
const ROWS = HALF * 2 + 1;
const FRONT_SEAM = 2.06; // bonnet meets bumper here
const REAR_SEAM = -2.07;

// Evenly spaced points along a polyline.
function resample(points, count) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const total = lengths.at(-1);
  let i = 0;
  return Array.from({ length: count + 1 }, (_, k) => {
    const target = (total * k) / count;
    while (i < points.length - 2 && lengths[i + 1] < target) i++;
    const span = lengths[i + 1] - lengths[i] || 1;
    const t = Math.min(1, Math.max(0, (target - lengths[i]) / span));
    return [0, 1].map((c) => points[i][c] + (points[i + 1][c] - points[i][c]) * t);
  });
}

// Heights shrink to nothing at each end, which rounds off the nose and tail.
function endFactor(z) {
  const round = (t, power) => Math.max(0, 1 - Math.max(0, t) ** power) ** (1 / power);
  return Math.min(round((z - 1.9) / (SHAPE.nose - 1.9), 2.3), round((-1.98 - z) / (-1.98 - SHAPE.tail), 3.2));
}

function wheelArch(z, dims, justInside) {
  for (const centre of [-dims.axleOffset, dims.axleOffset]) {
    const d = Math.abs(z - centre);
    if (d < dims.archRadius || (justInside && d < dims.archRadius + 1e-6)) {
      return dims.wheelRadius + Math.sqrt(Math.max(0, dims.archRadius ** 2 - d ** 2));
    }
  }
  return null;
}

// Half cross-section at z as [x, y] rows from the lower edge to the centre line.
function section({ z, inArch }, dims) {
  const W = SHAPE.halfWidth(z);
  const B = SHAPE.sill(z);
  const S = SHAPE.shoulder(z);
  const D = SHAPE.deck(z);
  const H = S - B;
  const half = [
    [W - 0.07, B], [W - 0.02, B + 0.1], [W - SHAPE.scoop(z), B + H * 0.42], [W, S - 0.14],
    [W - 0.04, S - 0.035], [W - 0.2, S], [W * 0.5, S * 0.3 + D * 0.7 + 0.004], [0, D],
  ];
  const control = [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])]
    .map(([x, y]) => new THREE.Vector3(x, y, 0));
  const path = new THREE.CatmullRomCurve3(control, false, 'centripetal');
  const crown = 5 / (control.length - 1);
  const sample = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
    const p = path.getPoint(from + ((to - from) * i) / n);
    return [p.x, p.y];
  });

  let side = sample(0, crown, 60);
  const arch = inArch ? wheelArch(z, dims, true) : null;
  if (arch !== null && arch > B) {
    const i = side.findIndex(([, y]) => y >= arch);
    const [a, b] = [side[i - 1], side[i]];
    const t = (arch - a[1]) / (b[1] - a[1]);
    side = [[a[0] + (b[0] - a[0]) * t, arch], ...side.slice(i)];
  }
  const shrink = endFactor(z);
  return [...resample(side, SIDE_ROWS), ...resample(sample(crown, 0.5, 30), TOP_ROWS).slice(1)]
    .map(([x, y]) => {
      // Flared lip round each wheel arch.
      const d = Math.hypot(Math.abs(z) - dims.axleOffset, y - dims.wheelRadius) - dims.archRadius;
      const flare = 0.028 * Math.exp(-((d / 0.07) ** 2));
      return [x > 0.5 ? x + flare : x, B + (y - B) * shrink];
    });
}

function columns(dims) {
  const list = [];
  const span = (from, to, n, ease = (t) => t) => {
    for (let i = 0; i <= n; i++) list.push({ z: from + (to - from) * ease(i / n), inArch: false });
  };
  const easeOut = (t) => Math.sin((t * Math.PI) / 2);
  const easeIn = (t) => 1 - Math.cos((t * Math.PI) / 2);
  const arch = (centre) => {
    for (let i = 0; i <= 28; i++) {
      list.push({ z: centre - Math.cos((Math.PI * i) / 28) * dims.archRadius, inArch: true });
    }
  };
  const { axleOffset: a, archRadius: r } = dims;
  span(SHAPE.tail, REAR_SEAM, 12, easeIn);
  span(REAR_SEAM, -a - r, 8);
  arch(-a);
  span(-a + r, a - r, 40);
  arch(a);
  span(a + r, FRONT_SEAM, 8);
  span(FRONT_SEAM, SHAPE.nose, 14, easeOut);
  // Neighbouring spans share an end point; keep both only where an arch begins or ends.
  return list.filter((c, i) => i === 0 || Math.abs(c.z - list[i - 1].z) > 1e-6 || c.inArch !== list[i - 1].inArch);
}

function gridGeometry(grid, tagOf) {
  const rows = grid[0].length;
  const positions = grid.flat().flat();
  const uvs = grid.flatMap((column) => column.map(([x, , z]) => [x, z])).flat();
  const all = [];
  const byTag = {};
  for (let c = 0; c < grid.length - 1; c++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = c * rows + j;
      const faces = [a, a + 1, a + rows, a + 1, a + rows + 1, a + rows];
      all.push(...faces);
      const tag = tagOf(c, j);
      if (tag) (byTag[tag] ??= []).push(...faces);
    }
  }
  const whole = new THREE.BufferGeometry();
  whole.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  whole.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  whole.setIndex(all);
  whole.computeVertexNormals(); // before splitting, so shading stays smooth across panels
  const panels = Object.fromEntries(
    Object.entries(byTag).map(([tag, index]) => [tag, extract(whole, index)]),
  );
  return { whole, panels };
}

// Copy only the vertices a set of faces uses.
function extract(source, index) {
  const remap = new Map();
  const newIndex = index.map((i) => {
    if (!remap.has(i)) remap.set(i, remap.size);
    return remap.get(i);
  });
  const g = new THREE.BufferGeometry();
  for (const [name, { array, itemSize }] of Object.entries(source.attributes)) {
    const out = new Float32Array(remap.size * itemSize);
    for (const [from, to] of remap) {
      for (let k = 0; k < itemSize; k++) out[to * itemSize + k] = array[from * itemSize + k];
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }
  g.setIndex(newIndex);
  return g;
}

function buildShell(parts, dims) {
  const cols = columns(dims);
  const grid = cols.map((col) => {
    const half = section(col, dims);
    const rows = [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
    return rows.map(([x, y]) => [x, y, col.z]);
  });
  const { whole, panels } = gridGeometry(grid, (c, j) => {
    const z = (cols[c].z + cols[c + 1].z) / 2;
    const row = Math.min(j, ROWS - 2 - j); // same on both sides
    const side = row < SIDE_ROWS - 3;
    if (z > FRONT_SEAM || (z > dims.axleOffset + dims.archRadius && side)) return 'frontBumper';
    if (z < REAR_SEAM || (z < -dims.axleOffset - dims.archRadius && side)) return 'rearBumper';
    // Open the top where the cabin sits, so the interior is visible.
    if (z < 0.78 && z > -1.5 && row >= SIDE_ROWS + 2) return null;
    return 'body';
  });
  parts.add('body', 'paint', panels.body);
  parts.add('frontBumper', 'paint', panels.frontBumper);
  parts.add('rearBumper', 'paint', panels.rearBumper);
  return new SurfaceProjector(whole);
}

function buildCabin(parts) {
  const SIDE = 9; const RAIL = 4; const TOP = 9;
  // Angles round the cross-section, bunched up where the curve bends fastest.
  const rad = Math.PI / 180;
  const angles = [
    ...Array.from({ length: SIDE + 1 }, (_, i) => 35 * (i / SIDE) ** 2),
    ...Array.from({ length: RAIL }, (_, i) => 35 + (15 * (i + 1)) / RAIL),
    ...Array.from({ length: TOP }, (_, i) => 90 - 40 * (1 - (i + 1) / TOP) ** 2),
  ].map((a) => a * rad);
  const half = angles.length - 1;
  const rows = half * 2 + 1;

  const marks = [SHAPE.cabinRear, -1.55, -0.95, -0.72, -0.36, -0.29, 0.13, 0.7, SHAPE.cabinFront];
  const zs = marks.flatMap((m, i) => {
    if (i === marks.length - 1) return [m];
    const n = Math.max(1, Math.ceil((marks[i + 1] - m) / 0.06));
    return Array.from({ length: n }, (_, k) => m + ((marks[i + 1] - m) * k) / n);
  });
  const grid = zs.map((z) => {
    const w = SHAPE.cabinWidth(z);
    const base = SHAPE.cabinBase(z);
    const height = SHAPE.roof(z) - base;
    const point = (angle, sign) => {
      const y = base + height * Math.sqrt(Math.sin(angle));
      const lean = 1 - 0.62 * (y - base); // side windows tilt inwards
      const x = w * Math.sqrt(Math.max(0, Math.cos(angle))) * lean;
      return [x * sign, y, z - SHAPE.windowBow(z) * (x / w) ** 2];
    };
    return [...angles.map((a) => point(a, 1)), ...angles.slice(0, -1).reverse().map((a) => point(a, -1))];
  });
  const { whole, panels } = gridGeometry(grid, (c, j) => {
    const z = (zs[c] + zs[c + 1]) / 2;
    const row = Math.min(j, rows - 2 - j);
    if (row < SIDE) {
      const window = (z > -0.95 && z < -0.36) || (z > -0.29 && z < 0.7);
      return window && row > 0 ? 'glass' : 'black';
    }
    if (row < SIDE + RAIL) return 'paint';
    return (z > 0.13 && z < 1) || (z < -0.72 && z > -1.55) ? 'glass' : 'paint';
  });
  parts.add('body', 'paint', panels.paint);
  parts.add('body', 'gloss', panels.black);
  parts.add('body', 'glass', panels.glass);

  // Black seals round the glass.
  const at = (c, j) => new THREE.Vector3(...grid[c][j]);
  const column = (z) => zs.findIndex((v) => Math.abs(v - z) < 1e-6);
  const along = (j, from, to) => {
    const list = [];
    for (let c = column(from); c <= column(to); c++) list.push(at(c, j));
    return list;
  };
  const across = (z, from, to) => {
    const list = [];
    for (let j = from; j <= to; j++) list.push(at(column(z), j));
    return list;
  };
  for (const j of [SIDE, rows - 1 - SIDE]) parts.add('body', 'black', tube(along(j, -0.95, 0.7), 0.008));
  const [top, topEnd] = [SIDE + RAIL, rows - 1 - SIDE - RAIL];
  for (const j of [top, topEnd]) {
    parts.add('body', 'black', tube(along(j, 0.13, SHAPE.cabinFront), 0.008));
    parts.add('body', 'black', tube(along(j, -1.55, -0.72), 0.008));
  }
  for (const z of [0.13, -0.72, -1.55]) parts.add('body', 'black', tube(across(z, top, topEnd), 0.007));
  return new SurfaceProjector(whole);
}

function addPanelLines(parts, surface) {
  const X = 0; const Y = 1;
  for (const side of [1, -1]) {
    // Doors, in (y, z)
    parts.add('body', 'black', surface.line(X, side, [
      [0.775, 0.66], [0.6, 0.78], [0.3, 0.8], [0.225, 0.74], [0.225, -0.36], [0.3, -0.45], [0.6, -0.44], [0.79, -0.36],
    ]));
    // Handle and the cooling intake ahead of the rear wheel
    parts.add('body', 'gloss', surface.patch(X, side, quad([0.655, -0.14], [0.655, -0.33], [0.68, -0.33], [0.68, -0.14]), { nu: 6, nv: 2, bulge: 0.012 }));
    parts.add('body', 'grille', surface.patch(X, side, quad([0.4, -0.55], [0.5, -0.79], [0.7, -0.76], [0.66, -0.57]), { nu: 14, nv: 14, offset: 0.006 }));
    parts.add('body', 'carbon', surface.line(X, side, [[0.4, -0.55], [0.66, -0.57], [0.7, -0.76], [0.5, -0.79]], { radius: 0.012, closed: true }));
    // Vent behind the front wheel
    for (const z of [0.88, 0.85, 0.82]) {
      parts.add('body', 'black', surface.line(X, side, [[0.5, z - 0.02], [0.66, z + 0.02]], { radius: 0.007 }));
    }
  }
  // Bonnet and boot, in (x, z)
  for (const s of [1, -1]) {
    parts.add('body', 'black', surface.line(Y, 1, [[s * 0.7, 0.98], [s * 0.68, 1.4], [s * 0.6, 1.85], [s * 0.5, 2.03]]));
    parts.add('body', 'grille', surface.patch(Y, 1, quad([s * 0.2, 1.3], [s * 0.42, 1.24], [s * 0.4, 1.48], [s * 0.22, 1.5]), { nu: 12, nv: 12, offset: 0.005 }));
    parts.add('body', 'carbon', surface.line(Y, 1, [[s * 0.2, 1.3], [s * 0.42, 1.24], [s * 0.4, 1.48], [s * 0.22, 1.5]], { radius: 0.008, closed: true }));
    parts.add('body', 'black', surface.line(Y, 1, [[s * 0.66, -1.62], [s * 0.66, -2.04]]));
  }
  // Gaps where the bumpers join the body, in (x, y)
  const seam = (z) => Array.from({ length: 13 }, (_, i) => {
    const x = -0.66 + (1.32 * i) / 12;
    return [x, z];
  });
  parts.add('frontBumper', 'black', surface.line(Y, 1, seam(FRONT_SEAM)));
  parts.add('rearBumper', 'black', surface.line(Y, 1, seam(REAR_SEAM)));
}

function addFrontDetails(parts, surface) {
  const Z = 2;
  const mainGrille = [[-0.4, 0.2], [0.4, 0.2], [0.33, 0.35], [-0.33, 0.35]];
  parts.add('frontBumper', 'grille', surface.patch(Z, 1, quad(...mainGrille), { nu: 26, nv: 14, offset: 0.006 }));
  parts.add('frontBumper', 'chrome', surface.line(Z, 1, mainGrille, { radius: 0.008, offset: 0.004, closed: true }));
  for (const s of [1, -1]) {
    const intake = [[s * 0.47, 0.225], [s * 0.7, 0.235], [s * 0.73, 0.36], [s * 0.44, 0.335]];
    parts.add('frontBumper', 'grille', surface.patch(Z, 1, quad(...intake), { nu: 22, nv: 14, offset: 0.007 }));
    parts.add('frontBumper', 'carbon', surface.line(Z, 1, intake, { radius: 0.012, offset: 0.004, closed: true }));
  }

  parts.add('frontBumper', 'gloss', surface.patch(Z, 1, quad([-0.62, 0.172], [0.62, 0.172], [0.66, 0.205], [-0.66, 0.205]), { nu: 50, nv: 5, offset: 0.006 }));

  // Carbon splitter: the nose outline pushed forward a little.
  const outline = [];
  for (let i = 0; i <= 24; i++) {
    const z = 1.72 + ((SHAPE.nose - 1.72) * i) / 24;
    outline.push([SHAPE.halfWidth(z) + 0.02, z + 0.07 * (i / 24)]);
  }
  const shape = new THREE.Shape();
  shape.moveTo(-outline[0][0], -outline[0][1]);
  for (const [x, z] of outline) shape.lineTo(-x, -z);
  for (const [x, z] of [...outline].reverse()) shape.lineTo(x, -z);
  const splitter = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelSize: 0.006, bevelThickness: 0.004, bevelSegments: 2 });
  parts.add('frontBumper', 'carbon', splitter.rotateX(-Math.PI / 2).translate(0, 0.135, 0));
}

function addRearDetails(parts, surface) {
  const Z = 2;
  // Number plate in a recess
  parts.add('rearBumper', 'black', surface.patch(Z, -1, quad([0.32, 0.44], [-0.32, 0.44], [-0.3, 0.61], [0.3, 0.61]), { nu: 16, nv: 10 }));
  const plate = surface.hit(Z, -1, 0, 0.525).point.z - 0.012;
  parts.add('rearBumper', 'plate', new THREE.PlaneGeometry(0.46, 0.11).rotateY(Math.PI).translate(0, 0.525, plate - 0.008));
  parts.add('rearBumper', 'chrome', new RoundedBoxGeometry(0.48, 0.125, 0.012, 2, 0.005).translate(0, 0.525, plate));

  // Diffuser: a sloping carbon floor with upright fins
  const floor = new THREE.BoxGeometry(1.5, 0.02, 0.62, 1, 1, 1).rotateX(0.34).translate(0, 0.255, -1.96);
  parts.add('rearBumper', 'carbon', floor);
  parts.add('rearBumper', 'black', new THREE.BoxGeometry(1.52, 0.17, 0.04).translate(0, 0.35, -2.09));
  for (const x of [-0.6, -0.36, -0.12, 0.12, 0.36, 0.6]) {
    const fin = new THREE.Shape([[-1.72, 0.15], [-2.23, 0.2], [-2.21, 0.37], [-1.72, 0.2]].map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(fin, { depth: 0.014, bevelEnabled: false });
    parts.add('rearBumper', 'carbon', g.rotateY(-Math.PI / 2).translate(x + 0.007, 0, 0));
  }
}

// Positions other files attach things to.
export const EXHAUSTS = [[0.48, 0.37], [-0.48, 0.37]].map(([x, y]) => new THREE.Vector3(x, y, -2.24));

function addExhausts(parts) {
  for (const { x, y, z } of EXHAUSTS) {
    const profile = [[0.052, 0.16], [0.056, 0.0], [0.068, -0.002], [0.071, 0.012], [0.066, 0.17]];
    const tip = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 28);
    parts.add('rearBumper', 'chrome', tip.rotateX(Math.PI / 2).translate(x, y, z));
    parts.add('rearBumper', 'black', new THREE.CircleGeometry(0.054, 24).rotateY(Math.PI).translate(x, y, z + 0.1));
  }
}

function addSkirtsAndMirrors(parts) {
  const skirt = new THREE.Shape([[0.8, 0.125], [0.945, 0.13], [0.955, 0.145], [0.945, 0.165], [0.86, 0.2], [0.8, 0.2]].map((p) => new THREE.Vector2(...p)));
  const g = new THREE.ExtrudeGeometry(skirt, { depth: 1.72, bevelEnabled: false }).translate(0, 0, -0.86);
  parts.addBoth('body', 'carbon', g);

  // Mirrors: a teardrop pod on a short, wide arm
  const pod = new THREE.SphereGeometry(1, 28, 18);
  const p = pod.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const front = p.getZ(i) > 0;
    p.setXYZ(i, p.getX(i) * 0.105, p.getY(i) * 0.058, p.getZ(i) * (front ? 0.11 : 0.03));
  }
  pod.computeVertexNormals();
  parts.addBoth('body', 'paint', pod.translate(0.955, 0.885, 0.48));
  const glass = new THREE.CircleGeometry(1, 28).rotateY(Math.PI).scale(0.09, 0.045, 1).translate(0.955, 0.885, 0.447);
  parts.addBoth('body', 'chrome', glass);
  const arm = tube([[0.74, 0.79, 0.52], [0.82, 0.835, 0.52], [0.93, 0.87, 0.5]].map((v) => new THREE.Vector3(...v)), 0.024, { sides: 10 });
  parts.addBoth('body', 'gloss', arm);
}

function addUnderbody(parts, dims) {
  parts.add('chassis', 'black', new THREE.BoxGeometry(1.24, 0.05, 3.9).translate(0, 0.17, 0));
  for (const z of [-dims.axleOffset, dims.axleOffset]) {
    const lining = new THREE.CylinderGeometry(dims.archRadius, dims.archRadius, 0.42, 32, 1, true)
      .rotateZ(Math.PI / 2).translate(0.72, dims.wheelRadius, z);
    const wall = new THREE.CircleGeometry(dims.archRadius, 32).rotateY(Math.PI / 2).translate(0.51, dims.wheelRadius, z);
    parts.addBoth('chassis', 'lining', lining);
    parts.addBoth('chassis', 'lining', wall);
  }
}

function addInterior(parts) {
  const box = (w, h, d, r, x, y, z, tilt = 0) => new RoundedBoxGeometry(w, h, d, 3, r).rotateX(tilt).translate(x, y, z);
  parts.add('interior', 'cabin', box(1.4, 0.05, 1.9, 0.02, 0, 0.3, -0.15)); // floor
  parts.add('interior', 'cabin', box(1.36, 0.2, 0.42, 0.07, 0, 0.74, 0.68, 0.12)); // dashboard
  parts.add('interior', 'cabin', box(0.2, 0.26, 1.3, 0.05, 0, 0.44, -0.05)); // centre console
  parts.add('interior', 'cabin', box(1.32, 0.5, 0.05, 0.02, 0, 0.58, -0.86)); // bulkhead
  parts.add('interior', 'cabin', box(1.1, 0.04, 0.8, 0.015, 0, 0.8, -1.25)); // engine cover
  for (let i = 0; i < 5; i++) parts.add('interior', 'gloss', box(0.8, 0.015, 0.07, 0.005, 0, 0.835, -1.0 - i * 0.12, 0.35));
  parts.addBoth('interior', 'cabin', box(0.06, 0.45, 1.7, 0.02, 0.69, 0.55, -0.1)); // door cards
  for (const x of [0.36, -0.36]) {
    parts.add('interior', 'seat', box(0.46, 0.16, 0.5, 0.06, x, 0.42, -0.12, -0.12));
    parts.add('interior', 'seat', box(0.44, 0.62, 0.14, 0.06, x, 0.7, -0.44, -0.24));
    parts.add('interior', 'seat', box(0.26, 0.17, 0.1, 0.045, x, 1.02, -0.54, -0.2));
    for (const s of [1, -1]) parts.add('interior', 'cabin', box(0.07, 0.5, 0.2, 0.03, x + s * 0.21, 0.68, -0.4, -0.24));
  }
}

export const STEERING_WHEEL = { position: new THREE.Vector3(0.36, 0.8, 0.36), tilt: -0.45 };

export function steeringWheelGeometry() {
  const parts = new PartCollector();
  parts.add('w', 'w', new THREE.TorusGeometry(0.16, 0.017, 10, 36));
  parts.add('w', 'w', new RoundedBoxGeometry(0.3, 0.045, 0.02, 2, 0.008));
  parts.add('w', 'w', new RoundedBoxGeometry(0.045, 0.16, 0.02, 2, 0.008).translate(0, -0.08, 0));
  return parts.finish()[0].geometry;
}

// Returns { parts, surface, roof }. surface (bodywork) and roof (cabin) let other files fit
// lights, wings and stripes to them.
export function buildBody(dims) {
  const parts = new PartCollector();
  const surface = buildShell(parts, dims);
  const roof = buildCabin(parts);
  addPanelLines(parts, surface);
  addFrontDetails(parts, surface);
  addRearDetails(parts, surface);
  addExhausts(parts);
  addSkirtsAndMirrors(parts);
  addUnderbody(parts, dims);
  addInterior(parts);
  return { parts, surface, roof };
}
