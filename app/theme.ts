/** 使用者選過的外觀存在這裡；沒有這筆紀錄就跟著手機或電腦的設定。 */
export const THEME_KEY = "jujian-theme";
export type Theme = "light" | "dark";

/**
 * 在畫面出現之前先決定深淺，才不會先閃一下白色。
 * 沒選過就跟著系統；系統改了、或在另一個分頁切換，這裡也會跟著變。
 */
export const themeScript = `(function(){
var root=document.documentElement,system=matchMedia("(prefers-color-scheme: dark)");
function apply(){
  var saved=null;try{saved=localStorage.getItem("${THEME_KEY}")}catch(error){}
  var theme=saved==="dark"||saved==="light"?saved:system.matches?"dark":"light";
  root.dataset.theme=theme;
  var bar=document.querySelector('meta[name="theme-color"]');
  if(!bar){bar=document.createElement("meta");bar.name="theme-color";document.head.appendChild(bar)}
  bar.content=theme==="dark"?"#0b0b0b":"#ffffff";
  var fav=document.querySelector('link[data-theme-favicon]');
  if(fav){fav.href=theme==="dark"?"/icon-dark.png":"/icon.png"}
}
apply();
system.addEventListener("change",apply);
addEventListener("storage",apply);
addEventListener("${THEME_KEY}",apply);
})()`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** 選回和系統相同的外觀時，把紀錄清掉，之後繼續跟著系統。 */
export function chooseTheme(theme: Theme) {
  const system: Theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  try {
    if (theme === system) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
    window.dispatchEvent(new Event(THEME_KEY));
  } catch { /* 瀏覽器不給存（例如無痕模式），下面仍會切換這一次 */ }
  document.documentElement.dataset.theme = theme;
}

export function watchTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
