// 日本語版（ルートの index.html / trim.html）から、英語版（en/index.html / en/trim.html）を作る。
// 文言は i18n.js の辞書から入れるので、日本語版の文言も辞書と同じ内容に書き直す。
//
//   node tools/build-html.mjs          … 生成して書き込む
//   node tools/build-html.mjs --check  … 生成結果と今のファイルが違えば終了コード 1（テスト用）
//
// 画面の HTML を直すときは、ルートの index.html / trim.html だけを編集し、このスクリプトを実行する。
// en/ の下のファイルは直接編集しない（次の生成で上書きされる）。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tIn, dictKeys, LANGS } from '../i18n.js';

// 生成の前提が崩れていたら止める（英語版に日本語やキー名がそのまま出るのを防ぐ）
const problems = [];
const KEYS = Object.fromEntries(LANGS.map((l) => [l, new Set(dictKeys(l))]));
for (const l of LANGS) {
  for (const o of LANGS) {
    if (l === o) continue;
    const missing = [...KEYS[l]].filter((k) => !KEYS[o].has(k));
    if (missing.length) problems.push(`i18n.js: ${o} の辞書に無いキー（${l} にはある）: ${missing.join(', ')}`);
  }
}
// 辞書から文言を取る。キーが無ければ問題として記録する（tIn は黙って日本語やキー名を返すため）
function tr(lang, key, vars, where) {
  if (!KEYS[lang].has(key)) problems.push(`${where}: 辞書に無いキー "${key}"（${lang}）`);
  return tIn(lang, key, vars);
}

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
  // 置き換えるべき数（ソースの属性の数）と、実際に置き換えた数を比べる。
  // 要素の中にタグを入れた、属性に > を含めた、などで置き換えられないと数が合わなくなる
  const want = {
    text: (src.match(/\sdata-i18n="/g) || []).length,
    html: (src.match(/\sdata-i18n-html="/g) || []).length,
    attr: (src.match(/\sdata-i18n-(?:title|placeholder|aria-label)="/g) || []).length,
  };
  const done = { text: 0, html: 0, attr: 0 };

  h = h.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${esc(page.title(lang))}</title>`);
  h = h.replace(/(<meta name="description" content=")[^"]*(">)/, (m, a, b) => a + escAttr(page.description(lang)) + b);

  // 検索エンジン向け：正規の URL と、もう一方の言語版
  h = h.replace(/\n[ \t]*<link rel="(?:canonical|alternate)"[^>]*>/g, '');   // インデントに関係なく、前回の分を消す
  h = h.replace(/(<meta name="description"[^>]*>)/, (m) => `${m}
  <link rel="canonical" href="${url(lang)}">
  <link rel="alternate" hreflang="ja" href="${url('ja')}">
  <link rel="alternate" hreflang="en" href="${url('en')}">
  <link rel="alternate" hreflang="x-default" href="${url('ja')}">`);

  // 属性（title / placeholder）
  h = h.replace(/<[a-z][a-z0-9]*\b[^>]*\sdata-i18n-(?:title|placeholder|aria-label)="[^"]+"[^>]*>/g, (tag) => {
    const title = tag.match(/\sdata-i18n-title="([^"]+)"/);
    const ph = tag.match(/\sdata-i18n-placeholder="([^"]+)"/);
    const al = tag.match(/\sdata-i18n-aria-label="([^"]+)"/);
    if (title) { tag = setAttr(tag, 'title', tr(lang, title[1], {}, file)); done.attr++; }
    if (ph) { tag = setAttr(tag, 'placeholder', tr(lang, ph[1], {}, file)); done.attr++; }
    if (al) { tag = setAttr(tag, 'aria-label', tr(lang, al[1], {}, file)); done.attr++; }
    return tag;
  });

  // 文字（data-i18n の要素は中に子要素を持たない）
  h = h.replace(/(<([a-z][a-z0-9]*)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)[^<]*(<\/\2>)/g,
    (m, open, tag, key, close) => { done.text++; return open + esc(tr(lang, key, {}, file)) + close; });
  // HTML 入りの固定文言（辞書の中の文言だけ。利用者の入力は入らない）
  h = h.replace(/(<([a-z][a-z0-9]*)\b[^>]*\sdata-i18n-html="([^"]+)"[^>]*>)[\s\S]*?(<\/\2>)/g,
    (m, open, tag, key, close) => {
      done.html++;
      const html = tr(lang, key, { notices: `${up}THIRD_PARTY_NOTICES.txt` }, file);
      // 中身は辞書の固定文言だけ。使ってよいタグは a・code・br・b・strong に限る
      for (const t of html.match(/<\/?([a-z0-9]+)/gi) || []) {
        if (!/^<\/?(a|code|br|b|strong)$/i.test(t)) problems.push(`${file}: "${key}" に使えないタグ ${t}>`);
      }
      return open + html + close;
    });

  // 言語の切り替えリンク（フッター）
  // ?lang= を付けて、移動先の lang-redirect.js が選んだ言語を保存する（JS の読み込み前に押しても効くように）
  const altHref = `${lang === 'ja' ? 'en/' : '../'}${page.path}?lang=${other}`;
  h = h.replace(/<a id="langLink"[^>]*>/g, (tag) => {
    tag = setAttr(tag, 'href', altHref);
    tag = setAttr(tag, 'hreflang', other);
    return setAttr(tag, 'lang', other);
  });

  // 英語版は en/ の下に置くので、CSS・JS・ライセンス表記へのパスを 1 つ上に向ける
  if (up) {
    // 書き換えるのは「同じサイトの中の相対パス」だけ。スキーム付き（https: mailto: data: など）・//・/・# で始まるものと、
    // ページどうしのリンク（PAGES にあるファイル、../ 付き）はそのまま
    const pages = Object.keys(PAGES).map((f) => f.replace(/[.]/g, '\\.')).join('|');
    const keep = new RegExp(`^(?:[a-z][a-z0-9+.-]*:|//|/|#|\\.\\./|(?:${pages})(?:[?#]|$))`, 'i');
    h = h.replace(/(\s(?:href|src|poster)=")([^"]+)"/g, (m, attr, url) => (keep.test(url) ? m : `${attr}${up}${url}"`));
  }
  for (const k of Object.keys(want)) {
    if (want[k] !== done[k]) {
      problems.push(`${file}（${lang}）: data-i18n${k === 'text' ? '' : k === 'html' ? '-html' : '-title / -placeholder / -aria-label'} が ${want[k]} 個あるのに ${done[k]} 個しか置き換えられません。要素の中にタグを入れていないか確認してください`);
    }
  }
  return h;
}

const check = process.argv.includes('--check');
const outputs = [];
for (const file of Object.keys(PAGES)) {
  const src = readFileSync(new URL(file, ROOT), 'utf8');
  for (const lang of Object.keys(DIRS)) outputs.push({ file, lang, html: build(src, file, lang) });
}
if (problems.length) {
  console.error('HTML を生成できません:\n- ' + [...new Set(problems)].join('\n- '));
  process.exit(1);
}
let stale = [];
for (const { file, lang, html } of outputs) {
  {
    const out = new URL(DIRS[lang] + file, ROOT);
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
