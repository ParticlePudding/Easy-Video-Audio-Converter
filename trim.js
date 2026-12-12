// トリミングページ：波形を見ながら範囲を選び、ffmpeg.wasm で切り出す
import { FFmpeg } from './vendor/ffmpeg/index.js';
import { store, extOf, baseName, fmtSize, VIDEO_EXTS } from './common.js';
import { t, initLanguage, applyStatic } from './i18n.js';
import { LOCAL_ONLY, getCoreURLs, loadFFmpeg } from './engine.js';
import { lowMemoryNotice, isTooLarge, fileSizeLimit, isOutOfMemory, ffmpegErrorKey, limitLabel } from './memory.js';
import { initSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const el = {
  engine: $('engine'), engineText: $('engineText'), engineRetry: $('engineRetry'), engineBar: $('engineBar'),
  drop: $('drop'), fileInput: $('fileInput'), editor: $('editor'),
  fileName: $('fileName'), fileMeta: $('fileMeta'), openOther: $('openOther'),
  video: $('video'), audio: $('audio'), noPlay: $('noPlay'), lenBig: $('lenBig'),
  playSel: $('playSel'), playAll: $('playAll'), loop: $('loop'), posOut: $('posOut'), stagePos: $('stagePos'),
  zoom: $('zoom'), zoomIn: $('zoomIn'), zoomOut: $('zoomOut'), zoomFit: $('zoomFit'),
  tl: $('tl'), tlInner: $('tlInner'), canvas: $('wave'), waveNote: $('waveNote'),
  startIn: $('startIn'), endIn: $('endIn'), lenIn: $('lenIn'), setStart: $('setStart'), setEnd: $('setEnd'), snap: $('snap'),
  startF: $('startF'), endF: $('endF'), lenF: $('lenF'), lenFramesBig: $('lenFramesBig'), posFrame: $('posFrame'), fpsInfo: $('fpsInfo'),
  fmt: $('fmt'), quality: $('quality'), abr: $('abr'), mute: $('mute'),
  qualityField: $('qualityField'), abrField: $('abrField'), muteField: $('muteField'),
  exportBtn: $('exportBtn'), cancelBtn: $('cancelBtn'), exportStatus: $('exportStatus'), srStatus: $('srStatus'), log: $('log'),
};
// 指で操作する端末では「クリック」ではなく「タップ」と案内する
if (matchMedia('(pointer: coarse)').matches) document.querySelector('.trim-drop .drop-main').dataset.i18n = 'trim.dropTouch';


// ---------------------------------------------------------------------------
// 状態
// ---------------------------------------------------------------------------
const MIN_LEN_SEC = 0.05;      // 選択範囲の最短（秒）。動画は 1 フレームまで選べるよう minLen() で短くする
const PEAK_RATE = 200;         // 波形データの細かさ（1 秒あたりの点数）
const DECODE_RATE = 8000;      // 波形用に音声を間引くサンプリング周波数
const MAX_DECODE_BYTES = 150 * 1024 * 1024;   // これより大きいファイルはブラウザでなく ffmpeg で波形を作る
// ブラウザの音声デコードは元のサンプリング周波数で全体を展開するため、長い音声はメモリを大きく使う → ffmpeg に任せる
const MAX_DECODE_SECONDS = matchMedia('(pointer: coarse)').matches ? 300 : 900;
const META_TIMEOUT_MS = 8000;  // 再生用の読み込みが止まったときに待ち続けない
const MAX_PPS_BASE = 1500;     // 最大ズーム（1 秒あたりのピクセル数）
// 要素の幅にはブラウザの上限（Firefox で約 1,700 万 px）があるので、長いファイルは最大ズームを抑える
const maxPps = () => Math.min(MAX_PPS_BASE, 15_000_000 / Math.max(1, state.duration));

const state = {
  file: null, url: null, kind: null, media: null, canPlay: true,
  duration: 0, peaks: null, waveGain: 1,
  start: 0, end: 0,
  pps: 100, minPps: 10,
  selPlaying: false,
  mounted: false,
  fps: null,          // 動画のフレームレート（不明なら null）
  vfr: false,         // 可変フレームレートらしいとき true
};

const minLen = () => (state.fps ? Math.min(MIN_LEN_SEC, 1 / state.fps) : MIN_LEN_SEC);

// ---------------------------------------------------------------------------
// フレーム
// ---------------------------------------------------------------------------
// よくある NTSC 系のフレームレートは正確な分数に直す（29.97 → 30000/1001 など）
function normalizeFps(v) {
  for (const base of [24, 30, 48, 60, 120]) {
    const ntsc = (base * 1000) / 1001;
    if (Math.abs(v - ntsc) < 0.006) return ntsc;
    if (Math.abs(v - base) < 0.006) return base;
  }
  return v;
}
const fpsLabel = (f) => (Number.isInteger(f) ? String(f) : f.toFixed(3).replace(/0+$/, ''));
// 境界（開始・終了）の時刻 → フレーム番号
const boundaryFrame = (time) => Math.round(time * state.fps);
// 再生位置の時刻 → いま表示されているフレーム番号
const shownFrame = (time) => Math.floor(time * state.fps + 1e-3);
const frameTime = (f) => f / state.fps;
const isAligned = (time) => !!state.fps && Math.abs(time * state.fps - Math.round(time * state.fps)) < 1e-4;

function showFrameUI() {
  const on = !!state.fps;
  for (const e of document.querySelectorAll('.frame-only')) e.hidden = !on;
  if (on) {
    el.fpsInfo.textContent = t('trim.fpsInfo', { fps: fpsLabel(state.fps) }) + (state.vfr ? ` ${t('trim.vfr')}` : '');
  }
  setupSnap();
}

function setupSnap() {
  const opts = state.fps ? ['frame', '0.1', 'off'] : ['0.1', 'off'];
  const prev = el.snap.value;
  el.snap.innerHTML = '';
  for (const v of opts) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = t(`trim.snap.${v === '0.1' ? 'tenth' : v}`);
    el.snap.appendChild(o);
  }
  el.snap.value = opts.includes(prev) && !(state.fps && prev === '0.1' && !el.snap.dataset.userSet) ? prev : opts[0];
}
el.snap.addEventListener('change', () => { el.snap.dataset.userSet = '1'; });

// ---------------------------------------------------------------------------
// ffmpeg エンジン（必要になったときに読み込む）
// ---------------------------------------------------------------------------
let ffmpeg = null;
let loading = null;
let logCapture = null;
let onLogLine = null;

