// Names floating over nearby rivals. Size and strength are set for each view, so a tag is
// just as readable to both players.
import * as THREE from 'three';
import { canvasTexture } from './textures.js';

export class NameTag {
  constructor(scene, { name, number, color }, config) {
    this.config = config;
    const edge = new THREE.Color(color).offsetHSL(0, 0, 0.12).getStyle();
    const map = canvasTexture(384, 96, (ctx, w, h) => {
      ctx.font = '800 50px "Helvetica Neue", Arial, sans-serif';
      const text = `${number}  ${name}`;
      const width = ctx.measureText(text).width + 56;
      ctx.fillStyle = 'rgba(9,14,22,0.78)';
      ctx.beginPath();
      ctx.roundRect((w - width) / 2, 10, width, h - 20, 22);
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, h / 2 + 3);
    });
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
    this.sprite.renderOrder = 55;
    scene.add(this.sprite);
  }

  // Before one player's view is drawn. pose: the rival's; camera: the player's; taken: the
  // tags already placed in this view, nearest first, which this one must not cover
  show(pose, camera, visible, taken) {
    const { tagRange, tagHeight } = this.config;
    const distance = Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z);
    const strength = Math.min(1, (tagRange - distance) / 25, (distance - 7) / 5);
    this.sprite.visible = visible && strength > 0.02;
    if (!this.sprite.visible) return;
    const height = tagHeight * (6 + distance);
    this.sprite.position.set(pose.x, pose.y + 1.75 + distance * 0.012, pose.z);
    // Where it falls in the picture, as slopes from the camera
    const seen = this.sprite.position.clone().applyMatrix4(camera.matrixWorldInverse);
    const spot = { x: -seen.x / seen.z, y: -seen.y / seen.z, w: (height * 2.4) / -seen.z, h: (height * 0.85) / -seen.z };
    for (const other of taken) {
      if (Math.abs(other.x - spot.x) < (other.w + spot.w) / 2 && spot.y < other.y + (other.h + spot.h) / 2 && spot.y > other.y - (other.h + spot.h) / 2) {
        const up = other.y + (other.h + spot.h) / 2 - spot.y;
        spot.y += up;
        this.sprite.position.y -= up * seen.z;
      }
    }
    taken.push(spot);
    this.sprite.scale.set(height * 4, height, 1);
    this.sprite.material.opacity = strength * 0.95;
  }
}
