import { FFmpeg } from './vendor/ffmpeg/index.js';
import { t, initLanguage, applyStatic, LocalizedError } from './i18n.js';
import { crc32, makeZip, ZIP_MAX_BYTES } from './zip.js';
import { splitArgs, checkCustomArgs, CONTROL_CHARS_G } from './custom-args.js';
import { store, extOf, baseName, fmtSize, VIDEO_EXTS, AUDIO_EXTS } from './common.js';
import { LOCAL_ONLY, getCoreURLs, loadFFmpeg } from './engine.js';
import { cleanArgs, useGpu, toCommand } from './cmdgen.js';
import { initSettings } from './settings.js';
import { lowMemoryNotice, isTooLarge, fileSizeLimit, isOutOfMemory, ffmpegErrorKey,
  limitLabel, maxStillsFor } from './memory.js';

// '@キー' は表示時に翻訳する
const tr = (s) => (typeof s === 'string' && s.startsWith('@') ? t(s.slice(1)) : s);

const own = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);
const EXPORT_FORMAT = 'kantan-henkan-presets';

// ---------------------------------------------------------------------------
// プリセット定義
//   opts:     表示するオプション欄（trim / scale / crf / fps / abr / mute / target / custom）
//   defaults: 選択時にオプション欄へ入れる値
//   args(o, info): 入力指定の後ろに付ける ffmpeg 引数
//     info は needsDuration（長さが必須）・needsProbe（映像・音声の有無などを使う）・video のときに入る。
//     info.duration は長さが分かったときだけ（ブラウザで録画した WebM などは長さが書かれていない）
// ---------------------------------------------------------------------------
const vf = (filters) => (filters.length ? ['-vf', filters.join(',')] : []);
const widthFilter = (o) => (o.width ? [`scale=${o.width}:-2`] : []);
// 縦横どちらの動画でも長辺を N px 以下に収める（拡大はしない）
const fitBox = (n) => `scale='min(${n},iw)':'min(${n},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`;
const audio = (o, codec = 'aac') => (o.mute ? ['-an'] : ['-c:a', codec, '-b:a', o.abr]);
// x264（yuv420p）は縦横が偶数でないと書き出せないので、奇数なら 1px 削る
const EVEN = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
const x264 = (crf) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'];
// よく使う動画プリセットの解像度・フレームレート（未指定なら元のまま。偶数サイズ化は必ず入れる）
const LONG_EDGES = ['3840', '2560', '1920', '1280', '960', '854', '640'];
const VFPS_VALUES = ['60', '30', '24', '15'];
// 静止画・アニメーション画像の拡張子（映像がないと作れない）
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
// フレームレートは「上限」として扱い、元のほうが低ければ上げない（24fps を 30fps にするとカクつき、サイズも増える）
const needFps = (o, info) => !!o.vfps && !(info?.fps > 0 && info.fps <= Number(o.vfps) + 0.01);
const videoFilters = (o, info) => [...(needFps(o, info) ? [`fps=${o.vfps}`] : []), o.longEdge ? fitBox(o.longEdge) : EVEN];

// --- よく使う（一般向け） ---------------------------------------------------
const QUICK = [
  {
    id: 'q-mp4', icon: 'film', label: '@q-mp4.label', desc: '@q-mp4.desc', video: true,
    ext: 'mp4', mime: 'video/mp4', opts: ['trim', 'long', 'vfps', 'crf', 'abr', 'mute'],
    defaults: { longEdge: '', vfps: '', crf: '23', abr: '160k', mute: false }, fast: true,
    args: (o, info) => ['-vf', videoFilters(o, info).join(','), ...x264(o.crf), ...audio(o), '-movflags', '+faststart'],
  },
  {
    id: 'q-light', icon: 'feather', label: '@q-light.label', desc: '@q-light.desc', video: true,
    ext: 'mp4', mime: 'video/mp4', opts: ['trim', 'long', 'vfps', 'crf', 'abr', 'mute'],
    defaults: { longEdge: '1280', vfps: '', crf: '28', abr: '96k', mute: false }, fast: true,
    args: (o, info) => ['-vf', videoFilters(o, info).join(','), ...x264(o.crf), ...audio(o), '-movflags', '+faststart'],
  },
  {
    id: 'q-size', icon: 'package', label: '@q-size.label', desc: '@q-size.desc', video: true,
    ext: 'mp4', mime: 'video/mp4', opts: ['trim', 'target', 'long', 'vfps', 'mute'], needsDuration: true,
    defaults: { target: '10', longEdge: 'auto', vfps: '', mute: false },
    args: (o, info) => {
      const sec = info.duration;
      const totalK = (o.target * 8 * 1024 * 1024 * 0.92) / sec / 1000;   // 8% はコンテナ等の余裕
      const noAudio = o.mute || info.hasAudio === false;   // 音声のない動画では音声の分を引かない
      const aK = noAudio ? 0 : totalK < 300 ? 48 : 96;
      const vK = Math.min(8000, Math.floor(totalK - aK));
      if (vK < 40) throw new LocalizedError('err.tooLong', { target: o.target, sec: Math.ceil(sec) });
      // 解像度「自動」はビットレートに見合う大きさにする
      const longEdge = o.longEdge === 'auto' ? String(vK < 300 ? 640 : vK < 700 ? 854 : vK < 1800 ? 1280 : 1920) : o.longEdge;
      return [
        '-vf', videoFilters({ ...o, longEdge }, info).join(','),
        '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${vK}k`, '-maxrate', `${vK}k`, '-bufsize', `${vK * 2}k`,
        '-pix_fmt', 'yuv420p', ...(noAudio ? ['-an'] : ['-c:a', 'aac', '-b:a', `${aK}k`]), '-movflags', '+faststart',
      ];
    },
  },
  {
    id: 'q-sns', icon: 'smartphone', label: '@q-sns.label', desc: '@q-sns.desc', video: true,
    ext: 'mp4', mime: 'video/mp4', opts: ['trim', 'long', 'vfps', 'crf', 'abr', 'mute'],
    defaults: { longEdge: '1920', vfps: '30', crf: '23', abr: '128k', mute: false, stripMeta: true }, fast: { sampleRate: 44100 },
    args: (o, info) => ['-vf', videoFilters(o, info).join(','), ...x264(o.crf), '-profile:v', 'high',
      ...(o.mute ? ['-an'] : ['-c:a', 'aac', '-b:a', o.abr, '-ar', '44100']), '-movflags', '+faststart'],
  },
  {
    id: 'q-mp3', icon: 'music', label: '@q-mp3.label', desc: '@q-mp3.desc',
    ext: 'mp3', mime: 'audio/mpeg', opts: ['trim', 'abr'], defaults: { abr: '192k' },
    args: (o) => ['-vn', '-c:a', 'libmp3lame', '-b:a', o.abr],
  },
  {
    // 音声を軽くする：ビットレートを下げた MP3（動画なら音声だけ）
    id: 'q-audio-light', icon: 'audio-lines', label: '@q-audio-light.label', desc: '@q-audio-light.desc',
    ext: 'mp3', mime: 'audio/mpeg', opts: ['trim', 'abr'], defaults: { abr: '64k' },
    args: (o) => ['-vn', '-c:a', 'libmp3lame', '-b:a', o.abr],
  },
  {
    id: 'q-gif', icon: 'image-play', label: '@q-gif.label', desc: '@q-gif.desc', video: true,
    ext: 'gif', mime: 'image/gif', opts: ['trim', 'scale', 'fps'], defaults: { width: '480', fps: '12' },
    args: (o) => gifArgs(o),
  },
  {
    id: 'q-still', icon: 'image', label: '@q-still.label', desc: '@q-still.desc', needsProbe: true,
    ext: 'png', mime: 'image/png', opts: ['trim', 'scale', 'still'], defaults: { width: '' },
    // 「◯秒おき」「◯フレームおき」は、範囲（開始〜終了位置）の中から何枚も切り出す
    multi: (o) => o.stillBy === 'time' || o.stillBy === 'frames',
    args: (o, info) => stillArgs(o, info),
  },
  {
    id: 'q-webp', icon: 'image-down', label: '@q-webp.label', desc: '@q-webp.desc',
    ext: 'webp', mime: 'image/webp', opts: ['scale', 'imgq'], defaults: { width: '', imgQuality: '80' },
    args: (o) => [...vf(widthFilter(o)), '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(o.imgQuality)],
  },
];

// --- 動画・音声を調整する -------------------------------------------------------
const ROTATE_FILTERS = { none: [], cw: ['transpose=1'], ccw: ['transpose=2'], r180: ['transpose=2', 'transpose=2'], hflip: ['hflip'] };
const SPEED_VALUES = ['1', '0.5', '0.75', '1.25', '1.5', '2'];
const VOLUME_FILTERS = { keep: [], norm: ['loudnorm=I=-16:TP=-1.5:LRA=11'], up: ['volume=6dB'], down: ['volume=-6dB'] };

const ADJUST = {
  id: 'q-adjust', icon: 'sliders-horizontal', label: '@q-adjust.label', desc: '@q-adjust.desc',
  // 長さは使わない（長さの書かれていない WebM も変換できるように needsDuration にはしない）
  ext: null, mime: '', opts: ['trim', 'adjust', 'crf', 'abr'], needsProbe: true,
  defaults: { crf: '23', abr: '192k' },
  // 速度を変えると出力の長さが変わるので、範囲（-t）は入力側で切る
  inputTrim: true,
  // 映像があれば MP4、音声だけなら MP3
  outExt: (o, info) => (info.hasVideo ? 'mp4' : 'mp3'),
  args: (o, info) => {
    if (!info.hasVideo && !info.hasAudio) throw new LocalizedError('err.noStream');
    const speed = Number(o.speed) || 1;
    // 映像：回転・反転 → 速度 → 偶数サイズ化（回転で縦横が入れ替わった後に揃える）
    const vfs = [...(ROTATE_FILTERS[o.rotate] || []), ...(speed !== 1 ? [`setpts=PTS/${speed}`] : []), EVEN];
    // 音声：速度（0.5〜2.0 倍は atempo 1 段でよい）→ 音量
    const afs = [...(speed !== 1 ? [`atempo=${speed}`] : []), ...(VOLUME_FILTERS[o.volume] || [])];
    // loudnorm は内部で 192kHz に上げるので、元の周波数（48kHz 以下）に戻す
    const ar = o.volume === 'norm' ? ['-ar', String(Math.min(48000, info.sampleRate || 48000))] : [];
    const audioOut = (codec) => [...(afs.length ? ['-af', afs.join(',')] : []), ...ar, '-c:a', codec, '-b:a', o.abr];
    if (info.hasVideo) {
      return [
        '-map', '0:v:0', ...(info.hasAudio ? ['-map', '0:a:0'] : []),
        '-vf', vfs.join(','), ...x264(o.crf),
        ...(info.hasAudio ? audioOut('aac') : ['-an']),
        '-movflags', '+faststart',
      ];
    }
    // 音声のみ：映像フィルタは付けない（ジャケット画像も出力しない）
    return ['-vn', ...audioOut('libmp3lame')];
  },
};

// --- 分割 ---------------------------------------------------------------------
const MAX_PARTS = 500;
// 静止画をまとめて切り出すときの枚数の上限は、メモリの上限（設定）と画像の大きさから決める（memory.js の maxStillsFor）。
// PNG はフル HD で 1 枚 2〜4MB。長さや大きさが分からないときは、フル HD とみなす
function stillsLimit(o, info) {
  let w = info.width, h = info.height;
  if (w && h && o.width) { h = Math.round((h * o.width) / w); w = o.width; }
  return maxStillsFor(w, h);
}
// 静止画の切り出し：1 枚（開始位置）／◯秒おき／◯フレームおき
function stillArgs(o, info) {
  if (o.stillBy === 'time' || o.stillBy === 'frames') {
    let sel, est = null;
    if (o.stillBy === 'time') {
      const every = o.stillEvery;
      if (!(every >= 0.01)) throw new LocalizedError('err.stillEvery');
      // 範囲の最初のフレームと、そこから ◯秒たつごとに最初に来るフレームを選ぶ（実際のフレームの時刻で数えるので、ずれが溜まらない）
      sel = `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${every})'`;
      if (info.duration != null) est = Math.floor(info.duration / every + 1e-6) + 1;
    } else {
      const n = o.stillFrames;
      if (!(n >= 1)) throw new LocalizedError('err.stillFrames');
      sel = `select='not(mod(n\\,${n}))'`;
      if (info.duration != null && info.fps) est = Math.floor((info.duration * info.fps) / n + 1e-6) + 1;
    }
    // 上限はブラウザのメモリのため。手元の ffmpeg 用のコマンド（info.forCommand）はディスクに書くので付けない
    if (info.forCommand) return ['-vf', [sel, ...widthFilter(o)].join(','), '-fps_mode', 'vfr'];
    // 多すぎると分かっていれば実行しない。長さが分からないときだけ、念のため -frames:v で打ち切る
    const max = stillsLimit(o, info);
    if (est != null && est > max) throw new LocalizedError('err.tooManyStills', { n: est, max, limit: limitLabel() });
    return ['-vf', [sel, ...widthFilter(o)].join(','), '-fps_mode', 'vfr', '-frames:v', String(max)];
  }
  return [...vf(widthFilter(o)), '-frames:v', '1'];
}
// 再エンコードなしで分割するとき、入力と同じ拡張子で出力できるもの
const COPY_EXTS = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'ts', 'mts', 'm2ts', 'avi', 'flv', '3gp',
  'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'mka'];
const MIME_BY_EXT = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', mka: 'audio/x-matroska',
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp',
};

const SPLIT = {
  id: 'q-split', icon: 'scissors-line-dashed', label: '@q-split.label', desc: '@q-split.desc',
  ext: null, mime: '', opts: ['trim', 'split'], needsDuration: true, multi: true,
  // 出力の拡張子：ぴったり分割（動画）は MP4、それ以外は入力と同じ形式のまま
  outExt: (o, info, fileName) => {
    if (o.splitExact && info.hasVideo) return 'mp4';
    const e = extOf(fileName);
    return COPY_EXTS.includes(e) ? e : (info.hasVideo ? 'mkv' : 'mka');
  },
  args: (o, info) => {
    const total = info.duration;
    let times;
    if (o.splitBy === 'count') {
      const n = o.splitCount;
      times = Array.from({ length: n - 1 }, (_, k) => Number(((total * (k + 1)) / n).toFixed(3)));
    } else {
      const len = o.splitTime;
      if (!(len >= 1)) throw new LocalizedError('err.splitTime');
      // 終端の直前（0.5 秒未満）に区切りが来るときは区切らない（ほぼ空のファイルを作らない）
      const n = Math.max(1, Math.ceil((total - 0.5) / len));
      if (n > MAX_PARTS) throw new LocalizedError('err.tooManyParts', { max: MAX_PARTS });
      times = Array.from({ length: Math.max(0, n - 1) }, (_, k) => Number((len * (k + 1)).toFixed(3)));
    }
    info.parts = times.length + 1;   // 予定の個数（少なくなったら案内する）
    // 区切り位置を明示（-segment_time より誤差が溜まらない）
    // ぴったり分割では、区切りの時刻にキーフレームを置き、区切りはその 5ms 手前にする
    // （区切りとキーフレームが同じ時刻だと、ffmpeg 6 以降では最初の区切りを飛ばすことがある。パソコンの ffmpeg でコマンドを使うときのため）
    const cutAt = o.splitExact && info.hasVideo ? times.map((x) => Number(Math.max(0.001, x - 0.005).toFixed(3))) : times;
    const at = times.length ? ['-segment_times', cutAt.join(',')] : ['-segment_time', String(Math.ceil(total) + 1)];
    // 番号は 1 から（ブラウザで付け直す名前 _part001 とそろえる。コマンドでパソコンの ffmpeg を使うときも同じ名前になる）
    const seg = ['-f', 'segment', '-reset_timestamps', '1', '-segment_start_number', '1', ...at];
    if (o.splitExact && info.hasVideo) {
      // 区切り位置にキーフレームを置いて再エンコード → 指定どおりの位置で切れる
      return [
        '-map', '0:v:0', '-map', '0:a?', '-vf', EVEN, ...x264(20),
        ...(times.length ? ['-force_key_frames', times.join(',')] : []),
        '-c:a', 'aac', '-b:a', '192k', ...seg, '-segment_format_options', 'movflags=+faststart',
      ];
    }
    // 再エンコードなし：高速だが、映像はキーフレーム単位で区切られる
    return ['-map', '0:v?', '-map', '0:a?', '-c', 'copy', ...seg];
  },
};

function gifArgs(o) {
  return [
    '-filter_complex',
    `[0:V:0]fps=${o.fps},scale=${o.width ? o.width : `'min(480,iw)'`}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`,
    '-loop', '0',
  ];
}

async function reencodeImage(blob, type, quality) {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';            // JPEG は透過不可なので白背景
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  return new Promise((resolve, reject) => canvas.toBlob(
    (b) => (b ? resolve(b) : reject(new LocalizedError('err.imageEncode'))), type, quality));
}

