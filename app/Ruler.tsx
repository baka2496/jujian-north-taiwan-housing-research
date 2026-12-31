"use client";

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { rulerSpan, stackDots, tickStep, type Dot, type Placed } from './ruler-layout';
import { watchTheme } from './theme';

type Point = { x: number; y: number };
type Options = { dots: Dot[]; step: number; max: number; minSpan: number; picked: string | null; mark: number | null };
type Handlers = { onValue: (value: number, done: boolean) => void; onPick: (key: string | null) => void; onOpen: (key: string) => void };
type Shown = Placed & { from: Point | null; at: Point };

/**
 * 一把尺：紅線固定在中間，拖動的是尺。左邊（這個價格以內）的點是黑的，右邊是淺的。
 * 拖動時每秒要畫 60 次，所以畫在 canvas，不經過 React；螢幕閱讀器與鍵盤用外層的 slider。
 */
class RulerEngine {
  private options!: Options;
  private shown: Shown[] = [];
  private cell = 10; private span = 1000; private width = 0; private height = 0; private grown = 1;
  private growing = 0; private flying = 0; private resting = 0;
  private drag: { x: number; value: number; time: number; last: number; speed: number; moved: boolean } | null = null;
  private colors: Record<string, string> = {};
  private stopTheme: () => void; private sizes: ResizeObserver; private cleanup = new AbortController();
  private calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

