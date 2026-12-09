// =============================================================================
// WebCodecs による高速変換（H.264 / AAC の MP4 を作るプリセット用）
// -----------------------------------------------------------------------------
// ブラウザ内蔵のエンコーダー・デコーダー（WebCodecs）を使うので、ffmpeg.wasm より大幅に速い。
// ファイルの読み書き（MP4・MOV・WebM などの分解と組み立て）は Mediabunny（MPL-2.0）に任せる。
// 使えない環境・使えない入力のときは FastUnavailable を投げ、呼び出し側が ffmpeg.wasm で変換し直す。
// 入力は File（Blob）だけを読み、ネットワークには一切アクセスしない。
// =============================================================================

export class FastUnavailable extends Error {}
/** 開始位置がファイルの長さ以上で、何も書き出せないとき（ffmpeg.wasm に任せても同じなので、そのままエラーにする） */
export class FastRangeError extends Error {}

let mbPromise = null;
// ライブラリ（約 0.8MB）は初めて使うときだけ読み込む
const lib = () => (mbPromise ||= import('./vendor/mediabunny/mediabunny.min.mjs'));

let supportCache = null;
/** この環境で H.264 のエンコードができるか（AAC は音声を書き出すときだけ必要なので、ファイルごとに確認する） */
export function fastSupported() {
  if (typeof VideoEncoder === 'undefined') return Promise.resolve(false);
  return (supportCache ||= (async () => {
    try {
      const mb = await lib();
      return await mb.canEncodeVideo('avc', { width: 1280, height: 720 });
    } catch {
      return false;
    }
  })());
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// CRF に近い画質指定。量子化パラメータ（QP）を使えないエンコーダー向けに、解像度と CRF から
// 目安のビットレートを出しておく（1080p30・CRF 23 で約 5Mbps、CRF が 6 下がるごとに倍）
function quality(mb, crf, w, h, fps) {
  const bitrate = Math.round(5_000_000 * ((w * h) / (1920 * 1080)) * ((fps || 30) / 30) * 2 ** ((23 - crf) / 6));
  return new mb.Quality({ quantizer: crf, bitrate: Math.max(150_000, Math.min(40_000_000, bitrate)) });
}

/**
 * @param {File} file
 * @param {{start:number|null,end:number|null,longEdge:string,vfps:string,crf:number,abr:string,mute:boolean,
 *          stripMeta:boolean,sampleRate?:number}} plan
 * @param {{onProgress?:(r:number)=>void, onConversion?:(c:object)=>void}} hooks
 * @returns {Promise<Blob>}
 */
export async function fastConvert(file, plan, hooks = {}) {
  if (!(await fastSupported())) throw new FastUnavailable('WebCodecs H.264 encoding is not available');
  const mb = await lib();
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    let track;
    try {
      track = await input.getPrimaryVideoTrack();
    } catch (e) {
      throw new FastUnavailable(`unsupported container: ${e?.message || e}`);
    }
    if (!track) throw new FastUnavailable('no video track');
    if (!(await track.canDecode())) throw new FastUnavailable(`cannot decode ${track.codec || 'video'}`);
    // 音声を書き出すなら AAC のエンコードが要る（Firefox や Linux では使えない）
    const audioIn = plan.mute ? null : await input.getPrimaryAudioTrack().catch(() => null);
    if (audioIn && (typeof AudioEncoder === 'undefined' || !(await mb.canEncodeAudio('aac')))) {
      throw new FastUnavailable('AAC encoding is not available');
    }

    // 開始位置がファイルの長さ以上なら、書き出すものがない
    const duration = await input.computeDuration().catch(() => null);
    if (plan.start != null && Number.isFinite(duration) && plan.start >= duration) {
      throw new FastRangeError(`start ${plan.start}s is not before the end of the file (${duration.toFixed(2)}s)`);
    }

    // 長辺を上限に収める（拡大はしない）。縦横は偶数にそろえる
    const dw = track.displayWidth, dh = track.displayHeight;
    const limit = Number(plan.longEdge) || Infinity;
    const scale = Math.min(1, limit / Math.max(dw, dh));
    const width = even(dw * scale), height = even(dh * scale);
    // フレームレートは上限として扱い、元のほうが低ければ上げない（ffmpeg.wasm 側と同じ）
    let fps = Number(plan.vfps) || undefined;
    if (fps) {
      const src = await track.computePacketStats(120).then((st) => st.averagePacketRate, () => 0);
      if (src > 0 && Number.isFinite(src) && src <= fps + 0.01) fps = undefined;
    }

    const output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new mb.BufferTarget(),
    });
    const conversion = await mb.Conversion.init({
      input, output,
      tracks: 'primary',
      video: {
        width, height, fit: 'fill',
        frameRate: fps,
        codec: 'avc',
        quality: quality(mb, plan.crf, width, height, fps),
        forceTranscode: true,
      },
      audio: plan.mute ? { discard: true } : {
        codec: 'aac',
        quality: new mb.Quality({ bitrate: parseInt(plan.abr, 10) * 1000 }),
        ...(plan.sampleRate ? { sampleRate: plan.sampleRate } : {}),
        forceTranscode: true,
      },
      trim: {
        ...(plan.start ? { start: plan.start } : {}),
        ...(plan.end != null ? { end: plan.end } : {}),
      },
      // 撮影情報を消すときは、タグを何も書き出さない
      ...(plan.stripMeta ? { tags: {} } : {}),
      showWarnings: false,
    });
    const usedVideo = conversion.utilizedTracks.some((t) => t.type === 'video');
    if (!conversion.isValid || !usedVideo) {
      const why = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join(', ') || 'invalid';
      throw new FastUnavailable(`conversion not possible (${why})`);
    }
    // 音声を残す設定なのに音声を出せない（AAC 非対応など）ときも ffmpeg.wasm に任せる
    if (audioIn && !conversion.utilizedTracks.some((t) => t.type === 'audio')) {
      throw new FastUnavailable('audio track cannot be converted');
    }
    if (hooks.onProgress) conversion.onProgress = (r) => hooks.onProgress(r);
    hooks.onConversion?.(conversion);
    await conversion.execute();
    const buf = output.target.buffer;
    if (!buf || !buf.byteLength) throw new FastUnavailable('empty output');
    // ヘッダーだけで中身のない MP4 を「完了」にしないよう、映像のフレームが 1 つ以上あるか確かめる
    if (!(await hasVideoFrame(mb, buf))) throw new FastUnavailable('output has no video frames');
    return new Blob([buf], { type: 'video/mp4' });
  } finally {
    input.dispose?.();
  }
}

/** 書き出した MP4 に映像のフレームが 1 つ以上入っているか */
async function hasVideoFrame(mb, buf) {
  const out = new mb.Input({ source: new mb.BufferSource(buf), formats: mb.ALL_FORMATS });
  try {
    const v = await out.getPrimaryVideoTrack();
    return !!(v && (await new mb.EncodedPacketSink(v).getFirstPacket()));
  } catch {
    return false;
  } finally {
    out.dispose?.();
  }
}

/** Mediabunny の「中止された」エラーかどうか */
export async function isCanceledError(e) {
  const mb = await lib().catch(() => null);
  return !!(mb?.ConversionCanceledError && e instanceof mb.ConversionCanceledError);
}
