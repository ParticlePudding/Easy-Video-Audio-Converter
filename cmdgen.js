// ffmpeg のコマンドを作る（パソコンの ffmpeg で、同じ処理をするため）。ブラウザも ffmpeg.wasm も使わない純粋な関数だけ。
// app.js が、変換に使う引数（buildCommand の結果）をここで「パソコン向け」に直し、シェルで貼れる 1 行にする。

// ffmpeg.wasm のためだけに付けている引数（パソコンでは要らない）
const WASM_ONLY_PAIRS = [['-protocol_whitelist', 'file'], ['-threads', '1']];

/** wasm 用の引数を取り除き、入力・出力のパスを置き換える */
export function cleanArgs(args, paths = {}) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (WASM_ONLY_PAIRS.some(([k, v]) => a === k && args[i + 1] === v)) { i++; continue; }
    out.push(Object.prototype.hasOwnProperty.call(paths, a) ? paths[a] : a);
  }
  return out;
}

// GPU のエンコーダー。quality(crf) は x264 の CRF（18〜36）を、各エンコーダーの品質の値へ目安で直す
export const GPU = {
  nvidia: { h264: 'h264_nvenc', hevc: 'hevc_nvenc', preset: ['-preset', 'p5'], quality: (crf) => ['-rc', 'vbr', '-cq', String(crf), '-b:v', '0'], bitrate: ['-rc', 'vbr'] },
  intel: { h264: 'h264_qsv', hevc: 'hevc_qsv', preset: ['-preset', 'medium'], quality: (crf) => ['-global_quality', String(crf)], bitrate: [] },
  amd: { h264: 'h264_amf', hevc: 'hevc_amf', preset: ['-quality', 'balanced'], quality: (crf) => ['-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf)], bitrate: ['-rc', 'vbr_peak'] },
  // VideoToolbox の -q:v は 1〜100（大きいほど高画質）
  apple: { h264: 'h264_videotoolbox', hevc: 'hevc_videotoolbox', preset: [], quality: (crf) => ['-q:v', String(Math.max(1, Math.min(100, Math.round(100 - (crf - 16) * 3))))], bitrate: [] },
};

/** CPU の x264 / x265 を、GPU のエンコーダーに置き換える。置き換えたら true も返す */
export function useGpu(args, gpu) {
  const g = GPU[gpu];
  if (!g) return { args, changed: false };
  const i = args.findIndex((a, k) => args[k - 1] === '-c:v' && (a === 'libx264' || a === 'libx265'));
  if (i < 0) return { args, changed: false };
  const codec = args[i] === 'libx265' ? g.hevc : g.h264;
  const out = [], drop = new Set(['-preset', '-crf', '-tune', '-x264-params', '-x265-params']);
  let crf = null, hasBitrate = false;
  for (let k = 0; k < args.length; k++) {
    if (drop.has(args[k]) && k > i) { if (args[k] === '-crf') crf = Number(args[k + 1]); k++; continue; }
    if (args[k] === '-b:v' && k > i) hasBitrate = true;
    out.push(args[k]);
  }
  const at = out.indexOf(args[i]);
  const extra = [...g.preset, ...(crf != null ? g.quality(crf) : hasBitrate ? g.bitrate : [])];
  out.splice(at, 1, codec, ...extra);
  return { args: out, changed: true };
}

// そのまま書いてよい文字。Windows は PowerShell でカンマ（配列の区切り）や @ が特別な意味を持つので、それらを含めば囲む
const SAFE = { unix: /^[A-Za-z0-9_@%+=:,./\-]+$/, win: /^[A-Za-z0-9_+=:./\-]+$/ };
/** 1 つの引数を、シェルに貼れる形にする。os：'win'（PowerShell・コマンドプロンプト）／'unix'（Mac・Linux） */
export function quote(a, os) {
  const s = String(a);
  if (s !== '' && (os === 'win' ? SAFE.win : SAFE.unix).test(s)) return s;
  // Windows：" で囲む（中の " は PowerShell でもコマンドプロンプトでも通る "" にする）
  if (os === 'win') return `"${s.replace(/"/g, '""')}"`;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** 引数の列を 1 行のコマンドにする */
export function toCommand(args, os) {
  return ['ffmpeg', ...args.map((a) => quote(a, os))].join(' ');
}
