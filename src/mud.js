// The muddy sections: where they are and how deep the mud is. No rendering; see mudMesh.js.
import { noise2 } from './random.js';

const smooth = (from, to, v) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export class Mud {
  constructor(track, config, carModel) {
    this.track = track;
    this.config = config;
    // Where the wheels touch the ground, as [to the right, forwards] from the car's middle
    const [side, axle] = [carModel.trackWidth / 2, carModel.axleOffset];
    this.wheels = [[-side, axle], [side, axle], [-side, -axle], [side, -axle]];
    this.sections = config.sections.map(({ at, dry }) => {
      const middle = at * track.length;
      const reach = config.length / 2;
      return { middle, reach, dry, from: middle - reach, to: middle + reach, dryLateral: dry * (track.halfWidth - config.dryWidth / 2) };
    });
  }

  // The section at a distance along the lap (within `margin` metres of it), or null
  sectionAt(s, margin = 0) {
    return this.sections.find((m) => Math.abs(this.track.delta(m.middle, s)) < m.reach + margin) ?? null;
  }

  // How muddy a place is: 0 (dry) to 1. The edges are soft and a little ragged.
  depthAt(s, lateral, section = this.sectionAt(s)) {
    if (!section) return 0;
    const { softEdge, dryWidth } = this.config;
    const half = this.track.halfWidth;
    const along = section.reach - Math.abs(this.track.delta(section.middle, s));
    const ragged = noise2(s / 2.6, lateral / 1.7);
    const ends = smooth(0, softEdge, along + ragged * 0.9);
    const toDry = half - dryWidth - lateral * section.dry; // metres from the dry strip
    const strip = smooth(-0.15, 0.75, toDry + ragged * 0.25);
    const outside = smooth(half + 1.6, half + 0.3, -lateral * section.dry + ragged * 0.4);
    return ends * strip * outside;
  }

  // Mud under each wheel of a car
  underWheels(car) {
    const near = this.track.nearest(car.x, car.z);
    if (!this.sectionAt(near.s, 4)) return null;
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    return this.wheels.map(([right, ahead]) => {
      const p = this.track.nearest(car.x + sin * ahead - cos * right, car.z + cos * ahead + sin * right);
      return this.depthAt(p.s, p.lateral);
    });
  }
}