// --- 形式を指定（詳細） -----------------------------------------------------
const FORMATS = [
  {
    id: 'mp4', group: '@group.video', video: true, label: 'MP4', sub: 'H.264 / AAC', ext: 'mp4', mime: 'video/mp4',
    opts: ['trim', 'scale', 'crf', 'abr', 'mute'],
    args: (o) => [...vf(o.width ? widthFilter(o) : [EVEN]), ...x264(o.crf), ...audio(o), '-movflags', '+faststart'],
  },
  {
    id: 'webm', group: '@group.video', video: true, label: 'WebM', sub: 'VP8 / Opus', ext: 'webm', mime: 'video/webm',
    opts: ['trim', 'scale', 'crf', 'abr', 'mute'],
    args: (o) => [
      ...vf(widthFilter(o)),
      '-c:v', 'libvpx', '-crf', String(Math.min(63, o.crf - 8)), '-b:v', '4M', '-deadline', 'realtime', '-cpu-used', '8',
      ...audio(o, 'libopus'),
    ],
  },
  {
    id: 'gif', group: '@group.video', video: true, label: 'GIF', sub: '@gif.sub', ext: 'gif', mime: 'image/gif',
    opts: ['trim', 'scale', 'fps'], args: (o) => gifArgs(o),
  },
  {
    id: 'remux', group: '@group.video', label: '@remux.label', sub: '@remux.sub', ext: 'mp4', mime: 'video/mp4',
    opts: ['trim'], args: () => ['-c', 'copy', '-movflags', '+faststart'],
  },
  { id: 'mp3', group: '@group.audio', label: 'MP3', sub: 'LAME', ext: 'mp3', mime: 'audio/mpeg', opts: ['trim', 'abr'], args: (o) => ['-vn', '-c:a', 'libmp3lame', '-b:a', o.abr] },
  { id: 'm4a', group: '@group.audio', label: 'M4A', sub: 'AAC', ext: 'm4a', mime: 'audio/mp4', opts: ['trim', 'abr'], args: (o) => ['-vn', '-c:a', 'aac', '-b:a', o.abr] },
  { id: 'opus', group: '@group.audio', label: 'Opus', sub: 'Ogg', ext: 'ogg', mime: 'audio/ogg', opts: ['trim', 'abr'], args: (o) => ['-vn', '-c:a', 'libopus', '-b:a', o.abr] },
  { id: 'wav', group: '@group.audio', label: 'WAV', sub: '16bit PCM', ext: 'wav', mime: 'audio/wav', opts: ['trim'], args: () => ['-vn', '-c:a', 'pcm_s16le'] },
  { id: 'flac', group: '@group.audio', label: 'FLAC', sub: '@flac.sub', ext: 'flac', mime: 'audio/flac', opts: ['trim'], args: () => ['-vn', '-c:a', 'flac'] },
  {
    id: 'png', group: '@group.image', label: 'PNG', sub: '@png.sub', ext: 'png', mime: 'image/png',
    opts: ['trim', 'scale'], args: (o) => [...vf(widthFilter(o)), '-frames:v', '1'],
  },
  {
    // ffmpeg.wasm の mjpeg エンコーダは不安定なため、PNG で書き出してブラウザ側で JPEG 化する
    id: 'jpg', group: '@group.image', label: 'JPEG', sub: '@jpg.sub', ext: 'jpg', ffExt: 'png', mime: 'image/jpeg',
    opts: ['trim', 'scale'], args: (o) => [...vf(widthFilter(o)), '-frames:v', '1'],
    post: (blob) => reencodeImage(blob, 'image/jpeg', 0.92),
  },
  {
    id: 'webp', group: '@group.image', label: 'WebP', sub: '@webp.sub', ext: 'webp', mime: 'image/webp',
    opts: ['trim', 'scale'], args: (o) => [...vf(widthFilter(o)), '-frames:v', '1', '-c:v', 'libwebp', '-quality', '85'],
  },
  { id: 'custom', group: '@group.custom', label: '@custom.label', sub: '@custom.sub', ext: null, mime: '', opts: ['custom'], args: null },
];

// --- ウォーターマーク ---------------------------------------------------------
// 文字も画像も、ブラウザで透過 PNG にしてから 2 つめの入力として重ねる（文字はフォントを同梱せず、端末のフォントで描く）
// 大きさは動画（画像）の幅に対する割合、余白は短い辺の 3%
const WM_MARGIN = 'min(W,H)*0.03';
// 自由（free）は、プレビューでドラッグした位置（空いている幅・高さに対する割合 FX・FY）
const WM_POS = {
  br: ['W-w-M', 'H-h-M'], bl: ['M', 'H-h-M'], tr: ['W-w-M', 'M'], tl: ['M', 'M'], c: ['(W-w)/2', '(H-h)/2'],
  free: ['(W-w)*FX', '(H-h)*FY'],
  tile: ['0', '0'],   // 敷き詰め（全面に繰り返す）
};
// 位置の式を計算する（プレビュー用。ffmpeg の overlay と同じ式）
function wmPlace(pos, W, H, w, h, fx, fy) {
  const M = Math.min(W, H) * 0.03;
  const [ex, ey] = WM_POS[pos] || WM_POS.br;
  const vars = { W, H, w, h, M, FX: fx, FY: fy };
  return [evalWm(ex, vars), evalWm(ey, vars)];
}
// 上の式に出てくる形だけを計算する（eval は使わない。CSP でも禁止している）
function evalWm(e, v) {
  switch (e) {
    case 'W-w-M': return v.W - v.w - v.M;
    case 'H-h-M': return v.H - v.h - v.M;
    case 'M': return v.M;
    case '(W-w)/2': return (v.W - v.w) / 2;
    case '(H-h)/2': return (v.H - v.h) / 2;
    case '(W-w)*FX': return (v.W - v.w) * v.FX;
    case '(H-h)*FY': return (v.H - v.h) * v.FY;
    default: return 0;
  }
}
const WM_SIZES = ['5', '10', '15', '20', '30', '40'];
const WM_OPACITY = ['100', '80', '60', '40', '20'];
const WM_TEXT_MAX = 60;
// 画像のまま書き出す入力の拡張子（それ以外は動画として MP4 にする）
const WM_IMAGE_OUT = { png: 'png', jpg: 'jpg', jpeg: 'jpg', webp: 'webp', bmp: 'png' };
const EXTRA_NAME = '__kantan_extra__';   // 2 つめの入力（BGM など）のマウント先での名前（入力のファイル名と重ならないもの）

const WM_FONTS = {
  gothic: 'system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif',
  mincho: '"Hiragino Mincho ProN", "Yu Mincho", "YuMincho", "MS PMincho", "Noto Serif JP", serif',
};
const COLOR_RE = /^#[0-9a-f]{6}$/i;
// 画像・動画として書き出す入力（そのまま同じ形式で出す）か
const imageOutExt = (fileName) => WM_IMAGE_OUT[extOf(fileName)] || 'mp4';
// 画像は同じ形式（JPEG は PNG で書き出してからブラウザで JPEG にする）、動画は MP4
const KEEP_IMAGE = {
  outExt: (o, info, fileName) => imageOutExt(fileName),
  ffExt: (ext) => (ext === 'jpg' ? 'png' : null),
  post: (blob, ext) => (ext === 'jpg' ? reencodeImage(blob, 'image/jpeg', 0.92) : blob),
};
// 画像なら 1 枚、動画なら H.264 / AAC で書き出す（-filter_complex で [v] を作ったあと）
const finishVisual = (o, info) => (info.outExt !== 'mp4'
  ? ['-map', '[v]', '-frames:v', '1', ...(info.outExt === 'webp' ? ['-c:v', 'libwebp', '-quality', '90'] : [])]
  : ['-map', '[v]', ...x264(o.crf), ...(o.mute ? ['-an'] : ['-map', '0:a:0?', '-c:a', 'aac', '-b:a', o.abr]), '-movflags', '+faststart']);

const WATERMARK = {
  id: 'q-watermark', icon: 'stamp', label: '@q-watermark.label', desc: '@q-watermark.desc', video: true,
  ext: null, mime: '', opts: ['trim', 'wm', 'crf', 'abr', 'mute'],
  // 位置・大きさ・不透明度は初期値に戻さない（プレビューで決めた位置を、カードを選び直しても消さない）
  defaults: { crf: '23', abr: '160k', mute: false },
  watermark: true, preview: 'wm', extraInput: true, ...KEEP_IMAGE,
  // 透かしの画像を MEMFS に書く。敷き詰めは、元の映像と同じ縦横比のシートにする
  prepare: async (ff, job, o, info) => {
    let blob = o.wmBlob;
    if (o.wmPos === 'tile') {
      if (!info.width || !info.height) throw new LocalizedError('err.noVideo');
      blob = await makeTileSheet(o.wmBlob, info.width, info.height, o.wmSize);
    }
    info.extraPath = `/wm${job.id}.png`;
    await ff.writeFile(info.extraPath, new Uint8Array(await blob.arrayBuffer()));
  },
  args: (o, info) => {
    const image = info.outExt !== 'mp4';
    const tile = o.wmPos === 'tile';
    const fx = (Number(o.wmX) || 0) / 1000, fy = (Number(o.wmY) || 0) / 1000;
    const [x, y] = tile ? ['0', '0'] : (WM_POS[o.wmPos] || WM_POS.br).map((v) => v.replace('FX', fx).replace('FY', fy).replaceAll('M', WM_MARGIN));
    const alpha = (Number(o.wmOpacity) || 100) / 100;
    const fc = [
      `[1:v]format=rgba${alpha < 1 ? `,colorchannelmixer=aa=${alpha}` : ''}[wm0]`,
      // 透かしを元の映像の幅の N% に（縦横比は保つ）。scale2ref では iw が基準（元の映像）、mdar が透かしの縦横比。
      // 敷き詰めは、元の映像と同じ縦横比で作ったシートを全面に重ねる
      tile ? `[wm0][0:V:0]scale2ref=w='iw':h='ih'[wm][base]`
        : `[wm0][0:V:0]scale2ref=w='iw*${(Number(o.wmSize) || 15) / 100}':h='ow/mdar'[wm][base]`,
      // 画像は RGB のまま合成する（既定の yuv420 だと、元の画像の細い色がにじむ）
      `[base][wm]overlay=x='${x}':y='${y}'${image ? ':format=rgb' : `,${EVEN},format=yuv420p`}[v]`,
    ].join(';');
    return ['-filter_complex', fc, ...finishVisual(o, info)];
  },
};

// ウォーターマークの画像（透過 PNG）をブラウザで作る。文字・画像・画像と文字の組み合わせ
async function makeWatermark(o) {
  const parts = [];
  if (o.wmKind === 'image' || o.wmKind === 'both') {
    const file = el.wmImage.files[0];
    if (!file) throw new LocalizedError('err.wmNoImage');
    if (file.size > 20 * 1024 * 1024) throw new LocalizedError('err.wmBadImage');
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new LocalizedError('err.wmBadImage'); }
    parts.push(bmp);
  }
  if (o.wmKind !== 'image') {
    const text = String(o.wmText || '').trim();
    if (!text) throw new LocalizedError('err.wmNoText');
    parts.push(drawWmText(text, WM_FONTS[o.wmFont] || WM_FONTS.gothic, COLOR_RE.test(o.wmColor || '') ? o.wmColor : '#ffffff'));
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (parts.length === 1) {
    // 大きすぎる画像は縮める（重ねるときは動画の幅に合わせて縮めるので、これで十分）
    const src = parts[0];
    const k = Math.min(1, 2048 / Math.max(src.width, src.height));
    canvas.width = Math.max(1, Math.round(src.width * k));
    canvas.height = Math.max(1, Math.round(src.height * k));
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  } else {
    // 画像と文字：ロゴを文字の高さにそろえて左に、文字を右に並べる
    const [logo, label] = parts;
    const h = label.height;
    const lw = Math.round((logo.width * h) / logo.height);
    const gap = Math.round(h * 0.15);
    canvas.width = Math.min(8192, lw + gap + label.width);
    canvas.height = h;
    ctx.drawImage(logo, 0, 0, lw, h);
    ctx.drawImage(label, lw + gap, 0);
  }
  parts[0].close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new LocalizedError('err.imageEncode');
  return blob;
}

// 文字の透かし：指定の色の文字に、色に合わせて黒か白の縁取り（明るい映像でも暗い映像でも読めるように）
function drawWmText(text, family, color) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  // canvas の幅の上限（8192px）に収まるよう、長い文字は小さく描く（重ねるときは幅の割合で拡大・縮小するので見た目は同じ）
  let px = 160;
  ctx.font = `bold ${px}px ${family}`;
  const w0 = ctx.measureText(text).width;
  if (w0 > 7600) px = Math.max(16, Math.floor((px * 7600) / w0));
  const font = `bold ${px}px ${family}`;
  ctx.font = font;
  const pad = Math.round(px * 0.12);
  canvas.width = Math.min(8192, Math.ceil(ctx.measureText(text).width) + pad * 2);
  canvas.height = Math.round(px * 1.3) + pad * 2;
  ctx.font = font;   // 大きさを変えると設定が消えるので付け直す
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.round(px * 0.1);
  const n = parseInt(color.slice(1), 16);
  const light = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 140;
  ctx.strokeStyle = light ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.75)';
  ctx.strokeText(text, pad, canvas.height / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, pad, canvas.height / 2);
  return canvas;
}

// 敷き詰め用のシート：W×H（元の映像と同じ縦横比）に、透かしを斜めに繰り返し並べる。
// 透かし 1 つの幅は W の size%。重ねるときに元の映像の大きさへ拡大・縮小する
async function makeTileSheet(markBlob, W, H, size) {
  const k = Math.min(1, 1920 / Math.max(W, H));
  const cw = Math.max(16, Math.round(W * k)), ch = Math.max(16, Math.round(H * k));
  const mark = await createImageBitmap(markBlob);
  const mw = (cw * (Number(size) || 15)) / 100;
  const mh = (mw * mark.height) / mark.width;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.translate(cw / 2, ch / 2);
  ctx.rotate(-Math.PI / 6);
  const stepX = mw * 1.6, stepY = Math.max(mh * 3, mw * 0.5);
  const r = Math.hypot(cw, ch) / 2 + mw;
  for (let y = -r, row = 0; y < r; y += stepY, row++) {
    for (let x = -r + (row % 2 ? stepX / 2 : 0); x < r; x += stepX) ctx.drawImage(mark, x - mw / 2, y - mh / 2, mw, mh);
  }
  mark.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new LocalizedError('err.imageEncode');
  return blob;
}

// --- 画面を切り抜く --------------------------------------------------------------
// 縦横比を決め、その比でいちばん大きく取れる枠を「大きさ」の割合に縮め、空いている幅・高さの FX・FY の位置で切り抜く
const CROP_ASPECTS = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9, '4:3': 4 / 3, '3:4': 3 / 4 };
const CROP_SCALES = ['100', '90', '80', '70', '60', '50'];
function cropRect(W, H, aspect, scale, fx, fy) {
  const a = CROP_ASPECTS[aspect] || 1;
  const k = (Number(scale) || 100) / 100;
  const w = Math.min(W, H * a) * k, h = Math.min(H, W / a) * k;
  return [w, h, (W - w) * fx, (H - h) * fy];
}
const CROP = {
  id: 'q-crop', icon: 'crop', label: '@q-crop.label', desc: '@q-crop.desc', video: true,
  ext: null, mime: '', opts: ['trim', 'crop', 'crf', 'abr', 'mute'],
  defaults: { crf: '23', abr: '160k', mute: false },
  preview: 'crop', ...KEEP_IMAGE,
  args: (o, info) => {
    const a = CROP_ASPECTS[o.cropAspect] || 1;
    const k = (Number(o.cropScale) || 100) / 100;
    const fx = (Number(o.cropX) || 0) / 1000, fy = (Number(o.cropY) || 0) / 1000;
    // 縦横は偶数にそろえる（H.264 の制約）。位置は空いている幅・高さに対する割合
    const crop = `crop=w='trunc(min(iw,ih*${a})*${k}/2)*2':h='trunc(min(ih,iw/${a})*${k}/2)*2':x='(iw-ow)*${fx}':y='(ih-oh)*${fy}'`;
    return ['-filter_complex', `[0:V:0]${crop}${info.outExt !== 'mp4' ? '' : ',format=yuv420p'}[v]`, ...finishVisual(o, info)];
  },
};

// 映像をそのまま MP4 に入れられるなら再エンコードしない（速く、画質も落ちない）。入れられなければ H.264 に
const MP4_VIDEO_COPY = ['h264', 'hevc', 'av1', 'vp9', 'mpeg4'];
const videoCopyOrEncode = (info, crf = 23) => (MP4_VIDEO_COPY.includes(info.videoCodec)
  ? ['-c:v', 'copy', ...(info.videoCodec === 'hevc' ? ['-tag:v', 'hvc1'] : [])]
  : ['-vf', EVEN, ...x264(crf)]);
const MP4_AUDIO_COPY = ['aac', 'mp3', 'alac'];

// --- 音声を差し替える・BGM を入れる -------------------------------------------------
const BGM_VOLUMES = ['100', '70', '50', '30', '20', '10'];
const AUDIO_SWAP = {
  id: 'q-audio', icon: 'audio-lines', label: '@q-audio.label', desc: '@q-audio.desc', video: true,
  ext: 'mp4', mime: 'video/mp4', opts: ['bgm', 'abr'], defaults: { abr: '192k' },
  extraInput: true, extraFile: 'audio',
  // 繰り返すときは、差し替える音声を無限に繰り返して入力し、動画の長さで切る
  extraPre: (o) => (o.bgmLoop ? ['-stream_loop', '-1'] : []),
  args: (o, info) => {
    const vol = (Number(o.bgmVolume) || 100) / 100;
    // 元の音声と重ねる（元の音声がなければ差し替えと同じ）／差し替える。どちらも動画の長さに合わせる
    const fc = o.audioMode === 'mix' && info.hasAudio
      // 元の音声が映像より短くても切れないよう、元の音声も無音で伸ばしてから重ねる（長さは -shortest で映像に合わせる）
      ? `[0:a:0]apad[o];[1:a:0]volume=${vol}[b];[o][b]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`
      : `[1:a:0]volume=${vol},apad[a]`;
    return ['-filter_complex', fc, '-map', '0:V:0', '-map', '[a]', ...videoCopyOrEncode(info), '-c:a', 'aac', '-b:a', o.abr,
      '-shortest', '-movflags', '+faststart'];
  },
};