  constructor(private host: HTMLElement, private canvas: HTMLCanvasElement, public value: number, private handlers: { current: Handlers }) {
    this.sizes = new ResizeObserver(() => this.measure());
    this.sizes.observe(host);
    this.stopTheme = watchTheme(() => { this.colors = {}; this.draw(); });
    const { signal } = this.cleanup;
    host.addEventListener('pointerdown', (event) => {
      if (event.button) return;
      this.stop(); this.grown = 1;
      this.drag = { x: event.clientX, value: this.value, time: performance.now(), last: event.clientX, speed: 0, moved: false };
      try { host.setPointerCapture(event.pointerId); } catch { /* 手指已經離開 */ }
    }, { signal });
    host.addEventListener('pointermove', (event) => {
      const { drag } = this;
      if (!drag || (!drag.moved && Math.abs(event.clientX - drag.x) < 5)) return;
      if (!drag.moved) { drag.moved = true; this.handlers.current.onPick(null); }
      const now = performance.now();
      drag.speed = .7 * drag.speed + .3 * (event.clientX - drag.last) / Math.max(1, now - drag.time);
      drag.last = event.clientX; drag.time = now;
      this.move(drag.value - (event.clientX - drag.x) * this.perPixel);
    }, { signal });
    host.addEventListener('pointerup', (event) => {
      const { drag } = this;
      this.drag = null;
      if (!drag) return;
      if (!drag.moved) return this.tap(event);
      let speed = this.calm || performance.now() - drag.time > 60 ? 0 : drag.speed, before = performance.now();
      const glide = (now: number) => {
        const passed = Math.min(40, now - before); before = now; speed *= .95 ** (passed / 16);
        if (Math.abs(speed) < .03) return this.move(this.value, true);
        this.move(this.value - speed * passed * this.perPixel);
        this.flying = requestAnimationFrame(glide);
      };
      this.flying = requestAnimationFrame(glide);
    }, { signal });
    host.addEventListener('pointercancel', () => { if (this.drag?.moved) this.move(this.value, true); this.drag = null; }, { signal });
    host.addEventListener('wheel', (event) => {
      // 上下捲動留給網頁；左右滑或按著 Shift 才是拖尺
      const delta = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
      if (Math.abs(delta) <= (event.shiftKey ? 0 : Math.abs(event.deltaY))) return;
      event.preventDefault(); this.stop(); this.handlers.current.onPick(null);
      this.move(this.value + delta * this.perPixel);
      clearTimeout(this.resting); this.resting = window.setTimeout(() => this.move(this.value, true), 160);
    }, { signal, passive: false });
    host.addEventListener('keydown', (event) => {
      const steps = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 } as Record<string, number>)[event.key];
      const edge = event.key === 'Home' ? 0 : event.key === 'End' ? this.options.max : null;
      if (!steps && edge === null) return;
      event.preventDefault(); this.stop(); this.handlers.current.onPick(null);
      this.move(edge ?? this.snap(this.value) + steps * this.options.step * (event.shiftKey ? 10 : 1), true);
    }, { signal });
    document.fonts?.ready.then(() => this.draw());
  }

  destroy() { this.cleanup.abort(); this.sizes.disconnect(); this.stopTheme(); this.stop(); cancelAnimationFrame(this.growing); clearTimeout(this.resting); }

  /** 換了一批點：同一個建案滑到新位置，新的點從線上長出來 */
  update(options: Options) {
    const fresh = this.options?.dots !== options.dots;
    this.options = options;
    if (!fresh) return this.draw();
    if (!this.width) return;
    this.layout();
    cancelAnimationFrame(this.growing);
    this.grown = this.calm ? 1 : 0;
    const start = performance.now();
    const grow = (now: number) => { this.grown = Math.min(1, (now - start) / 520); this.draw(); if (this.grown < 1) this.growing = requestAnimationFrame(grow); };
    if (this.calm) this.draw(); else this.growing = requestAnimationFrame(grow);
  }

  glide(target: number) {
    this.stop();
    const from = this.value, start = performance.now();
    if (this.calm || Math.abs(from - target) < this.options.step / 2) { this.value = target; return this.draw(); }
    const fly = (now: number) => {
      const part = Math.min(1, (now - start) / 450);
      this.value = from + (target - from) * (1 - (1 - part) ** 3);
      this.draw();
      if (part < 1) this.flying = requestAnimationFrame(fly);
    };
    this.flying = requestAnimationFrame(fly);
  }

  private stop() { cancelAnimationFrame(this.flying); }
  private get perPixel() { return this.span / this.width; }
  private get line() { return this.height - 34; }
  private x(value: number) { return this.width / 2 + (value - this.value) / this.perPixel; }
  private snap(value: number) { return Math.round(value / this.options.step) * this.options.step; }

  private move(value: number, done = false) {
    this.value = Math.min(this.options.max, Math.max(0, done ? this.snap(value) : value));
    this.draw();
    this.handlers.current.onValue(this.snap(this.value), done);
  }

  private tap(event: PointerEvent) {
    const box = this.host.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    let best: Shown | null = null, nearest = 26;
    for (const item of this.shown) { const distance = Math.hypot(item.at.x - x, item.at.y - y) - (item.dot.ring ? 6 : 0); if (distance < nearest) { nearest = distance; best = item; } }
    if (best && best.dot.key === this.options.picked) this.handlers.current.onOpen(best.dot.key);
    else this.handlers.current.onPick(best?.dot.key ?? null);
  }

  private measure() {
    const { width, height } = this.host.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    if (!width || !height) return;
    this.width = width; this.height = height;
    this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio);
    if (this.options) { this.layout(); this.draw(); }
  }

  private layout() {
    const { dots, minSpan } = this.options, before = new Map(this.shown.map((item) => [item.dot.key, item.at]));
    this.span = rulerSpan(dots.map(({ value }) => value), minSpan, this.width);
    const { cell, placed } = stackDots(dots, { perPixel: this.perPixel, width: this.width, height: this.height - 46 });
    this.cell = cell;
    this.shown = placed.map((item) => ({ ...item, from: before.get(item.dot.key) ?? null, at: { x: 0, y: 0 } }));
  }

  private color(name: string) {
    return this.colors[name] ??= getComputedStyle(this.host).getPropertyValue(`--ruler-${name}`).trim();
  }

  private draw() {
    const context = this.canvas.getContext('2d');
    if (!context || !this.width || !this.options) return;
    const ratio = window.devicePixelRatio || 1, { width, height, line, cell, value } = this, { picked, mark } = this.options;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const ease = 1 - (1 - this.grown) ** 3, radius = Math.max(1.1, cell / 2 - .9);
    for (const item of this.shown) {
      const x = this.x(item.value), y = item.dot.ring ? line - item.height * cell - 14 - (item.row - 1) * 20 : line - 8 - (item.row - .5) * cell;
      const from = item.from ?? { x, y: line };
      item.at = ease < 1 ? { x: from.x + (x - from.x) * ease, y: from.y + (y - from.y) * ease } : { x, y };
    }
    const visible = this.shown.filter(({ at }) => at.x > -12 && at.x < width + 12);
    const circle = ({ x, y }: Point, size: number) => { context.moveTo(x + size, y); context.arc(x, y, size, 0, 7); };
    for (const inside of [false, true]) {
      context.fillStyle = this.color(inside ? 'ink' : 'off');
      context.beginPath();
      for (const { dot, at } of visible) if (!dot.ring && dot.value <= value === inside) circle(at, radius);
      context.fill();
    }
    context.lineWidth = 2.5;
    for (const { dot, at } of visible) if (dot.ring) {
      context.strokeStyle = this.color(dot.value <= value ? 'ink' : 'sub'); context.fillStyle = this.color('paper');
      context.beginPath(); circle(at, 7); context.fill(); context.stroke();
    }
    context.lineWidth = 2; context.strokeStyle = this.color('red');
    for (const { dot, at } of visible) if (dot.saved) { context.beginPath(); circle(at, radius + 2); context.stroke(); }

    context.fillStyle = this.color('ink');
    context.fillRect(0, line, width, 1.5);
    const big = tickStep(this.span, width), small = big / 10;
    context.font = "500 17px 'Barlow Condensed','Arial Narrow',sans-serif"; context.textAlign = 'center';
    for (let index = Math.max(0, Math.ceil((value - this.span / 2) / small)); index * small <= value + this.span / 2; index++) {
      const x = this.x(index * small), main = index % 10 === 0;
      context.fillRect(x - .5, line, 1, main ? 14 : index % 5 ? 5 : 9);
      if (main && Math.abs(x - width / 2) > 30) context.fillText((index * small).toLocaleString('en-US', { maximumFractionDigits: 1 }), x, line + 31);
    }
    context.fillStyle = this.color('red');
    context.fillRect(width / 2 - 1, 0, 2, height);
    if (mark !== null && Math.abs(this.x(mark) - width / 2) > 3) context.fillRect(this.x(mark) - 1, line - 26, 2, 26);
    const chosen = picked && visible.find(({ dot }) => dot.key === picked);
    if (chosen) { context.lineWidth = 3; context.strokeStyle = this.color('red'); context.beginPath(); circle(chosen.at, Math.max(9, radius + 4)); context.stroke(); }
  }
}

