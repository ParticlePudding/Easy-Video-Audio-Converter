// 端末のメモリと、ファイルサイズの目安（変換ページ・トリミングページで共通）
//
// - navigator.deviceMemory は Chrome / Edge / Android などで使える（GB 単位の概算。最大 8）。
//   Firefox や iPhone / iPad の Safari では取れないので、タッチ操作の端末は控えめに見積もる。
// - ffmpeg.wasm（シングルスレッド版）は WebAssembly のメモリ上限もあるため、PC でも上限を設ける。

import { store } from './common.js';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const WASM_PRACTICAL_LIMIT = 1.5 * GB;   // PC でもこれを超えるファイルは失敗しやすい
const TOUCH_UNKNOWN_LIMIT = 400 * MB;     // メモリ量が分からないスマホ・タブレットの目安

export function deviceMemoryGB() {
  const m = Number(navigator.deviceMemory);
  return Number.isFinite(m) && m > 0 ? m : null;
}

const isTouch = () => matchMedia('(pointer: coarse)').matches;

// 端末から推定した、無理なく使えるメモリの目安（バイト）
export function autoMemoryLimit() {
  const gb = deviceMemoryGB();
  if (gb != null) return Math.min(WASM_PRACTICAL_LIMIT, (gb * GB) / 6);
  return isTouch() ? TOUCH_UNKNOWN_LIMIT : WASM_PRACTICAL_LIMIT;
}

// 利用者が決めるメモリの上限（設定ボタンから）。'auto' か MB の数。ffmpeg.wasm 自体の上限（約 2GB）は超えられない
export const MEM_LIMIT_CHOICES = ['auto', '256', '512', '1024', '1536', '2048'];
const MEM_LIMIT_KEY = 'memLimit';
export function memLimitSetting() {
  const v = String(store.get(MEM_LIMIT_KEY, 'auto'));
  return MEM_LIMIT_CHOICES.includes(v) ? v : 'auto';
}
export function setMemLimitSetting(v) {
  if (!MEM_LIMIT_CHOICES.includes(String(v))) return false;
  const ok = store.set(MEM_LIMIT_KEY, String(v));
  dispatchEvent(new Event('memlimitchange'));
  return ok;
}

// いま使うメモリの上限（バイト）。大きいファイルの注意と、静止画の枚数の上限に使う
export function fileSizeLimit() {
  const v = memLimitSetting();
  return v === 'auto' ? autoMemoryLimit() : Number(v) * MB;
}

// 表示用の上限（自分で決めた値はそのまま、自動は切りのよい値に切り捨てて）
export function limitLabel() {
  const v = memLimitSetting();
  return v === 'auto' ? formatLimit(autoMemoryLimit()) : choiceLabel(v);
}
export const choiceLabel = (v) => (Number(v) >= 1024 ? `${Number(v) / 1024}GB` : `${v}MB`);

// 画面上部に注意を出すべき端末か。出すなら { key, vars } を返す
// （利用者が上限を決めているときは、その判断に任せて出さない）
export function lowMemoryNotice() {
  if (memLimitSetting() !== 'auto') return null;
  const gb = deviceMemoryGB();
  const limit = limitLabel();
  if (gb != null && gb <= 4) return { key: 'mem.banner', vars: { gb, limit } };
  if (gb == null && isTouch()) return { key: 'mem.bannerTouch', vars: { limit } };
  return null;
}

export const isTooLarge = (bytes) => bytes > fileSizeLimit();

export function formatLimit(bytes) {
  if (bytes >= GB) return `${Math.floor((bytes / GB) * 10) / 10}GB`;
  // 目安なので、切りのよい値に切り捨てる（多めに言わない）
  const mb = bytes / MB;
  const step = mb >= 100 ? 50 : 10;
  return `${Math.max(step, Math.floor(mb / step) * step)}MB`;
}

// ffmpeg.wasm やブラウザがメモリ不足で失敗したときのエラーか
// ※ ffmpeg.wasm は成功・失敗に関係なく最後に "Aborted()" をログに出すので、それでは判定しない
const OOM_RE = /\bOOM\b|Out of memory|Cannot enlarge memory|memory access out of bounds|Array buffer allocation failed|Cannot allocate memory|RangeError: (?:Invalid typed array length|Array buffer allocation)/i;
export function isOutOfMemory(...texts) {
  return texts.some((s) => s && OOM_RE.test(String(s)));
}

// よくある ffmpeg の失敗を、分かりやすいメッセージのキーに変換する（該当なしなら null）
// visual: 映像や画像を作る出力か（自動選択で何も選ばれなかったとき、足りないのは映像と判断する）
// ※ ログには入力ストリームの一覧（"Stream #0:0: Audio: …"）が必ず含まれるので、ログ全体の単語では判定せず、
//   エラー行に書かれたストリーム指定（'0:v:0' / '0:a:0' など）から判定する
export function ffmpegErrorKey(log, { visual = false } = {}) {
  const s = String(log || '');
  if (OOM_RE.test(s)) return 'err.oom';
  const spec = s.match(/Stream (?:map|specifier) '(?:\d*:)?([vVa])\b[^']*'[^\n]*matches no streams/);
  if (spec) return spec[1] === 'a' ? 'err.noAudio' : 'err.noVideo';
  if (/Output file (?:#\d+ )?does not contain any stream|matches no streams/i.test(s)) return visual ? 'err.noVideo' : 'err.noStream';
  if (/Output file is empty, nothing was encoded/i.test(s)) return 'err.empty';
  if (/not divisible by 2/i.test(s)) return 'err.oddSize';
  if (/Invalid data found when processing input|could not find codec parameters|moov atom not found/i.test(s)) return 'err.badInput';
  return null;
}


// 静止画をまとめて切り出す枚数の上限（出力は wasm のメモリ＝MEMFS に書くため）
// -----------------------------------------------------------------------------

// 静止画 1 枚の PNG の大きさの目安（フル HD で約 3MB）
export const pngBytes = (w, h) => Math.max(1, w * h) * 1.5;

// 書き出した画像（MEMFS）と、取り出した画像（ページ側）が同時に並ぶので 2 倍で見る
export const MAX_STILLS_CAP = 5000;
export function maxStillsFor(w, h, limit = fileSizeLimit()) {
  return Math.max(1, Math.min(MAX_STILLS_CAP, Math.floor(limit / (2 * pngBytes(w || 1920, h || 1080)))));
}