// --- 字幕を入れる -------------------------------------------------------------------
// 字幕ファイル（SRT / WebVTT）を読み、「字幕として追加」（あとで表示・非表示を切り替えられる）か「焼き込み」にする。
// 焼き込みは、字幕をブラウザで透過 PNG にして（日本語も端末のフォントで描ける）、場面ごとに重ねる
const SUB_SIZES = { s: 0.045, m: 0.06, l: 0.075 };
let subsSeq = 0;
const SUBS = {
  id: 'q-subs', icon: 'captions', label: '@q-subs.label', desc: '@q-subs.desc', video: true,
  ext: 'mp4', mime: 'video/mp4', opts: ['subs', 'crf', 'abr'], defaults: { crf: '23', abr: '160k' },
  extraInput: true,
  extraPre: (o) => (o.subMode === 'burn' ? ['-f', 'concat'] : []),
  prepare: async (ff, job, o, info) => {
    // 試行ごとに別のフォルダにする（再試行のとき、前の試行のフォルダと重ならないように）
    const dir = `/subs${job.id}_${++subsSeq}`;
    await ff.createDir(dir);
    if (o.subMode !== 'burn') {
      info.extraPath = `${dir}/subs.srt`;
      await ff.writeFile(info.extraPath, new TextEncoder().encode(toSrt(o.subCues)));
      return;
    }
    if (!info.width || !info.height) throw new LocalizedError('err.noVideo');
    info.extraPath = `${dir}/list.txt`;
    await ff.writeFile(info.extraPath, new TextEncoder().encode(await writeSubImages(ff, dir, o.subCues, info.width, info.height, o.subSize)));
  },
  args: (o, info) => {
    const audio = info.hasAudio
      ? ['-map', '0:a:0', ...(MP4_AUDIO_COPY.includes(info.audioCodec) ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', o.abr])] : [];
    if (o.subMode !== 'burn') {
      return ['-map', '0:V:0', ...audio, '-map', '1:0', ...videoCopyOrEncode(info, o.crf), '-c:s', 'mov_text', '-movflags', '+faststart'];
    }
    // 字幕の画像は長辺 1920px までに縮めて描いているので、元の映像の大きさに広げてから重ねる
    return ['-filter_complex', `[1:v][0:V:0]scale2ref=w='iw':h='ih'[s][b];[b][s]overlay=eof_action=pass:format=auto,${EVEN},format=yuv420p[v]`,
      '-map', '[v]', ...audio, ...x264(o.crf), '-movflags', '+faststart'];
  },
};

// SRT / WebVTT を読む。文字コードは UTF-8、だめなら Shift_JIS（日本語の古い字幕ファイル）
async function readSubtitles(file) {
  if (!file) throw new LocalizedError('err.subNoFile');
  if (file.size > 5 * 1024 * 1024) throw new LocalizedError('err.subBad');
  const buf = await file.arrayBuffer();
  // 先頭の BOM で UTF-16（メモ帳の「Unicode」）を見分け、なければ UTF-8、だめなら Shift_JIS
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  let text;
  if (head[0] === 0xff && head[1] === 0xfe) text = new TextDecoder('utf-16le').decode(buf);
  else if (head[0] === 0xfe && head[1] === 0xff) text = new TextDecoder('utf-16be').decode(buf);
  else {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); }
  }
  const cues = parseSubtitles(text);
  if (!cues.length) throw new LocalizedError('err.subBad');
  return cues;
}
const SUB_TIME = /((?:\d+:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[,.]\d{1,3})/;
function subSec(s) {
  const [hms, ms] = s.replace(',', '.').split('.');
  const p = hms.split(':').map(Number);
  while (p.length < 3) p.unshift(0);
  return p[0] * 3600 + p[1] * 60 + p[2] + Number(`0.${ms || 0}`);
}
function parseSubtitles(text) {
  const cues = [];
  const blocks = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const b of blocks) {
    const lines = b.split('\n');
    const i = lines.findIndex((l) => SUB_TIME.test(l));
    if (i < 0) continue;
    const m = lines[i].match(SUB_TIME);
    const start = subSec(m[1]), end = subSec(m[2]);
    // 書式タグ（<i> など）と ASS の指定（{\an8} など）、制御文字は外す
    // タグらしいもの（<i> </b> <c.red> <v 話者> <00:00:01.000>）だけを外す（「a < b」のような本文は残す）。そのあと文字参照を戻す
    const body = decodeEntities(lines.slice(i + 1).join('\n')
      .replace(/<\/?[a-zA-Z][^<>\n]*>|<\d{1,2}:[\d:.]+>/g, '').replace(/\{\\[^}]*\}/g, ''))
      .replace(CONTROL_CHARS_G, (c) => (c === '\n' ? c : '')).trim();
    if (body && end > start) cues.push({ start, end, text: body.slice(0, 500) });
    if (cues.length >= 5000) break;
  }
  return cues.sort((a, b) => a.start - b.start);
}
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
function decodeEntities(t) {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}
function toSrt(cues) {
  const ts = (t) => {
    const ms = Math.round(t * 1000);
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
}

// 焼き込み用：字幕が切り替わる区間ごとに、表示中の字幕を描いた透過 PNG を作り、concat 用の一覧を返す
async function writeSubImages(ff, dir, cues, W, H, size) {
  const k = Math.min(1, 1920 / Math.max(W, H));   // 大きい動画は縮めて描き、重ねるときに拡大する（文字なので十分）
  const cw = Math.max(16, Math.round(W * k)), ch = Math.max(16, Math.round(H * k));
  const times = [...new Set(cues.flatMap((c) => [c.start, c.end]))].sort((a, b) => a - b);
  const cache = new Map();
  const entries = [];
  const blank = 'blank.png';
  await ff.writeFile(`${dir}/${blank}`, await subImage('', cw, ch, size));
  let t = 0;
  for (let i = 0; i < times.length; i++) {
    const a = times[i], b = times[i + 1];
    if (a > t) { entries.push([blank, a - t]); t = a; }
    if (b == null) break;
    const text = cues.filter((c) => c.start <= a && c.end >= b).map((c) => c.text).join('\n');
    let name = blank;
    if (text) {
      name = cache.get(text);
      if (!name) {
        name = `c${cache.size + 1}.png`;
        cache.set(text, name);
        await ff.writeFile(`${dir}/${name}`, await subImage(text, cw, ch, size));
      }
    }
    entries.push([name, b - a]);
    t = b;
  }
  entries.push([blank, 1]);
  // 1 枚の画像を指定の長さだけ表示する（concat の duration）
  return `ffconcat version 1.0\n${entries.map(([n, d]) => `file ${n}\nduration ${d.toFixed(3)}\n`).join('')}file ${blank}\n`;
}
async function subImage(text, W, H, size) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (text) {
    const px = Math.max(12, Math.round(H * (SUB_SIZES[size] || SUB_SIZES.m)));
    ctx.font = `bold ${px}px ${WM_FONTS.gothic}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, px * 0.18);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.fillStyle = '#fff';
    // 長い行は幅の 9 割で折り返す（日本語は文字ごと、英語は単語ごと）
    const lines = [];
    for (const raw of text.split('\n')) {
      let line = '';
      for (const ch of raw.match(/[\x21-\x7e]+|\s|./gu) || []) {
        if (line && ctx.measureText(line + ch).width > W * 0.9) { lines.push(line.trimEnd()); line = ch.trimStart(); }
        else line += ch;
      }
      lines.push(line);
    }
    const lh = px * 1.25;
    const bottom = H * 0.95;
    lines.forEach((l, i) => {
      const y = bottom - (lines.length - 1 - i) * lh;
      ctx.strokeText(l, W / 2, y);
      ctx.fillText(l, W / 2, y);
    });
  }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new LocalizedError('err.imageEncode');
  return new Uint8Array(await blob.arrayBuffer());
}

// --- つなげる（結合） ------------------------------------------------------------------
// キューのファイルを上から順に 1 本にする。大きさとフレームレートは最初の動画に合わせ、足りない分は黒い余白、
// 音声のないファイルは無音、映像のないファイルは黒い画面にする。全部が音声だけなら MP3 にする
const COMBINE = {
  id: 'q-concat', icon: 'combine', label: '@q-concat.label', desc: '@q-concat.desc',
  ext: 'mp4', mime: 'video/mp4', opts: ['concat', 'crf', 'abr'], defaults: { crf: '23', abr: '192k' },
  combine: true,
};

// --- iPhone の写真（HEIC）を JPEG に ------------------------------------------------
// ffmpeg.wasm（5.1）は HEIC を読めないので、ブラウザで読む。Safari などブラウザが読めればそれを、
// 読めなければ libheif（vendor/libheif、LGPL-3.0）で読む。JPEG にするときに位置情報などの撮影情報は残らない
const HEIC = {
  id: 'q-heic', icon: 'file-image', label: '@q-heic.label', desc: '@q-heic.desc',
  ext: 'jpg', mime: 'image/jpeg', opts: ['imgq'], defaults: { imgQuality: '90' },
  browser: async (file, o) => {
    const src = await decodeHeic(file);
    try {
      const q = (Number(o.imgQuality) || 90) / 100;
      // まず元の大きさで。端末の canvas の上限（iPhone の Safari は約 1,670 万画素）を超えて失敗したら、上限に収めて作り直す
      const blob = (await encodeJpeg(src, 1, q)) || (await encodeJpeg(src, Math.min(1, Math.sqrt(16_000_000 / (src.width * src.height))), q));
      if (!blob) throw new LocalizedError('err.heicTooLarge');
      return blob;
    } finally {
      src.close?.();
    }
  },
};

async function encodeJpeg(src, k, q) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(src.width * k));
  canvas.height = Math.max(1, Math.round(src.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try { ctx.drawImage(src, 0, 0, canvas.width, canvas.height); } catch { return null; }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
  canvas.width = canvas.height = 0;   // メモリをすぐ返す
  return blob;
}

async function decodeHeic(file) {
  // ブラウザが読める形式なら、そのまま（向きの情報も反映される）
  try { return await createImageBitmap(file); } catch { /* 読めない → libheif */ }
  const lib = await loadLibheif();
  // デコーダーは使い回す（次の decode で前のファイルの領域が解放される。毎回作ると wasm のメモリに溜まっていく）
  heifDecoder ||= new lib.HeifDecoder();
  const decoder = heifDecoder;
  let images;
  try { images = decoder.decode(new Uint8Array(await file.arrayBuffer())); } catch { images = null; }
  if (!images?.length) throw new LocalizedError('err.heicBad');
  try {
    // 1 枚目（主画像）を使う。回転・反転の指定は libheif が反映する
    const img = images[0];
    const w = img.get_width(), h = img.get_height();
    // 元の大きさの canvas は作らず、画素データから直接 ImageBitmap にする（大きい写真でも canvas の上限に当たらない）
    const data = new ImageData(w, h);
    await new Promise((resolve, reject) => img.display(data, (d) => (d ? resolve() : reject(new LocalizedError('err.heicBad')))));
    return await createImageBitmap(data);
  } finally {
    for (const img of images) img.free?.();
  }
}

// libheif は使うときに初めて読み込む（約 1.5MB）。wasm は自分で取得して渡す
let heifPromise = null;
let heifDecoder = null;
function loadLibheif() {
  heifPromise ||= (async () => {
    const base = new URL('./vendor/libheif/', import.meta.url);
    const [wasmBinary] = await Promise.all([
      fetch(new URL('libheif.wasm', base)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}: libheif.wasm`); return r.arrayBuffer(); }),
      new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = new URL('libheif.js', base).href;
        sc.onload = resolve;
        sc.onerror = () => reject(new Error('libheif.js'));
        document.head.appendChild(sc);
      }),
    ]);
    return new Promise((resolve, reject) => {
      const mod = globalThis.libheif({
        wasmBinary,
        onRuntimeInitialized: () => setTimeout(() => resolve(mod)),
        onAbort: (e) => reject(new Error(`libheif: ${e}`)),
      });
    });
  })().catch((e) => { heifPromise = null; throw e; });
  return heifPromise;
}

QUICK.splice(1, 0, SPLIT, ADJUST);   // 「MP4に変換」の次に表示
QUICK.push(COMBINE, CROP, AUDIO_SWAP, SUBS, WATERMARK, HEIC);
const ALL = [...QUICK, ...FORMATS];
// 「撮影情報（メタデータ）を削除」はカスタム以外のすべてで使える
for (const p of ALL) if (p.id !== 'custom' && !p.browser) p.opts.push('meta');
for (const p of ALL) if (p.fast) p.opts.push('fast');
const PRESET_INDEX = Object.fromEntries(ALL.map((p) => [p.id, p]));
const byId = (id) => (typeof id === 'string' && own(PRESET_INDEX, id) ? PRESET_INDEX[id] : undefined);

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const el = {
  engine: $('engine'), engineText: $('engineText'), engineRetry: $('engineRetry'), engineBar: $('engineBar'),
  drop: $('drop'), fileInput: $('fileInput'),
  tabs: document.querySelectorAll('.tab'), quick: $('quickList'), formats: $('formatList'),
  my: $('myList'), myEmpty: $('myEmpty'), selected: $('selectedName'),
  save: $('saveMyBtn'), exportBtn: $('exportBtn'), importBtn: $('importBtn'), importInput: $('importInput'),
  crfOut: $('crfOut'),
  fast: $('optFast'),
  wmImage: $('optWmImage'), audioFile: $('optAudioFile'), subFile: $('optSubFile'),
  pvEmpty: $('pvEmpty'), pvFile: $('pvFile'), pvStage: $('pvStage'), pvVideo: $('pvVideo'),
  pvImg: $('pvImg'), wmMark: $('wmMark'), cropBox: $('cropBox'), pvSeekRow: $('pvSeekRow'), pvSeek: $('pvSeek'), pvTime: $('pvTime'), pvNoPlay: $('pvNoPlay'),
  run: $('runBtn'), cancel: $('cancelBtn'), srStatus: $('srStatus'), clear: $('clearBtn'), queue: $('queue'), log: $('log'),
};
// オプション欄（キー → input 要素）
const FIELDS = {
  start: $('optStart'), end: $('optEnd'), width: $('optWidth'), crf: $('optCrf'), fps: $('optFps'),
  abr: $('optAbr'), mute: $('optMute'), target: $('optTarget'), custom: $('optCustom'), customExt: $('optCustomExt'),
  splitBy: $('optSplitBy'), splitTime: $('optSplitTime'), splitCount: $('optSplitCount'), splitExact: $('optSplitExact'),
  stillBy: $('optStillBy'), stillEvery: $('optStillEvery'), stillFrames: $('optStillFrames'),
  rotate: $('optRotate'), speed: $('optSpeed'), volume: $('optVolume'), stripMeta: $('optStripMeta'),
  wmKind: $('optWmKind'), wmText: $('optWmText'), wmPos: $('optWmPos'), wmSize: $('optWmSize'), wmOpacity: $('optWmOpacity'),
  wmX: $('optWmX'), wmY: $('optWmY'), wmFont: $('optWmFont'), wmColor: $('optWmColor'),
  cropAspect: $('optCropAspect'), cropScale: $('optCropScale'), cropX: $('optCropX'), cropY: $('optCropY'),
  audioMode: $('optAudioMode'), bgmVolume: $('optBgmVolume'), bgmLoop: $('optBgmLoop'), subMode: $('optSubMode'), subSize: $('optSubSize'),
  longEdge: $('optLongEdge'), vfps: $('optVfps'), imgQuality: $('optImgQ'),
};
const FIELD_DEFAULTS = {};
for (const [k, input] of Object.entries(FIELDS)) {
  FIELD_DEFAULTS[k] = input.type === 'checkbox' ? input.checked : input.value;
}

// ---------------------------------------------------------------------------
// 保存（localStorage）
// ---------------------------------------------------------------------------

// オプション欄の表示名（エラーの案内で内部のキー名を見せないため）
const FIELD_LABEL_KEYS = { longEdge: 'opt.long', imgQuality: 'opt.imgq', custom: 'custom.label' };   // ほかは opt.<キー>
function fieldLabel(k) {
  const key = FIELD_LABEL_KEYS[k] || `opt.${k}`;
  const label = t(key);
  return label === key ? k : label;
}
function getFieldValues() {
  const v = {};
  for (const [k, input] of Object.entries(FIELDS)) v[k] = input.type === 'checkbox' ? input.checked : input.value;
  return v;
}
function setFieldValues(values) {
  if (!values || typeof values !== 'object') return;
  for (const [k, input] of Object.entries(FIELDS)) {
    if (!(k in values)) continue;
    if (input.type === 'checkbox') input.checked = !!values[k];
    else input.value = String(values[k]);
  }
  el.crfOut.textContent = FIELDS.crf.value;
}

let myPresets = [];   // 起動時に読み込む（検証用の定数が定義された後）
let selection = { preset: 'q-mp4', my: null };   // my: マイプリセットの id
let tab = 'quick';

function saveState() {
  store.set('state', { selection, tab, fields: getFieldValues() });
}

// ---------------------------------------------------------------------------
// プリセット UI
// ---------------------------------------------------------------------------
function renderQuick() {
  el.quick.innerHTML = '';
  for (const p of QUICK) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'card';
    b.setAttribute('role', 'radio');
    b.dataset.id = p.id;
    b.innerHTML = '<span class="card-icon" aria-hidden="true"></span><span class="card-body"><b></b><small></small></span>';
    b.querySelector('.card-icon').dataset.icon = p.icon;
    b.querySelector('b').textContent = tr(p.label);
    b.querySelector('small').textContent = tr(p.desc);
    b.addEventListener('click', () => select(p.id, null, true));
    el.quick.appendChild(b);
  }
}