function setEngine(st, key, ratio, vars = {}) {
  el.engine.dataset.state = st;
  el.engineRetry.hidden = st !== 'error';
  el.engineText.textContent = t(key, vars);
  // 未読込の短い表示には、詳しい説明をツールチップで添える
  el.engine.title = key.endsWith('ngineIdle') || key === 'engine.idle' ? t(`${key}Long`) : '';
  if (ratio != null) el.engineBar.style.width = `${Math.round(ratio * 100)}%`;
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
    ff.on('log', ({ message }) => { logCapture?.push(message); onLogLine?.(message); appendLog(message); });
    await loadFFmpeg(ff, urls);
    ffmpeg = ff;
    state.mounted = false;
    setEngine('ready', 'engine.ready', 1);
    return ff;
  })().catch((e) => {
    setEngine('error', 'engine.error', null, { msg: e?.message || e });
    throw e;
  }).finally(() => { loading = null; updateExportUI(); });
  return loading;
}
// 読み込みに失敗したら、ページを開き直さずにやり直せるようにする
el.engineRetry.addEventListener('click', () => { loadEngine().catch(() => {}); });

// ffmpeg は 1 つずつしか動かせないので、解析・波形作成・書き出しを順番に実行する
let engineQueue = Promise.resolve();
function withEngine(fn) {
  const run = engineQueue.then(fn, fn);
  engineQueue = run.catch(() => {});
  return run;
}

// エンジンを捨てて、次に使うときに読み込み直す（メモリ不足で落ちたときなど）
function resetEngine() {
  try { ffmpeg?.terminate(); } catch {}
  ffmpeg = null;
  state.mounted = false;
  setEngine('idle', 'trim.engineIdle', 0);
  if (state.file) loadEngine().catch(() => {});
}

// ffmpeg を実行。wasm がメモリ不足で落ちた・ffmpeg がメモリ確保に失敗したときは分かりやすいエラーにする
class OutOfMemory extends Error {}
async function execSafe(ff, args) {
  const mark = logBuf.length;
  let code;
  try { code = await ff.exec(args); }
  catch (e) {
    // exec 自体が例外 → Worker は使えない状態なので作り直す
    resetEngine();
    if (isOutOfMemory(e?.message, logBuf.slice(mark))) throw new OutOfMemory(t('err.oom'));
    throw e;
  }
  if (code !== 0 && isOutOfMemory(logBuf.slice(Math.max(0, mark - 200)))) throw new OutOfMemory(t('err.oom'));
  return code;
}

// 入力ファイルを /in にマウント（ファイル全体を wasm メモリにコピーしない）
async function mountInput(ff) {
  if (state.mounted) return `/in/${state.file.name}`;
  await ff.createDir('/in').catch(() => {});
  await ff.unmount('/in').catch(() => {});
  await ff.mount('WORKERFS', { files: [state.file] }, '/in');
  state.mounted = true;
  return `/in/${state.file.name}`;
}

let logBuf = '';
let logPending = false;
function appendLog(line) {
  logBuf += line + '\n';
  if (logBuf.length > 200_000) logBuf = logBuf.slice(-200_000);
  if (logPending) return;
  logPending = true;
  requestAnimationFrame(() => { el.log.textContent = logBuf; el.log.scrollTop = el.log.scrollHeight; logPending = false; });
}

// ---------------------------------------------------------------------------
// ファイル読み込み
// ---------------------------------------------------------------------------

// 端末のメモリに対して大きいファイルなら、失敗するかもしれないことを先に知らせる
// 1 画面に収めるため、ファイルを開いた後は注意文をファイル名の行に 1 行で出す（全文はマウスを乗せると表示）
function renderFileWarn() {
  const w = $('fileWarn');
  const n = lowMemoryNotice();
  let text = '';
  if (state.file && isTooLarge(state.file.size)) text = t('mem.fileWarn', { limit: limitLabel() });
  else if (state.file && n) text = t(n.key, n.vars);
  w.hidden = !text;
  w.textContent = text;
  w.title = text;
}
// メモリの上限（設定）を変えたら、注意を付け直す
addEventListener('memlimitchange', () => { renderFileWarn(); renderMemBanner(); });
function renderMemBanner() {
  const box = $('memBanner');
  const n = lowMemoryNotice();
  box.hidden = !n || !!state.file;
  if (n) box.textContent = t(n.key, n.vars);
}

function fmtTime(sec, digits = 2) {
  const neg = sec < 0 ? '-' : '';
  sec = Math.abs(sec);
  const m = Math.floor(sec / 60);
  const s = (sec - m * 60).toFixed(digits).padStart(digits ? digits + 3 : 2, '0');
  return `${neg}${m}:${s}`;
}

async function openFile(file) {
  if (!file) return;
  // 書き出し中は別のファイルを開かない（範囲やファイル名の取り違えを防ぐ）
  if (exporting) { setStatus('trim.busy'); return; }
  stopPlayback();
  if (state.url) URL.revokeObjectURL(state.url);
  // 前のファイルのマウント解除は順番待ちに入れる（書き出し中でも画面を止めない）
  if (state.mounted && ffmpeg?.loaded) { const ff = ffmpeg; withEngine(() => ff.unmount('/in').catch(() => {})); }
  Object.assign(state, { file, url: URL.createObjectURL(file), mounted: false, peaks: null, duration: 0, canPlay: true, fps: null, vfr: false });
  showFrameUI();
  const isVideo = (file.type || '').startsWith('video/') || VIDEO_EXTS.includes(extOf(file.name));
  state.kind = isVideo ? 'video' : 'audio';
  el.editor.classList.toggle('is-audio', !isVideo);
  armLeaveGuard();
  state.media = isVideo ? el.video : el.audio;
  el.video.hidden = !isVideo;
  el.audio.hidden = true;
  el.noPlay.hidden = true;
  el.waveNote.hidden = true;
  el.video.removeAttribute('src');
  el.audio.removeAttribute('src');
  el.drop.hidden = true;
  el.editor.hidden = false;
  el.fileName.textContent = file.name;
  el.fileMeta.textContent = fmtSize(file.size);
  renderFileWarn();
  renderMemBanner();
  statusView = null;
  renderStatus();
  setupFormats();

  // エンジンは裏で読み込みを始めておく（書き出し・大きいファイルの波形に必要）
  loadEngine().catch(() => {});

  // 再生用（ブラウザが再生できる形式なら）
  const media = state.media;
  const meta = new Promise((resolve) => {
    const ok = () => { cleanup(); resolve(Number.isFinite(media.duration) ? media.duration : 0); };
    const ng = () => { cleanup(); state.canPlay = false; resolve(0); };
    const cleanup = () => { media.removeEventListener('loadedmetadata', ok); media.removeEventListener('error', ng); };
    media.addEventListener('loadedmetadata', ok);
    media.addEventListener('error', ng);
    setTimeout(() => { cleanup(); resolve(0); }, META_TIMEOUT_MS);
    media.src = state.url;
    media.load();
  });

  const mediaDur = await meta;
  if (state.file !== file) return;
  // 拡張子は動画でも映像のないファイル（ブラウザで録音した WebM、音声だけの MP4 など）は音声として扱う
  if (state.kind === 'video' && state.canPlay && mediaDur && !el.video.videoWidth) switchToAudio();
  const wave = await buildPeaks(file, mediaDur).catch((e) => ({ error: e }));
  if (state.file !== file) return;   // 途中で別のファイルが開かれた
  if (!state.canPlay) { el.video.hidden = true; el.noPlay.hidden = false; }
  state.peaks = wave?.peaks || null;
  state.waveGain = waveGain(state.peaks);
  state.duration = mediaDur || wave?.duration || (await probeDuration().catch(() => 0));
  if (!state.peaks) {
    el.waveNote.hidden = false;
    el.waveNote.textContent = wave?.error instanceof OutOfMemory ? t('err.oom') : t('trim.noWave');
  }
  if (!state.duration) {
    el.waveNote.hidden = false;
    el.waveNote.textContent = t('trim.noDuration');
    return;
  }
  state.start = 0;
  state.end = state.duration;
  fitZoom();
  syncInputs();
  draw();
  updateExportUI();   // 長さが分かったので書き出しボタンを有効にする
  // 動画はフレームレートを調べて、フレーム番号での表示・指定を有効にする
  if (state.kind === 'video') {
    const info = await probe().catch(() => null);
    if (state.file !== file || !info) return;
    if (!info.hasVideo) { switchToAudio(); return; }
    if (!info.fps) return;
    state.fps = info.fps;
    state.vfr = info.vfr;
    // 終了をフレームの境界にそろえる（長さがちょうど N フレームになるように）
    state.end = Math.min(state.duration, frameTime(Math.floor(state.duration * state.fps + 1e-6)));
    showFrameUI();
    syncInputs();
    draw();
  }
}

