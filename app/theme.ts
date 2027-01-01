/** 使用者選過的外觀存在這裡；沒有這筆紀錄就跟著手機或電腦的設定。 */
export const THEME_KEY = "jujian-theme";
export const ICON_COOKIE = "jujian_icon";
export const ICON_SYNC_KEY = "jujian-icon-sync";
export const TOUCH_ICON_LIGHT = "/hg-apple-touch-icon.png";
export const TOUCH_ICON_DARK = "/hg-apple-touch-icon-dark.png";
export type Theme = "light" | "dark";

/**
 * 在畫面出現之前先決定深淺，才不會先閃一下白色。
 * 沒選過就跟著系統；系統改了、或在另一個分頁切換，這裡也會跟著變。
 * 在 iPhone Safari 瀏覽器分頁裡也會自動同步主畫面圖示，不用手動打網址。
 */
export const themeScript = `(function(){
var root=document.documentElement,system=matchMedia("(prefers-color-scheme: dark)");
function isIosBrowser(){
  if(typeof navigator==="undefined")return false;
  if(navigator.standalone===true)return false;
  try{if(matchMedia("(display-mode: standalone)").matches)return false}catch(e){}
  return /iPhone|iPad|iPod/i.test(navigator.userAgent||"")||(navigator.platform==="MacIntel"&&(navigator.maxTouchPoints||0)>1);
}
function apply(){
  var query=null;
  try{
    if(typeof location!=="undefined"&&location.search){
      var qp=new URLSearchParams(location.search).get("icon");
      if(qp==="dark"||qp==="light")query=qp;
    }
  }catch(e){}
  var saved=null;try{saved=localStorage.getItem("${THEME_KEY}")}catch(error){}
  var theme=query||(saved==="dark"||saved==="light"?saved:system.matches?"dark":"light");
  root.dataset.theme=theme;
  var bar=document.querySelector('meta[name="theme-color"]');
  if(!bar){bar=document.createElement("meta");bar.name="theme-color";document.head.appendChild(bar)}
  bar.content=theme==="dark"?"#0b0b0b":"#ffffff";
  try{
    var link=document.querySelector('link[rel="apple-touch-icon"]');
    if(link&&typeof link.getAttribute==="function"){
      if(!root.dataset.serverIcon){
        var cur=link.getAttribute("href")||"";
        root.dataset.serverIcon=cur.indexOf("-dark.png")!==-1?"dark":"light";
      }
      var secure=typeof location!=="undefined"&&location.protocol==="https:"?"; Secure":"";
      document.cookie="${ICON_COOKIE}="+theme+"; Path=/; Max-Age=31536000; SameSite=Lax"+secure;
      if(isIosBrowser()&&root.dataset.serverIcon!==theme&&String(document.cookie||"").indexOf("${ICON_COOKIE}="+theme)!==-1){
        var synced=null;try{synced=sessionStorage.getItem("${ICON_SYNC_KEY}")}catch(e){}
        if(synced!==theme){
          try{sessionStorage.setItem("${ICON_SYNC_KEY}",theme)}catch(e){}
          if(typeof location!=="undefined"&&typeof location.reload==="function"){location.reload();return;}
        }
      }
      if(typeof link.setAttribute==="function"){
        link.setAttribute("href",theme==="dark"?"${TOUCH_ICON_DARK}":"${TOUCH_ICON_LIGHT}");
      }
    }
  }catch(e){}
}
apply();
system.addEventListener("change",apply);
addEventListener("storage",apply);
addEventListener("${THEME_KEY}",apply);
})()`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function isIosBrowserTab(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) {
    return false;
  }
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1)
  );
}

function reloadForIconSync() {
  const url = new URL(window.location.href);
  if (url.searchParams.has("icon")) {
    url.searchParams.delete("icon");
    window.location.replace(url.toString());
    return;
  }
  window.location.reload();
}

/** 選回和系統相同的外觀時，把紀錄清掉，之後繼續跟著系統。 */
export function chooseTheme(theme: Theme, reload: () => void = reloadForIconSync) {
  const system: Theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  try {
    if (theme === system) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch { /* 瀏覽器不給存（例如無痕模式），下面仍會切換這一次 */ }
  let cookieWritten = false;
  try {
    const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ICON_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    cookieWritten = document.cookie.includes(`${ICON_COOKIE}=${theme}`);
  } catch { /* 無法寫入 cookie 時略過伺服器端重載 */ }
  const serverIcon = document.documentElement.dataset.serverIcon;
  document.documentElement.dataset.theme = theme;
  try {
    window.dispatchEvent(new Event(THEME_KEY));
  } catch { /* ignore */ }
  if (isIosBrowserTab() && serverIcon && serverIcon !== theme && cookieWritten) {
    try {
      sessionStorage.setItem(ICON_SYNC_KEY, theme);
    } catch { /* ignore */ }
    reload();
  }
}

export function watchTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
