// Shared map in the middle of the screen: track outline plus a dot per car.
export class Minimap {
  // mud: the muddy sections as [{ from, to }]
  constructor(canvas, track, colors, size, mud = []) {
    this.track = track;
    this.ring = ['#ff5a52', '#5c92ff'];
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
    this.mud = new Path2D();
    for (const { from, to } of mud) {
      for (let s = from; s <= to; s += 4) {
        const p = track.pointAt(s);
        this.mud[s === from ? 'moveTo' : 'lineTo'](...this.toMap(p.x, p.z));
      }
    }
  }

  // next: index of each player's next gate
  draw(cars, gates, next, trucks, monster = null) {
    const { ctx } = this;
    ctx.clearRect(0, 0, ...this.size);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#dfe6ee';
    ctx.lineWidth = 4;
    ctx.stroke(this.outline);
    ctx.strokeStyle = '#8a5527'; // mud
    ctx.lineWidth = 9;
    ctx.stroke(this.mud);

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

    // Checkpoints: small dots, ringed in the colour of a player who has to pass it next
    gates.forEach((gate, i) => {
      if (i === 0) return;
      const at = this.toMap(gate.x, gate.z);
      ctx.fillStyle = '#ff7a1a';
      ctx.beginPath();
      ctx.arc(...at, 3.2, 0, Math.PI * 2);
      ctx.fill();
      next.forEach((n, player) => {
        if (n !== i) return;
        ctx.strokeStyle = this.ring[player];
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(...at, 6 + player * 2.6, 0, Math.PI * 2);
        ctx.stroke();
      });
    });

    // Trucks: yellow squares
    ctx.fillStyle = '#ffe14d';
    ctx.strokeStyle = '#1a1405';
    ctx.lineWidth = 1;
    for (const { poses: [cab] } of trucks) {
      const [x, y] = this.toMap(cab.x, cab.z);
      ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
      ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
    }

    if (monster?.active) this.#monster(monster);

    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    // Players last and larger, so they are never hidden
    cars.map((car, i) => [car, i]).reverse().forEach(([car, i]) => {
      ctx.fillStyle = this.colors[i];
      ctx.lineWidth = i < 2 ? 2 : 1;
      ctx.beginPath();
      ctx.arc(...this.toMap(car.x, car.z), i < 2 ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }

  // A horned head, red while it attacks
  #monster({ x, z, attack }) {
    const { ctx } = this;
    const [a, b] = this.toMap(x, z);
    ctx.fillStyle = attack ? '#ff2a12' : '#ff7b1f';
    ctx.strokeStyle = '#2a0600';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [dx, dy] of [[-8, -10], [-4, -5], [0, -11], [4, -5], [8, -10], [7, 3], [0, 9], [-7, 3]]) ctx.lineTo(a + dx, b + dy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