// 映像がないと分かったファイルを、音声の画面・書き出し形式に切り替える（再生は video 要素のまま）
function switchToAudio() {
  state.kind = 'audio';
  el.editor.classList.add('is-audio');
  el.video.hidden = true;
  setupFormats();
  showFrameUI();
}

// ---------------------------------------------------------------------------
// 波形データ（min / max のピーク列）
// ---------------------------------------------------------------------------
// 小さい音でも形が見えるよう、いちばん大きい山が高さの 9 割になるまで拡大する（最大 8 倍）
function waveGain(p) {
  if (!p) return 1;
  let m = 0;
  for (let i = 0; i < p.min.length; i++) m = Math.max(m, -p.min[i], p.max[i]);
  return m > 0 ? Math.min(8, Math.max(1, 0.9 / m)) : 1;
}

function peaksFromSamples(channels, rate) {
  const step = Math.max(1, Math.round(rate / PEAK_RATE));
  const len = channels[0].length;
  const n = Math.ceil(len / step);
  const min = new Float32Array(n), max = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let lo = 0, hi = 0;
    const from = i * step, to = Math.min(len, from + step);
    for (const ch of channels) {
      for (let j = from; j < to; j++) { const v = ch[j]; if (v < lo) lo = v; else if (v > hi) hi = v; }
    }
    min[i] = lo; max[i] = hi;
  }
  return { min, max, rate: rate / step };
}

async function buildPeaks(file, knownDuration) {
  // 小さめで短いファイルはブラウザの音声デコーダで（速い）。8kHz に間引いてメモリを節約
  const shortEnough = knownDuration ? knownDuration <= MAX_DECODE_SECONDS : file.size <= 30 * 1024 * 1024;
  if (file.size <= MAX_DECODE_BYTES && shortEnough) {
    try {
      const buf = await file.arrayBuffer();
      const ctx = new OfflineAudioContext(1, 1, DECODE_RATE);
      const audio = await ctx.decodeAudioData(buf);
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
      return { peaks: peaksFromSamples(channels, audio.sampleRate), duration: audio.duration };
    } catch { /* ブラウザが読めない形式 → ffmpeg へ */ }
  }
  // ffmpeg で音声だけをモノラル 8kHz の生データにして読み込む
  return withEngine(() => peaksByFfmpeg());
}
async function peaksByFfmpeg() {
  const ff = await loadEngine();
  const inPath = await mountInput(ff);
  const out = '/wave.pcm';
  const code = await execSafe(ff, ['-hide_banner', '-y', ...LOCAL_ONLY, '-i', inPath, '-vn', '-ac', '1', '-ar', String(DECODE_RATE),
    '-f', 's16le', '-threads', '1', ...LOCAL_ONLY, out]);
  if (code !== 0) { await ff.deleteFile(out).catch(() => {}); throw new Error('no audio'); }
  const data = await ff.readFile(out);
  await ff.deleteFile(out).catch(() => {});
  const i16 = new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2));
  const f32 = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
  return { peaks: peaksFromSamples([f32], DECODE_RATE), duration: f32.length / DECODE_RATE };
}

