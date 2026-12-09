// 言語の選択と、日本語版のトップページでの英語版への移動。
// <head> で同期的に読み込み、ページを描く前・ほかのスクリプトが動く前に判定する
// （日本語のページが一瞬見えたり、移る前のページでエンジンの読み込みが始まったりしないように）。
// - 言語リンクは ?lang=ja / ?lang=en 付きで移動する。ここで保存してから URL から外す
//   （JS の読み込み前にリンクを押しても選んだ言語が保存され、すぐ別の版へ戻されることがない）
// - 日本語版のトップページ（/ と /index.html）で、前に英語を選んだ人を英語版へ移す。
//   移るときは <html data-redirecting> を付けて画面を隠し、i18n.js の initLanguage が起動処理を止める。
(function () {
  try {
    var root = document.documentElement;
    var KEY = 'kantan-henkan.lang';
    var m = /[?&]lang=(ja|en)(?:&|$)/.exec(location.search);
    if (m) {
      localStorage.setItem(KEY, JSON.stringify(m[1]));
      var rest = location.search.replace(/([?&])lang=(?:ja|en)(&|$)/, function (all, pre, post) { return post ? pre : ''; });
      history.replaceState(history.state, '', location.pathname + rest + location.hash);
    }
    if (root.lang !== 'ja' || !/\/(index\.html)?$/.test(location.pathname)) return;
    if (JSON.parse(localStorage.getItem(KEY)) !== 'en') return;
    root.setAttribute('data-redirecting', '');
    location.replace(new URL('en/', location.href).href);
  } catch (e) { /* localStorage が使えないときは何もしない */ }
})();
