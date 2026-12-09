// ffmpeg.wasm の読み込みまわり（変換ページ app.js とトリミングページ trim.js で共通）
// セキュリティ上の要点：
// - Worker は blob: URL から起動する（blob Worker はページの CSP を引き継ぐので、Worker からの外部通信も制限される）
// - Worker には tools/build-worker.mjs で通信遮断のコードを入れた worker.bundle.js を使う
// - ffmpeg の全入出力に LOCAL_ONLY を付け、ローカルファイル以外を開かせない

// ffmpeg にはローカルファイル（WORKERFS / MEMFS）以外を開かせない。
// 各入力（-i）の直前と出力の直前に置くことで、tcp:// http:// data: concat: などのプロトコルを拒否させる。
export const LOCAL_ONLY = ['-protocol_whitelist', 'file'];

// 展開後の ffmpeg-core.wasm のサイズ（進捗表示の目安。vendor/core を更新したら合わせる）
export const WASM_SIZE_HINT = 32232419;

// URL を取得して blob: URL にする。onProgress(受信バイト数, 全体の見込みバイト数) で進捗を通知。
// ※ @ffmpeg/util の toBlobURL(…, true) は、GitHub Pages のように gzip 圧縮で配信されると
//   Content-Length（圧縮後）と受信量（展開後）が食い違って失敗するため、自前で実装している。
// 通信が止まったまま（この時間データが届かない）なら失敗にする。「読み込み中」のまま戻らなくなるのを防ぐ
export const STALL_TIMEOUT_MS = 30_000;
export async function fetchBlobURL(url, mime, onProgress) {
  const ctrl = new AbortController();
  let timer = 0;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(new Error(`timeout: ${url}`)), STALL_TIMEOUT_MS); };
  arm();
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${url}`);
    const reader = resp.body?.getReader ? resp.body.getReader() : null;
    if (!reader) return URL.createObjectURL(new Blob([await resp.arrayBuffer()], { type: mime }));
    // 圧縮配信のときは Content-Length が展開後のサイズと一致しないので、目安の値を使う
    const length = Number(resp.headers.get('Content-Length')) || 0;
    const compressed = !!resp.headers.get('Content-Encoding');
    let expected = !compressed && length > 0 ? length : WASM_SIZE_HINT;
    const chunks = [];
    let received = 0;
    for (;;) {
      arm();
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (received > expected) expected = received;
      onProgress?.(received, expected);
    }
    return URL.createObjectURL(new Blob(chunks, { type: mime }));
  } catch (e) {
    throw ctrl.signal.aborted && ctrl.signal.reason instanceof Error ? ctrl.signal.reason : e;
  } finally {
    clearTimeout(timer);
  }
}

// ffmpeg.load() を実行する。失敗・時間切れのときは、先に作られた Worker を止めてから失敗を返す
// （止めないと、再試行のたびに Worker とそのメモリが残っていく）
export const LOAD_TIMEOUT_MS = 120_000;
export async function loadFFmpeg(ff, urls) {
  let timer = 0;
  try {
    await Promise.race([
      ff.load(urls),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout: ffmpeg.load')), LOAD_TIMEOUT_MS); }),
    ]);
  } catch (e) {
    try { ff.terminate(); } catch {}
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

let coreBlobURLs = null;   // wasm は一度だけダウンロードして使い回す

// ffmpeg.load() に渡す URL 一式（classWorkerURL / coreURL / wasmURL）
export async function getCoreURLs(onProgress) {
  if (coreBlobURLs) return coreBlobURLs;
  const base = new URL('./vendor/core/', import.meta.url).href;
  const classWorkerURL = await fetchBlobURL(new URL('./vendor/ffmpeg/worker.bundle.js', import.meta.url).href, 'text/javascript');
  const coreURL = await fetchBlobURL(`${base}ffmpeg-core.js`, 'text/javascript');
  const wasmURL = await fetchBlobURL(`${base}ffmpeg-core.wasm`, 'application/wasm', onProgress);
  coreBlobURLs = { classWorkerURL, coreURL, wasmURL };
  return coreBlobURLs;
}
