// 端末のメモリと、ファイルサイズの目安（変換ページ・トリミングページで共通）
//
// - navigator.deviceMemory は Chrome / Edge / Android などで使える（GB 単位の概算。最大 8）。
//   Firefox や iPhone / iPad の Safari では取れないので、タッチ操作の端末は控えめに見積もる。
// - ffmpeg.wasm（シングルスレッド版）は WebAssembly のメモリ上限もあるため、PC でも上限を設ける。

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const WASM_PRACTICAL_LIMIT = 1.5 * GB;   // PC でもこれを超えるファイルは失敗しやすい
const TOUCH_UNKNOWN_LIMIT = 400 * MB;     // メモリ量が分からないスマホ・タブレットの目安

export function deviceMemoryGB() {
  const m = Number(navigator.deviceMemory);
  return Number.isFinite(m) && m > 0 ? m : null;
}

const isTouch = () => matchMedia('(pointer: coarse)').matches;

// この端末で無理なく扱えるファイルサイズの目安（バイト）
export function fileSizeLimit() {
  const gb = deviceMemoryGB();
  if (gb != null) return Math.min(WASM_PRACTICAL_LIMIT, (gb * GB) / 6);
  return isTouch() ? TOUCH_UNKNOWN_LIMIT : WASM_PRACTICAL_LIMIT;
}

// 画面上部に注意を出すべき端末か。出すなら { key, vars } を返す
export function lowMemoryNotice() {
  const gb = deviceMemoryGB();
  const limit = formatLimit(fileSizeLimit());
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
