// 日本語版（ルートの index.html / trim.html）から、英語版（en/index.html / en/trim.html）を作る。
// 文言は i18n.js の辞書から入れるので、日本語版の文言も辞書と同じ内容に書き直す。
//
//   node tools/build-html.mjs          … 生成して書き込む
//   node tools/build-html.mjs --check  … 生成結果と今のファイルが違えば終了コード 1（テスト用）
//
// 画面の HTML を直すときは、ルートの index.html / trim.html だけを編集し、このスクリプトを実行する。
// en/ の下のファイルは直接編集しない（次の生成で上書きされる）。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tIn } from '../i18n.js';

const ROOT = new URL('../', import.meta.url);
const SITE = 'https://particlepudding.github.io/Easy-Video-Audio-Converter/';
const DIRS = { ja: '', en: 'en/' };
const PAGES = {
  'index.html': {
    path: '',
    title: (l) => tIn(l, 'page.title'),
    description: (l) => tIn(l, 'page.description'),
  },
  'trim.html': {
    path: 'trim.html',
    title: (l) => `${tIn(l, 'trim.title')} — ${tIn(l, 'app.name')}`,
    description: (l) => tIn(l, 'trim.description'),
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

// 開始タグの属性を設定（あれば書き換え、なければ末尾に足す）
function setAttr(tag, name, value) {
  const re = new RegExp(`(\\s${name}=")[^"]*(")`);
  const v = escAttr(value);
  return re.test(tag) ? tag.replace(re, (m, a, b) => a + v + b) : tag.replace(/\s*>$/, ` ${name}="${v}">`);
}

function build(src, file, lang) {
  const page = PAGES[file];
  const other = lang === 'ja' ? 'en' : 'ja';
  const up = lang === 'ja' ? '' : '../';
  const url = (l) => SITE + DIRS[l] + page.path;
  let h = src;

  h = h.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${esc(page.title(lang))}</title>`);
  h = h.replace(/(<meta name="description" content=")[^"]*(">)/, (m, a, b) => a + escAttr(page.description(lang)) + b);

  // 検索エンジン向け：正規の URL と、もう一方の言語版
  h = h.replace(/\n {2}<link rel="(?:canonical|alternate)"[^>]*>/g, '');
  h = h.replace(/(<meta name="description"[^>]*>)/, (m) => `${m}
  <link rel="canonical" href="${url(lang)}">
  <link rel="alternate" hreflang="ja" href="${url('ja')}">
  <link rel="alternate" hreflang="en" href="${url('en')}">
  <link rel="alternate" hreflang="x-default" href="${url('ja')}">`);

  // 属性（title / placeholder）
  h = h.replace(/<[a-z][a-z0-9]*\b[^>]*\sdata-i18n-(?:title|placeholder)="[^"]+"[^>]*>/g, (tag) => {
    const title = tag.match(/\sdata-i18n-title="([^"]+)"/);
    const ph = tag.match(/\sdata-i18n-placeholder="([^"]+)"/);
    if (title) tag = setAttr(tag, 'title', tIn(lang, title[1]));
    if (ph) tag = setAttr(tag, 'placeholder', tIn(lang, ph[1]));
    return tag;
  });

  // 文字（data-i18n の要素は中に子要素を持たない）
  h = h.replace(/(<([a-z][a-z0-9]*)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)[^<]*(<\/\2>)/g,
    (m, open, tag, key, close) => open + esc(tIn(lang, key)) + close);
  // HTML 入りの固定文言（辞書の中の文言だけ。利用者の入力は入らない）
  h = h.replace(/(<([a-z][a-z0-9]*)\b[^>]*\sdata-i18n-html="([^"]+)"[^>]*>)[\s\S]*?(<\/\2>)/g,
    (m, open, tag, key, close) => open + tIn(lang, key, { notices: `${up}THIRD_PARTY_NOTICES.txt` }) + close);

  // 言語の切り替えリンク（フッター）
  const altHref = lang === 'ja' ? `en/${page.path}` : `../${page.path}`;
  h = h.replace(/<a id="langLink"[^>]*>/g, (tag) => {
    tag = setAttr(tag, 'href', altHref);
    tag = setAttr(tag, 'hreflang', other);
    return setAttr(tag, 'lang', other);
  });

  // 英語版は en/ の下に置くので、CSS・JS・ライセンス表記へのパスを 1 つ上に向ける
  if (up) {
    h = h.replace(/(\s(?:href|src)=")(?!https?:|data:|#|\.\.\/|index\.html|trim\.html|en\/)([^"]+")/g, `$1${up}$2`);
  }
  return h;
}

const check = process.argv.includes('--check');
let stale = [];
for (const file of Object.keys(PAGES)) {
  const src = readFileSync(new URL(file, ROOT), 'utf8');
  for (const lang of Object.keys(DIRS)) {
    const out = new URL(DIRS[lang] + file, ROOT);
    const html = build(src, file, lang);
    const cur = existsSync(out) ? readFileSync(out, 'utf8') : null;
    if (cur === html) continue;
    if (check) { stale.push(DIRS[lang] + file); continue; }
    mkdirSync(new URL(DIRS[lang] || '.', ROOT), { recursive: true });
    writeFileSync(out, html);
    console.log(`wrote ${DIRS[lang]}${file}`);
  }
}
if (check && stale.length) {
  console.error(`HTML が i18n.js / ルートの HTML と合っていません。node tools/build-html.mjs を実行してください: ${stale.join(', ')}`);
  process.exit(1);
}