function renderFormats() {
  el.formats.innerHTML = '';
  for (const g of [...new Set(FORMATS.map((p) => p.group))]) {
    const box = document.createElement('div');
    box.className = 'preset-group';
    box.innerHTML = '<h3></h3><div class="chips"></div>';
    box.querySelector('h3').textContent = tr(g);
    for (const p of FORMATS.filter((x) => x.group === g)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.setAttribute('role', 'radio');
      b.dataset.id = p.id;
      b.innerHTML = '<span></span><small></small>';
      b.querySelector('span').textContent = tr(p.label);
      b.querySelector('small').textContent = tr(p.sub);
      b.addEventListener('click', () => select(p.id, null, false));
      box.querySelector('.chips').appendChild(b);
    }
    el.formats.appendChild(box);
  }
}

function renderMy() {
  el.my.innerHTML = '';
  el.myEmpty.hidden = myPresets.length > 0;
  for (const m of myPresets) {
    const li = document.createElement('li');
    li.className = 'my-item';
    li.dataset.id = m.id;
    li.innerHTML = '<button type="button" class="my-apply" role="radio"><b></b><small></small></button><button type="button" class="my-del icon-only" data-icon="x"></button>';
    li.querySelector('.my-del').title = t('my.delete');
    li.querySelector('.my-del').setAttribute('aria-label', t('my.delete'));
    li.querySelector('b').textContent = m.name;
    const base = byId(m.preset);
    li.querySelector('small').textContent = base ? (base.group ? `${tr(base.group)} / ${tr(base.label)}` : tr(base.label)) : m.preset;
    li.querySelector('.my-apply').addEventListener('click', () => {
      setFieldValues({ ...FIELD_DEFAULTS, ...m.options });
      select(m.preset, m.id, false);
    });
    li.querySelector('.my-del').addEventListener('click', () => {
      if (!confirm(t('my.confirmDelete', { name: m.name }))) return;
      const previous = clone(myPresets);
      myPresets = myPresets.filter((x) => x.id !== m.id);
      if (!persistMyPresets(previous)) return;
      if (selection.my === m.id) selection.my = null;
      renderMy();
      updateSelectionUI();
    });
    el.my.appendChild(li);
  }
  updateSelectionUI();
}

function showTab(name) {
  tab = name;
  for (const tb of el.tabs) {
    tb.setAttribute('aria-selected', String(tb.dataset.tab === name));
    tb.tabIndex = tb.dataset.tab === name ? 0 : -1;   // Tab キーでは選択中のタブにだけ止まり、タブ間は矢印キーで移る
  }
  for (const pnl of document.querySelectorAll('.tab-panel')) pnl.hidden = pnl.dataset.tab !== name;
  saveState();
}
for (const tb of el.tabs) tb.addEventListener('click', () => showTab(tb.dataset.tab));
// タブの矢印キー操作（←→ で隣へ、Home／End で端へ。移った先をそのまま開く）
el.tabs[0].parentElement.addEventListener('keydown', (e) => {
  const tabs = [...el.tabs];
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  const tb = tabs[(next + tabs.length) % tabs.length];
  showTab(tb.dataset.tab);
  tb.focus();
});

function select(presetId, myId, applyDefaults) {
  const p = byId(presetId) || QUICK[0];
  selection = { preset: p.id, my: myId };
  // プリセットを選び直したら、メタデータ削除はそのプリセットの初期値（SNS投稿用だけオン）に戻す
  if (applyDefaults) setFieldValues({ stripMeta: false, ...p.defaults });
  updateSelectionUI();
  saveState();
}

function updateSelectionUI() {
  const p = byId(selection.preset) || QUICK[0];
  for (const b of document.querySelectorAll('.card, .chip')) {
    b.setAttribute('aria-checked', String(!selection.my && b.dataset.id === p.id));
  }
  for (const li of el.my.querySelectorAll('.my-item')) {
    li.querySelector('.my-apply').setAttribute('aria-checked', String(li.dataset.id === selection.my));
  }
  for (const f of document.querySelectorAll('.field[data-for]')) {
    f.hidden = !f.dataset.for.split(' ').some((k) => p.opts.includes(k)) || (f.dataset.split && f.dataset.split !== FIELDS.splitBy.value)
      || (f.dataset.still && !f.dataset.still.split(' ').includes(FIELDS.stillBy.value))
      || (f.dataset.wm && !f.dataset.wm.split(' ').includes(FIELDS.wmKind.value))
      || (f.dataset.for === 'fast' && !fastOK);
  }
  FIELDS.width.placeholder = p.id === 'gif' || p.id === 'q-gif' ? '480' : t('opt.width.ph');
  // 解像度の「自動」はサイズ指定圧縮のときだけ選べる
  const autoOpt = FIELDS.longEdge.querySelector('option[value="auto"]');
  autoOpt.hidden = autoOpt.disabled = p.id !== 'q-size';
  if (autoOpt.hidden && FIELDS.longEdge.value === 'auto') FIELDS.longEdge.value = '';
  const my = myPresets.find((m) => m.id === selection.my);
  el.selected.textContent = my ? t('selected.my', { name: my.name }) : (p.icon ? tr(p.label) : `${tr(p.label)} (${tr(p.sub)})`);
  if (p.preview) { refreshPreview(); scheduleWmMark(0); }
  el.queue.classList.toggle('reorder', !!p.combine);
  // HEIC からほかのプリセットに切り替えたら、そこで初めてエンジンを読み込む
  if (!p.browser && jobs.length && !ffmpeg && !loading && !running) loadEngine().catch((e) => appendLog(`!! engine: ${e?.message || e}`));
  updateRunButton();
}

// ---------------------------------------------------------------------------
// プレビュー（ウォーターマーク・切り抜き）：キューのファイルを表示し、作業者が選んだ場面に重ねて見せる。
// 透かし・切り抜き枠は、変換と同じ大きさ・位置の計算で置く。
// ドラッグ（または矢印キー）で動かすと、位置は空いている幅・高さに対する割合（0〜1000）で保存する
// ---------------------------------------------------------------------------
const pv = { job: null, mediaUrl: null, markUrl: null, markBlob: null, timer: 0, seq: 0 };
const isImageFile = (f) => (f.type || '').startsWith('image/') || !!WM_IMAGE_OUT[extOf(f.name)];
const isVideoFile = (f) => (f.type || '').startsWith('video/') || VIDEO_EXTS.includes(extOf(f.name));
const pvMode = () => byId(selection.preset)?.preview || null;
const pvMedia = () => (el.pvImg.hidden ? el.pvVideo : el.pvImg);

function refreshPreview() {
  const mode = pvMode();
  if (!mode) return;
  for (const s of document.querySelectorAll('[data-pv]')) s.hidden = s.dataset.pv !== mode;
  const list = jobs.filter((j) => isImageFile(j.file) || isVideoFile(j.file));
  // ファイルが複数あれば、どれで確かめるか選べるようにする
  el.pvFile.hidden = list.length < 2;
  el.pvFile.replaceChildren(...list.map((j) => {
    const opt = document.createElement('option');
    opt.value = String(j.id);
    opt.textContent = j.file.name;
    return opt;
  }));
  const job = list.find((j) => j === pv.job) || list[0] || null;
  if (job) el.pvFile.value = String(job.id);
  el.pvEmpty.hidden = !!job;
  if (job !== pv.job) showPreviewMedia(job);
  layoutPreview();
}
el.pvFile.addEventListener('change', () => {
  showPreviewMedia(jobs.find((j) => String(j.id) === el.pvFile.value) || null);
});

function showPreviewMedia(job) {
  pv.job = job;
  if (pv.mediaUrl) URL.revokeObjectURL(pv.mediaUrl);
  pv.mediaUrl = null;
  el.pvVideo.removeAttribute('src');
  el.pvImg.removeAttribute('src');
  el.pvStage.hidden = el.pvVideo.hidden = el.pvImg.hidden = el.pvSeekRow.hidden = el.pvNoPlay.hidden = true;
  if (!job) return;
  pv.mediaUrl = URL.createObjectURL(job.file);
  const media = isImageFile(job.file) ? el.pvImg : el.pvVideo;
  const shown = () => { if (pv.job !== job) return; el.pvStage.hidden = media.hidden = false; layoutPreview(); scheduleWmMark(0); };
  const failed = () => { if (pv.job !== job) return; el.pvStage.hidden = true; el.pvSeekRow.hidden = true; el.pvNoPlay.hidden = false; };
  if (media === el.pvImg) {
    el.pvImg.onload = shown;
    el.pvImg.onerror = failed;
    el.pvImg.src = pv.mediaUrl;
    return;
  }
  el.pvVideo.onerror = failed;
  el.pvVideo.onloadedmetadata = () => {
    if (pv.job !== job) return;
    if (!el.pvVideo.videoWidth) { failed(); return; }   // 映像のないファイル
    // 長さの書かれていない WebM（ブラウザの録画）は場面を選べないので、最初の場面で確かめる
    if (!Number.isFinite(el.pvVideo.duration) || el.pvVideo.duration <= 0) {
      if (el.pvVideo.readyState >= 2) shown(); else el.pvVideo.onloadeddata = shown;
      return;
    }
    el.pvSeekRow.hidden = false;
    // 最初のフレームは黒や真っ白のことが多いので、少し進んだ場面から始める（作業者がスライダーで選び直せる）
    seekPreview(Number(el.pvSeek.value));
  };
  el.pvVideo.onseeked = shown;
  el.pvVideo.src = pv.mediaUrl;
}

function seekPreview(v) {
  const d = el.pvVideo.duration;
  if (!Number.isFinite(d) || d <= 0) return;
  const tm = Math.min(d - 0.001, (d * v) / 1000);
  el.pvVideo.currentTime = Math.max(0, tm);
  const m = Math.floor(tm / 60);
  el.pvTime.textContent = `${m}:${(tm - m * 60).toFixed(1).padStart(4, '0')}`;
}
el.pvSeek.addEventListener('input', () => seekPreview(Number(el.pvSeek.value)));

// 透かしの画像を作り直す（文字の入力中は間引く）
function scheduleWmMark(delay) {
  clearTimeout(pv.timer);
  pv.timer = setTimeout(updateWmMark, delay);
}
async function updateWmMark() {
  if (pvMode() !== 'wm') return;
  const seq = ++pv.seq;
  let blob = null;
  const o = readWmOptions();
  try {
    blob = await makeWatermark(o);
    // 敷き詰めは、表示している映像と同じ縦横比のシートにして重ねる
    const media = pvMedia();
    if (o.wmPos === 'tile' && media.clientWidth) blob = await makeTileSheet(blob, media.clientWidth, media.clientHeight, o.wmSize);
  } catch { /* 文字が空・画像が未選択：透かしは出さない */ }
  if (seq !== pv.seq) return;   // その間に設定が変わった
  if (pv.markUrl) URL.revokeObjectURL(pv.markUrl);
  pv.markUrl = blob ? URL.createObjectURL(blob) : null;
  el.wmMark.hidden = !blob;
  if (!blob) { el.wmMark.removeAttribute('src'); return; }
  el.wmMark.onload = layoutPreview;
  el.wmMark.src = pv.markUrl;
}
function readWmOptions() {
  const f = getFieldValues();
  return {
    wmKind: f.wmKind, wmText: (cleanOption('wmText', f.wmText) ?? '').trim(), wmFont: cleanOption('wmFont', f.wmFont) || 'gothic',
    wmColor: cleanOption('wmColor', f.wmColor) || '#ffffff', wmPos: f.wmPos, wmSize: f.wmSize,
  };
}

// 透かし・切り抜き枠を、変換と同じ計算で置く（表示の大きさに合わせて縮尺する）
function layoutPreview() {
  const mode = pvMode();
  const media = pvMedia();
  const W = media.clientWidth, H = media.clientHeight;
  el.wmMark.hidden = mode !== 'wm' || !pv.markUrl;
  el.cropBox.hidden = mode !== 'crop' || !W;
  if (!W || !H) return;
  if (mode === 'crop') {
    const [w, h, x, y] = cropRect(W, H, FIELDS.cropAspect.value, FIELDS.cropScale.value, Number(FIELDS.cropX.value) / 1000, Number(FIELDS.cropY.value) / 1000);
    Object.assign(el.cropBox.style, { width: `${w}px`, height: `${h}px`, left: `${x}px`, top: `${y}px` });
    return;
  }
  const nw = el.wmMark.naturalWidth, nh = el.wmMark.naturalHeight;
  if (mode !== 'wm' || !nw || !nh) return;
  const tile = FIELDS.wmPos.value === 'tile';
  el.wmMark.classList.toggle('tile', tile);
  el.wmMark.tabIndex = tile ? -1 : 0;   // 敷き詰めは動かせないので、フォーカスも止めない
  const w = tile ? W : (W * (Number(FIELDS.wmSize.value) || 15)) / 100;
  const h = tile ? H : (w * nh) / nw;
  const [x, y] = tile ? [0, 0] : wmPlace(FIELDS.wmPos.value, W, H, w, h, Number(FIELDS.wmX.value) / 1000, Number(FIELDS.wmY.value) / 1000);
  Object.assign(el.wmMark.style, {
    width: `${w}px`, height: `${h}px`, left: `${x}px`, top: `${y}px`,
    opacity: String((Number(FIELDS.wmOpacity.value) || 100) / 100),
  });
}
new ResizeObserver(() => layoutPreview()).observe(el.pvStage);
for (const k of ['wmSize', 'wmOpacity', 'wmPos', 'cropAspect', 'cropScale']) FIELDS[k].addEventListener('change', layoutPreview);

// 動かした位置を、空いている幅・高さに対する割合（0〜1000）で覚える
function moveOverlay(node, x, y) {
  const media = pvMedia();
  const W = media.clientWidth, H = media.clientHeight;
  const w = node.offsetWidth, h = node.offsetHeight;
  const fx = W > w ? Math.min(1, Math.max(0, x / (W - w))) : 0;
  const fy = H > h ? Math.min(1, Math.max(0, y / (H - h))) : 0;
  if (node === el.wmMark) {
    FIELDS.wmPos.value = 'free';
    FIELDS.wmX.value = String(Math.round(fx * 1000));
    FIELDS.wmY.value = String(Math.round(fy * 1000));
  } else {
    FIELDS.cropX.value = String(Math.round(fx * 1000));
    FIELDS.cropY.value = String(Math.round(fy * 1000));
  }
  layoutPreview();
  // 位置を読み上げる（矢印キーで動かしたとき、どこにあるか分かるように）
  el.srStatus.textContent = t('pv.position', { x: Math.round(fx * 100), y: Math.round(fy * 100) });
}
for (const node of [el.wmMark, el.cropBox]) {
  node.addEventListener('pointerdown', (e) => {
    if (node === el.wmMark && FIELDS.wmPos.value === 'tile') return;   // 敷き詰めは動かさない
    e.preventDefault();
    node.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, left: node.offsetLeft, top: node.offsetTop };
    const move = (ev) => moveOverlay(node, start.left + ev.clientX - start.x, start.top + ev.clientY - start.y);
    const up = () => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', up);
      saveState();
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', up);
  });
  node.addEventListener('keydown', (e) => {
    if (node === el.wmMark && FIELDS.wmPos.value === 'tile') return;
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    moveOverlay(node, node.offsetLeft + d[0], node.offsetTop + d[1]);
    saveState();
  });
}

FIELDS.splitBy.addEventListener('change', () => updateSelectionUI());
FIELDS.stillBy.addEventListener('change', () => updateSelectionUI());
FIELDS.wmKind.addEventListener('change', () => updateSelectionUI());
// ウォーターマークの設定を変えたら、プレビューの透かしを作り直す（文字の入力中は少し待ってから）
for (const k of ['wmKind', 'wmText', 'wmSize', 'wmOpacity', 'wmPos', 'wmFont', 'wmColor']) {
  FIELDS[k].addEventListener(k === 'wmText' || k === 'wmColor' ? 'input' : 'change', () => scheduleWmMark(k === 'wmText' || k === 'wmColor' ? 250 : 0));
}
el.wmImage.addEventListener('change', () => scheduleWmMark(0));
for (const input of Object.values(FIELDS)) {
  input.addEventListener('input', () => { el.crfOut.textContent = FIELDS.crf.value; saveState(); });
  input.addEventListener('change', saveState);
}

// ---------------------------------------------------------------------------
// マイプリセット：保存・エクスポート・インポート
// ---------------------------------------------------------------------------
// structuredClone は古い Safari（15.4 未満）に無いので JSON で複製
const clone = (v) => JSON.parse(JSON.stringify(v));

function newId() {
  return (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
}

const MAX_PRESETS = 200;
const MAX_IMPORT_BYTES = 1024 * 1024;
const ABR_VALUES = ['32k', '48k', '64k', '96k', '128k', '160k', '192k', '256k', '320k'];
// カスタム引数で出力できる拡張子（実行ファイルや HTML などを作らせない）
const CUSTOM_EXTS = [
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'ts', 'mts', 'm2ts', 'flv', 'ogv', '3gp', 'gif', 'apng',
  'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'aiff', 'ac3', 'mka',
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff', 'srt', 'vtt', 'ass',
];
const TIME_RE = /^\d+(\.\d+)?(:\d+(\.\d+)?){0,2}$/;
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi; };

const cleanName = (s) => String(s ?? '').replace(CONTROL_CHARS_G, '').trim().slice(0, 60);

