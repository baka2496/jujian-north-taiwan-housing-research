/* eslint-disable @next/next/no-img-element -- 照片在臺北市的官網上，已經有縮好的尺寸，不用再經過我們的主機 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { photoUrl } from './rent-openings';
import { CloseMark, NextArrow, PrevArrow } from './rent-icons';

/** 清單上的縮圖；官網的主機偶爾會斷線，讀不到就換回房子的圖 */
export function PhotoThumb({ id, fallback }: { id: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  return failed ? <i className="rent-thumb">{fallback}</i> : <img className="rent-thumb" src={photoUrl(id, 480)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

const overlayOpen = () => Boolean((window.history.state as { overlay?: boolean } | null)?.overlay);
/** 蓋滿畫面的一層。打開時多記一個「上一頁」：手機往回滑是關掉它，不是離開這個房子 */
function Overlay({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // 要比裡面的 useEffect 早打開：視窗還沒打開時寬度是 0，照片會捲不到按下去的那一張
  useLayoutEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  // 焦點落在嵌入的官網裡，按 Esc 就關不掉；一開始先放在關閉鈕上
  useEffect(() => { if (dialog.current?.querySelector('iframe')) dialog.current.querySelector<HTMLButtonElement>('.rent-zoom-close')?.focus(); }, []);
  useEffect(() => {
    window.addEventListener('popstate', onClose);
    return () => window.removeEventListener('popstate', onClose);
  }, [onClose]);
  // 先關掉再退回：嵌入的官網也會留下「上一頁」，只靠退回可能只是退官網那一頁
  const close = () => { onClose(); if (overlayOpen()) window.history.back(); };
  return (
    <dialog ref={dialog} className="rent-zoom" aria-label={label} onCancel={(event) => { event.preventDefault(); close(); }}>
      {children}
      <button type="button" className="rent-zoom-close" aria-label="關掉" onClick={close}><CloseMark /></button>
    </dialog>
  );
}
const recordOverlay = () => window.history.pushState({ ...window.history.state, overlay: true }, '');

type StripProps = { ids: string[]; name: string; start?: number; onFail: (id: string) => void; onPick?: (index: number) => void };
/** 一次看一張：手機用手指滑，電腦按左右箭頭 */
function Strip({ ids, name, start = 0, onFail, onPick }: StripProps) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(start);
  useEffect(() => { box.current?.scrollTo({ left: start * box.current.clientWidth, behavior: 'instant' }); }, [start]);
  const turn = (step: number) => box.current?.scrollBy({ left: step * box.current.clientWidth, behavior: 'smooth' });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turn(event.key === 'ArrowLeft' ? -1 : 1);
  };
  return (
    <div className="rent-photos" role="group" aria-label={`${name}的照片，共 ${ids.length} 張`} onKeyDown={onKeyDown}>
      <div className="rent-photos-strip" ref={box} onScroll={({ currentTarget }) => setAt(Math.min(ids.length - 1, Math.round(currentTarget.scrollLeft / currentTarget.clientWidth)))}>
        {ids.map((id, index) => {
          const picture = <img src={photoUrl(id, 960)} alt={`${name}的照片，第 ${index + 1} 張`} loading={index === start ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer" onError={() => onFail(id)} />;
          return onPick ? <button type="button" key={id} aria-label={`放大第 ${index + 1} 張照片`} onClick={() => onPick(index)}>{picture}</button> : <div key={id}>{picture}</div>;
        })}
      </div>
      {at > 0 && <button type="button" className="rent-photos-turn prev" aria-label="上一張" onClick={() => turn(-1)}><PrevArrow /></button>}
      {at < ids.length - 1 && <button type="button" className="rent-photos-turn next" aria-label="下一張" onClick={() => turn(1)}><NextArrow /></button>}
      <span className="rent-photos-count">{at + 1} / {ids.length}</span>
    </div>
  );
}

export function RentPhotos({ photos, name }: { photos: string[]; name: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [zoom, setZoom] = useState<number | null>(null);
  const [close] = useState(() => () => setZoom(null));
  const ids = photos.filter((id) => !failed.includes(id));
  const onFail = (id: string) => setFailed((list) => list.includes(id) ? list : [...list, id]);
  if (!ids.length) return <p className="rent-note rent-photos-none">照片現在讀不到，可以到官網看。</p>;
  return (
    <>
      <Strip ids={ids} name={name} onFail={onFail} onPick={(index) => { recordOverlay(); setZoom(index); }} />
      {zoom !== null && <Overlay label={`${name}的照片`} onClose={close}><Strip ids={ids} name={name} start={Math.min(zoom, ids.length - 1)} onFail={onFail} /></Overlay>}
    </>
  );
}

/**
 * 2026-12 使用者：「沒辦法自我自己的網站就處理完嗎，一定要跳到別的網站嗎」。
 * 住都中心的照片沒有開放轉載，但官網沒有禁止嵌入：直接在這裡打開官網那一頁，不用離開，也沒有複製照片。
 */
const OFFICIAL_ROOMS = '#roomInformation', OFFICIAL_WAIT = 2500;
export function OfficialPhotos({ url, name, showroom }: { url: string; name: string; showroom: boolean }) {
  const [shown, setShown] = useState(false);
  const [ready, setReady] = useState(false);
  const [close] = useState(() => () => { setShown(false); setReady(false); });
  const site = useRef<HTMLIFrameElement>(null), timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // 官網載入後才慢慢填內容，太早跳會停在錯的地方；用 replace 才不會多一個「上一頁」
  const onLoad = () => {
    window.clearTimeout(timer.current);
    if (ready) return;
    timer.current = window.setTimeout(() => { site.current?.contentWindow?.location.replace(url + OFFICIAL_ROOMS); setReady(true); }, OFFICIAL_WAIT);
  };
  return (
    <>
      <button type="button" onClick={() => { recordOverlay(); setShown(true); }}>看房間照片</button>
      {shown && <Overlay label={`${name}的官網照片`} onClose={close}>
        <div className="rent-site">
          <p><b>{name}</b><span>{showroom ? '這是示範屋，租的時候沒有家具' : '往下滑，看每種房型的照片'}</span></p>
          {!ready && <p className="rent-site-wait" role="status">照片打開中…</p>}
          <iframe ref={site} src={url} onLoad={onLoad} title={`住都中心官網：${name}`} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" />
          <p><span>這是住都中心的官網畫面。</span><a href={url} target="_blank" rel="noreferrer">看不到就按這裡</a></p>
        </div>
      </Overlay>}
    </>
  );
}
