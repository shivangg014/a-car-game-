// Shared map in the middle of the screen: track outline plus a dot per car.
export class Minimap {
  constructor(canvas, track, colors, size) {
    this.track = track;
    this.colors = colors.map((c) => `#${c.toString(16).padStart(6, '0')}`);
    const xs = track.samples.map((p) => p.x);
    const zs = track.samples.map((p) => p.z);
    const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
    const [minZ, maxZ] = [Math.min(...zs), Math.max(...zs)];
    const padding = 14;
    const scale = (size - padding * 2) / Math.max(maxX - minX, maxZ - minZ);
    const height = (maxZ - minZ) * scale + padding * 2;
    size = (maxX - minX) * scale + padding * 2;
    this.toMap = (x, z) => [padding + (x - minX) * scale, padding + (z - minZ) * scale];

    const ratio = window.devicePixelRatio;
    canvas.width = size * ratio;
    canvas.height = height * ratio;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${height}px`;
    this.size = [size, height];
    this.ctx = canvas.getContext('2d');
    this.ctx.scale(ratio, ratio);

    this.outline = new Path2D();
    track.samples.forEach((p) => this.outline.lineTo(...this.toMap(p.x, p.z)));
    this.outline.closePath();
  }

  draw(cars) {
    const { ctx } = this;
    ctx.clearRect(0, 0, ...this.size);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#dfe6ee';
    ctx.lineWidth = 4;
    ctx.stroke(this.outline);

    // Start line
    const half = this.track.halfWidth * 2.6;
    const a = this.track.pointAt(0, -half);
    const b = this.track.pointAt(0, half);
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(...this.toMap(a.x, a.z));
    ctx.lineTo(...this.toMap(b.x, b.z));
    ctx.stroke();

    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    cars.forEach((car, i) => {
      ctx.fillStyle = this.colors[i];
      ctx.beginPath();
      ctx.arc(...this.toMap(car.x, car.z), 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }
}
