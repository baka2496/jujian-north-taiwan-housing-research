"use client";

import { useRef, type PointerEvent, type ReactNode, type RefObject } from 'react';

export type SheetSize = 'low' | 'mid' | 'full';
type Props = { panel: RefObject<HTMLElement | null>; body?: RefObject<HTMLDivElement | null>; label: string; size: SheetSize; onSize: (size: SheetSize) => void; head: ReactNode; children: ReactNode; foot?: ReactNode; full?: boolean; place?: boolean };

/**
 * 地圖上的面板。電腦在左邊；手機從下面拉上來，三種高度：只剩標題、一半、整頁。
 * 一半的時候整塊都能往上拉；整頁的時候內容自己捲，拉標題才會收起來。
 */
export default function Sheet({ panel, body, label, size, onSize, head, children, foot, full = false, place = false }: Props) {
  const drag = useRef<{ id: number; y: number; height: number; at: number; moved: boolean } | null>(null);
  const shown = full ? 'full' : size;
  const phone = () => window.matchMedia('(max-width:760px) and (min-height:501px)').matches;
  const down = (event: PointerEvent<HTMLElement>) => {
    const target = event.target as Element;
    if (full || !event.isPrimary || !phone() || target.closest('select,input') || (shown !== 'mid' || place) && !target.closest('.sheet-head')) return;
    drag.current = { id: event.pointerId, y: event.clientY, height: event.currentTarget.offsetHeight, at: event.timeStamp, moved: false };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const by = start.y - event.clientY;
    if (!start.moved && Math.abs(by) < 8) return;
    if (!start.moved) { start.moved = true; event.currentTarget.setPointerCapture(event.pointerId); }
    event.currentTarget.style.transition = 'none';
    event.currentTarget.style.height = `${Math.max(80, Math.min(window.innerHeight - 76, start.height + by))}px`;
  };
  const up = (event: PointerEvent<HTMLElement>) => {
    const start = drag.current;
    drag.current = null;
    if (!start?.moved) return;
    const by = start.y - event.clientY, sizes: SheetSize[] = ['low', 'mid', 'full'], now = sizes.indexOf(shown);
    const steps = Math.abs(by) < 40 ? 0 : Math.abs(by) > window.innerHeight * .45 ? 2 : 1;
    event.currentTarget.style.transition = '';
    event.currentTarget.style.height = '';
    onSize(sizes[Math.max(0, Math.min(2, now + Math.sign(by) * steps))]);
    // 拉完手指放開的那一下不算按到清單
    const stop = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
    window.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', stop, true), 60);
  };
  return <aside className="sheet" ref={panel} aria-label={label} data-size={shown} data-open={shown !== 'low'} data-full={full} data-place={place}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <div className="sheet-head">
      {!full && <button type="button" className="sheet-grab" aria-expanded={shown === 'full'} aria-label={shown === 'full' ? '收起清單' : '展開清單'} onClick={() => onSize(shown === 'mid' ? 'full' : 'mid')} />}
      {head}
    </div>
    <div className="sheet-body" ref={body}>{children}</div>
    {foot && <div className="sheet-foot">{foot}</div>}
  </aside>;
}
