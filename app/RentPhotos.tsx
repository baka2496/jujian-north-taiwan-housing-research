/* eslint-disable @next/next/no-img-element -- 照片直接讀臺北市和住都中心的官網，不經過我們的主機 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { photoUrl } from './rent-openings';
import type { Photo } from './rent-places';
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
  useEffect(() => {
    window.addEventListener('popstate', onClose);
    return () => window.removeEventListener('popstate', onClose);
  }, [onClose]);
  const close = () => { onClose(); if (overlayOpen()) window.history.back(); };
  return (
    <dialog ref={dialog} className="rent-zoom" aria-label={label} onCancel={(event) => { event.preventDefault(); close(); }}>
      {children}
      <button type="button" className="rent-zoom-close" aria-label="關掉" onClick={close}><CloseMark /></button>
    </dialog>
  );
}
const recordOverlay = () => window.history.pushState({ ...window.history.state, overlay: true }, '');

type PictureProps = { photo: Photo; label: string; eager: boolean; onFail: (id: string) => void };
/** 還在下載時寫出來，不要只有一塊灰色 */
function Picture({ photo, label, eager, onFail }: PictureProps) {
  const [ready, setReady] = useState(false);
  return (
    <>
      {!ready && <span className="rent-photos-wait">照片打開中…</span>}
      <img className={photo.plan ? 'plan' : undefined} src={photoUrl(photo.id, 960)} alt={label} loading={eager ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer" onLoad={() => setReady(true)} onError={() => onFail(photo.id)} />
    </>
  );
}

type StripProps = { photos: Photo[]; name: string; start?: number; onFail: (id: string) => void; onPick?: (index: number) => void };
/** 一次看一張：手機用手指滑，電腦按左右箭頭 */
function Strip({ photos, name, start = 0, onFail, onPick }: StripProps) {
  const box = useRef<HTMLDivElement>(null);
  const [now, setAt] = useState(start), last = photos.length - 1, at = Math.min(now, last);
  useEffect(() => { box.current?.scrollTo({ left: start * box.current.clientWidth, behavior: 'instant' }); }, [start]);
  const turn = (step: number) => box.current?.scrollBy({ left: step * box.current.clientWidth, behavior: 'smooth' });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turn(event.key === 'ArrowLeft' ? -1 : 1);
  };
  return (
    <div className="rent-photos" role="group" aria-label={`${name}的照片，共 ${photos.length} 張`} onKeyDown={onKeyDown}>
      <div className="rent-photos-strip" ref={box} onScroll={({ currentTarget }) => setAt(Math.round(currentTarget.scrollLeft / currentTarget.clientWidth))}>
        {photos.map((photo, index) => {
          const picture = <Picture photo={photo} label={photo.plan ? `${name}的格局圖` : `${name}的照片，第 ${index + 1} 張`} eager={index === start} onFail={onFail} />;
          return onPick ? <button type="button" key={photo.id} aria-label={`放大第 ${index + 1} 張照片`} onClick={() => onPick(index)}>{picture}</button> : <div key={photo.id}>{picture}</div>;
        })}
      </div>
      {at > 0 && <button type="button" className="rent-photos-turn prev" aria-label="上一張" onClick={() => turn(-1)}><PrevArrow /></button>}
      {at < last && <button type="button" className="rent-photos-turn next" aria-label="下一張" onClick={() => turn(1)}><NextArrow /></button>}
      {photos[at]?.caption && <span className="rent-photos-caption">{photos[at].caption}</span>}
      <span className="rent-photos-count">{at + 1} / {photos.length}</span>
    </div>
  );
}

type RentPhotosProps = { photos: Photo[]; name: string; big?: Photo[]; bigMb?: number };
/** big：檔案很大的照片，按了才下載 */
export function RentPhotos({ photos, name, big = [], bigMb = 0 }: RentPhotosProps) {
  const [failed, setFailed] = useState<string[]>([]);
  const [zoom, setZoom] = useState<number | null>(null);
  const [added, setAdded] = useState<number | null>(null);
  const [close] = useState(() => () => setZoom(null));
  const list = [...photos, ...(added === null ? [] : big)].filter(({ id }) => !failed.includes(id));
  const onFail = (id: string) => setFailed((ids) => ids.includes(id) ? ids : [...ids, id]);
  return (
    <>
      {list.length > 0 ? <Strip photos={list} name={name} start={added ?? 0} onFail={onFail} onPick={(index) => { recordOverlay(); setZoom(index); }} /> : failed.length > 0 && <p className="rent-note rent-photos-none">照片現在讀不到，可以到官網看。</p>}
      {big.length > 0 && added === null && <button type="button" className="rent-more rent-photos-more" onClick={() => setAdded(list.length)}>再看 {big.length} 張<small>檔案大，要下載約 {bigMb} MB</small></button>}
      {zoom !== null && list.length > 0 && <Overlay label={`${name}的照片`} onClose={close}><Strip photos={list} name={name} start={Math.min(zoom, list.length - 1)} onFail={onFail} /></Overlay>}
    </>
  );
}
