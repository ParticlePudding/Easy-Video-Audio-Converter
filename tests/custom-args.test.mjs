// カスタム引数の検証（custom-args.js）の単体テスト。ブラウザは使わない。
//   node tests/custom-args.test.mjs
// 「ファイルを外に送らない」「出力は {out} の 1 つだけ」を守るための拒否ルールを、危険な指定で確かめる。
// tests/e2e.py からも実行される。
import { checkCustomArgs, splitArgs } from '../custom-args.js';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) pass++; else fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || !detail ? '' : `  [${detail}]`}`);
};

// 通るべき指定
const allowed = [
  '-i {in} -c copy {out}',
  '-i {in} -vf scale=640:-2 -c:v libx264 -crf 23 -c:a aac -b:a 128k {out}',
  '-ss 5 -i {in} -t 10 -an {out}',
  '-i {in} -af "volume=2" {out}',
  "-i {in} -vf 'drawbox=x=10:y=10:w=100:h=100:color=red' {out}",
  '-i {in} -map 0:v:0 -map 0:a:0? -c copy -movflags +faststart {out}',
  '-i {in} -vf "fps=10,scale=480:-1:flags=lanczos" {out}',
  '-i {in} -c:v libx264 -b:v 1M -metadata:s:a:0 language=jpn {out}',
  '-i {in} -benchmark -c copy {out}',
  '-i {in} -noautoscale -c copy {out}',
];
for (const a of allowed) {
  const r = checkCustomArgs(a);
  ok(`許可：${a}`, r === null, JSON.stringify(r));
}

// 拒否すべき指定と、期待する理由（翻訳キー）
const rejected = [
  // ネットワーク・プロトコル
  ['-i http://example.com/a.mp4 {out}', 'arg.inputOnlyIn'],
  ['-i {in} -c copy -f mp4 https://example.com/upload {out}', 'arg.url'],
  ['-i {in} -i "concat:a.mp4|b.mp4" {out}', 'arg.inputOnlyIn'],
  ['-i {in} -i tcp://1.2.3.4:9000 {out}', 'arg.inputOnlyIn'],
  ['-i {in} -x264-params "stats={out}.log" {out}', 'arg.standalone'],
  ['-i {in} -vf "scale={in}" {out}', 'arg.standalone'],
  ['-i {in} -vf "drawtext=textfile=file:/etc/passwd" {out}', 'arg.url'],
  ['-i {in} -metadata comment=udp:host {out}', 'arg.url'],
  // 入力は -i {in} だけ
  ['-i other.mp4 {out}', 'arg.inputOnlyIn'],
  ['-i {in} -vf {in} {out}', 'arg.inAfterI'],
  ['-c copy {out}', 'arg.needIn'],
  // 出力は最後の {out} の 1 つだけ
  ['-i {in} -c copy', 'arg.lastOut'],
  ['-i {in} {out} {out}', 'arg.outOnce'],
  ['-i {in} -c copy second.mp4 {out}', 'arg.extraOutput'],
  ['{in} {out}', 'arg.extraOutput'],
  ['-i {in} -metadata title={out}x {out}', 'arg.standalone'],
  ['-i {in} -c:v {out}', 'arg.noValue'],
  // 値を取らないオプションの後ろに置いたファイル名も、追加の出力になる
  ['-i {in} -benchmark /tmp/extra.mp4 {out}', 'arg.extraOutput'],
  ['-i {in} -noautoscale extra.mp4 {out}', 'arg.extraOutput'],
  // 値を取るか分からないオプションは使えない（値を出力ファイルとみなされることがある）
  ['-i {in} -some_unknown_flag extra.mp4 {out}', 'arg.unknownOpt'],
  // 危険なフォーマット（複数出力・ほかのファイルやデバイスを開くもの）
  ['-i {in} -f tee "[f=mp4]a.mp4|[f=mp4]b.mp4" {out}', 'arg.format'],
  ['-i {in} -f segment {out}', 'arg.format'],
  ['-i {in} -f hls {out}', 'arg.format'],
  ['-f lavfi -i {in} {out}', 'arg.format'],
  ['-f concat -i {in} {out}', 'arg.format'],
  // ファイルを自分で開くフィルタ（@インスタンス名や引用符で隠したものも）
  ['-i {in} -vf movie=logo.png {out}', 'arg.filter'],
  ['-i {in} -filter_complex "amovie=a.wav[a]" {out}', 'arg.filter'],
  ['-i {in} -vf "subtitles=sub.srt" {out}', 'arg.filter'],
  ['-i {in} -vf movie@x=logo.png {out}', 'arg.filter'],
  ['-i {in} -vf "scale=640:-2,movie=a.png" {out}', 'arg.filter'],
  ['-i {in} -af "asendcmd=c=0 volume volume 2" {out}', 'arg.filter'],
  ['-i {in} -vf zmq {out}', 'arg.filter'],
  // 危険なオプション
  ['-i {in} -protocol_whitelist file,http {out}', 'arg.banned'],
  ['-i {in} -filter_script f.txt {out}', 'arg.banned'],
  ['-i {in} -dump_attachment:t a.ttf {out}', 'arg.banned'],
  ['-i {in} -report {out}', 'arg.banned'],
  ['-i {in} -progress p.txt {out}', 'arg.banned'],
  ['-i {in} -passlogfile x {out}', 'arg.banned'],
  ['-i {in} -/vf filter.txt {out}', 'arg.banned'],
  // 表示をごまかす制御文字
  ['-i {in} -metadata title=a‮b {out}', 'arg.control'],
  ['-i {in}\u0000 {out}', 'arg.control'],
  ['', 'arg.empty'],
];
for (const [a, key] of rejected) {
  const r = checkCustomArgs(a);
  ok(`拒否（${key}）：${JSON.stringify(a)}`, r !== null && r.key === key, JSON.stringify(r));
}

// 引数の分割（引用符）
const s = splitArgs(`-i {in} -vf "scale=640:-2, fps=10" -metadata 'title=a b' {out}`);
ok('分割：二重引用符・一重引用符の中の空白を保つ', JSON.stringify(s) === JSON.stringify(['-i', '{in}', '-vf', 'scale=640:-2, fps=10', '-metadata', 'title=a b', '{out}']), JSON.stringify(s));

console.log(`\n${pass} / ${pass + fail} passed`);
process.exit(fail ? 1 : 0);
