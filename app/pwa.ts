/** 靜默註冊 PWA Service Worker；無痕模式或不支援的環境自動略過，不影響瀏覽。 */
export const pwaRegisterScript = `(function(){
if(!("serviceWorker" in navigator))return;
window.addEventListener("load",function(){
  navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(function(){});
});
})();`;
