import type { Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { pwaRegisterScript } from "./pwa";
import { themeScript } from "./theme";
import { resolveIconThemeFromHeaders, TOUCH_ICON_DARK, TOUCH_ICON_LIGHT } from "../worker/icon-theme";

// vinext 0.0.50 尚未輸出 viewportFit 欄位，將 viewport-fit=cover 併入 width 確保 SSR 僅輸出一份合法 viewport 標籤
export const viewport: Viewport = {
  width: "device-width, viewport-fit=cover",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const iconTheme = resolveIconThemeFromHeaders(await headers());
  const touchIcon = iconTheme === "dark" ? TOUCH_ICON_DARK : TOUCH_ICON_LIGHT;

  return (
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="居鑑" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/hg-icon-96.png" type="image/png" sizes="96x96" media="(prefers-color-scheme: light)" />
        <link rel="icon" href="/hg-icon-dark-96.png" type="image/png" sizes="96x96" media="(prefers-color-scheme: dark)" />
        <link rel="apple-touch-icon" href={touchIcon} />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: pwaRegisterScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://tile.openstreetmap.org" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* 2026-11 使用者覺得「太老套」：改用 Inter（數字、英文）＋ Noto Sans TC（中文），取代 Arial／微軟正黑體 */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+TC:wght@400;500;700;900&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
