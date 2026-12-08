// ライト／ダークの切り替え。
// <head> で同期的に読み込み、描画の前に <html data-theme="light|dark"> を決める（ちらつき防止）。
// - 選んだテーマは localStorage（kantan-henkan.theme）に保存する
// - まだ選んでいなければ端末の設定（prefers-color-scheme）に従い、設定が変わったら追従する
// - テーマが変わったら document に 'themechange' を送る（トリミングの波形の描き直し用）
(function () {
  var KEY = 'kantan-henkan.theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function saved() {
    try { var v = JSON.parse(localStorage.getItem(KEY)); return v === 'light' || v === 'dark' ? v : null; } catch (e) { return null; }
  }
  function effective() { return saved() || (mq && mq.matches ? 'dark' : 'light'); }
  function apply() {
    var t = effective();
    if (root.dataset.theme === t) return;
    root.dataset.theme = t;
    var btn = document.getElementById('themeBtn');
    if (btn) btn.setAttribute('aria-pressed', String(t === 'dark'));
    document.dispatchEvent(new Event('themechange'));
  }
  apply();

  if (mq) {
    var onSystem = function () { if (!saved()) apply(); };
    if (mq.addEventListener) mq.addEventListener('change', onSystem); else if (mq.addListener) mq.addListener(onSystem);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('themeBtn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
    btn.addEventListener('click', function () {
      var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) {}
      apply();
    });
  });
})();
