import type { Metadata } from 'next';
import GoogleMapsProvider from './GoogleMapsProvider';
import Home from './Home';
import names from './generated/names';
import { shareMetadata, SITE_TITLE } from './site-metadata';

const directory = names as Record<string, [name: string, city: string, district: string]>;
type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// 分享單一建案的網址時，標題要寫出是哪一個建案
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const { project } = await searchParams;
  const entry = typeof project === 'string' && Object.hasOwn(directory, project) ? directory[project] : null;
  if (!entry) return shareMetadata(SITE_TITLE, '用官方實價登錄估算總價，依預算、室內坪數、車位與車程篩選北北桃竹新建案；查不到的資料寫「未確認」。', '填好預算、室內坪數與上班地點，先排除不適合的新建案，再去看屋。');
  const [name, city, district] = entry;
  return shareMetadata(`${name}｜${city}${district}｜居鑑`, `${name}的歷史成交價、估計總價、生活機能與官方資料查核。`);
}

/** 金鑰只存在 Cloudflare 的加密欄位（wrangler secret），不進程式庫；沒有設定時用 OpenStreetMap。 */
function googleMapsKey() {
  const key = process.env.GOOGLE_MAPS_BROWSER_KEY?.trim();
  return key && /^[\w.-]{20,}$/.test(key) ? key : null;
}

export default function Page() {
  return <GoogleMapsProvider apiKey={googleMapsKey()}><Home /></GoogleMapsProvider>;
}
