import type { Metadata } from 'next';
import Home from './Home';
import names from './generated/names';
import { shareMetadata, SITE_TITLE } from './site-metadata';

const directory = names as Record<string, [name: string, city: string, district: string]>;
type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// 分享單一建案的網址時，標題要寫出是哪一個建案
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const { project } = await searchParams;
  const entry = typeof project === 'string' && Object.hasOwn(directory, project) ? directory[project] : null;
  if (!entry) return shareMetadata(SITE_TITLE, '整合建案品質證據、建商售後、生活機能與環境風險的買房研究工具。', '設定買房底線，確認證據缺口，帶著問題去看屋。');
  const [name, city, district] = entry;
  return shareMetadata(`${name}｜${city}${district}｜居鑑`, `${name}的歷史成交價、估計總價、生活機能與官方資料查核。`);
}

export default function Page() {
  return <Home />;
}
