// Gooey gezinme motoru: React Bits GooeyNav'ın kütle/damla fiziği (prototip P2 gooFrame/navActivate/gooSettle,
// P3 kenar çubuğu uyarlaması). Çizim yapmaz: her karede render(view) çağrılır, bileşen DOM'u ref ile günceller
// (kare başına React state yok). Etkin sekme değişince eski hapın kütlesi damlalarla yeni sekmeye akar; yay
// fiziği hapı şişirir/söndürür. "Hareketi azalt"ta ve görünmeyen nav'da animasyonsuz yerleşir (settle).

export type GooRect = { x: number; y: number; w: number; h: number };

export type GooBlob = { x: number; y: number; r: number; tx: number; ty: number; tint: number };

export type GooView = {
  target: number;
  /** Anlık yuva dikdörtgenleri (mobilde düzen animasyonu sırasında ara değerler). */
  rects: GooRect[];
  /** Çizilen hap şekilleri (en fazla 4). */
  boxes: GooRect[];
  /** Yuva başına hap şekli (etiket maskesi için); hap yoksa null. */
  pillBox: (GooRect | null)[];
  blobs: GooBlob[];
  /** Yuva başına hapın dolma oranı 0..1 (etiket rengi/görünürlüğü). */
  fill: number[];
  /** Mobil etiket görünürlüğü: dolma oranı × düzen animasyonu ilerlemesi. */
  labelAlpha: number[];
  hover: { x: number; y: number; w: number; h: number; a: number };
};

export type GooOptions = {
  slots: number;
  /** Hedef sekmeye göre yuva dikdörtgenleri (mobilde etkin yuva geniştir). */
  layout: (target: number) => GooRect[];
  /** Yuva düzeni geçiş süresi (ms); 0 = sabit düzen (kenar çubuğu). */
  layoutMs: number;
  /** Damla yolunun saçılma erimi (px). */
  reach: number;
  /** Damla yarıçapı referansı (yuva yüksekliği). */
  dropRef: number;
  /** Damla çıkış/varış açısı üreticisi (radyan). */
  scatterAngle: () => number;
  render: (view: GooView) => void;
  reducedMotion: () => boolean;
  /** Nav görünür mü (display:none ise animasyon yerine yerleşir). */
  canAnimate: () => boolean;
};

type Pill = { mass: number; scale: number; vel: number; out: number };

type Drop = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
  size: number;
  given: number;
  source: number;
  index: number;
  leave: number;
  start: number;
  duration: number;
  path: number[];
  emerged: number;
  absorbed: number;
  state: "waiting" | "flying" | "absorbing";
  tint: number;
};

const MAX_DROPS = 24;
const EMERGE_TIME = 0.09;
const ABSORB_TIME = 0.12;
// Yay: sönüm oranı ve açısal frekans (orijinal GooeyNav değerleri).
const ZETA = 1 - 0.72 * 0.5;
const OMEGA = 26;