// オプション値を 1 つ検証。正しければ正規化した値、不正なら undefined
function cleanOption(k, v) {
  switch (k) {
    case 'mute': case 'splitExact': case 'stripMeta': return typeof v === 'boolean' ? v : undefined;
    case 'rotate': return typeof v === 'string' && own(ROTATE_FILTERS, v) ? v : undefined;
    case 'speed': return SPEED_VALUES.includes(String(v)) ? String(v) : undefined;
    case 'volume': return typeof v === 'string' && own(VOLUME_FILTERS, v) ? v : undefined;
    case 'splitBy': return v === 'time' || v === 'count' ? v : undefined;
    case 'splitTime': { const s = String(v).trim(); return TIME_RE.test(s) ? s : undefined; }
    case 'splitCount': return intIn(v, 2, 100) ? String(v) : undefined;
    case 'stillBy': return v === 'one' || v === 'time' || v === 'frames' ? v : undefined;
    case 'stillEvery': { const s = String(v).trim(); return TIME_RE.test(s) ? s : undefined; }
    case 'stillFrames': return intIn(v, 1, 100000) ? String(v) : undefined;
    case 'start': case 'end': { const s = String(v).trim(); return s === '' || TIME_RE.test(s) ? s : undefined; }
    case 'width': return v === '' || intIn(v, 16, 8192) ? String(v) : undefined;
    case 'crf': return intIn(v, 18, 36) ? String(v) : undefined;
    case 'fps': return intIn(v, 1, 60) ? String(v) : undefined;
    case 'target': return intIn(v, 1, 4096) ? String(v) : undefined;
    case 'abr': return ABR_VALUES.includes(v) ? v : undefined;
    case 'longEdge': return v === '' || v === 'auto' || LONG_EDGES.includes(String(v)) ? String(v) : undefined;
    case 'vfps': return v === '' || VFPS_VALUES.includes(String(v)) ? String(v) : undefined;
    case 'imgQuality': return intIn(v, 1, 100) ? String(v) : undefined;
    case 'wmKind': return v === 'text' || v === 'image' || v === 'both' ? v : undefined;
    case 'wmText': { if (typeof v !== 'string') return undefined; const s = v.replace(CONTROL_CHARS_G, ''); return s.length <= WM_TEXT_MAX ? s : undefined; }
    case 'wmPos': return typeof v === 'string' && own(WM_POS, v) ? v : undefined;
    case 'wmSize': return WM_SIZES.includes(String(v)) ? String(v) : undefined;
    case 'wmOpacity': return WM_OPACITY.includes(String(v)) ? String(v) : undefined;
    case 'wmX': case 'wmY': case 'cropX': case 'cropY': return intIn(v, 0, 1000) ? String(v) : undefined;
    case 'wmFont': return typeof v === 'string' && own(WM_FONTS, v) ? v : undefined;
    case 'wmColor': return typeof v === 'string' && COLOR_RE.test(v) ? v.toLowerCase() : undefined;
    case 'cropAspect': return typeof v === 'string' && own(CROP_ASPECTS, v) ? v : undefined;
    case 'cropScale': return CROP_SCALES.includes(String(v)) ? String(v) : undefined;
    case 'audioMode': return v === 'replace' || v === 'mix' ? v : undefined;
    case 'bgmVolume': return BGM_VOLUMES.includes(String(v)) ? String(v) : undefined;
    case 'bgmLoop': return typeof v === 'boolean' ? v : undefined;
    case 'subMode': return v === 'soft' || v === 'burn' ? v : undefined;
    case 'subSize': return typeof v === 'string' && own(SUB_SIZES, v) ? v : undefined;
    case 'customExt': { const s = String(v).toLowerCase().replace(/^\./, ''); return CUSTOM_EXTS.includes(s) ? s : undefined; }
    case 'custom': { const s = String(v).replace(/[ \t\r\n]+/g, ' ').trim(); return s.length <= 1000 && !checkCustomArgs(s) ? s : undefined; }
    default: return undefined;
  }
}

// 読み込んだデータを検証して正規化（知らないキーや不正な値は捨てる）
function sanitizePresets(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, MAX_PRESETS)) {
    if (!raw || typeof raw !== 'object') continue;
    const name = cleanName(raw.name);
    const preset = typeof raw.preset === 'string' && own(PRESET_INDEX, raw.preset) ? raw.preset : null;
    if (!name || !preset) continue;
    const options = {};
    const src = raw.options && typeof raw.options === 'object' ? raw.options : {};
    for (const k of Object.keys(FIELDS)) {
      if (!own(src, k)) continue;
      const v = cleanOption(k, src[k]);
      if (v !== undefined) options[k] = v;
    }
    // 引数か拡張子が不正なカスタムは丸ごと捨てる
    if (preset === 'custom' && !(own(options, 'custom') && own(options, 'customExt'))) continue;
    out.push({ id: typeof raw.id === 'string' ? raw.id.slice(0, 64) : newId(), name, preset, options });
  }
  return out;
}

// マイプリセットを保存。失敗したら元に戻して false
function persistMyPresets(previous) {
  if (store.set('mypresets', myPresets)) return true;
  myPresets = previous;
  renderMy();
  alert(t('my.saveFailed'));
  return false;
}

el.save.addEventListener('click', () => {
  const p = byId(selection.preset);
  const current = myPresets.find((m) => m.id === selection.my);
  const name = prompt(t('my.namePrompt'), current?.name || t('preset.customName', { label: tr(p.label) }));
  const trimmed = cleanName(name);
  if (!trimmed) return;
  const values = getFieldValues();
  const options = {};
  const bad = [];
  for (const k of Object.keys(FIELDS)) {
    const v = cleanOption(k, values[k]);
    if (v !== undefined) options[k] = v;
    else if (p.opts.includes(k) || (k === 'customExt' && p.id === 'custom')) bad.push(k);
  }
  if (bad.length) { alert(t('my.badValues', { keys: bad.map(fieldLabel).join(t('list.sep')) })); return; }
  const previous = clone(myPresets);
  const existing = myPresets.find((m) => m.name === trimmed);
  if (existing) {
    if (!confirm(t('my.confirmOverwrite', { name: trimmed }))) return;
    Object.assign(existing, { preset: p.id, options });
    selection.my = existing.id;
  } else {
    if (myPresets.length >= MAX_PRESETS) { alert(t('my.tooMany', { max: MAX_PRESETS })); return; }
    const m = { id: newId(), name: trimmed, preset: p.id, options };
    myPresets.push(m);
    selection.my = m.id;
  }
  if (!persistMyPresets(previous)) { selection.my = null; updateSelectionUI(); return; }
  renderMy();
  showTab('my');
});

