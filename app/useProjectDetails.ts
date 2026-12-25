import { useEffect, useState } from 'react';
import { loadProjectDetail, projectById, type ProjectDetail } from './site-data';

/** 打開建案或比較表時才下載細節；同一份檔案只抓一次，失敗時可以重試。 */
export function useProjectDetails(ids: string[]) {
  const [details, setDetails] = useState<Record<string, ProjectDetail>>({});
  // 逐案記錄：只記一個的話，A 失敗會讓還在下載的 B 也被說成失敗，同時失敗時又會有一個永遠停在讀取中
  const [failedIds, setFailedIds] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const missing = ids.filter(id => !details[id]).join('|');
  useEffect(() => {
    let cancelled = false;
    for (const id of missing.split('|')) {
      const project = projectById.get(id);
      if (!project) continue;
      loadProjectDetail(project).then(
        loaded => { if (!cancelled) { setDetails(current => ({ ...current, [id]: loaded })); setFailedIds(current => current.filter(item => item !== id)); } },
        () => { if (!cancelled) setFailedIds(current => current.includes(id) ? current : [...current, id]); },
      );
    }
    return () => { cancelled = true; };
  }, [missing, attempt]);
  const retry = () => { setFailedIds([]); setAttempt(value => value + 1); };
  return { details, failedIds, retry };
}