// ffmpeg -i の出力から長さとフレームレートを読む
const probe = () => withEngine(probeNow);
async function probeNow() {
  const ff = await loadEngine();
  const inPath = await mountInput(ff);
  logCapture = [];
  let text = '';
  try { await ff.exec(['-hide_banner', ...LOCAL_ONLY, '-i', inPath]); }
  finally { text = logCapture.join('\n'); logCapture = null; }
  const info = { duration: 0, fps: null, vfr: false, hasVideo: false };
  const m = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (m) info.duration = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  const v = text.split('\n').find((l) => /Stream #\d+:\d+.*: Video:/.test(l) && !/attached pic/.test(l));
  if (v) {
    info.hasVideo = true;
    const avg = Number(v.match(/([\d.]+) fps/)?.[1]);
    const tbr = Number(v.match(/([\d.]+) tbr/)?.[1]);
    // 公称のフレームレート（tbr）を優先。平均（fps）と大きく違えば可変フレームレートとみなす
    const raw = tbr > 0 && tbr <= 240 ? tbr : avg;
    if (raw > 0) {
      info.fps = normalizeFps(raw);
      info.vfr = avg > 0 && Math.abs(avg - raw) / raw > 0.01;
    }
  }
  return info;
}
const probeDuration = async () => (await probe()).duration;

// ---------------------------------------------------------------------------
// 選択範囲
// ---------------------------------------------------------------------------
const round2 = (v) => Math.round(v * 100) / 100;
// ドラッグ時のそろえ方（フレーム単位 / 0.1 秒単位 / 0.01 秒）
function snapT(v) {
  if (el.snap.value === 'frame' && state.fps) return frameTime(Math.round(v * state.fps));
  if (el.snap.value === '0.1') return Math.round(v * 10) / 10;
  return round2(v);
}
// 数値入力・ボタン操作のときは、フレーム単位モードならフレームにそろえる
const fit = (v) => (el.snap.value === 'frame' && state.fps ? frameTime(Math.round(v * state.fps)) : v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function setRange(start, end, { keep = null } = {}) {
  const d = state.duration;
  start = clamp(start, 0, d);
  end = clamp(end, 0, d);
  if (end - start < minLen()) {
    if (keep === 'end') start = Math.max(0, end - minLen());
    else end = Math.min(d, start + minLen());
    if (end - start < minLen()) start = Math.max(0, end - minLen());
  }
  // 誤差だけ丸める（フレームの境界 n/fps を保つため 0.01 秒では丸めない）
  const prevStart = state.start, prevEnd = state.end;
  state.start = Math.round(start * 1e6) / 1e6;
  state.end = Math.round(end * 1e6) / 1e6;
  syncInputs();
  // 動かした端のフレームをプレビューに出す（終了が動いたときは、範囲に入る最後のフレーム）
  if (state.start !== prevStart && state.end === prevEnd) showEdge('start');
  else if (state.end !== prevEnd) showEdge(state.start !== prevStart && keep !== 'end' ? 'start' : 'end');
  draw();
}

function showEdge(which) {
  const m = state.media;
  if (!m || !state.canPlay || !m.paused || exporting) return;
  // フレームの途中（1/4 フレーム先）を指すと、ブラウザがそのフレームを確実に表示する
  const q = state.fps ? 0.25 / state.fps : 0;
  const t = which === 'start' ? state.start + q
    : state.fps ? frameTime(Math.max(boundaryFrame(state.start), boundaryFrame(state.end) - 1)) + q
    : Math.max(state.start, state.end - 0.01);
  seek(t);
}

function syncInputs() {
  const len = state.end - state.start;
  const d = state.fps ? 3 : 2;   // 動画はフレーム単位が分かるよう 3 桁
  const put = (input, v) => { if (document.activeElement !== input) input.value = v; };
  put(el.startIn, state.start.toFixed(d));
  put(el.endIn, state.end.toFixed(d));
  put(el.lenIn, len.toFixed(d));
  el.startIn.max = el.endIn.max = el.lenIn.max = state.duration.toFixed(d);
  el.lenBig.textContent = len.toFixed(2);
  $('lenMini').textContent = len.toFixed(2);
  if (state.fps) {
    const sf = boundaryFrame(state.start), ef = boundaryFrame(state.end);
    put(el.startF, sf);
    put(el.endF, ef);
    put(el.lenF, ef - sf);
    el.startF.max = el.endF.max = el.lenF.max = String(Math.floor(state.duration * state.fps + 1e-6));
    el.lenFramesBig.textContent = String(ef - sf);
    $('lenMiniF').textContent = String(ef - sf);
  }
}

const num = (input) => { const v = parseFloat(input.value); return Number.isFinite(v) ? v : null; };
el.startIn.addEventListener('change', () => { let v = num(el.startIn); if (v != null) { v = fit(v); setRange(v, Math.max(state.end, v + minLen()), { keep: 'start' }); } else syncInputs(); });
el.endIn.addEventListener('change', () => { let v = num(el.endIn); if (v != null) { v = fit(v); setRange(Math.min(state.start, v - minLen()), v, { keep: 'end' }); } else syncInputs(); });
el.lenIn.addEventListener('change', () => {
  let v = num(el.lenIn);
  if (v == null || v < minLen()) { syncInputs(); return; }
  v = Math.max(fit(v), state.fps && el.snap.value === 'frame' ? frameTime(1) : minLen());
  // 開始はそのまま。終わりが足りなければ開始を前にずらす
  let start = state.start;
  if (start + v > state.duration) start = Math.max(0, state.duration - v);
  setRange(start, start + v, { keep: 'start' });
});
// フレーム番号での指定（終了は「そのフレームの手前まで」、長さ＝終了−開始）
const int = (input) => { const v = parseInt(input.value, 10); return Number.isFinite(v) ? v : null; };
const maxFrame = () => Math.floor(state.duration * state.fps + 1e-6);
function setFrames(sf, ef, keep) {
  const mf = maxFrame();
  sf = clamp(sf, 0, mf - 1);
  ef = clamp(ef, 1, mf);
  if (ef <= sf) { if (keep === 'end') sf = ef - 1; else ef = sf + 1; }
  if (ef > mf) { ef = mf; sf = Math.min(sf, ef - 1); }
  setRange(frameTime(sf), frameTime(ef), { keep });
}
el.startF.addEventListener('change', () => { const v = int(el.startF); if (v == null) return syncInputs(); setFrames(v, Math.max(boundaryFrame(state.end), v + 1), 'start'); });
el.endF.addEventListener('change', () => { const v = int(el.endF); if (v == null) return syncInputs(); setFrames(Math.min(boundaryFrame(state.start), v - 1), v, 'end'); });
el.lenF.addEventListener('change', () => {
  const n = int(el.lenF);
  if (n == null || n < 1) return syncInputs();
  let sf = boundaryFrame(state.start);
  if (sf + n > maxFrame()) sf = Math.max(0, maxFrame() - n);
  setFrames(sf, sf + n, 'start');
});
for (const b of document.querySelectorAll('[data-fnudge]')) {
  b.addEventListener('click', () => {
    if (!state.fps) return;
    const d = Number(b.dataset.d);
    const sf = boundaryFrame(state.start), ef = boundaryFrame(state.end);
    if (b.dataset.fnudge === 'start') setFrames(sf + d, ef, 'start');
    else if (b.dataset.fnudge === 'end') setFrames(sf, ef + d, 'end');
    else {
      const n = Math.max(1, ef - sf + d);
      const s2 = sf + n > maxFrame() ? Math.max(0, maxFrame() - n) : sf;
      setFrames(s2, s2 + n, 'start');
    }
  });
}

for (const input of [el.startIn, el.endIn, el.lenIn, el.startF, el.endF, el.lenF]) {
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  input.addEventListener('blur', syncInputs);
}
for (const b of document.querySelectorAll('[data-nudge]')) {
  b.addEventListener('click', () => {
    const d = Number(b.dataset.d);
    if (b.dataset.nudge === 'start') setRange(fit(state.start + d), state.end, { keep: 'start' });
    else if (b.dataset.nudge === 'end') setRange(state.start, fit(state.end + d), { keep: 'end' });
    else {
      const len = Math.max(minLen(), fit(state.end - state.start + d));
      let start = state.start;
      if (start + len > state.duration) start = Math.max(0, state.duration - len);
      setRange(start, start + len, { keep: 'start' });
    }
  });
}
const playhead = () => (state.media && state.canPlay ? state.media.currentTime : state.cursor || 0);
// フレーム単位モードでは、いま表示されているフレームの先頭を境界にする
const playheadBoundary = () => (el.snap.value === 'frame' && state.fps ? frameTime(shownFrame(playhead())) : playhead());
el.setStart.addEventListener('click', () => { const p = playheadBoundary(); setRange(p, Math.max(state.end, p + minLen()), { keep: 'start' }); });
el.setEnd.addEventListener('click', () => { const p = playheadBoundary(); setRange(Math.min(state.start, p - minLen()), p, { keep: 'end' }); });

// ---------------------------------------------------------------------------
// 再生
// ---------------------------------------------------------------------------
function seek(time) {
  time = clamp(time, 0, state.duration);
  state.cursor = time;
  if (state.media && state.canPlay) state.media.currentTime = time;
  draw();
}

function stopPlayback() {
  state.selPlaying = false;
  state.media?.pause();
  updatePlayButtons();
}

function playSelection() {
  if (!state.canPlay || !state.media) return;
  if (state.selPlaying && !state.media.paused) { stopPlayback(); return; }
  state.selPlaying = true;
  state.media.currentTime = state.start;
  state.media.play().catch(() => {});
  updatePlayButtons();
}

function togglePlay() {
  if (!state.canPlay || !state.media) return;
  if (!state.media.paused) { stopPlayback(); return; }
  state.selPlaying = false;
  if (state.media.currentTime >= state.duration - 0.01) state.media.currentTime = 0;
  state.media.play().catch(() => {});
  updatePlayButtons();
}

function updatePlayButtons() {
  const playing = state.media && !state.media.paused;
  const selOn = playing && state.selPlaying, allOn = playing && !state.selPlaying;
  el.playSel.textContent = t(selOn ? 'trim.stop' : 'trim.playSel');
  el.playSel.dataset.icon = selOn ? 'square' : 'play';
  el.playAll.textContent = t(allOn ? 'trim.pause' : 'trim.play');
  el.playAll.dataset.icon = allOn ? 'pause' : 'play';
}

el.playSel.addEventListener('click', playSelection);
el.playAll.addEventListener('click', togglePlay);
for (const m of [el.video, el.audio]) {
  m.addEventListener('pause', updatePlayButtons);
  m.addEventListener('play', updatePlayButtons);
  m.addEventListener('ended', () => { state.selPlaying = false; updatePlayButtons(); });
}

// 再生中の監視（選択範囲の終わりで止める／ループ、表示の更新）
function tick() {
  const m = state.media;
  if (m && !m.paused && state.selPlaying && m.currentTime >= state.end) {
    if (el.loop.checked) m.currentTime = state.start;
    else { m.pause(); m.currentTime = state.end; state.selPlaying = false; updatePlayButtons(); }
  }
  if (m && !m.paused) {
    followPlayhead();
    draw();
  }
  el.posOut.textContent = fmtTime(playhead(), state.fps ? 3 : 2);
  if (state.fps) el.posFrame.textContent = String(shownFrame(playhead()));
  // プレビューの上にも現在位置を重ねる（スマホで再生行が画面外にあっても分かるように）
  el.stagePos.textContent = state.fps ? `${el.posOut.textContent}${t('trim.sep')}f${el.posFrame.textContent}` : el.posOut.textContent;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------------------------------------------------------------------------
// タイムライン（ズーム・スクロール・描画）
// ---------------------------------------------------------------------------
const zoomToPps = (z) => state.minPps * Math.pow(maxPps() / state.minPps, z / 1000);
const ppsToZoom = (p) => Math.round((1000 * Math.log(p / state.minPps)) / Math.log(maxPps() / state.minPps));

function setPps(pps, anchorTime, anchorX) {
  state.pps = clamp(pps, state.minPps, Math.max(state.minPps, maxPps()));
  el.tlInner.style.width = `${Math.max(el.tl.clientWidth, Math.ceil(state.duration * state.pps))}px`;
  el.zoom.value = String(ppsToZoom(state.pps) || 0);
  if (anchorTime != null) el.tl.scrollLeft = anchorTime * state.pps - anchorX;
  draw();
}

function fitZoom() {
  state.minPps = Math.max(0.01, el.tl.clientWidth / Math.max(0.1, state.duration));
  setPps(state.minPps, 0, 0);
}

function zoomBy(factor) {
  const w = el.tl.clientWidth;
  // 再生位置が見えていればそこを中心に、なければ画面の中央を中心に拡大
  const ph = playhead() * state.pps - el.tl.scrollLeft;
  const x = ph >= 0 && ph <= w ? ph : w / 2;
  setPps(state.pps * factor, (el.tl.scrollLeft + x) / state.pps, x);
}

el.zoom.addEventListener('input', () => {
  const w = el.tl.clientWidth;
  const center = (el.tl.scrollLeft + w / 2) / state.pps;
  setPps(zoomToPps(Number(el.zoom.value)), center, w / 2);
});
el.zoomIn.addEventListener('click', () => zoomBy(2));
el.zoomOut.addEventListener('click', () => zoomBy(0.5));
el.zoomFit.addEventListener('click', fitZoom);
el.tl.addEventListener('scroll', () => draw());
el.tl.addEventListener('wheel', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;   // Ctrl（Mac は ⌘）＋ホイールで拡大縮小
  e.preventDefault();
  const x = e.clientX - el.tl.getBoundingClientRect().left;
  setPps(state.pps * (e.deltaY < 0 ? 1.25 : 0.8), (el.tl.scrollLeft + x) / state.pps, x);
}, { passive: false });
new ResizeObserver(() => {
  if (!state.duration) return;
  const wasFit = state.pps <= state.minPps * 1.001;
  state.minPps = Math.max(0.01, el.tl.clientWidth / state.duration);
  setPps(wasFit ? state.minPps : state.pps);
}).observe(el.tl);

function followPlayhead() {
  const x = playhead() * state.pps - el.tl.scrollLeft;
  const w = el.tl.clientWidth;
  if (x > w * 0.9 || x < 0) el.tl.scrollLeft = playhead() * state.pps - w * 0.1;
}

const RULER_H = 22;
const HANDLE_HIT = 10;
const HANDLE_HIT_TOUCH = 24;   // 指で操作するときは、ハンドルをつかめる範囲を広くする
let colors = null;
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  colors = { bg: v('--bg'), ink: v('--ink'), muted: v('--muted'), line: v('--line'), accent: v('--accent'), panel: v('--panel') };
}
// テーマ（ライト／ダーク）が変わったら、波形を新しい色で描き直す（theme.js が送る）
document.addEventListener('themechange', () => { readColors(); draw(); });

let drawPending = false;
function draw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => { drawPending = false; render(); });
}

