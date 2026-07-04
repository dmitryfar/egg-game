export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.particles = [];
    this._lastNow = performance.now();
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Draw one frame: eggs, wolf mask, basket, particles. */
  draw(game, basket, mask) {
    const ctx = this.ctx;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._lastNow) / 1000);
    this._lastNow = now;

    ctx.clearRect(0, 0, this.w, this.h);

    this._spawnParticles(game.consumeEvents());

    for (const egg of game.eggs) this._drawEgg(egg);
    if (mask) mask.draw(ctx);
    this._drawBasket(basket);
    this._updateAndDrawParticles(dt);
  }

  /* ------------------------------ eggs ------------------------------ */

  _drawEgg(egg) {
    const ctx = this.ctx;
    const r = egg.r;
    ctx.save();
    ctx.translate(egg.x, egg.y);
    ctx.rotate(egg.angle);
    ctx.scale(1, 1.25);
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.15, 0, 0, r * 1.05);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#f3e9d8');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,70,50,0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  /* ----------------------------- basket ----------------------------- */

  _drawBasket(basket) {
    if (!basket.width || basket.alpha <= 0.02) return;
    const ctx = this.ctx;
    const w = basket.width;
    const h = basket.height;
    ctx.save();
    ctx.translate(basket.x, basket.y);
    ctx.rotate(basket.angle);
    ctx.globalAlpha = basket.alpha;

    const topW = w;
    const botW = w * 0.72;
    const rimRy = h * 0.16;

    // body: rounded trapezoid
    const bodyPath = () => {
      ctx.beginPath();
      ctx.moveTo(-topW / 2, 0);
      ctx.bezierCurveTo(-topW / 2, h * 0.75, -botW / 2, h, 0, h);
      ctx.bezierCurveTo(botW / 2, h, topW / 2, h * 0.75, topW / 2, 0);
      ctx.closePath();
    };
    bodyPath();
    ctx.fillStyle = '#d9a86c';
    ctx.fill();

    // weave bands (horizontal arcs), clipped to the body
    ctx.save();
    ctx.clip();
    ctx.lineWidth = Math.max(3, h * 0.09);
    for (let i = 0; i < 5; i++) {
      const y = h * (0.14 + i * 0.18);
      ctx.strokeStyle = i % 2 ? '#c8945a' : '#e2b57c';
      ctx.beginPath();
      ctx.moveTo(-topW / 2, y);
      ctx.quadraticCurveTo(0, y + h * 0.1, topW / 2, y);
      ctx.stroke();
    }
    // vertical weave stakes
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(140,90,45,0.35)';
    const stakes = Math.max(5, Math.round(w / 34));
    for (let i = 1; i < stakes; i++) {
      const x = -topW / 2 + (topW / stakes) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x * (botW / topW), h);
      ctx.stroke();
    }
    ctx.restore();

    // body outline (rebuild the path — the weave pass replaced it)
    bodyPath();
    ctx.strokeStyle = '#a9713f';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // rim: outer ellipse + interior
    ctx.beginPath();
    ctx.ellipse(0, 0, topW / 2, rimRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#a9713f';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 0, topW / 2 - Math.max(3, w * 0.03), rimRy * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#8a5a30';
    ctx.fill();

    ctx.restore();
  }

  /* ---------------------------- particles ---------------------------- */

  _spawnParticles(events) {
    for (const ev of events) {
      if (ev.type === 'catch') {
        const count = 6 + Math.floor(Math.random() * 5);
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 60 + Math.random() * 140;
          this.particles.push({
            kind: 'star',
            x: ev.x, y: ev.y,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
            life: 0.6, age: 0,
            size: 4 + Math.random() * 5,
            color: ['#ffe9a8', '#f6c6c6', '#c9e8c9', '#cdbdea'][i % 4],
          });
        }
        this.particles.push({
          kind: 'text', text: '+1',
          x: ev.x, y: ev.y - 10, vx: 0, vy: -70,
          life: 0.6, age: 0,
        });
      } else if (ev.type === 'crack') {
        for (const dir of [-1, 1]) {
          this.particles.push({
            kind: 'shell',
            x: ev.x + dir * 6, y: ev.y,
            vx: dir * (50 + Math.random() * 40), vy: -120 - Math.random() * 60,
            rot: 0, vrot: dir * 6,
            life: 0.8, age: 0, size: 11,
          });
        }
        this.particles.push({
          kind: 'chick',
          x: ev.x, y: ev.y,
          vx: ev.x < this.w / 2 ? -90 : 90, vy: 0,
          life: 1.2, age: 0, size: 12,
        });
      } else if (ev.type === 'levelup') {
        this.particles.push({ kind: 'ring', x: ev.x, y: ev.y, life: 0.5, age: 0 });
      }
    }
  }

  _updateAndDrawParticles(dt) {
    const ctx = this.ctx;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) { this.particles.splice(i, 1); continue; }
      const k = p.age / p.life;
      const fade = 1 - k;

      if (p.kind === 'star') {
        p.vy += 350 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(k * 3);
        ctx.fillStyle = p.color;
        this._starPath(ctx, p.size);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'text') {
        p.y += p.vy * dt;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.font = '700 28px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#2f5d3a';
        ctx.strokeStyle = 'rgba(255,247,234,0.9)';
        ctx.lineWidth = 4;
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      } else if (p.kind === 'shell') {
        p.vy += 600 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = '#fffdf6';
        ctx.strokeStyle = 'rgba(90,70,50,0.3)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        // half-shell with a jagged edge
        ctx.arc(0, 0, p.size, Math.PI, 0);
        ctx.lineTo(p.size * 0.6, 0);
        ctx.lineTo(p.size * 0.35, -p.size * 0.25);
        ctx.lineTo(p.size * 0.1, 0);
        ctx.lineTo(-p.size * 0.2, -p.size * 0.25);
        ctx.lineTo(-p.size * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (p.kind === 'chick') {
        p.x += p.vx * dt;
        // little hops
        const hop = Math.abs(Math.sin(p.age * 12)) * 10;
        ctx.save();
        ctx.globalAlpha = Math.min(1, fade * 2);
        ctx.translate(p.x, p.y - hop);
        const s = p.size;
        const facing = p.vx < 0 ? -1 : 1;
        ctx.scale(facing, 1);
        ctx.fillStyle = '#ffdf6b';
        ctx.beginPath();
        ctx.arc(0, 0, s, 0, Math.PI * 2); // body
        ctx.fill();
        ctx.beginPath();
        ctx.arc(s * 0.7, -s * 0.6, s * 0.62, 0, Math.PI * 2); // head
        ctx.fill();
        ctx.fillStyle = '#f0a04a';
        ctx.beginPath(); // beak
        ctx.moveTo(s * 1.25, -s * 0.6);
        ctx.lineTo(s * 1.65, -s * 0.5);
        ctx.lineTo(s * 1.25, -s * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#3a3230';
        ctx.beginPath();
        ctx.arc(s * 0.85, -s * 0.72, s * 0.1, 0, Math.PI * 2); // eye
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'ring') {
        ctx.save();
        ctx.globalAlpha = fade * 0.8;
        ctx.strokeStyle = '#ffe9a8';
        ctx.lineWidth = 5 * fade + 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 20 + k * 120, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  _starPath(ctx, size) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? size * 0.45 : size;
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}
