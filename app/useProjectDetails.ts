import { useEffect, useState } from 'react';
import { loadProjectDetail, projectById, type ProjectDetail } from './site-data';

/** 打開建案或比較表時才下載細節；同一份檔案只抓一次，失敗時可以重試。 */
export function useProjectDetails(ids: string[]) {
  const [details, setDetails] = useState<Record<string, ProjectDetail>>({});
  const [failedId, setFailedId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const missing = ids.filter(id => !details[id]).join('|');
  useEffect(() => {
    let cancelled = false;
    for (const id of missing.split('|')) {
      const project = projectById.get(id);
      if (!project) continue;
      loadProjectDetail(project).then(
        loaded => { if (!cancelled) setDetails(current => ({ ...current, [id]: loaded })); },
        () => { if (!cancelled) setFailedId(id); },
      );
    }
    return () => { cancelled = true; };
  }, [missing, attempt]);
  const retry = () => { setFailedId(null); setAttempt(value => value + 1); };
  return { details, failedId, retry };
}