function render() {
  if (!colors) readColors();
  const cv = el.canvas;
  const w = el.tl.clientWidth;
  const h = el.tl.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = `${w}px`; cv.style.height = `${h}px`;
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!state.duration) return;

  const pps = state.pps;
  const t0 = el.tl.scrollLeft / pps;
  const xOf = (time) => (time - t0) * pps;
  const waveTop = RULER_H, waveH = h - RULER_H, mid = waveTop + waveH / 2;

  // 背景・範囲外
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, waveTop, w, waveH);
  const sx = xOf(state.start), ex = xOf(state.end);
  ctx.fillStyle = colors.panel;
  ctx.fillRect(Math.max(0, sx), waveTop, Math.min(w, ex) - Math.max(0, sx), waveH);

  // 波形
  const p = state.peaks;
  if (p) {
    const amp = (waveH / 2 - 4) * (state.waveGain || 1);
    for (let x = 0; x < w; x++) {
      const ta = t0 + x / pps, tb = t0 + (x + 1) / pps;
      if (ta >= state.duration) break;
      let i0 = Math.floor(ta * p.rate), i1 = Math.max(i0 + 1, Math.ceil(tb * p.rate));
      i1 = Math.min(i1, p.min.length);
      let lo = 0, hi = 0;
      for (let i = i0; i < i1; i++) { if (p.min[i] < lo) lo = p.min[i]; if (p.max[i] > hi) hi = p.max[i]; }
      const inSel = ta >= state.start && ta < state.end;
      ctx.fillStyle = inSel ? colors.accent : colors.muted;
      ctx.globalAlpha = inSel ? 0.95 : 0.45;
      const y0 = mid - hi * amp, y1 = mid - lo * amp;
      ctx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = colors.line;
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();
  }

  // フレームの区切り線（十分に拡大したときだけ）
  if (state.fps && pps / state.fps >= 6) {
    ctx.strokeStyle = colors.line;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    for (let f = Math.floor(t0 * state.fps); f <= (t0 + w / pps) * state.fps; f++) {
      const x = Math.round(xOf(frameTime(f))) + 0.5;
      ctx.moveTo(x, waveTop); ctx.lineTo(x, waveTop + waveH);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 目盛り
  ctx.fillStyle = colors.panel;
  ctx.fillRect(0, 0, w, RULER_H);
  const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  const step = steps.find((s) => s * pps >= 70) || 3600;
  const minor = step / 5;
  ctx.strokeStyle = colors.line;
  ctx.fillStyle = colors.muted;
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  for (let tm = Math.floor(t0 / minor) * minor; tm <= t0 + w / pps; tm += minor) {
    if (tm < 0) continue;
    const x = Math.round(xOf(tm)) + 0.5;
    const major = Math.abs(tm / step - Math.round(tm / step)) < 1e-6;
    ctx.beginPath(); ctx.moveTo(x, major ? 8 : 15); ctx.lineTo(x, RULER_H); ctx.stroke();
    if (major) ctx.fillText(fmtTime(tm, digits), x + 3, 8);
  }
  ctx.beginPath(); ctx.moveTo(0, RULER_H - 0.5); ctx.lineTo(w, RULER_H - 0.5); ctx.stroke();

  // 選択範囲のハンドル
  ctx.fillStyle = colors.accent;
  for (const x of [sx, ex]) {
    if (x < -10 || x > w + 10) continue;
    ctx.fillRect(Math.round(x) - 1, waveTop, 2, waveH);
    ctx.fillRect(Math.round(x) - 5, waveTop, 10, 14);
    ctx.fillRect(Math.round(x) - 5, h - 14, 10, 14);
  }

  // 再生位置
  const px = xOf(playhead());
  if (px >= 0 && px <= w) {
    ctx.fillStyle = colors.ink;
    ctx.fillRect(Math.round(px), 0, 1.5, h);
    ctx.beginPath(); ctx.moveTo(px - 5, 0); ctx.lineTo(px + 5, 0); ctx.lineTo(px, 7); ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// タイムラインの操作（ドラッグ）
// ---------------------------------------------------------------------------
let drag = null;
el.canvas.addEventListener('pointerdown', (e) => {
  if (!state.duration || e.button !== 0) return;
  const rect = el.canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const time = (el.tl.scrollLeft + x) / state.pps;
  const sx = (state.start * state.pps) - el.tl.scrollLeft;
  const ex = (state.end * state.pps) - el.tl.scrollLeft;
  const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
  const hit = touch ? HANDLE_HIT_TOUCH : HANDLE_HIT;
  let mode;
  if (Math.abs(x - sx) <= hit && Math.abs(x - sx) <= Math.abs(x - ex)) mode = 'start';
  else if (Math.abs(x - ex) <= hit) mode = 'end';
  // 指の操作：ハンドル以外はスワイプでタイムラインをスクロール、タップで再生位置を移動
  else if (touch) mode = 'pan';
  else if (time > state.start && time < state.end && e.clientY - rect.top > RULER_H) mode = 'move';
  else mode = 'seek';
  drag = { mode, x0: x, t0: time, start: state.start, end: state.end, moved: false, scroll0: el.tl.scrollLeft };
  try { el.canvas.setPointerCapture(e.pointerId); } catch {}
  if (mode === 'seek') seek(time);
});
el.canvas.addEventListener('pointermove', (e) => {
  const rect = el.canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const time = clamp((el.tl.scrollLeft + x) / state.pps, 0, state.duration);
  if (!drag) {
    // カーソルの形でつかめる場所を示す
    const sx = (state.start * state.pps) - el.tl.scrollLeft, ex = (state.end * state.pps) - el.tl.scrollLeft;
    const nearEdge = Math.abs(x - sx) <= HANDLE_HIT || Math.abs(x - ex) <= HANDLE_HIT;
    const inside = time > state.start && time < state.end && e.clientY - rect.top > RULER_H;
    el.canvas.style.cursor = nearEdge ? 'ew-resize' : inside ? 'grab' : 'text';
    return;
  }
  if (Math.abs(x - drag.x0) > (drag.mode === 'pan' ? 6 : 3)) drag.moved = true;
  if (!drag.moved) return;
  if (drag.mode === 'pan') { el.tl.scrollLeft = drag.scroll0 - (x - drag.x0); return; }
  const dt = time - drag.t0;
  if (drag.mode === 'start') setRange(snapT(Math.min(time, state.end - minLen())), state.end, { keep: 'start' });
  else if (drag.mode === 'end') setRange(state.start, snapT(Math.max(time, state.start + minLen())), { keep: 'end' });
  else if (drag.mode === 'move') {
    const len = drag.end - drag.start;
    const s = clamp(snapT(drag.start + dt), 0, state.duration - len);
    setRange(s, s + len);
  } else if (drag.mode === 'seek' || drag.mode === 'new') {
    // 範囲外からドラッグ → 新しい範囲を作る
    drag.mode = 'new';
    const a = snapT(Math.min(drag.t0, time)), b = snapT(Math.max(drag.t0, time));
    setRange(a, Math.max(b, a + minLen()));
  }
  // 端に近づいたら自動でスクロール
  const w = el.tl.clientWidth;
  if (x > w - 20) el.tl.scrollLeft += 12;
  else if (x < 20) el.tl.scrollLeft -= 12;
});
const endDrag = (e) => {
  // 指でタップしただけ（動かしていない）なら、その位置へ再生位置を移動
  if (drag?.mode === 'pan' && !drag.moved && e?.type === 'pointerup') {
    const rect = el.canvas.getBoundingClientRect();
    seek(clamp((el.tl.scrollLeft + e.clientX - rect.left) / state.pps, 0, state.duration));
  }
  drag = null;
};
el.canvas.addEventListener('pointerup', endDrag);
el.canvas.addEventListener('pointercancel', endDrag);

// ---------------------------------------------------------------------------
// キー操作
// ---------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (!state.duration || el.editor.hidden) return;
  const ae = document.activeElement;
  const tag = ae?.tagName;
  if (tag === 'INPUT' && ae.type !== 'checkbox' && ae.type !== 'range') return;
  if (tag === 'SELECT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  // ボタン・チェックボックス・スライダーなどにフォーカスがあるときは、Space・矢印・Home/End はその部品の操作に任せる
  // （再生やシークに使うのは、ページ本体かタイムラインにフォーカスがあるときだけ）
  const onControl = ae && ae !== document.body && ae !== el.tl && !el.tl.contains(ae);
  if (onControl && (k === ' ' || k === 'Enter' || k.startsWith('Arrow') || k === 'Home' || k === 'End')) return;
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    e.preventDefault();
    const d = (e.shiftKey ? 1 : 0.1) * (k === 'ArrowLeft' ? -1 : 1);
    seek(round2(playhead() + d));
    followPlayhead();
  } else if ((k === ',' || k === '.') && state.fps) {
    // 1 フレームずつ移動（表示が確実にそのフレームになるよう、フレームの少し内側に合わせる）
    e.preventDefault();
    const f = clamp(shownFrame(playhead()) + (k === ',' ? -1 : 1), 0, maxFrame() - 1);
    seek(frameTime(f) + 0.25 / state.fps);
    followPlayhead();
  } else if (k === 'i' || k === 'I') el.setStart.click();
  else if (k === 'o' || k === 'O') el.setEnd.click();
  else if (k === 'p' || k === 'P') playSelection();
  else if (k === 'l' || k === 'L') el.loop.checked = !el.loop.checked;
  else if (k === 'Home') { e.preventDefault(); seek(state.start); }
  else if (k === 'End') { e.preventDefault(); seek(state.end); }
});

// ---------------------------------------------------------------------------
// 書き出し
// ---------------------------------------------------------------------------
function setupFormats() {
  const opts = state.kind === 'video' ? ['mp4', 'mp3', 'wav'] : ['mp3', 'wav'];
  const keep = opts.includes(el.fmt.value) ? el.fmt.value : opts[0];
  el.fmt.innerHTML = '';
  for (const f of opts) {
    const o = document.createElement('option');
    o.value = f;
    o.textContent = t(`trim.fmt.${f}`);
    el.fmt.appendChild(o);
  }
  el.fmt.value = keep;
  updateExportUI();
}
el.fmt.addEventListener('change', updateExportUI);

let exporting = false;
function updateExportUI() {
  const f = el.fmt.value;
  el.qualityField.hidden = f !== 'mp4';
  el.muteField.hidden = f !== 'mp4';
  el.abrField.hidden = f !== 'mp3' && !(f === 'mp4' && !el.mute.checked);
  el.exportBtn.disabled = exporting || !state.duration;
  el.openOther.disabled = exporting;
  el.exportBtn.textContent = t(exporting ? 'trim.exporting' : 'trim.export');
  el.cancelBtn.hidden = !exporting;
}
el.mute.addEventListener('change', updateExportUI);

let lastResultUrl = null;
// 書き出し状態の表示（言語を切り替えたら描き直せるよう、内容を覚えておく）
let statusView = null;
function setStatus(key, vars = {}) { statusView = { key, vars }; renderStatus(true); }
// announce: スクリーンリーダーにも読ませるか（進捗の数字は読ませない。言語の切り替えで描き直すときも読ませない）
function renderStatus(announce = false) {
  el.exportStatus.innerHTML = '';
  if (!statusView) return;
  const say = (text) => { if (announce && statusView.key !== 'trim.progress') el.srStatus.textContent = text; };
  if (!statusView.result) {
    el.exportStatus.textContent = t(statusView.key, statusView.vars);
    say(el.exportStatus.textContent);
    return;
  }
  const r = statusView.result;
  const parts = [t('trim.done', { size: fmtSize(r.size), sec: r.sec })];
  if (r.actual) parts.push(t('trim.actual', { len: r.actual.toFixed(r.digits) }) + (r.frames ? t('trim.actualFramesParen', { n: r.frames }) : ''));
  const msg = document.createElement('span');
  msg.textContent = parts.join(t('trim.sep'));
  say(msg.textContent);
  const a = document.createElement('a');
  a.className = 'dl-link';
  a.href = lastResultUrl;
  a.download = r.name;
  a.textContent = `${t('job.download')}: ${r.name}`;
  el.exportStatus.append(msg, a);
}
el.exportBtn.addEventListener('click', async () => {
  if (exporting || !state.duration) return;
  stopPlayback();
  exporting = true;
  updateExportUI();
  const start = state.start, len = state.end - state.start;
  // フレームの境界どうしで選んでいれば、フレーム数も固定して書き出す
  const frames = state.fps && isAligned(state.start) && isAligned(state.end) ? boundaryFrame(state.end) - boundaryFrame(state.start) : null;
  let lastFrame = null;
  const fmt = el.fmt.value;
  // 書き出し開始時点のファイル・設定で固定する
  const file = state.file;
  const digits = state.fps ? 3 : 2;
  const opts = { quality: el.quality.value, mute: el.mute.checked, abr: el.abr.value };
  const status = (key, vars) => setStatus(key, vars);
  status('trim.preparing');
  const t0 = performance.now();
  try {
    await withEngine(() => exportNow());
  } catch (e) {
    if (!cancelled) setStatus('trim.failed', { msg: e?.message || e });
  } finally {
    onLogLine = null;
    exporting = false;
    cancelled = false;
    updateExportUI();
  }

  async function exportNow() {
    if (cancelled) throw new Error('cancelled');   // 解析・波形作成の順番待ちの間に中止された
    const ff = await loadEngine();
    if (cancelled) throw new Error('cancelled');   // 読み込み中に中止された
    const inPath = await mountInput(ff);
    if (cancelled) throw new Error('cancelled');
    const out = `/trim.${fmt}`;
    let codec;
    if (fmt === 'mp4') {
      codec = [
        '-map', '0:v:0', '-map', '0:a?',
        // x264 は縦横が偶数でないと書き出せないので、奇数なら 1px 削る
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', opts.quality, '-pix_fmt', 'yuv420p',
        ...(opts.mute ? ['-an'] : ['-c:a', 'aac', '-b:a', opts.abr]),
        '-movflags', '+faststart',
      ];
    } else if (fmt === 'mp3') codec = ['-vn', '-c:a', 'libmp3lame', '-b:a', opts.abr];
    else codec = ['-vn', '-c:a', 'pcm_s16le'];
    // -ss を入力の前に置き、再エンコードするので指定位置ぴったりから切り出せる
    if (fmt === 'mp4' && frames) codec.push('-frames:v', String(frames));
    const args = ['-hide_banner', '-y', '-ss', start.toFixed(6), ...LOCAL_ONLY, '-i', inPath, '-t', len.toFixed(6),
      ...codec, '-threads', '1', ...LOCAL_ONLY, out];
    appendLog(`\n=== trim ${start.toFixed(2)}s + ${len.toFixed(2)}s → ${fmt}\n$ ffmpeg ${args.join(' ')}`);
    onLogLine = (line) => {
      const fm = line.match(/frame=\s*(\d+)/);
      if (fm) lastFrame = Number(fm[1]);
      const m = line.match(/time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (!m) return;
      const done = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      status('trim.progress', { pct: Math.min(100, Math.round((done / len) * 100)) });
    };
    const mark = logBuf.length;
    let data;
    exportRunning = true;
    try {
      const code = await execSafe(ff, args);
      onLogLine = null;
      if (cancelled) throw new Error('cancelled');
      const runLog = logBuf.slice(Math.max(0, mark - 200));
      if (code !== 0) throw new Error(t(ffmpegErrorKey(runLog, { visual: fmt === 'mp4' }) || 'err.ffmpeg', { code }));
      // 成功扱いでも中身が空のことがある（ログの集計は KB に丸められるので実サイズで見る）
      data = await ff.readFile(out).catch(() => null);
      if (!data?.length) throw new Error(t('err.empty'));
    } finally {
      exportRunning = false;
      // 失敗・中止のときも途中まで書かれた出力を消す（ffmpeg が止められていれば何もしない）
      if (ffmpeg === ff) await ff.deleteFile(out).catch(() => {});
    }
    const mime = { mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' }[fmt];
    const blob = new Blob([data.buffer], { type: mime });
    if (lastResultUrl) URL.revokeObjectURL(lastResultUrl);
    lastResultUrl = URL.createObjectURL(blob);
    const name = `${baseName(file.name)}_${start.toFixed(1)}-${(start + len).toFixed(1)}s.${fmt}`;
    // 書き出したファイルの実際の長さを確認して表示
    const actual = await mediaDuration(lastResultUrl, fmt === 'mp4' ? 'video' : 'audio');
    if (cancelled) throw new Error('cancelled');   // 長さの確認中に中止された（結果は出さない）
    statusView = { result: { name, size: blob.size, actual, digits, sec: ((performance.now() - t0) / 1000).toFixed(1), frames: fmt === 'mp4' ? lastFrame : null } };
    renderStatus(true);
    const a = document.createElement('a');
    a.href = lastResultUrl; a.download = name; a.click();
  }
});

let cancelled = false;
let exportRunning = false;   // 書き出しの ffmpeg が実際に動いているか
el.cancelBtn.addEventListener('click', () => {
  if (!exporting) return;
  cancelled = true;
  if (!ffmpeg || !exportRunning) {
    // エンジンの読み込み中や、解析・波形作成の順番待ちの間：それらは止めずに続け（次に使う）、
    // 書き出しは始めない（exportNow で止める）
    setStatus('job.cancelled');
    return;
  }
  ffmpeg.terminate();   // Worker を止める。次に使うときに読み込み直す
  ffmpeg = null;
  state.mounted = false;
  setStatus('job.cancelled');
  // ファイルは開いたままなので、エンジンはすぐ読み込み直す
  setEngine('idle', 'trim.engineIdle', 0);
  loadEngine().catch(() => {});
});

function mediaDuration(url, kind) {
  return new Promise((resolve) => {
    const m = document.createElement(kind);
    const done = (v) => { m.removeAttribute('src'); resolve(v); };
    m.preload = 'metadata';
    m.onloadedmetadata = () => done(Number.isFinite(m.duration) ? m.duration : null);
    m.onerror = () => done(null);
    setTimeout(() => done(null), 5000);
    m.src = url;
  });
}


// ---------------------------------------------------------------------------
// ファイル選択・ドロップ
// ---------------------------------------------------------------------------
el.fileInput.addEventListener('change', () => { openFile(el.fileInput.files[0]); el.fileInput.value = ''; });
el.openOther.addEventListener('click', () => el.fileInput.click());
el.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); } });
for (const tp of ['dragenter', 'dragover']) el.drop.addEventListener(tp, (e) => { e.preventDefault(); el.drop.classList.add('over'); });
for (const tp of ['dragleave', 'drop']) el.drop.addEventListener(tp, () => el.drop.classList.remove('over'));
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f) openFile(f);
});