type Props = Omit<Options, 'picked' | 'mark'> & Partial<Pick<Options, 'picked' | 'mark'>> & {
  value: number; unit: string; label: string; children: ReactNode;
  onValue: (value: number, done: boolean) => void; onPick?: (key: string | null) => void; onOpen?: (key: string) => void;
};

export default function Ruler({ dots, step, max, minSpan, picked = null, mark = null, value, unit, label, children, onValue, onPick, onOpen }: Props) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), engine = useRef<RulerEngine | null>(null);
  const handlers = useRef<Handlers>({ onValue, onPick: () => {}, onOpen: () => {} });
  const start = useRef(value);
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => { handlers.current = { onValue, onPick: (key) => onPick?.(key), onOpen: (key) => onOpen?.(key) }; });
  useEffect(() => {
    const created = new RulerEngine(host.current!, canvas.current!, start.current, handlers);
    engine.current = created;
    return () => { created.destroy(); engine.current = null; };
  }, []);
  useEffect(() => { engine.current?.update({ dots, step, max, minSpan, picked, mark }); }, [dots, step, max, minSpan, picked, mark]);
  // 外面改了數字（打字、填開價）時尺滑過去；自己拖動造成的改變差不到半格，不用動
  useEffect(() => { if (engine.current && Math.abs(engine.current.value - value) > step * .51) engine.current.glide(value); }, [value, step]);
  const text = value.toLocaleString('en-US', { minimumFractionDigits: step < 1 ? 1 : 0, maximumFractionDigits: step < 1 ? 1 : 0 }), shown = typed ?? text;
  const narrow = shown.replace(/[^,.]/g, '').length;
  const finish = () => {
    const next = Number(typed?.replace(/[,\s]/g, ''));
    if (typed !== null && Number.isFinite(next) && next > 0) { onPick?.(null); onValue(Math.min(max, next), true); }
    setTyped(null);
  };
  return <>
    <div className="ruler" ref={host} role="slider" tabIndex={0} aria-label={`${label}，按左右鍵調整`} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={value} aria-valuetext={`${text} ${unit}`}><canvas ref={canvas} aria-hidden="true" /></div>
    <div className="ruler-read">
      <label className="ruler-number"><input inputMode="decimal" autoComplete="off" aria-label={`${label}，單位${unit}`} value={shown} style={{ width: `${Math.max(1.2, (shown.length - narrow) * .46 + narrow * .24)}em` }}
        onFocus={(event) => { setTyped(text); event.currentTarget.select(); }} onChange={(event) => setTyped(event.target.value)} onBlur={finish} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} /><small>{unit}</small></label>
      <div className="ruler-answer">{children}</div>
    </div>
  </>;
}

/** 句子裡可以改的詞：看起來是一個字，按下去是手機原生的選單 */
export function Pick<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return <span className="ruler-pick"><span aria-hidden="true">{options.find(([key]) => key === value)?.[1] ?? value}</span><select aria-label={label} value={value} onChange={(event) => onChange(options[event.target.selectedIndex][0])}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></span>;
}
