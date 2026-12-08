// 日本語版のトップページ（/ と /index.html）で、前に英語を選んだ人を英語版へ移す。
// <head> で同期的に読み込み、ページを描く前・ほかのスクリプトが動く前に判定する
// （日本語のページが一瞬見えたり、移る前のページでエンジンの読み込みが始まったりしないように）。
// 移るときは <html data-redirecting> を付けて画面を隠し、i18n.js の initLanguage が起動処理を止める。
// 英語版（en/index.html）にも生成で同じ行が入るが、lang が ja のページでしか動かない。
(function () {
  try {
    var root = document.documentElement;
    if (root.lang !== 'ja' || !/\/(index\.html)?$/.test(location.pathname)) return;
    if (JSON.parse(localStorage.getItem('kantan-henkan.lang')) !== 'en') return;
    root.setAttribute('data-redirecting', '');
    location.replace(new URL('en/', location.href).href);
  } catch (e) { /* localStorage が使えないときは何もしない */ }
})();
