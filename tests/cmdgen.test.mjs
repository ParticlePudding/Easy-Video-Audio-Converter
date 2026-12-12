// ffmpeg のコマンドを作る部分（cmdgen.js）の単体テスト。ブラウザは使わない。
//   node tests/cmdgen.test.mjs
// tests/e2e.py からも実行される。
import { cleanArgs, useGpu, quote, toCommand } from '../cmdgen.js';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) pass++; else fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || !detail ? '' : `  [${detail}]`}`);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// wasm 用の引数を除き、パスを置き換える
const wasm = ['-hide_banner', '-y', '-ss', '1', '-protocol_whitelist', 'file', '-i', '/in3/a b.mp4', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
  '-pix_fmt', 'yuv420p', '-threads', '1', '-protocol_whitelist', 'file', '/out3.mp4'];
const clean = cleanArgs(wasm, { '/in3/a b.mp4': 'a b.mp4', '/out3.mp4': 'a b_converted.mp4' });
ok('cleanArgs：-protocol_whitelist file と -threads 1 を除く', !clean.includes('-protocol_whitelist') && !clean.includes('-threads'), clean.join(' '));
ok('cleanArgs：入力・出力のパスを置き換える', clean.includes('a b.mp4') && clean.at(-1) === 'a b_converted.mp4', clean.join(' '));
ok('cleanArgs：ほかの -threads（1 以外）は残す', eq(cleanArgs(['-threads', '4', 'x']), ['-threads', '4', 'x']));

// GPU
const n = useGpu(clean, 'nvidia');
ok('NVIDIA：libx264 → h264_nvenc、CRF 23 → -cq 23、-preset は p5', n.changed && n.args.join(' ').includes('-c:v h264_nvenc -preset p5 -rc vbr -cq 23 -b:v 0 -pix_fmt yuv420p') && !n.args.includes('-crf') && !n.args.includes('veryfast'), n.args.join(' '));
const q = useGpu(clean, 'intel');
ok('Intel：h264_qsv -global_quality 23', q.args.join(' ').includes('-c:v h264_qsv -preset medium -global_quality 23'), q.args.join(' '));
const a = useGpu(clean, 'amd');
ok('AMD：h264_amf -rc cqp', a.args.join(' ').includes('-c:v h264_amf -quality balanced -rc cqp -qp_i 23 -qp_p 23'), a.args.join(' '));
const m = useGpu(clean, 'apple');
ok('Mac：h264_videotoolbox -q:v（CRF 23 → 79）', m.args.join(' ').includes('-c:v h264_videotoolbox -q:v 79'), m.args.join(' '));
const br = useGpu(['-i', 'x', '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '800k', '-maxrate', '800k', 'o.mp4'], 'nvidia');
ok('ビットレート指定（サイズ指定圧縮）は -b:v を残し、-cq は付けない', br.args.join(' ') === '-i x -c:v h264_nvenc -preset p5 -rc vbr -b:v 800k -maxrate 800k o.mp4', br.args.join(' '));
ok('x264 を使わない（GIF・PNG・コピー）なら変えない', !useGpu(['-i', 'x', '-c', 'copy', 'o.mkv'], 'nvidia').changed);
ok('GPU なし（cpu）なら変えない', !useGpu(clean, 'cpu').changed && useGpu(clean, 'cpu').args === clean);
ok('-preset が -c:v より前（別の意味）にあれば消さない', useGpu(['-preset', 'keep', '-c:v', 'libx264', '-crf', '20'], 'intel').args[1] === 'keep');

// 引用
ok('Mac・Linux：空白は \' で囲む', quote('a b.mp4', 'unix') === "'a b.mp4'");
ok('Mac・Linux：\' は \'\\\'\' にする', quote("it's", 'unix') === "'it'\\''s'");
ok('Mac・Linux：フィルタのカンマ・コロンはそのまま', quote('scale=320:-2,fps=10', 'unix') === 'scale=320:-2,fps=10');
ok('Windows：カンマ入りは " で囲む（PowerShell の配列にしない）', quote('scale=320:-2,fps=10', 'win') === '"scale=320:-2,fps=10"');
ok('Windows：\' 入りのフィルタも " で囲む', quote("select='not(mod(n\\,15))'", 'win') === `"select='not(mod(n\\,15))'"`);
ok('Windows：" は "" にする', quote('a"b', 'win') === '"a""b"');
ok('空の引数も囲む', quote('', 'unix') === "''" && quote('', 'win') === '""');
ok('日本語のファイル名は囲む', quote('動画.mp4', 'win') === '"動画.mp4"' && quote('動画.mp4', 'unix') === "'動画.mp4'");
ok('toCommand：先頭に ffmpeg', toCommand(['-i', 'a b.mp4', 'o.png'], 'unix') === "ffmpeg -i 'a b.mp4' o.png");

console.log(`${pass} / ${pass + fail} passed`);
process.exit(fail ? 1 : 0);
