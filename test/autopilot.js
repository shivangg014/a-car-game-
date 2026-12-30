// A simple driver used by the tests: aims at a point ahead and slows for bends.
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function autopilot(track, car, { lateral = 0, pace = 1, trucks = [] } = {}) {
  const speed = Math.max(car.forwardSpeed, 0);
  const near = track.nearest(car.x, car.z);
  // Pass trucks on their free side
  let slow = Infinity;
  for (const t of trucks) {
    const gap = track.delta(near.s, t.s) - t.length;
    if (gap + t.length < -6 || gap > 25 + speed * 1.8) continue;
    const side = t.signal ? t.side : Math.sign(t.lateral);
    lateral = -side * 4.6;
    if (gap > 0 && Math.abs(near.lateral - t.lateral) < 3) slow = Math.sqrt(t.speed ** 2 + 2 * 14 * Math.max(0, gap - 8));
  }
  const aim = track.pointAt(near.s + 8 + speed * 0.35, lateral);
  const error = angle(Math.atan2(aim.x - car.x, aim.z - car.z) - car.heading);

  let target = Math.min(slow, car.config.topSpeed * pace);
  for (let d = 0; d < 90; d += 6) {
    const a = track.pointAt(near.s + d).heading;
    const b = track.pointAt(near.s + d + 6).heading;
    const curvature = Math.abs(angle(b - a)) / 6;
    const corner = Math.sqrt((car.config.maxCorneringForce * 0.6 * pace) / Math.max(curvature, 1e-4));
    target = Math.min(target, Math.sqrt(corner ** 2 + 2 * car.config.brakeDeceleration * 0.6 * d));
  }
  return {
    steer: Math.max(-1, Math.min(1, -error * 4)),
    throttle: speed < target ? 1 : 0,
    brake: speed > target + 1 ? 0.8 : 0,
    handbrake: false,
  };
}
