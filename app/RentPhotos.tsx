/* eslint-disable @next/next/no-img-element -- 照片在臺北市的官網上，已經有縮好的尺寸，不用再經過我們的主機 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { photoUrl } from './rent-openings';
import { CloseMark, NextArrow, PrevArrow } from './rent-icons';

/** 清單上的縮圖；官網的主機偶爾會斷線，讀不到就換回房子的圖 */
export function PhotoThumb({ id, fallback }: { id: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  return failed ? <i className="rent-thumb">{fallback}</i> : <img className="rent-thumb" src={photoUrl(id, 480)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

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
  const dialog = useRef<HTMLDialogElement>(null);
  const zoomed = zoom !== null, ids = photos.filter((id) => !failed.includes(id));
  const onFail = (id: string) => setFailed((list) => list.includes(id) ? list : [...list, id]);
  // 要比 Strip 的 useEffect 早打開：視窗還沒打開時寬度是 0，會捲不到按下去的那一張
  useLayoutEffect(() => { if (zoomed) dialog.current?.showModal(); }, [zoomed]);
  // 放大時多記一個「上一頁」：手機往回滑是關掉照片，不是離開這個房子
  useEffect(() => {
    if (!zoomed) return;
    const close = () => setZoom(null);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [zoomed]);
  const open = (index: number) => { window.history.pushState({ ...window.history.state, photo: true }, ''); setZoom(index); };
  const close = () => { if ((window.history.state as { photo?: boolean } | null)?.photo) window.history.back(); else setZoom(null); };
  if (!ids.length) return <p className="rent-note rent-photos-none">照片現在讀不到，可以到官網看。</p>;
  return (
    <>
      <Strip ids={ids} name={name} onFail={onFail} onPick={open} />
      {zoomed && <dialog ref={dialog} className="rent-zoom" aria-label={`${name}的照片`} onCancel={(event) => { event.preventDefault(); close(); }}>
        <Strip ids={ids} name={name} start={Math.min(zoom, ids.length - 1)} onFail={onFail} />
        <button type="button" className="rent-zoom-close" aria-label="關掉照片" onClick={close}><CloseMark /></button>
      </dialog>}
    </>
  );
}