el.exportBtn.addEventListener('click', () => {
  if (!myPresets.length) { alert(t('my.nothingToExport')); return; }
  const data = {
    format: EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: myPresets.map(({ name, preset, options }) => ({ name, preset, options })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.download = `kantan-henkan-presets-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

el.importBtn.addEventListener('click', () => el.importInput.click());
el.importInput.addEventListener('change', async () => {
  const file = el.importInput.files[0];
  el.importInput.value = '';
  if (!file) return;
  try {
    if (file.size > MAX_IMPORT_BYTES) throw new LocalizedError('import.tooLarge');
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data?.presets;
    if (!Array.isArray(data) && data?.format !== EXPORT_FORMAT) throw new LocalizedError('import.notOurs');
    if (!Array.isArray(list)) throw new LocalizedError('import.noPresets');
    if (list.length > MAX_PRESETS) throw new LocalizedError('import.tooMany', { max: MAX_PRESETS });
    const incoming = sanitizePresets(list);
    const skipped = list.length - incoming.length;
    if (!incoming.length) throw new LocalizedError('import.nothingValid');

    // ffmpeg 引数を直接指定するプリセットは、中身を見せて確認してから取り込む
    const customs = incoming.filter((m) => m.preset === 'custom');
    if (customs.length) {
      const lines = customs.slice(0, 10).map((m) => `- ${m.name} (.${m.options.customExt || '?'})\n  ffmpeg ${m.options.custom}`);
      if (customs.length > 10) lines.push(t('import.moreItems', { n: customs.length - 10 }));
      const ok = confirm(t('import.customConfirm', { n: customs.length, lines: lines.join('\n') }));
      if (!ok) return;
      for (const m of customs) trustedCustom.add(m.options.custom);
    }

    const previous = clone(myPresets);
    let added = 0, replaced = 0;
    for (const m of incoming) {
      const same = myPresets.find((x) => x.name === m.name);
      if (same) { Object.assign(same, { preset: m.preset, options: m.options }); replaced++; }
      else { myPresets.push({ ...m, id: newId() }); added++; }
    }
    if (myPresets.length > MAX_PRESETS) {
      myPresets = previous;
      throw new LocalizedError('import.overLimit', { max: MAX_PRESETS });
    }
    if (!persistMyPresets(previous)) return;
    renderMy();
    showTab('my');
    alert(t(skipped ? 'import.doneSkipped' : 'import.done', { added, replaced, skipped }));
  } catch (e) {
    alert(t('import.failed', { msg: e.message }));
  }
});

// ---------------------------------------------------------------------------
// ffmpeg エンジン
// ---------------------------------------------------------------------------
let ffmpeg = null;
let loading = null;
let currentProgress = null;
let logCapture = null;

function setEngine(state, key, ratio, vars = {}) {
  el.engine.dataset.state = state;
  el.engineRetry.hidden = state !== 'error';
  el.engineText.textContent = t(key, vars);
  // 未読込の短い表示には、詳しい説明をツールチップで添える
  el.engine.title = key.endsWith('ngineIdle') || key === 'engine.idle' ? t(`${key}Long`) : '';
  if (ratio != null) el.engineBar.style.width = `${Math.round(ratio * 100)}%`;
}

// エンジンを捨てて、次に使うときに読み込み直す（メモリ不足で落ちたときなど）
function resetEngine() {
  try { ffmpeg?.terminate(); } catch {}
  ffmpeg = null;
  setEngine('idle', 'engine.idle', 0);
  // PC はすぐ読み込み直す（スマホは次に使うときに読み込む）
  if (!LAZY_ENGINE || jobs.some((j) => j.state === 'pending')) loadEngine().catch(() => {});
}

function loadEngine() {
  if (ffmpeg?.loaded) return Promise.resolve(ffmpeg);
  if (loading) return loading;
  loading = (async () => {
    setEngine('loading', 'engine.loading', 0);
    const urls = await getCoreURLs((received, total) => {
      setEngine('loading', 'engine.loadingBytes', received / total, { got: (received / 1048576).toFixed(1), total: (total / 1048576).toFixed(1) });
    });
    const ff = new FFmpeg();
    ff.on('log', ({ message }) => { logCapture?.push(message); appendLog(message); });
    ff.on('progress', ({ progress, time }) => currentProgress?.(progress, time));
    await loadFFmpeg(ff, urls);
    ffmpeg = ff;
    setEngine('ready', 'engine.ready', 1);
    return ff;
  })().catch((e) => {
    setEngine('error', 'engine.error', null, { msg: e?.message || e });
    throw e;
  }).finally(() => { loading = null; updateRunButton(); });
  return loading;
}
// 読み込みに失敗したら、ページを開き直さずにやり直せるようにする
el.engineRetry.addEventListener('click', () => { loadEngine().catch(() => {}); });

// ---------------------------------------------------------------------------
// ログ
// ---------------------------------------------------------------------------
const LOG_MAX = 200_000;
let logBuf = '';
let logPending = false;
function appendLog(line) {
  logBuf += line + '\n';
  if (logBuf.length > LOG_MAX) logBuf = logBuf.slice(-LOG_MAX);
  if (!logPending) {
    logPending = true;
    requestAnimationFrame(() => {
      el.log.textContent = logBuf;
      el.log.scrollTop = el.log.scrollHeight;
      logPending = false;
    });
  }
}

// ---------------------------------------------------------------------------
// ファイル投入
// ---------------------------------------------------------------------------
const jobs = [];          // { id, file, state, li, url }
let jobSeq = 0;
let running = false;
let cancelled = false;

function addFiles(fileList) {
  if (fileList.length && !ffmpeg && !loading && !byId(selection.preset)?.browser) loadEngine().catch((e) => appendLog(`!! engine: ${e?.message || e}`));
  for (const file of fileList) {
    const job = { id: ++jobSeq, file, state: 'pending', li: null, url: null };
    renderJob(job);
    jobs.push(job);
  }
  refreshQueueEmpty();
  updateRunButton();
  refreshPreview();
}

el.fileInput.addEventListener('change', () => {
  addFiles(el.fileInput.files);
  el.fileInput.value = '';
});
el.drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); }
});
for (const t of ['dragenter', 'dragover']) {
  el.drop.addEventListener(t, (e) => { e.preventDefault(); el.drop.classList.add('over'); });
}
for (const t of ['dragleave', 'drop']) {
  el.drop.addEventListener(t, () => el.drop.classList.remove('over'));
}
el.drop.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});
// ページ全体へのドロップでファイルが開かれてしまうのを防ぐ
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (!el.drop.contains(e.target) && e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});

// ---------------------------------------------------------------------------
// キュー表示
// ---------------------------------------------------------------------------

function renderJob(job) {
  const li = document.createElement('li');
  li.className = 'job';
  li.dataset.state = 'pending';
  li.innerHTML = `
    <div class="job-head"><span class="job-name"></span><span class="job-meta"></span><button type="button" class="info-btn" data-icon="info" aria-expanded="false" data-i18n="job.info"></button></div>
    <div class="job-info" hidden></div>
    <div class="job-bar"><div></div></div>
    <div class="job-foot"><span class="job-status"></span><span class="job-actions"></span></div>`;
  li.querySelector('.job-name').textContent = job.file.name;
  li.querySelector('.job-name').title = job.file.name;
  li.querySelector('.job-meta').textContent = fmtSize(job.file.size);
  const infoBtn = li.querySelector('.info-btn');
  infoBtn.textContent = t('job.info');
  infoBtn.addEventListener('click', () => toggleInfo(job, infoBtn));
  li.querySelector('.job-actions').appendChild(i18nButton('job.remove', () => removeJob(job)));
  // 「つなげる」のときだけ出す、順番を入れ替えるボタン
  const moves = document.createElement('span');
  moves.className = 'job-move';
  for (const [key, icon, d] of [['job.up', 'arrow-up', -1], ['job.down', 'arrow-down', 1]]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-only';
    b.dataset.icon = icon;
    b.dataset.i18nTitle = b.dataset.i18nAriaLabel = key;
    b.title = t(key);
    b.setAttribute('aria-label', t(key));
    b.addEventListener('click', () => moveJob(job, d));
    moves.appendChild(b);
  }
  li.querySelector('.job-head').prepend(moves);
  // 端末のメモリに対して大きいファイルは、失敗するかもしれないことを先に知らせる
  if (isTooLarge(job.file.size)) {
    const warn = document.createElement('p');
    warn.className = 'job-warn';
    warn.dataset.icon = 'triangle-alert';
    li.querySelector('.job-head').after(warn);
    job.warnEl = warn;
    renderJobWarn(job);
  }
  el.queue.appendChild(li);
  job.li = li;
  setJob(job, 'pending', 'job.pending', {}, 0);
  return li;
}

// 翻訳キー付きのボタン（data-i18n を付けて作り、applyStatic で文言を入れる）
const JOB_ICONS = { 'job.remove': 'x', 'job.download': 'download', 'job.zip': 'folder-archive', 'job.retry': 'rotate-ccw' };
function i18nButton(key, onClick, tag = 'button') {
  const b = document.createElement(tag);
  b.dataset.i18n = key;
  if (JOB_ICONS[key]) b.dataset.icon = JOB_ICONS[key];
  b.textContent = t(key);
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

// status: 翻訳キー（vars で差し込み）。エラーは e を渡すと LocalizedError ならキーで、それ以外は原文で表示
function setJob(job, state, key, vars, ratio, error) {
  job.state = state;
  // 想定外のエラー（ライブラリの英語のメッセージなど）は、画面の言語の文に「詳細」として添える
  job.status = error && !(error instanceof LocalizedError) ? { key: 'err.unexpected', vars: { msg: error.message || String(error) } }
    : error ? { key: error.key, vars: error.vars } : { key, vars: vars || {} };
  job.li.dataset.state = state;
  renderJobStatus(job);
  if (ratio != null) job.li.querySelector('.job-bar > div').style.width = `${Math.round(ratio * 100)}%`;
  // 完了・失敗・中止だけをスクリーンリーダーに読ませる（進捗の数字は読ませない）
  if (state === 'done' || state === 'error') el.srStatus.textContent = `${job.file.name}: ${job.li.querySelector('.job-status').textContent}`;
}
function renderJobWarn(job) {
  if (job.warnEl) job.warnEl.textContent = t('mem.fileWarn', { limit: limitLabel() });
}
// メモリの上限（設定）を変えたら、大きいファイルの注意を付け直す
function refreshJobWarnings() {
  for (const job of jobs) {
    const too = isTooLarge(job.file.size);
    if (too && !job.warnEl) {
      const warn = document.createElement('p');
      warn.className = 'job-warn';
      warn.dataset.icon = 'triangle-alert';
      job.li.querySelector('.job-head').after(warn);
      job.warnEl = warn;
    } else if (!too && job.warnEl) {
      job.warnEl.remove();
      job.warnEl = null;
    }
    renderJobWarn(job);
  }
}
addEventListener('memlimitchange', () => { refreshJobWarnings(); renderMemBanner(); });
function renderMemBanner() {
  const box = document.getElementById('memBanner');
  const n = lowMemoryNotice();
  box.hidden = !n;
  if (n) box.textContent = t(n.key, n.vars);
}
function renderJobStatus(job) {
  const s = job.li.querySelector('.job-status');
  s.textContent = job.status.text ?? t(job.status.key, job.status.vars);
  s.className = 'job-status' + (job.state === 'error' ? ' err' : '');
}

// キューの順番を入れ替える（つなげる順番）
function moveJob(job, d) {
  const i = jobs.indexOf(job), k = i + d;
  if (i < 0 || k < 0 || k >= jobs.length) return;
  [jobs[i], jobs[k]] = [jobs[k], jobs[i]];
  if (d < 0) jobs[k + 1].li.before(job.li); else jobs[k - 1].li.after(job.li);
  job.li.querySelector(`.job-move [data-icon="${d < 0 ? 'arrow-up' : 'arrow-down'}"]`)?.focus();
  el.srStatus.textContent = t('job.moved', { name: job.file.name, n: k + 1, total: jobs.length });
  refreshPreview();
}

function removeJob(job) {
  if (job.state === 'running') return;
  if (job.url) URL.revokeObjectURL(job.url);
  if (job.previewUrl) URL.revokeObjectURL(job.previewUrl);
  for (const f of job.outputs || []) URL.revokeObjectURL(f.url);
  job.li.remove();
  jobs.splice(jobs.indexOf(job), 1);
  refreshQueueEmpty();
  updateRunButton();
  refreshPreview();
}

function refreshQueueEmpty() {
  const empty = el.queue.querySelector('.empty');
  if (jobs.length && empty) empty.remove();
  if (!jobs.length && !empty) {
    el.queue.innerHTML = '<li class="empty" data-i18n="queue.empty"></li>';
    applyStatic(el.queue);
  }
}

el.clear.addEventListener('click', () => {
  for (const j of [...jobs]) if (j.state !== 'running') removeJob(j);
});

function updateRunButton() {
  const n = jobs.filter((j) => j.state === 'pending').length;
  // ブラウザだけで変換するもの（HEIC）はエンジンを待たない
  const needEngine = !byId(selection.preset)?.browser;
  el.run.disabled = running || !n || (needEngine && (!!loading || !ffmpeg?.loaded));
  // 件数を出して、ファイルが入ったことをキューまでスクロールしなくても分かるようにする
  el.run.textContent = running ? t('btn.running') : n === 1 ? t('btn.runOne') : n > 1 ? t('btn.runN', { n }) : t('btn.run');
  el.cancel.hidden = !running;
  el.clear.disabled = !jobs.length;
}

// ---------------------------------------------------------------------------
// 変換
// ---------------------------------------------------------------------------
function parseTime(s) {
  s = (s || '').trim();
  if (!s) return null;
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) throw new LocalizedError('err.time', { value: s });
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function readOptions() {
  const f = getFieldValues();
  const target = Number(f.target);
  return {
    start: parseTime(f.start),
    end: parseTime(f.end),
    width: f.width ? Math.max(16, Math.round(Number(f.width) / 2) * 2) : null,
    crf: Number(f.crf),
    fps: Math.min(60, Math.max(1, Number(f.fps) || 12)),
    abr: f.abr,
    mute: f.mute,
    target: Number.isFinite(target) && target > 0 ? target : 10,
    splitBy: f.splitBy === 'count' ? 'count' : 'time',
    splitTime: (() => { try { return parseTime(f.splitTime); } catch { return null; } })(),
    splitCount: Math.min(100, Math.max(2, Math.round(Number(f.splitCount)) || 2)),
    splitExact: f.splitExact,
    stillBy: f.stillBy === 'time' || f.stillBy === 'frames' ? f.stillBy : 'one',
    stillEvery: (() => { try { return parseTime(f.stillEvery); } catch { return null; } })(),
    stillFrames: Math.min(100000, Math.max(1, Math.round(Number(f.stillFrames)) || 1)),
    rotate: own(ROTATE_FILTERS, f.rotate) ? f.rotate : 'none',
    speed: SPEED_VALUES.includes(f.speed) ? f.speed : '1',
    volume: own(VOLUME_FILTERS, f.volume) ? f.volume : 'keep',
    stripMeta: f.stripMeta,
    // 「自動」はサイズ指定圧縮だけのもの。ほかのプリセットでは元のままとして扱う
    longEdge: f.longEdge === 'auto' ? (selection.preset === 'q-size' ? 'auto' : '') : LONG_EDGES.includes(f.longEdge) ? f.longEdge : '',
    vfps: VFPS_VALUES.includes(f.vfps) ? f.vfps : '',
    imgQuality: intIn(f.imgQuality, 1, 100) ? Number(f.imgQuality) : 80,
    // カスタム引数・拡張子は開始時の値で固定する（実行中に欄を書き換えても影響しない）
    custom: f.custom,
    customExt: f.customExt,
    wmKind: cleanOption('wmKind', f.wmKind) || 'text',
    wmText: (cleanOption('wmText', f.wmText) ?? '').trim(),
    wmPos: cleanOption('wmPos', f.wmPos) || 'br',
    wmSize: cleanOption('wmSize', f.wmSize) || '15',
    wmOpacity: cleanOption('wmOpacity', f.wmOpacity) || '80',
    wmX: Number(cleanOption('wmX', f.wmX) ?? 500),
    wmY: Number(cleanOption('wmY', f.wmY) ?? 500),
    wmFont: cleanOption('wmFont', f.wmFont) || 'gothic',
    wmColor: cleanOption('wmColor', f.wmColor) || '#ffffff',
    cropAspect: cleanOption('cropAspect', f.cropAspect) || '9:16',
    cropScale: cleanOption('cropScale', f.cropScale) || '100',
    cropX: Number(cleanOption('cropX', f.cropX) ?? 500),
    cropY: Number(cleanOption('cropY', f.cropY) ?? 500),
    audioMode: cleanOption('audioMode', f.audioMode) || 'replace',
    bgmVolume: cleanOption('bgmVolume', f.bgmVolume) || '100',
    bgmLoop: f.bgmLoop === true,
    subMode: cleanOption('subMode', f.subMode) || 'soft',
    subSize: cleanOption('subSize', f.subSize) || 'm',
  };
}



// 映像を作るプリセットでは、映像は「本当の映像」の 1 本目（0:V:0。大文字 V は MP3 のジャケット画像などを除く）、
// 音声は 1 本目を明示して選ぶ。自動選択だとジャケット画像を映像として変換しようとして失敗する
function videoMaps(p, args) {
  if (!p.video || args.includes('-map') || args.includes('-filter_complex')) return [];
  return ['-map', '0:V:0', ...(args.includes('-an') ? [] : ['-map', '0:a:0?'])];
}

function buildCommand(p, o, inPath, outPath, info) {
  if (p.id === 'custom') {
    const err = checkCustomArgs(o.custom);
    if (err) throw new LocalizedError(err.key, err.vars);
    const args = [];
    const tokens = splitArgs(o.custom);
    tokens.forEach((tok, i) => {
      if (tok === '-i') args.push(...LOCAL_ONLY);
      if (i === tokens.length - 1) args.push(...LOCAL_ONLY, '-threads', '1');
      args.push(tok.replaceAll('{in}', inPath).replaceAll('{out}', outPath));
    });
    return ['-hide_banner', '-y', ...args];
  }
  const useTrim = p.opts.includes('trim');
  const pre = [];
  if (useTrim && o.start != null) pre.push('-ss', String(o.start));
  const dur = useTrim && o.end != null ? o.end - (o.start || 0) : null;
  if (dur != null && dur <= 0) throw new LocalizedError('err.endBeforeStart');
  const limit = dur != null ? ['-t', String(dur)] : [];
  const args = p.args(o, info);
  return [
    '-hide_banner', '-y',
    ...pre, ...(p.inputTrim ? limit : []), ...LOCAL_ONLY, '-i', inPath,
    // 2 つめの入力（ウォーターマークの画像・差し替える音声・字幕）。p.prepare か、マウントした o.extraFile
    ...(p.extraInput ? [...(p.extraPre ? p.extraPre(o, info) : []), ...LOCAL_ONLY, '-i', info.extraPath] : []),
    ...(p.inputTrim ? [] : limit),
    ...videoMaps(p, args),
    ...args,
    // 撮影日時・位置情報・機種名などを書き出さない
    ...(p.opts.includes('meta') && o.stripMeta ? ['-map_metadata', '-1'] : []),
    // シングルスレッド版 core ではエンコーダのスレッド自動設定でクラッシュすることがあるため固定
    '-threads', '1',
    ...LOCAL_ONLY,
    outPath,
  ];
}

// ffmpeg は 1 つずつしか動かせないので、変換と解析を順番に実行する
let engineQueue = Promise.resolve();
function withEngine(fn) {
  const run = engineQueue.then(fn, fn);
  engineQueue = run.catch(() => {});
  return run;
}

// ---------------------------------------------------------------------------
// 変換前のファイル情報（プレビュー＋ ffmpeg による解析）
// ---------------------------------------------------------------------------

function fmtDuration(sec) {
  const s = Math.round(sec * 10) / 10;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = (s % 60).toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// ffmpeg -i のログから主な情報を取り出す
function parseProbe(text) {
  const info = { streams: [] };
  const input = text.match(/^Input #0, ([^ ]+), from/m);
  if (input) info.container = input[1].replace(/,/g, ', ');
  const d = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (d) info.duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
  const br = text.match(/Duration:.*bitrate:\s*(\d+)\s*kb\/s/);
  if (br) info.bitrate = `${br[1]} kb/s`;
  const rot = text.match(/rotation of (-?[\d.]+) degrees/);
  if (rot) info.rotation = `${Number(rot[1])}°`;
  for (const line of text.split('\n')) {
    const m = line.match(/Stream #\d+:\d+.*?: (Video|Audio|Subtitle|Data|Attachment): (.*)$/);
    if (!m) continue;
    const [, kind, rest] = m;
    const parts = rest.split(/,(?![^(]*\))/).map((x) => x.trim());   // 括弧内のカンマでは分けない
    const codec = parts[0].replace(/\s*\([^()]*\/[^()]*\)/g, '').trim();   // "(avc1 / 0x31637661)" だけ除き、"(High)" などは残す
    const s = { kind, codec, details: [] };
    if (kind === 'Video') {
      const res = rest.match(/\b(\d{2,5})x(\d{2,5})\b/);
      if (res) s.details.push(`${res[1]}×${res[2]}`);
      const fps = rest.match(/([\d.]+) fps/);
      if (fps) s.details.push(`${fps[1]} fps`);
      const pix = parts[1]?.match(/^([a-z0-9_]+)/i);
      if (pix) s.details.push(pix[1]);
      if (/attached pic/.test(rest)) s.details.push('cover');
    } else if (kind === 'Audio') {
      const hz = rest.match(/(\d+) Hz/);
      if (hz) s.details.push(`${hz[1]} Hz`);
      const ch = parts.find((x, i) => i > 0 && /^(mono|stereo|[\d.]+(\(\w+\))?|quad|\d+ channels)/.test(x) && !/Hz|kb\/s/.test(x));
      if (ch) s.details.push(ch);
    }
    const kb = rest.match(/(\d+) kb\/s/);
    if (kb) s.details.push(`${kb[1]} kb/s`);
    info.streams.push(s);
  }
  // 静止画（長さなし）では fps は意味がないので出さない
  if (info.duration == null) for (const s of info.streams) s.details = s.details.filter((x) => !/fps$/.test(x));
  return info;
}

async function probeText(ff, job) {
  const dir = `/p${job.id}`;
  await ff.createDir(dir);
  await ff.mount('WORKERFS', { files: [job.file] }, dir);
  logCapture = [];
  try {
    await ff.exec(['-hide_banner', ...LOCAL_ONLY, '-i', `${dir}/${job.file.name}`]);
    return logCapture.join('\n');
  } finally {
    logCapture = null;
    await ff.unmount(dir).catch(() => {});
    await ff.deleteDir(dir).catch(() => {});
  }
}

async function toggleInfo(job, btn) {
  const box = job.li.querySelector('.job-info');
  const open = box.hidden;
  box.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open || box.dataset.loaded) return;
  box.dataset.loaded = '1';
  renderPreview(job, box);
  const result = document.createElement('div');
  result.className = 'info-result';
  result.dataset.i18n = 'info.loading';
  result.textContent = t('info.loading');
  box.appendChild(result);
  try {
    const text = await withEngine(async () => probeText(await loadEngine(), job));
    delete result.dataset.i18n;
    renderProbe(result, parseProbe(text), text);
  } catch (e) {
    delete result.dataset.i18n;
    if (isOutOfMemory(e?.message)) { resetEngine(); result.textContent = t('err.oom'); }
    else result.textContent = t('info.failed', { msg: e?.message || e });
    box.dataset.loaded = '';   // 次に開いたときに再試行
  }
}

function renderPreview(job, box) {
  const ext = extOf(job.file.name);
  const type = job.file.type || '';
  let media = null;
  if (type.startsWith('video/') || VIDEO_EXTS.includes(ext)) { media = document.createElement('video'); media.controls = true; media.muted = true; media.preload = 'metadata'; }
  else if (type.startsWith('audio/') || AUDIO_EXTS.includes(ext)) { media = document.createElement('audio'); media.controls = true; media.preload = 'metadata'; }
  else if (type.startsWith('image/')) { media = document.createElement('img'); media.alt = job.file.name; }
  if (!media) return;
  job.previewUrl ||= URL.createObjectURL(job.file);
  box.appendChild(previewLabel('preview.original'));
  media.className = 'preview';
  media.src = job.previewUrl;
  // ブラウザが再生できない形式（MKV や一部の HEVC など）は、その旨を表示
  media.addEventListener('error', () => {
    const note = document.createElement('p');
    note.className = 'info-note';
    note.dataset.i18n = 'info.noPreview';
    note.textContent = t('info.noPreview');
    media.replaceWith(note);
  });
  box.appendChild(media);
}

function renderProbe(container, info, raw) {
  container.innerHTML = '';
  const dl = document.createElement('dl');
  dl.className = 'info-list';
  const row = (key, value) => {
    if (value == null || value === '') return;
    const dt = document.createElement('dt');
    dt.dataset.i18n = key;
    dt.textContent = t(key);
    const dd = document.createElement('dd');
    dd.textContent = value;
    dl.append(dt, dd);
  };
  row('info.container', info.container);
  row('info.duration', info.duration != null ? fmtDuration(info.duration) : '');
  row('info.bitrate', info.bitrate);
  row('info.rotation', info.rotation);
  const KIND = { Video: 'info.video', Audio: 'info.audio', Subtitle: 'info.subtitle' };
  for (const s of info.streams) row(KIND[s.kind] || 'info.other', [s.codec, ...s.details].join(' · '));
  if (!dl.children.length) row('info.container', '—');
  container.appendChild(dl);

  // 上級者向け：ffmpeg の出力そのまま
  const det = document.createElement('details');
  det.className = 'info-raw';
  const sum = document.createElement('summary');
  sum.dataset.i18n = 'info.raw';
  sum.textContent = t('info.raw');
  const pre = document.createElement('pre');
  pre.textContent = raw.split('\n').filter((l) => !/At least one output file|must be specified/.test(l)).join('\n').trim();
  det.append(sum, pre);
  container.appendChild(det);
}

// 入力の長さ（秒）と映像の有無を ffmpeg のログから読む
async function probeInfo(ff, inPath) {
  logCapture = [];
  let text = '';
  try {
    await ff.exec(['-hide_banner', ...LOCAL_ONLY, '-i', inPath]);   // 出力指定なしなのでエラー終了するが、情報はログに出る
  } finally {
    text = logCapture.join('\n');
    logCapture = null;
  }
  // 長さが書かれていないファイル（ブラウザで録画した WebM など）は null。長さが要るプリセットでだけエラーにする
  const m = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const duration = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
  // MP3 のジャケット画像など（attached pic）は映像として数えない
  const lines = text.split('\n');
  const videoLine = lines.find((l) => /Stream #\d+:\d+.*: Video:/.test(l) && !/attached pic/.test(l));
  const audioLine = lines.find((l) => /Stream #\d+:\d+.*: Audio:/.test(l));
  const sampleRate = Number(audioLine?.match(/(\d+) Hz/)?.[1]) || null;
  // 平均フレームレート（fps）。書かれていなければ公称（tbr）
  const fps = Number(videoLine?.match(/([\d.]+) fps/)?.[1]) || Number(videoLine?.match(/([\d.]+) tbr/)?.[1]) || null;
  // 表示上の縦横（回転情報があれば入れ替える。ffmpeg は既定で回転してから処理する）と、コーデック名
  const dim = videoLine?.match(/, (\d{2,5})x(\d{2,5})[ ,\[]/);
  const rot = Math.abs(Number(text.match(/rotation of (-?[\d.]+) degrees/)?.[1]) || 0) % 180 === 90;
  const width = dim ? Number(dim[rot ? 2 : 1]) : null, height = dim ? Number(dim[rot ? 1 : 2]) : null;
  const videoCodec = videoLine?.match(/Video: (\w+)/)?.[1] || null;
  const audioCodec = audioLine?.match(/Audio: (\w+)/)?.[1] || null;
  return { duration, hasVideo: !!videoLine, hasAudio: !!audioLine, sampleRate, fps, width, height, videoCodec, audioCodec };
}

// ---------------------------------------------------------------------------
// WebCodecs による高速変換（fast.js）。使えない・失敗したときは false を返し、ffmpeg.wasm で変換し直す
// ---------------------------------------------------------------------------
let fastOK = false;          // この環境で使えるか（起動時に確認）
let currentFast = null;      // 実行中の変換（中止用）

async function tryFast(job, p, o) {
  const { fastConvert, FastUnavailable, FastRangeError, isCanceledError } = await import('./fast.js');
  const outName = outputName(job.file.name, 'mp4');
  const t0 = performance.now();
  setJob(job, 'running', 'job.preparing', {}, 0);
  // 変換を始めた後に失敗したら、ffmpeg.wasm で最初からやり直さず、失敗として終える
  let started = false;
  appendLog(`\n=== ${job.file.name} → ${outName}\n[WebCodecs] ${JSON.stringify({ start: o.start, end: o.end, longEdge: o.longEdge, fps: o.vfps, crf: o.crf, abr: o.abr, mute: o.mute, stripMeta: o.stripMeta })}`);
  try {
    const blob = await fastConvert(job.file, {
      start: o.start, end: o.end, longEdge: o.longEdge, vfps: o.vfps, crf: o.crf, abr: o.abr,
      mute: o.mute, stripMeta: o.stripMeta, sampleRate: p.fast.sampleRate,
    }, {
      // 準備（ファイルの解析）中に中止が押されていたら、変換を始める前にすぐ止める
      onConversion: (c) => { started = true; currentFast = c; if (cancelled) c.cancel().catch(() => {}); },
      onProgress: (r) => {
        if (!Number.isFinite(r)) return;
        const sec = (performance.now() - t0) / 1000;
        setJob(job, 'running', 'job.progressFast', { pct: Math.round(r * 100), sec: sec.toFixed(0) }, r);
      },
    });
    if (cancelled) throw new LocalizedError('job.cancelled');
    job.url = URL.createObjectURL(blob);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    appendLog(`[WebCodecs] done ${fmtSize(blob.size)} in ${sec} s`);
    setJob(job, 'done', 'job.doneFast', { size: fmtSize(blob.size), sec }, 1);
    showResult(job, outName, 'video/mp4');
    return true;
  } catch (e) {
    if (cancelled || (await isCanceledError(e))) throw new LocalizedError('job.cancelled');
    if (e instanceof FastRangeError) {
      appendLog(`[WebCodecs] ${e.message}`);
      throw new LocalizedError('err.empty');
    }
    if (started && !(e instanceof FastUnavailable)) {
      appendLog(`[WebCodecs] failed: ${e?.message || e}`);
      if (isOutOfMemory(e?.message, e?.name)) throw new LocalizedError('err.oom');
      throw new LocalizedError('err.fastFailed', { msg: e?.message || String(e) });
    }
    appendLog(`[WebCodecs] ${e instanceof FastUnavailable ? 'not available' : 'failed'}: ${e?.message || e} → ffmpeg.wasm`);
    return false;
  } finally {
    currentFast = null;
  }
}

function outputName(inName, ext) {
  const name = `${baseName(inName)}.${ext}`;
  return name.toLowerCase() === inName.toLowerCase() ? `${baseName(inName)}_converted.${ext}` : name;
}

async function runJob(job, p, o) {
  // ブラウザだけで変換するもの（HEIC）：ffmpeg を使わない
  if (p.browser) {
    setJob(job, 'running', 'job.converting', {}, 0);
    const t0 = performance.now();
    const blob = await p.browser(job.file, o);
    if (cancelled) throw new LocalizedError('job.cancelled');
    job.url = URL.createObjectURL(blob);
    setJob(job, 'done', 'job.done', { size: fmtSize(blob.size), sec: ((performance.now() - t0) / 1000).toFixed(1) }, 1);
    showResult(job, outputName(job.file.name, p.ext), p.mime);
    return;
  }
  // 対応するプリセットでは、まず WebCodecs で高速に変換する（できなければ下の ffmpeg.wasm に進む）
  if (p.fast && fastOK && el.fast.checked && (await tryFast(job, p, o))) return;
  const ff = await loadEngine();
  let ext = p.ext;
  if (p.id === 'custom') {
    ext = cleanOption('customExt', String(o.customExt).trim());
    if (!ext) throw new LocalizedError('err.ext', { list: CUSTOM_EXTS.join(' ') });
  }
  const mountDir = `/in${job.id}`;
  const inPath = `${mountDir}/${job.file.name}`;
  let outName = '';
  let outPath = '';

  setJob(job, 'running', 'job.preparing', {}, 0);

  // WORKERFS でマウントすると、ファイル全体を wasm メモリへコピーせずに読める
  // 実行前のファイルを記録しておき、実行後に増えたファイルを消す（MEMFS にゴミを残さない）
  // ※ カスタム引数のフィルタ（metadata=file= など）が /tmp などに書いたファイルも消せるよう、下の階層まで見る
  const before = new Set(await listAllFiles(ff));
  await ff.createDir(mountDir);
  // ウォーターマークの画像も同じ場所にマウントする（2 つめの入力）
  // 2 つめの入力に使うファイル（BGM など）も同じ場所にマウントする
  const extraName = o.extraFile ? `${EXTRA_NAME}.${extOf(o.extraFile.name) || 'bin'}` : null;
  await ff.mount('WORKERFS', { files: [job.file], ...(extraName ? { blobs: [{ name: extraName, data: o.extraFile }] } : {}) }, mountDir);
  const t0 = performance.now();

  try {
    const info = { extraPath: extraName ? `${mountDir}/${extraName}` : null };
    if (p.needsDuration || p.needsProbe || p.video) {
      const probe = await probeInfo(ff, inPath);
      // 映像を作るプリセットに、映像のないファイル（音声だけ、ジャケット画像付きの MP3 など）が来たら案内する
      if (p.video && !probe.hasVideo) throw new LocalizedError('err.noVideo');
      if (p.needsDuration && probe.duration == null) throw new LocalizedError('err.duration');
      if (probe.duration != null) {
        const from = o.start || 0;
        const to = o.end != null ? Math.min(o.end, probe.duration) : probe.duration;
        if (to - from <= 0) throw new LocalizedError('err.startBeyond', { dur: probe.duration.toFixed(1) });
        info.duration = to - from;
      }
      info.hasVideo = probe.hasVideo;
      info.hasAudio = probe.hasAudio;
      Object.assign(info, { sampleRate: probe.sampleRate, fps: probe.fps, width: probe.width, height: probe.height,
        videoCodec: probe.videoCodec, audioCodec: probe.audioCodec });
    }
    if (p.outExt) ext = p.outExt(o, info, job.file.name);
    info.outExt = ext;
    // 2 つめの入力を作る（ウォーターマークの画像、字幕の画像など。元の映像の大きさが分かってから）
    if (p.prepare) await p.prepare(ff, job, o, info);
    // ffmpeg で書き出す形式（JPEG のように、PNG で書き出してからブラウザで変換するものがある）
    const ffExt = typeof p.ffExt === 'function' ? p.ffExt(ext) : p.ffExt;
    const multi = typeof p.multi === 'function' ? p.multi(o) : !!p.multi;
    if (multi) {
      outName = `${baseName(job.file.name)}_${p.id === 'q-still' ? '' : 'part'}NNN.${ext}`;
      outPath = `/out${job.id}_%03d.${ext}`;
    } else {
      outName = outputName(job.file.name, ext);
      outPath = `/out${job.id}.${ffExt || ext}`;
    }
    const args = buildCommand(p, o, inPath, outPath, info);
    appendLog(`\n=== ${job.file.name} → ${outName}\n$ ffmpeg ${args.join(' ')}`);

    // 進捗は「出力の何秒目まで書いたか ÷ 出力の予定の長さ」で出す。
    // ffmpeg.wasm の progress は入力全体の長さが基準なので、範囲指定や速度変更があると途中で止まって見える。
    // 予定の長さが分からないとき（長さを調べないプリセットで終了位置もない）は progress をそのまま使う
    const rangeLen = info.duration ?? (p.opts.includes('trim') && o.end != null ? o.end - (o.start || 0) : null);
    const speed = p.opts.includes('adjust') ? Number(o.speed) || 1 : 1;
    const outLen = rangeLen > 0 ? rangeLen / speed : null;
    currentProgress = (progress, time) => {
      const r = outLen && time > 0 ? Math.min(1, time / 1e6 / outLen) : progress;
      if (Number.isFinite(r) && r >= 0 && r <= 1) {
        const sec = (performance.now() - t0) / 1000;
        setJob(job, 'running', 'job.progress', { pct: Math.round(r * 100), sec: sec.toFixed(0) }, r);
      }
    };
    setJob(job, 'running', 'job.converting', {}, 0);

    const logMark = logBuf.length;
    let code;
    try {
      code = await ff.exec(args);
    } catch (e) {
      // wasm がメモリ不足で落ちたら、エンジンは使えないので作り直す（次の変換で自動的に読み込み直す）
      // exec 自体が例外 → Worker は使えない状態なので作り直す
      resetEngine();
      if (isOutOfMemory(e?.message, logBuf.slice(logMark))) throw new LocalizedError('err.oom');
      throw e;
    }
    currentProgress = null;
    if (cancelled) throw new LocalizedError('job.cancelled');
    const runLog = logBuf.slice(Math.max(0, logMark - 200));
    if (code !== 0) {
      const key = ffmpegErrorKey(runLog, { visual: p.video || IMAGE_EXTS.includes(ffExt || ext) });
      throw key ? new LocalizedError(key) : new LocalizedError('err.ffmpeg', { code });
    }
    if (multi) {
      // 再エンコードなしの分割は、指定より少ない個数になることがある（キーフレームでしか区切れない）
      await collectParts(ff, job, ext, t0, p.id === 'q-split' && !o.splitExact ? info.parts : null, p.id === 'q-still' ? 'still' : 'part');
      return;
    }
    // 開始位置が長さを超えた場合など、成功扱いでも中身が空のことがある（ログの集計は KB に丸められるので実サイズで見る）
    const data = await ff.readFile(outPath).catch(() => null);
    if (!data?.length) throw new LocalizedError('err.empty');
    const mime = p.mime || MIME_BY_EXT[ext] || 'application/octet-stream';
    let blob = new Blob([data.buffer], { type: ffExt ? `image/${ffExt}` : mime });
    if (p.post) blob = await p.post(blob, ext);
    job.url = URL.createObjectURL(blob);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    setJob(job, 'done', 'job.done', { size: fmtSize(blob.size), sec }, 1);
    showResult(job, outName, mime);
  } finally {
    currentProgress = null;
    if (ffmpeg?.loaded) {
      // 失敗時も途中まで書かれた出力を消す（残すと wasm のメモリを圧迫する）
      if (outPath && !(typeof p.multi === 'function' ? p.multi(o) : p.multi)) await ff.deleteFile(outPath).catch(() => {});
      await ff.unmount(mountDir).catch(() => {});
      await ff.deleteDir(mountDir).catch(() => {});
      for (const path of await listAllFiles(ff)) {
        if (!before.has(path)) await ff.deleteFile(path).catch(() => {});
      }
    }
  }
}

// このページで利用者が入力した・確認したカスタム引数（保存領域から読んだだけのものは含めない）
// （HTML に書かれた初期値は信頼する）
const trustedCustom = new Set([FIELDS.custom.defaultValue]);
FIELDS.custom.addEventListener('input', () => trustedCustom.add(FIELDS.custom.value));

// キューのファイルを 1 本につなげる（COMBINE）。結果は 1 件目に表示し、ほかは「1 件目にまとめた」とする
async function runCombine(list, p, o) {
  const ff = await loadEngine();
  const dir = `/cat${list[0].id}`;
  const before = new Set(await listAllFiles(ff));
  await ff.createDir(dir);
  // 同じ名前のファイルがあっても取り違えないよう、番号の名前でマウントする
  const names = list.map((j, i) => `${i}.${extOf(j.file.name) || 'bin'}`);
  await ff.mount('WORKERFS', { blobs: list.map((j, i) => ({ name: names[i], data: j.file })) }, dir);
  const t0 = performance.now();
  for (const j of list) setJob(j, 'running', 'job.preparing', {}, 0);
  const outPath = `/cat${list[0].id}.out`;
  let realOut = '';
  try {
    const infos = [];
    for (let i = 0; i < list.length; i++) {
      if (isImageFile(list[i].file)) throw new LocalizedError('err.concatImage', { name: list[i].file.name });
      const pr = await probeInfo(ff, `${dir}/${names[i]}`);
      if (!pr.hasVideo && !pr.hasAudio) throw new LocalizedError('err.concatNoStream', { name: list[i].file.name });
      if (!(pr.duration > 0)) throw new LocalizedError('err.concatDuration', { name: list[i].file.name });
      infos.push(pr);
    }
    const first = infos.find((x) => x.hasVideo);
    const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
    const W = first ? even(first.width || 1280) : 0, H = first ? even(first.height || 720) : 0;
    const fps = first ? Math.min(60, first.fps || 30) : 0;
    const parts = [];
    const fc = [];
    infos.forEach((x, i) => {
      const d = x.duration.toFixed(3);
      if (first) {
        // 大きさをそろえ（縦横比は保って余白を黒に）、フレームレートもそろえる。長さはファイルの長さに合わせる
        fc.push(x.hasVideo
          ? `[${i}:V:0]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p,trim=duration=${d},setpts=PTS-STARTPTS[v${i}]`
          : `color=c=black:s=${W}x${H}:r=${fps}:d=${d},format=yuv420p[v${i}]`);
        parts.push(`[v${i}]`);
      }
      // 音声は 48kHz ステレオにそろえ、ファイルの長さちょうどにする（ずれが積み重ならないように）
      fc.push(x.hasAudio
        ? `[${i}:a:0]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:${d},asetpts=PTS-STARTPTS[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=0:${d}[a${i}]`);
      parts.push(`[a${i}]`);
    });
    fc.push(`${parts.join('')}concat=n=${infos.length}:v=${first ? 1 : 0}:a=1${first ? '[v]' : ''}[a]`);
    const ext = first ? 'mp4' : 'mp3';
    realOut = `${outPath}.${ext}`;
    const args = ['-hide_banner', '-y'];
    names.forEach((n) => args.push(...LOCAL_ONLY, '-i', `${dir}/${n}`));
    args.push('-filter_complex', fc.join(';'),
      ...(first ? ['-map', '[v]', '-map', '[a]', ...x264(o.crf), '-c:a', 'aac', '-b:a', o.abr, '-movflags', '+faststart']
        : ['-map', '[a]', '-c:a', 'libmp3lame', '-b:a', o.abr]),
      ...(o.stripMeta ? ['-map_metadata', '-1'] : []),
      '-threads', '1', ...LOCAL_ONLY, realOut);
    const outName = `${baseName(list[0].file.name)}_joined.${ext}`;
    appendLog(`\n=== ${list.map((j) => j.file.name).join(' + ')} → ${outName}\n$ ffmpeg ${args.join(' ')}`);
    const total = infos.reduce((s2, x) => s2 + x.duration, 0);
    currentProgress = (progress, time) => {
      const r = time > 0 ? Math.min(1, time / 1e6 / total) : progress;
      if (Number.isFinite(r) && r >= 0 && r <= 1) {
        for (const j of list) setJob(j, 'running', 'job.progress', { pct: Math.round(r * 100), sec: ((performance.now() - t0) / 1000).toFixed(0) }, r);
      }
    };
    for (const j of list) setJob(j, 'running', 'job.converting', {}, 0);
    const logMark = logBuf.length;
    let code;
    try { code = await ff.exec(args); } catch (e) {
      resetEngine();
      if (isOutOfMemory(e?.message, logBuf.slice(logMark))) throw new LocalizedError('err.oom');
      throw e;
    }
    currentProgress = null;
    if (cancelled) throw new LocalizedError('job.cancelled');
    if (code !== 0) {
      const key = ffmpegErrorKey(logBuf.slice(Math.max(0, logMark - 200)), { visual: !!first });
      throw key ? new LocalizedError(key) : new LocalizedError('err.ffmpeg', { code });
    }
    const data = await ff.readFile(realOut).catch(() => null);
    if (!data?.length) throw new LocalizedError('err.empty');
    const mime = first ? 'video/mp4' : 'audio/mpeg';
    const blob = new Blob([data.buffer], { type: mime });
    const job = list[0];
    job.url = URL.createObjectURL(blob);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    setJob(job, 'done', 'job.joined', { n: list.length, size: fmtSize(blob.size), sec }, 1);
    showResult(job, outName, mime);
    for (const j of list.slice(1)) setJob(j, 'done', 'job.joinedInto', { name: job.file.name }, 1);
  } finally {
    currentProgress = null;
    if (ffmpeg?.loaded) {
      await ff.unmount(dir).catch(() => {});
      await ff.deleteDir(dir).catch(() => {});
      for (const path of await listAllFiles(ff)) {
        if (!before.has(path)) await ff.deleteFile(path).catch(() => {});
      }
    }
  }
}

// MEMFS にあるファイルの一覧（/dev・/proc と、入力のマウント先 /in{id} は見ない）
async function listAllFiles(ff, dir = '/', depth = 0, out = []) {
  for (const e of await ff.listDir(dir).catch(() => [])) {
    if (e.name === '.' || e.name === '..') continue;
    const path = dir === '/' ? `/${e.name}` : `${dir}/${e.name}`;
    if (!e.isDir) out.push(path);
    else if (depth < 4 && !/^\/(dev|proc|in\d+)$/.test(path)) await listAllFiles(ff, path, depth + 1, out);
  }
  return out;
}

// 分割の出力（/out{id}_000.ext …）を読み出して一覧表示する
// kind：'part'（分割。name_part001.ext）／'still'（静止画。name_001.png）
async function collectParts(ff, job, ext, t0, requested, kind = 'part') {
  const prefix = `out${job.id}_`;
  const names = (await ff.listDir('/')).filter((e) => !e.isDir && e.name.startsWith(prefix)).map((e) => e.name).sort();
  if (!names.length) throw new LocalizedError('err.noParts');
  const digits = Math.max(3, String(names.length).length);
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
  const outputs = [];
  for (let i = 0; i < names.length; i++) {
    const data = await ff.readFile(`/${names[i]}`);
    await ff.deleteFile(`/${names[i]}`).catch(() => {});
    const blob = new Blob([data.buffer], { type: mime });
    outputs.push({
      name: `${baseName(job.file.name)}_${kind === 'still' ? '' : 'part'}${String(i + 1).padStart(digits, '0')}.${ext}`,
      blob, crc: crc32(data), url: URL.createObjectURL(blob),
    });
  }
  const total = outputs.reduce((s, f) => s + f.blob.size, 0);
  if (!total) {
    for (const f of outputs) URL.revokeObjectURL(f.url);
    throw new LocalizedError('err.empty');
  }
  job.outputs = outputs;
  job.zipName = `${baseName(job.file.name)}_${kind === 'still' ? 'stills' : 'parts'}.zip`;
  const sec = ((performance.now() - t0) / 1000).toFixed(1);
  if (kind === 'still') { setJob(job, 'done', 'job.stills', { n: outputs.length, size: fmtSize(total), sec }, 1); showParts(job, total); return; }
  // 再エンコードなしの分割はキーフレームでしか区切れないため、指定より少なくなることがある
  if (requested && outputs.length < requested) setJob(job, 'done', 'job.partsFewer', { n: outputs.length, req: requested, size: fmtSize(total), sec }, 1);
  else setJob(job, 'done', 'job.parts', { n: outputs.length, size: fmtSize(total), sec }, 1);
  showParts(job, total);
}

function showParts(job, total) {
  const actions = job.li.querySelector('.job-actions');
  actions.innerHTML = '';
  const zipBtn = i18nButton('job.zip', () => {
    const zip = makeZip(job.outputs);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip);
    a.download = job.zipName || `${baseName(job.file.name)}_parts.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  });
  zipBtn.className = 'dl';
  if (total > ZIP_MAX_BYTES) { zipBtn.disabled = true; zipBtn.dataset.i18nTitle = 'job.zipTooLarge'; zipBtn.title = t('job.zipTooLarge'); }
  actions.appendChild(zipBtn);
  actions.appendChild(i18nButton('job.remove', () => removeJob(job)));

  const ul = document.createElement('ul');
  ul.className = 'parts';
  for (const f of job.outputs) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = f.url;
    a.download = f.name;
    a.textContent = f.name;
    const size = document.createElement('span');
    size.textContent = fmtSize(f.blob.size);
    li.append(a, size);
    ul.appendChild(li);
  }
  job.li.appendChild(ul);
}

function showResult(job, outName, mime) {
  const actions = job.li.querySelector('.job-actions');
  actions.innerHTML = '';
  const a = i18nButton('job.download', null, 'a');
  a.href = job.url;
  a.download = outName;
  a.className = 'dl';
  actions.appendChild(a);
  actions.appendChild(i18nButton('job.remove', () => removeJob(job)));

  let media = null;
  if (mime.startsWith('video/')) { media = document.createElement('video'); media.controls = true; media.muted = true; }
  else if (mime.startsWith('audio/')) { media = document.createElement('audio'); media.controls = true; }
  else if (mime.startsWith('image/')) { media = document.createElement('img'); media.alt = outName; }
  if (media) {
    media.className = 'preview';
    media.src = job.url;
    job.li.append(previewLabel('preview.result'), media);
  }
}

// プレビューの上に付ける「元のファイル」「変換後」の見出し（元と結果が並んでも見分けられるように）
function previewLabel(key) {
  const p = document.createElement('p');
  p.className = 'preview-label';
  p.dataset.i18n = key;
  p.textContent = t(key);
  return p;
}

// ---------------------------------------------------------------------------
// ffmpeg のコマンドを作る（パソコンの ffmpeg で同じ処理をするため。cmdgen.js）
// ---------------------------------------------------------------------------
const CMD = { panel: $('cmdPanel'), btn: $('cmdBtn'), os: $('cmdOs'), gpu: $('cmdGpu'), text: $('cmdText'), copy: $('cmdCopy'), close: $('cmdClose'), notes: $('cmdNotes') };
const IN_MARK = '\u0000in', OUT_MARK = '\u0000out';
let cmdSeq = 0, cmdGen = 0;
// 長さ・映像の有無などを調べる（変換と同じ方法。ファイルはマウントして読むだけ）
async function probeForCommand(file) {
  const ff = await loadEngine();
  const dir = `/cmd${++cmdSeq}`;
  await ff.createDir(dir);
  await ff.mount('WORKERFS', { files: [file] }, dir);
  try { return await probeInfo(ff, `${dir}/${file.name}`); } finally {
    await ff.unmount(dir).catch(() => {});
    await ff.deleteDir(dir).catch(() => {});
  }
}
// いまのプリセット・設定・（あれば）キューの最初のファイルから、コマンドの引数を作る
async function makeCommandArgs() {
  const p = byId(selection.preset);
  const o = readOptions();
  if (!p || p.browser || p.watermark || p.id === 'q-subs' || p.combine) throw new LocalizedError('cmd.unsupported');
  const job = jobs.find((j) => j.state === 'pending') || jobs[0];
  const file = job?.file || null;
  const inName = file?.name || (p.group === '@group.image' || p.id === 'q-webp' ? 'input.png' : 'input.mp4');
  const notes = [file ? ['cmd.fileFrom', { name: inName }] : ['cmd.sample', { name: inName }]];
  let ext = p.ext;
  if (p.id === 'custom') ext = cleanOption('customExt', String(o.customExt).trim()) || 'mp4';
  const info = { extraPath: null, forCommand: true };   // forCommand：ブラウザのメモリのための制限を付けない
  if (p.extraFile === 'audio') {
    info.extraPath = el.audioFile.files[0]?.name || 'audio.m4a';
    notes.push(['cmd.audioFile', { name: info.extraPath }]);
  }
  if (p.needsDuration || p.needsProbe || p.video) {
    if (file) {
      if (running) throw new LocalizedError('cmd.busy');
      const probe = await probeForCommand(file);
      if (p.video && !probe.hasVideo) throw new LocalizedError('err.noVideo');
      if (p.needsDuration && probe.duration == null) throw new LocalizedError('err.duration');
      if (probe.duration != null) {
        const from = o.start || 0;
        const to = o.end != null ? Math.min(o.end, probe.duration) : probe.duration;
        if (to - from <= 0) throw new LocalizedError('err.startBeyond', { dur: probe.duration.toFixed(1) });
        info.duration = to - from;
      }
      Object.assign(info, { hasVideo: probe.hasVideo, hasAudio: probe.hasAudio, sampleRate: probe.sampleRate, fps: probe.fps,
        width: probe.width, height: probe.height, videoCodec: probe.videoCodec, audioCodec: probe.audioCodec });
    } else if (p.needsDuration) throw new LocalizedError('cmd.needFile');
    else Object.assign(info, { hasVideo: true, hasAudio: true });    // ファイルが無いときは、映像と音声のある動画とみなす
  }
  if (p.outExt) ext = p.outExt(o, info, inName);
  info.outExt = ext;
  const multi = typeof p.multi === 'function' ? p.multi(o) : !!p.multi;
  const outName = multi ? `${baseName(inName)}_${p.id === 'q-still' ? '' : 'part'}%03d.${ext}` : outputName(inName, ext);
  let args = cleanArgs(buildCommand(p, o, IN_MARK, OUT_MARK, info), { [IN_MARK]: inName, [OUT_MARK]: outName })
    .filter((a) => a !== '-y');                        // 手元のファイルを黙って上書きしない
  // JPEG：ブラウザでは PNG で書き出してから変換している。ffmpeg なら直接 JPEG にできる（高画質）
  const ffExt = typeof p.ffExt === 'function' ? p.ffExt(ext) : p.ffExt;
  if (ffExt === 'png' && ext === 'jpg') args.splice(args.length - 1, 0, '-q:v', '2');
  notes.push(['cmd.overwrite', {}]);
  return { args, notes };
}
async function renderCommand() {
  const my = ++cmdGen;
  CMD.text.value = t('cmd.making');
  CMD.notes.textContent = '';
  try {
    const { args, notes } = await makeCommandArgs();
    if (my !== cmdGen) return;
    const g = useGpu(args, CMD.gpu.value);
    if (CMD.gpu.value !== 'cpu') notes.push(g.changed ? ['cmd.gpuNote', {}] : ['cmd.gpuUnused', {}]);
    CMD.text.value = toCommand(g.args, CMD.os.value);
    for (const [k, v] of notes) { const li = document.createElement('li'); li.textContent = t(k, v); CMD.notes.appendChild(li); }
  } catch (e) {
    if (my !== cmdGen) return;
    CMD.text.value = '';
    const li = document.createElement('li'); li.textContent = e?.message || String(e); CMD.notes.appendChild(li);
  }
}
// 使うところ（OS）は、ブラウザから決める（あとで選び直せる）
CMD.os.value = /Mac|iPhone|iPad|Linux|Android/i.test(navigator.userAgent) && !/Windows/i.test(navigator.userAgent) ? 'unix' : 'win';
CMD.btn.addEventListener('click', () => { CMD.panel.hidden = false; renderCommand(); CMD.panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
CMD.close.addEventListener('click', () => { CMD.panel.hidden = true; CMD.btn.focus(); });
CMD.os.addEventListener('change', renderCommand);
CMD.gpu.addEventListener('change', renderCommand);
CMD.copy.addEventListener('click', async () => {
  if (!CMD.text.value) return;
  try { await navigator.clipboard.writeText(CMD.text.value); } catch { CMD.text.select(); document.execCommand('copy'); }
  const old = CMD.copy.textContent; CMD.copy.textContent = t('cmd.copied'); setTimeout(() => { CMD.copy.textContent = old; }, 1500);
});
// 開いている間は、設定・プリセット・ファイルを変えたら作り直す
let cmdTimer = 0;
const cmdRefresh = () => { if (CMD.panel.hidden) return; clearTimeout(cmdTimer); cmdTimer = setTimeout(renderCommand, 300); };
$('optionsBox')?.addEventListener('change', cmdRefresh);
$('optionsBox')?.addEventListener('input', cmdRefresh);
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-id]') || e.target.closest?.('.tab')) cmdRefresh(); });
$('fileInput')?.addEventListener('change', cmdRefresh);

el.run.addEventListener('click', async () => {
  if (running) return;
  let o;
  try { o = readOptions(); } catch (e) { alert(e.message); return; }
  const p = byId(selection.preset);
  // ウォーターマークの画像は、実行の前に 1 回だけ作る（文字が空・画像が未選択ならここで案内する）
  // 実行の前に 1 回だけ用意するもの（足りなければここで案内する）：ウォーターマークの画像、差し替える音声、字幕
  try {
    if (p.watermark) o.wmBlob = await makeWatermark(o);
    if (p.extraFile === 'audio') {
      o.extraFile = el.audioFile.files[0];
      if (!o.extraFile) throw new LocalizedError('err.audioNoFile');
    }
    if (p.id === 'q-subs') o.subCues = await readSubtitles(el.subFile.files[0]);
    if (p.combine && jobs.filter((j) => j.state === 'pending').length < 2) throw new LocalizedError('err.concatFew');
  } catch (e) { alert(e.message); return; }
  if (running) return;   // 画像を作っている間に二重に押された
  // 保存済みのカスタム引数は、このページで初めて実行する前に中身を見せて確認する
  // （GitHub Pages では同じユーザーのほかのページとブラウザの保存領域を共有するため、そこから書き換えられていないか）
  if (p.id === 'custom' && !trustedCustom.has(o.custom)) {
    if (!confirm(t('custom.runConfirm', { args: o.custom }))) return;
    trustedCustom.add(o.custom);
  }
  running = true;
  cancelled = false;
  updateRunButton();
  // 実行中は「変換する」が押せなくなるので、キーボードのフォーカスを「中止」へ移す（終わったら戻す）
  const hadFocus = document.activeElement === el.run;
  if (hadFocus) el.cancel.focus();
  // つなげる：キューの全部（待機中のもの）を 1 回で
  if (p.combine) {
    const list = jobs.filter((j) => j.state === 'pending');
    // 順番待ちの間に削除されないよう、先に「実行中」にする
    for (const j of list) setJob(j, 'running', 'job.preparing', {}, 0);
    try {
      await withEngine(() => runCombine(list, p, o));
    } catch (e) {
      for (const j of list) {
        if (cancelled) setJob(j, 'pending', 'job.pending', {}, 0);
        else setJob(j, 'error', null, null, 1, e);
      }
      appendLog(`!! ${e?.message || e}`);
      if (!cancelled) {
        // 再試行はどのジョブからでもできるようにする（1 件目を取り除いても残りをやり直せるように）
        const buttons = list.map((j) => {
          const retry = i18nButton('job.retry', () => {
            for (const b of buttons) b.remove();
            for (const x of list) if (jobs.includes(x) && x.state === 'error') setJob(x, 'pending', 'job.pending', {}, 0);
            if (!ffmpeg && !loading) loadEngine().catch(() => {});
            updateRunButton();
          });
          j.li.querySelector('.job-actions').prepend(retry);
          return retry;
        });
      }
    }
  }
  for (const job of p.combine ? [] : jobs.filter((j) => j.state === 'pending')) {
    if (cancelled) break;
    // 実行中に「削除」や「一覧をクリア」で消されたものは飛ばす
    if (!jobs.includes(job) || job.state !== 'pending') continue;
    try {
      await withEngine(() => runJob(job, p, o));
    } catch (e) {
      if (cancelled) {
        job.wasCancelled = true;
        setJob(job, 'error', 'job.cancelled', {}, 1);
      } else {
        setJob(job, 'error', null, null, 1, e);
        const retry = i18nButton('job.retry', () => {
          retry.remove();
          setJob(job, 'pending', 'job.pending', {}, 0);
          if (!ffmpeg && !loading) loadEngine().catch(() => {});
          updateRunButton();
        });
        job.li.querySelector('.job-actions').prepend(retry);
      }
      appendLog(`!! ${e?.message || e}`);
    }
  }
  running = false;
  if (cancelled) {
    for (const j of jobs) {
      if (j.wasCancelled) { j.wasCancelled = false; setJob(j, 'pending', 'job.pending', {}, 0); }
    }
  }
  updateRunButton();
  if (hadFocus && (document.activeElement === el.cancel || document.activeElement === document.body)) {
    (el.run.disabled ? el.drop : el.run).focus();
  }
});

el.cancel.addEventListener('click', () => {
  if (!running) return;
  cancelled = true;     // エンジンの読み込み直し中でも、残りのジョブは実行しない
  currentFast?.cancel().catch(() => {});
  // ブラウザだけの変換（HEIC）はエンジンを使っていないので、捨てて読み込み直さない（1 枚が終わったところで止まる）
  if (!ffmpeg || byId(selection.preset)?.browser) return;
  ffmpeg.terminate();   // ワーカーを停止。次回実行時に再ロードされる
  ffmpeg = null;
  setEngine('loading', 'engine.restarting', 1);
  loadEngine().catch(() => {});
});

// ---------------------------------------------------------------------------
// 起動
// ---------------------------------------------------------------------------
// タッチ操作の端末（スマホ・タブレット）向けの調整
const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
const LAZY_ENGINE = IS_TOUCH || navigator.connection?.saveData === true;
if (IS_TOUCH) document.querySelector('.drop-main').dataset.i18n = 'drop.mainTouch';

// 言語：ページ（日本語版／英語版）ごとに固定。前に選んだ言語と違えばそちらへ移る
// 英語版へ移る途中（lang-redirect.js）なら、ここで起動処理を止める（エンジンの読み込みなどを始めない）
if (initLanguage(store)) await new Promise(() => {});
applyStatic();

myPresets = sanitizePresets(store.get('mypresets', []));
initSettings();
renderMemBanner();
renderQuick();
renderFormats();
renderMy();
let saved = store.get('state', null);
if (!saved || typeof saved !== 'object') saved = null;
if (saved?.fields && typeof saved.fields === 'object') {
  // 保存値も検証してから反映する（不正な値は初期値のまま）
  const f = {};
  for (const k of Object.keys(FIELDS)) {
    if (!own(saved.fields, k)) continue;
    const v = cleanOption(k, saved.fields[k]);
    if (v !== undefined) f[k] = v;
  }
  setFieldValues(f);
}
if (saved?.selection && typeof saved.selection === 'object' && byId(saved.selection.preset)) {
  selection = {
    preset: saved.selection.preset,
    my: myPresets.some((m) => m.id === saved.selection.my) ? saved.selection.my : null,
  };
}
updateSelectionUI();
showTab(['quick', 'format', 'my'].includes(saved?.tab) ? saved.tab : 'quick');
el.crfOut.textContent = FIELDS.crf.value;
updateRunButton();
// スマホ（タッチ操作）や通信量節約モードでは、約31MBのエンジンをファイル選択まで読み込まない
if (LAZY_ENGINE) setEngine('idle', 'engine.idle', 0);
else loadEngine().catch((e) => appendLog(`!! engine: ${e?.message || e}`));

// WebCodecs による高速変換：設定（ブラウザに保存）と、この環境で使えるかの確認
el.fast.checked = store.get('useFast', true) !== false;
el.fast.addEventListener('change', () => store.set('useFast', el.fast.checked));
import('./fast.js')
  .then((m) => m.fastSupported())
  .then((ok) => { fastOK = ok; updateSelectionUI(); })
  .catch(() => {});

// 起動処理の終わり（自動テストが「移動しなかった」ことを確かめる目印にも使う）
document.documentElement.dataset.ready = '';
