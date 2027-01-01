import { useEffect, useEffectEvent, useRef } from 'react';

/** 手機的「上一頁」（側滑、返回鍵）先關掉疊在上面的這一層，不會直接離開網站；按畫面上的返回也會收掉同一筆紀錄 */
export function useBack(key: string, open: boolean, close: () => void) {
  const mark = useRef<string | null>(null);
  const onBack = useEffectEvent(() => { if (window.history.state?.[key] !== mark.current) { mark.current = null; close(); } });
  useEffect(() => {
    if (!open) return;
    const id = `${Date.now()}-${Math.random()}`;
    mark.current = id;
    window.history.pushState({ ...window.history.state, [key]: id }, '');
    window.addEventListener('popstate', onBack);
    return () => {
      window.removeEventListener('popstate', onBack);
      if (mark.current === id && window.history.state?.[key] === id) window.history.back();
      mark.current = null;
    };
  }, [key, open]);
}