const bezier = (a: number, b: number, c: number, d: number, t: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

const travel = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export class GooEngine {
  target = -1;
  private pills = new Map<number, Pill>();
  private drops: Drop[] = [];
  private from: GooRect[] | null = null;
  private to: GooRect[];
  private aFrom = -1;
  private layoutStart = 0;
  private raf = 0;
  private last = 0;
  private dead = false;
  private hv = { index: -1, x: 0, y: 0, w: 0, h: 0, a: 0 };

  constructor(private readonly opts: GooOptions) {
    this.to = opts.layout(-1);
    this.frame = this.frame.bind(this);
  }

  destroy() {
    this.dead = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Animasyonsuz yerleş (ilk açılış, yeniden ölçüm, hareketi azalt). */
  settle(index: number) {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.pills.clear();
    this.drops = [];
    this.target = index;
    this.to = this.opts.layout(index);
    this.from = null;
    this.aFrom = -1;
    if (index >= 0) this.pills.set(index, { mass: 1, scale: 1, vel: 0, out: 0 });
    const hoverRect = this.to[this.hv.index];
    if (hoverRect) Object.assign(this.hv, { x: hoverRect.x, y: hoverRect.y, w: hoverRect.w, h: hoverRect.h });
    this.hv.a = this.hv.index >= 0 && this.hv.index !== this.target ? 1 : 0;
    this.emit(performance.now());
  }

  /** Yeni sekmeye sıvı aktarımı (P2 navActivate). */
  activate(index: number) {
    if (index === this.target) return;
    if (this.opts.reducedMotion() || !this.opts.canAnimate()) {
      this.settle(index);
      return;
    }
    const now = performance.now();
    if (this.opts.layoutMs > 0) {
      this.from = this.rectsAt(now);
      this.layoutStart = now;
    }
    this.aFrom = this.target;
    this.to = this.opts.layout(index);
    this.target = index;
    if (index < 0) {
      this.pills.forEach((pill) => {
        pill.mass = 0;
        pill.out = 0;
      });
      this.drops = [];
      this.wake();
      return;
    }
    this.pill(index);
    for (const drop of this.drops) {
      drop.index = index;
      if (drop.state === "flying") this.plan(drop, index, now, false);
      if (drop.state === "absorbing") {
        drop.state = "flying";
        drop.mass *= 1 - drop.absorbed;
        drop.absorbed = 0;
        this.plan(drop, index, now, false);
      }
    }
    let emitted = false;
    for (const from of Array.from(this.pills.keys())) {
      if (from !== index && this.emitDrops(from, index, now)) emitted = true;
    }
    if (!emitted && !this.drops.length) this.pill(index).mass = 1;
    this.wake();
  }

  /** Fareyle üzerine gelinen satırda hafif tint hap (P3 gooHover); -1 = söndür. */
  hover(index: number) {
    if (index === this.hv.index) return;
    const rect = this.to[index];
    if (index >= 0 && rect && this.hv.a < 0.01) Object.assign(this.hv, { x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    this.hv.index = index;
    if (this.opts.reducedMotion() || !this.opts.canAnimate()) {
      if (rect) Object.assign(this.hv, { x: rect.x, y: rect.y, w: rect.w, h: rect.h });
      this.hv.a = index >= 0 && index !== this.target ? 1 : 0;
      this.emit(performance.now());
      return;
    }
    this.wake();
  }

  private pill(index: number) {
    let pill = this.pills.get(index);
    if (!pill) {
      pill = { mass: 0, scale: 0, vel: 0, out: 0 };
      this.pills.set(index, pill);
    }
    return pill;
  }

  private layoutEase(now: number) {
    if (!this.from || this.opts.layoutMs <= 0) return 1;
    const t = Math.min(1, Math.max(0, (now - this.layoutStart) / this.opts.layoutMs));
    return 1 - Math.pow(1 - t, 4);
  }

  private rectsAt(now: number): GooRect[] {
    const from = this.from;
    if (!from) return this.to;
    const e = this.layoutEase(now);
    return this.to.map((r, i) => {
      const f = from[i] ?? r;
      return { x: f.x + (r.x - f.x) * e, y: f.y + (r.y - f.y) * e, w: f.w + (r.w - f.w) * e, h: f.h + (r.h - f.h) * e };
    });
  }

  private shape(index: number, amount: number, rects: GooRect[]): GooRect | null {
    const rect = rects[index];
    if (!rect || amount <= 0.002) return null;
    const h = rect.h * Math.min(1.08, 0.42 + 0.58 * Math.sqrt(Math.max(0, amount)));
    const w = Math.max(h, rect.w * Math.pow(Math.max(0, amount), 0.75));
    return { x: rect.x + rect.w / 2 - w / 2, y: rect.y + rect.h / 2 - h / 2, w, h };
  }

  private plan(drop: Drop, index: number, now: number, fresh: boolean) {
    const rect = this.to[index];
    if (!rect) return;
    const reach = this.opts.reach;
    const ex = rect.x + rect.w / 2 + (Math.random() - 0.5) * rect.w * 0.45;
    const ey = rect.y + rect.h / 2 + (Math.random() - 0.5) * rect.h * 0.2;
    const variance = (Math.random() - 0.5) * 0.3;
    const duration = Math.max(0.15, 0.6 * (0.62 + Math.random() * 0.32) + variance * 0.6);
    const out = this.opts.scatterAngle();
    const into = this.opts.scatterAngle();
    const burst = reach * (0.7 + Math.random() * 0.6);
    const swing = reach * (0.55 + Math.random() * 0.55);
    const carry = Math.min(duration / 3, 0.12);
    drop.index = index;
    drop.start = now;
    drop.duration = duration;
    drop.path = [
      drop.x,
      drop.y,
      fresh ? drop.x + Math.cos(out) * burst * 1.6 : drop.x + drop.vx * carry,
      fresh ? drop.y + Math.sin(out) * burst * 1.6 : drop.y + drop.vy * carry,
      ex + Math.cos(into) * swing * 1.5,
      ey + Math.sin(into) * swing * 1.5,
      ex,
      ey,
    ];
  }

  private emitDrops(from: number, to: number, now: number) {
    const source = this.pills.get(from);
    const rect = this.rectsAt(now)[from];
    if (!source || !rect || !this.to[to]) return false;
    const available = source.mass - source.out;
    if (available <= 0.002) return false;
    const room = MAX_DROPS - this.drops.length;
    const count = Math.min(room, Math.max(1, Math.round(15 * available)));
    if (count <= 0) return false;
    const windowMs = 0.6 * 0.16 * 1000;
    for (let i = 0; i < count; i++) {
      const mass = available / count;
      source.out += mass;
      this.drops.push({
        x: rect.x + rect.w / 2 + (Math.random() - 0.5) * rect.w * 0.6,
        y: rect.y + rect.h / 2 + (Math.random() - 0.5) * rect.h * 0.3,
        vx: 0,
        vy: 0,
        mass,
        size: 0.8 + Math.random() * 0.4,
        given: 0,
        source: from,
        index: to,
        leave: now + Math.random() * windowMs,
        start: now,
        duration: 0.5,
        path: [],
        emerged: 0,
        absorbed: 0,
        state: "waiting",
        tint: Math.floor(Math.random() * 3),
      });
    }
    return true;
  }

  private wake() {
    if (this.raf || this.dead) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame(now: number) {
    this.raf = 0;
    if (this.dead) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000) || 0);
    this.last = now;

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      if (drop.state === "waiting") {
        if (now < drop.leave) continue;
        drop.state = "flying";
        this.plan(drop, drop.index, now, true);
      }
      if (drop.state === "flying") {
        drop.emerged = Math.min(1, drop.emerged + dt / EMERGE_TIME);
        const source = this.pills.get(drop.source);
        if (source && drop.given < drop.mass) {
          const step = Math.min(drop.mass * (dt / EMERGE_TIME), drop.mass - drop.given);
          source.mass = Math.max(0, source.mass - step);
          source.out = Math.max(0, source.out - step);
          drop.given += step;
        }
        const t = Math.min(1, Math.max(0, (now - drop.start) / 1000 / drop.duration));
        const e = travel(t);
        const p = drop.path;
        const x = bezier(p[0], p[2], p[4], p[6], e);
        const y = bezier(p[1], p[3], p[5], p[7], e);
        if (dt > 0) {
          drop.vx = (x - drop.x) / dt;
          drop.vy = (y - drop.y) / dt;
        }
        drop.x = x;
        drop.y = y;
        if (t >= 1) drop.state = "absorbing";
      }
      if (drop.state === "absorbing") {
        const step = Math.min(1 - drop.absorbed, dt / ABSORB_TIME);
        drop.absorbed += step;
        drop.vx *= 0.8;
        drop.vy *= 0.8;
        const host = this.pill(drop.index);
        host.mass = Math.min(1, host.mass + drop.mass * step);
        if (drop.absorbed >= 1) this.drops.splice(i, 1);
      }
    }

    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    this.pills.forEach((pill, index) => {
      for (let n = 0; n < steps; n++) {
        pill.vel += (OMEGA * OMEGA * (pill.mass - pill.scale) - 2 * ZETA * OMEGA * pill.vel) * h;
        pill.scale += pill.vel * h;
      }
      if (index !== this.target && pill.mass <= 0.002 && pill.out <= 0.002 && Math.abs(pill.scale) < 0.004) {
        this.pills.delete(index);
      }
    });

    // Hover hapı: üstel yumuşak takip (konum 60 ms, opaklık 80 ms zaman sabiti).
    const hv = this.hv;
    const hoverRect = this.to[hv.index];
    if (hoverRect) {
      const k = 1 - Math.exp(-dt / 0.06);
      hv.x += (hoverRect.x - hv.x) * k;
      hv.y += (hoverRect.y - hv.y) * k;
      hv.w += (hoverRect.w - hv.w) * k;
      hv.h += (hoverRect.h - hv.h) * k;
    }
    const hoverGoal = hv.index >= 0 && hv.index !== this.target ? 1 : 0;
    hv.a += (hoverGoal - hv.a) * (1 - Math.exp(-dt / 0.08));
    const hovering =
      Math.abs(hoverGoal - hv.a) > 0.003 ||
      Boolean(hoverRect && Math.abs(hoverRect.x - hv.x) + Math.abs(hoverRect.y - hv.y) + Math.abs(hoverRect.w - hv.w) > 0.1);

    const host = this.pills.get(this.target);
    const layoutDone = this.layoutEase(now) >= 1;
    const resting =
      this.drops.length === 0 &&
      layoutDone &&
      (this.target < 0
        ? this.pills.size === 0
        : this.pills.size === 1 && Boolean(host) && Math.abs(host!.mass - host!.scale) < 0.0008 && Math.abs(host!.vel) < 0.004);
    if (resting) {
      if (host) {
        host.mass = 1;
        host.scale = 1;
        host.vel = 0;
      }
      this.from = null;
      if (!hovering) hv.a = hoverGoal;
    }
    this.emit(now);
    if (!resting || hovering) this.raf = requestAnimationFrame(this.frame);
  }

  private emit(now: number) {
    const rects = this.rectsAt(now);
    const boxes: GooRect[] = [];
    const pillBox: (GooRect | null)[] = rects.map(() => null);
    this.pills.forEach((pill, index) => {
      const box = this.shape(index, pill.scale, rects);
      if (!box) return;
      pillBox[index] = box;
      if (boxes.length < 4) boxes.push(box);
    });
    const blobs: GooBlob[] = [];
    for (const drop of this.drops) {
      if (drop.state === "waiting") continue;
      const r = 0.26 * this.opts.dropRef * drop.size * Math.min(drop.emerged, 1 - drop.absorbed);
      if (r <= 0.05) continue;
      const speed = Math.hypot(drop.vx, drop.vy);
      const len = Math.min(r * 1.1, speed * 0.018);
      blobs.push({
        x: drop.x,
        y: drop.y,
        r,
        tx: speed > 0.01 ? (drop.vx / speed) * len : 0,
        ty: speed > 0.01 ? (drop.vy / speed) * len : 0,
        tint: drop.tint,
      });
    }
    const e = this.layoutEase(now);
    const fill = rects.map((_, i) => {
      const pill = this.pills.get(i);
      return pill ? Math.min(1, Math.max(0, (pill.scale - 0.35) / 0.65)) : 0;
    });
    // Sekme adı sıvıyla gelir ve gider: görünürlük, o sekmedeki hapın dolma oranına bağlı.
    const labelAlpha = fill.map((f, i) => {
      if (i === this.target) return Math.min(e, f);
      if (i === this.aFrom && this.from) return Math.min(1 - e, f);
      return 0;
    });
    const hv = this.hv;
    this.opts.render({
      target: this.target,
      rects,
      boxes,
      pillBox,
      blobs,
      fill,
      labelAlpha,
      hover: { x: hv.x, y: hv.y, w: hv.w, h: hv.h, a: hv.a },
    });
  }
}

/** SVG id'leri için güvenli önek (useId çıktısındaki özel karakterler url(#...) içinde sorun çıkarır). */
export function svgSafeId(id: string) {
  return `lm${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}
