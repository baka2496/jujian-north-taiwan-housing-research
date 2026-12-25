import type { Metadata } from 'next';
import { headers } from 'next/headers';

export const SITE_TITLE = '居鑑｜看屋前，先看懂取捨';

/** 分享到 LINE、Facebook 等處看到的標題、說明與圖片。 */
export async function shareMetadata(title: string, description: string, shareDescription = description): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get('x-forwarded-host') || requestHeaders.get('host') || 'localhost:5173';
  const protocol = requestHeaders.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
  const image = `${protocol}://${host}/og.png`;
  return {
    title, description,
    openGraph: { title, description: shareDescription, type: 'website', images: [{ url: image, width: 1536, height: 1024, alt: '居鑑：依預算、室內坪數與車程篩選北北桃竹新建案' }] },
    twitter: { card: 'summary_large_image', title, description: shareDescription, images: [image] },
  };
}
