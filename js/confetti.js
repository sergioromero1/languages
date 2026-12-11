// Confeti ligero en un canvas fijo sobre la página (sin librerías).
// Respeta "reducir movimiento" del sistema.

const COLORS = ['#3b5bdb', '#2f9e44', '#f59f00', '#e8590c', '#d6336c', '#7048e8', '#15aabf'];
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

let canvas, ctx, parts = [], raf = 0, last = 0;

function setup() {
  canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
}

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function frame(t) {
  const dt = Math.min(32, t - (last || t)) / 16.67; // en "fotogramas de 60 Hz"
  last = t;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter(p => p.life > 0 && p.y < innerHeight + 20);
  for (const p of parts) {
    p.vx *= Math.pow(0.985, dt);
    p.vy = p.vy * Math.pow(0.985, dt) + 0.32 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    p.life -= dt;
    ctx.save();
    ctx.globalAlpha = Math.min(1, p.life / 25);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, Math.cos(p.rot * 1.7)); // efecto de papel girando
    ctx.fillStyle = p.color;
    if (p.round) {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    ctx.restore();
  }
  if (parts.length) raf = requestAnimationFrame(frame);
  else {
    raf = 0;
    last = 0;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
}

// origin: { x, y } en píxeles de la ventana. count: cantidad de papelitos.
export function confetti({ x = innerWidth / 2, y = innerHeight / 3, count = 70, spread = 1, colors } = {}) {
  if (reduced?.matches) return;
  if (!canvas) setup();
  const palette = colors?.length ? [...colors, ...COLORS] : COLORS;
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9 * spread;
    const speed = 6 + Math.random() * 8 * spread;
    parts.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.4,
      size: 6 + Math.random() * 6,
      color: palette[(Math.random() * palette.length) | 0],
      round: Math.random() < 0.25,
      life: 70 + Math.random() * 40,
    });
  }
  if (!raf) raf = requestAnimationFrame(frame);
}

// Punto de salida: el centro superior de un elemento, o el de la tarjeta de práctica.
export function originOf(el) {
  const target = el?.getBoundingClientRect ? el : document.querySelector('.card');
  if (!target) return {};
  const r = target.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 40) };
}