// ---------------------------------------------------------------------------
// 言語
// ---------------------------------------------------------------------------
// 起動時の表示（文言は HTML に入っているので、JS が作る部分だけを描く）
function initialRender() {
  applyStatic();
  initSettings();
  renderStatus();
  if (state.file) { setupFormats(); showFrameUI(); }
  renderFileWarn();
  renderMemBanner();
  updatePlayButtons();
  updateExportUI();
}
// 英語版へ移る途中（lang-redirect.js）なら、ここで起動処理を止める（エンジンの読み込みなどを始めない）
if (initLanguage(store)) await new Promise(() => {});
setupSnap();
initialRender();
setEngine('idle', 'trim.engineIdle', 0);

// ---------------------------------------------------------------------------
// スマホ：プレビューを上に固定するかどうか（画面を広く使いたい人のためにオフにできる）
// ---------------------------------------------------------------------------
const stickyBox = $('stickyPreview');
stickyBox.checked = store.get('trimStickyPreview', true) !== false;
const applySticky = () => el.editor.classList.toggle('no-sticky', !stickyBox.checked);
stickyBox.addEventListener('change', () => { store.set('trimStickyPreview', stickyBox.checked); applySticky(); });
applySticky();

// ---------------------------------------------------------------------------
// 編集中に「戻る」（スマホの端からのスワイプなど）でページを離れる前に確認する
// ---------------------------------------------------------------------------
// 戻る操作で消費される履歴を 1 つ積んでおき、戻られたら確認を出す。
// やめた場合は積み直し、離れる場合はもう一度戻る。再読み込みやタブを閉じる操作は beforeunload で確認する。
let guardArmed = false, leaving = false;
function armLeaveGuard() {
  if (guardArmed) return;
  try { history.pushState({ trimGuard: true }, ''); guardArmed = true; } catch {}
}
window.addEventListener('popstate', () => {
  if (!guardArmed || leaving) return;
  guardArmed = false;
  if (!state.file || confirm(t('trim.leaveConfirm'))) {
    leaving = true;
    history.back();
    // 前のページが無い（直接開いた）ときは移動しないので、通常の状態に戻す
    setTimeout(() => { leaving = false; }, 1000);
  } else {
    armLeaveGuard();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (!state.file || leaving) return;
  e.preventDefault();
  e.returnValue = '';   // 古いブラウザ用
});


// 起動処理の終わり（自動テストが「移動しなかった」ことを確かめる目印にも使う）
document.documentElement.dataset.ready = '';
