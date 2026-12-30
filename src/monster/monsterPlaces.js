// Where the giant can stand, and the rocks beside each place that stop anyone driving round it.
// No rendering: rockWall.js draws exactly the rocks listed here.
import { seededRandom } from '../random.js';

// Middle of the road in every zone. It faces the oncoming cars.
export function monsterPlaces(track, { zones }) {
  return zones.map((at) => {
    const s = at * track.length;
    const stand = track.pointAt(s);
    return { s, stand, heading: stand.heading + Math.PI };
  });
}

// Tells the scenery what to keep free. (x, z, extra): is this spot needed? .road(s): is this
// part of the roadside needed? .feet(x, z): is it where the monster stands?
export function monsterNeeds(track, config) {
  const places = monsterPlaces(track, config);
  const { attackRange, clearSide, clearBehind } = config;
  const needs = (x, z, extra = 0) => places.some(({ s, stand }) => {
    if (Math.hypot(x - stand.x, z - stand.z) > 90) return false;
    const near = track.nearest(x, z);
    const before = track.delta(near.s, s);
    const side = Math.abs(near.lateral);
    return (before > -clearBehind - extra && before < attackRange + 6 + extra && side < clearSide)
      || (Math.abs(before - config.rocks.behind * -1) < 6 && side < config.rocks.reach);
  });
  needs.feet = (x, z) => places.some(({ stand }) => Math.hypot(x - stand.x, z - stand.z) < 18);
  needs.road = (at) => places.some(({ s }) => { const before = track.delta(at, s); return before > -clearBehind && before < attackRange + 4; });
  return needs;
}

// A row of boulders on each side, from the feet out to the edge of the map, another part of
// the road or a tunnel bank: [{ x, z, y, radius, turn, tall }]
export function monsterRocks(track, tunnels, config) {
  const random = seededRandom(config.randomSeed + 5);
  const { first, gap, radius, reach, behind } = config.rocks;
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const rocks = [];
  for (const { s } of monsterPlaces(track, config)) {
    for (const side of [-1, 1]) {
      for (let out = first; out < reach; out += gap) {
        const p = track.pointAt(s + behind + (random() - 0.5) * 1.6, side * out);
        const near = track.nearest(p.x, p.z);
        if (Math.abs(track.delta(near.s, s)) > 60 && Math.abs(near.lateral) < track.halfWidth + 5) break;
        if (p.x < minX || p.x > maxX || p.z < minZ || p.z > maxZ) break;
        if (tunnels.onBank(p.x, p.z, 0)) break;
        rocks.push({ x: p.x, z: p.z, y: track.groundAt(p.x, p.z), radius: radius * (1 + random() * 0.15), turn: random() * 6.28, tall: 0.75 + random() * 1.1 });
      }
    }
  }
  return rocks;
}
