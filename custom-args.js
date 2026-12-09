// =============================================================================
// カスタム引数（「カスタム」の ffmpeg 引数）の分割と検証
// -----------------------------------------------------------------------------
// app.js から使う。DOM に依存しないので、Node から直接テストできる（tests/custom-args.test.mjs）。
// 外部通信は CSP と Worker 内の通信遮断で止めている。ここは誤用・悪意あるプリセットへの追加の制限。
// =============================================================================

// 制御文字・双方向の書式文字など（名前や引数に混ぜて表示をごまかすのを防ぐ）
export const CONTROL_CHARS_G = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const CONTROL_CHARS = new RegExp(CONTROL_CHARS_G.source);

// シェル風の引数分割（"..." と '...' に対応）
export function splitArgs(str) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(str))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

// カスタム引数の検証。問題があればエラーメッセージ、なければ null
// ※ 外部通信は CSP と Worker 内の通信遮断で止めている。ここは誤用・悪意あるプリセットへの追加の制限。
//   出力は最後の {out} の 1 つだけ、入力は -i {in} だけに限定する（許可リスト方式）。
// 値を取らないオプション（-no で始まる真偽値オプションも、値を取るものの一覧になければこちら扱い）
const NOARG_FLAGS = new Set([
  '-an', '-vn', '-sn', '-dn', '-y', '-n', '-shortest', '-hide_banner', '-nostats', '-stats', '-copyts',
  '-start_at_zero', '-accurate_seek', '-noaccurate_seek', '-re', '-autorotate', '-noautorotate', '-nostdin',
  '-benchmark', '-benchmark_all', '-psnr', '-ignore_unknown', '-copyinkf', '-noautoscale', '-autoscale',
  '-copy_unknown', '-bitexact', '-ignore_chapters', '-reinit_filter',
]);
// 値を取るオプション（許可リスト）。ストリーム指定（-c:v、-b:a、-metadata:s:a:0 など）は「:」より前で判定する。
// ffmpeg は一覧にないオプションの値の扱いが分からず、値を出力ファイルとみなすことがあるので、
// 一覧にないオプションは使えないことにする（値を取らないものを値ありと誤解すると、次の引数が追加の出力になる）
const VALUE_OPTS = new Set([
  '-i', '-f', '-c', '-codec', '-vcodec', '-acodec', '-scodec', '-b', '-ab', '-vb', '-maxrate', '-minrate', '-bufsize',
  '-crf', '-qp', '-q', '-qscale', '-qmin', '-qmax', '-cq', '-preset', '-tune', '-profile', '-level', '-pix_fmt',
  '-vf', '-af', '-filter', '-filter_complex', '-lavfi', '-map', '-map_metadata', '-map_chapters', '-metadata',
  '-ss', '-sseof', '-t', '-to', '-fs', '-itsoffset', '-r', '-fpsmax', '-framerate', '-s', '-aspect', '-ar', '-ac',
  '-sample_fmt', '-channel_layout', '-ch_layout', '-frames', '-vframes', '-aframes', '-g', '-keyint_min', '-bf',
  '-refs', '-sc_threshold', '-force_key_frames', '-movflags', '-x264-params', '-x265-params', '-x264opts',
  '-threads', '-filter_threads', '-filter_complex_threads', '-tag', '-vtag', '-atag', '-disposition',
  '-max_muxing_queue_size', '-fflags', '-avoid_negative_ts', '-loop', '-stream_loop', '-cpu-used', '-deadline',
  '-row-mt', '-tile-columns', '-tile-rows', '-lag-in-frames', '-auto-alt-ref', '-arnr-maxframes', '-arnr-strength',
  '-quality', '-compression_level', '-lossless', '-vsync', '-fps_mode', '-async', '-strict', '-loglevel', '-v',
  '-sws_flags', '-color_primaries', '-color_trc', '-colorspace', '-color_range', '-field_order', '-top',
  '-bsf', '-vbsf', '-absf', '-aq-mode', '-aq-strength', '-psy-rd', '-application', '-vbr', '-frame_duration',
  '-cutoff', '-id3v2_version', '-write_xing', '-write_id3v1', '-flags', '-movflags', '-brand', '-frag_duration',
  '-min_frag_duration', '-time_base', '-enc_time_base', '-video_track_timescale', '-muxdelay', '-muxpreload',
  '-max_interleave_delta', '-copytb', '-copypriorkf', '-thread_type', '-slices', '-coder', '-trellis',
  '-me_method', '-me_range', '-subq', '-partitions', '-weightp', '-b_strategy', '-nr', '-x265-params',
  '-speed', '-cpu_used', '-loop_output', '-final_delay', '-gifflags', '-pred', '-frame_size',
  '-apply_cropping', '-display_rotation', '-display_hflip', '-display_vflip',
  '-pass', '-audio_service_type', '-dialnorm', '-reservoir', '-joint_stereo', '-abr', '-mapping_family',
  '-packet_loss', '-fec', '-vad', '-dtx', '-frame_drop_threshold', '-shortest_buf_duration', '-dcodec',
]);
const BANNED_OPTS = /^-(protocol_(white|black)list|filter_script|filter_complex_script|\/.*|attach|dump_attachment|stdin|report|progress|vstats(_file)?|passlogfile)(:|$)/i;
const BANNED_FORMATS = new Set(['tee', 'lavfi', 'concat', 'data', 'hls', 'dash', 'segment', 'ssegment', 'stream_segment', 'image2', 'image2pipe', 'fifo', 'rtp', 'rtsp', 'rtp_mpegts']);
// ファイルや URL を自分で開くフィルタ（@インスタンス名も考慮）
const BANNED_FILTERS = /(^|[^a-z0-9_])(a?movie|subtitles|ass|a?sendcmd|a?zmq|lv2|ladspa|sofalizer|frei0r|dnn_\w+|sr|derain|dnn_processing)(@[^=,;\[\]]*)?\s*(=|,|;|\[|$)/i;
// プロトコル名らしき「xxx:」（引用符・エスケープを外した後で、区切り記号の直後にあるもの）
const PROTOCOL_LIKE = /(^|[=,;:'"\[\]@|\s])(async|bluray|cache|concat|concatf|crypto|data|fd|ffrtmpcrypt|ffrtmphttp|file|ftp|gopher|gophers|hls|https?|httpproxy|icecast|ipfs|ipns|md5|mmsh|mmst|pipe|prompeg|rtmpe?s?|rtmpt[es]?|rtp|sctp|srtp|srt|subfile|tcp|tee|tls|udp|udplite|unix|zmq)\s*:/i;
const normalizeToken = (s) => s.replace(/[\\'"]/g, '');

// 戻り値: 問題があれば { key, vars }（翻訳キー）、なければ null
export function checkCustomArgs(str) {
  const bad = (key, vars = {}) => ({ key, vars });
  if (CONTROL_CHARS.test(str)) return bad('arg.control');
  const tok = splitArgs(str);
  if (!tok.length) return bad('arg.empty');
  if (tok[tok.length - 1] !== '{out}') return bad('arg.lastOut');
  let sawIn = false;
  for (let i = 0; i < tok.length; i++) {
    const a = tok[i];
    const n = normalizeToken(a);
    if (n.includes('://') || PROTOCOL_LIKE.test(n)) return bad('arg.url', { arg: a });
    if (BANNED_FILTERS.test(n)) return bad('arg.filter', { arg: a });
    if (a === '{out}') { if (i !== tok.length - 1) return bad('arg.outOnce'); continue; }
    if (a.includes('{out}') || (a.includes('{in}') && a !== '{in}')) return bad('arg.standalone');
    if (a.startsWith('-') && !/^-\d/.test(a)) {
      if (BANNED_OPTS.test(a)) return bad('arg.banned', { arg: a });
      if (NOARG_FLAGS.has(a)) continue;
      const base = a.split(':')[0];
      if (!VALUE_OPTS.has(base)) {
        // -no で始まる真偽値オプション（-noautoscale など）は値を取らない
        if (/^-no[a-z_]+$/.test(a)) continue;
        return bad('arg.unknownOpt', { arg: a });
      }
      const v = tok[i + 1];
      if (v === undefined || v === '{out}') return bad('arg.noValue', { arg: a });
      // オプションの値の中に {in} / {out} を埋め込むのも禁止（置き換えると別のファイル指定になりうる）
      if (v.includes('{out}') || (v.includes('{in}') && v !== '{in}')) return bad('arg.standalone');
      if (a === '-i') { if (v !== '{in}') return bad('arg.inputOnlyIn'); sawIn = true; }
      else if (v === '{in}') return bad('arg.inAfterI');
      if (/^-f(:|$)/.test(a) && BANNED_FORMATS.has(v.toLowerCase())) return bad('arg.format', { arg: v });
      const nv = normalizeToken(v);
      if (nv.includes('://') || PROTOCOL_LIKE.test(nv)) return bad('arg.url', { arg: v });
      if (BANNED_FILTERS.test(nv)) return bad('arg.filter', { arg: v });
      i++;   // 値を読み飛ばす
      continue;
    }
    // オプションの値でも {out} でもない単独の引数 ＝ 追加の出力ファイルになるので禁止
    return bad('arg.extraOutput', { arg: a });
  }
  if (!sawIn) return bad('arg.needIn');
  return null;
}
