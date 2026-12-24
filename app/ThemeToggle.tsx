"use client";

import { useSyncExternalStore } from "react";
import { chooseTheme, currentTheme, watchTheme, type Theme } from "./theme";

export default function ThemeToggle() {
  const theme = useSyncExternalStore<Theme>(watchTheme, currentTheme, () => "light");
  const dark = theme === "dark";
  // 兩個圖示都先畫好，由樣式決定顯示哪一個，畫面載入時才不會先錯一下
  return (
    <button type="button" className="theme-toggle" aria-pressed={dark} aria-label="深色模式" title={dark ? "切換成淺色" : "切換成深色"} onClick={() => chooseTheme(dark ? "light" : "dark")}>
      <svg className="ui-icon theme-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" /></svg>
      <svg className="ui-icon theme-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4" /></svg>
    </button>
  );
}
