// 表示文言（日本語 / English）
// t(key, vars) で取得。{name} の部分が vars で置き換わる。
// *_html のキーだけは innerHTML で入る（このファイル内の固定文言のみ。利用者の入力は入れないこと）。

export const LANGS = ['ja', 'en'];

const DICT = {
  ja: {
    // ページ
    'page.title': 'かんたん動画・音声変換 — アップロード不要・無料',
    'page.description': '動画・音声・画像の形式を無料で変換。MP4・MP3・GIFなどに対応。ファイルはアップロードされず、ブラウザの中だけで処理します。',
    'app.name': 'かんたん動画・音声変換',
    'app.tagline': '動画・音声・画像の形式を無料で変換。ファイルはパソコンの外に送信されません',
    'lang.switch': 'English',
    'lang.switchTitle': 'Switch to English',

    // エンジン
    'engine.loading': 'エンジンを読み込み中…',
    'engine.idle': 'ファイルを選ぶとエンジン（約31MB）を読み込みます',
    'engine.loadingBytes': 'エンジンを読み込み中… {got} / {total} MB',
    'engine.ready': 'エンジン準備完了',
    'engine.error': '読み込みに失敗しました: {msg}',
    'engine.restarting': 'エンジンを再起動中…',

    // 手順
    'step1': 'ファイルを選ぶ',
    'drop.main': 'ここにドロップ、またはクリックして選択',
    'drop.mainTouch': 'タップしてファイルを選択',
    'drop.sub': '複数ファイル可・動画 / 音声 / 画像',
    'step2': '変換先',
    'tab.quick': 'よく使う',
    'tab.format': '形式を指定',
    'tab.my': 'マイプリセット',
    'my.empty_html': '「形式を指定」で設定を作り、下の「マイプリセットに保存」で追加できます。<br>ブラウザのデータを消すと保存した設定も消えるので、エクスポートでファイルに書き出しておくと安心です。',
    'my.export': 'エクスポート（.json）',
    'my.import': 'インポート',
    'my.delete': '削除',
    'selected': '選択中：',
    'selected.my': 'マイプリセット「{name}」',

    // オプション
    'options': 'オプション',
    'opt.start': '開始位置',
    'opt.start.ph': '例 0:12 / 12.5',
    'opt.end': '終了位置',
    'opt.end.ph': '空欄＝最後まで',
    'opt.width': '横幅（px）',
    'opt.width.ph': '元のまま',
    'opt.crf': '画質',
    'opt.crf.hint': '左ほど高画質・大きいファイル',
    'opt.fps': 'フレームレート',
    'opt.abr': '音声ビットレート',
    'opt.target': '目標サイズ（MB）',
    'opt.target.hint': 'Discord 10MB／Gmail 25MB など',
    'opt.mute': '音声を削除',
    'opt.custom_html': 'ffmpeg 引数（<code>{in}</code> と <code>{out}</code> が置き換わります）',
    'opt.customExt': '出力拡張子',
    'opt.save': 'この設定をマイプリセットに保存',

    // 操作
    'btn.run': '変換する',
    'btn.running': '変換中…',
    'btn.cancel': '中止',
    'btn.clear': '一覧をクリア',
    'step3': 'キュー',
    'queue.empty': 'まだファイルがありません',
    'log': 'ffmpeg ログ',

    // ジョブ
    'job.pending': '待機中',
    'job.preparing': '準備中…',
    'job.converting': '変換中…',
    'job.progress': '変換中 {pct}%（{sec} 秒）',
    'job.done': '完了 {size}（{sec} 秒）',
    'job.cancelled': '中止しました',
    'job.download': 'ダウンロード',
    'job.remove': '削除',
    'job.retry': '再試行',
    'job.info': 'ファイル情報',
    'info.loading': '解析中…',
    'info.failed': '解析できませんでした: {msg}',
    'info.noPreview': 'このブラウザでは再生・表示できない形式です（変換はできます）',
    'info.container': '形式',
    'info.duration': '長さ',
    'info.bitrate': 'ビットレート',
    'info.rotation': '回転',
    'info.video': '映像',
    'info.audio': '音声',
    'info.subtitle': '字幕',
    'info.other': 'その他',
    'info.raw': 'ffmpeg の出力（詳細）',

    // フッター
    'foot.1': '変換はすべてお使いのブラウザの中で行われ、ファイルが外部に送信されることはありません。とても大きなファイル（目安 1〜2GB 超）は途中で失敗することがあります。',
    'foot.2_html': 'Powered by <a href="https://github.com/ffmpegwasm/ffmpeg.wasm" rel="noopener noreferrer">ffmpeg.wasm</a> / <a href="https://ffmpeg.org/" rel="noopener noreferrer">FFmpeg</a>。同梱の ffmpeg-core は GPL-2.0-or-later です（<a href="THIRD_PARTY_NOTICES.txt">ライセンス表記</a>）。',

    // プリセット：グループ
    'group.video': '動画',
    'group.audio': '音声',
    'group.image': '画像',
    'group.custom': 'カスタム',

    // プリセット：よく使う
    'q-mp4.label': 'MP4に変換',
    'q-mp4.desc': 'iPhoneのMOVなどを、どこでも再生できるMP4に',
    'q-light.label': '動画を軽くする',
    'q-light.desc': '長辺1280px・高圧縮でファイルサイズを削減',
    'q-size.label': 'サイズを指定して圧縮',
    'q-size.desc': 'Discord・メール添付などの上限に収める',
    'q-sns.label': 'SNS投稿用',
    'q-sns.desc': 'X・Instagram向け（長辺1920px・30fps・H.264）',
    'q-mp3.label': '音声を取り出す',
    'q-mp3.desc': '動画から音声だけを MP3（192kbps）で保存',
    'q-gif.label': 'GIFアニメを作る',
    'q-gif.desc': '動画の一部を GIF に（範囲指定がおすすめ）',
    'q-still.label': '静止画を切り出す',
    'q-still.desc': '開始位置のフレームを PNG で保存',
    'q-webp.label': '画像を軽くする',
    'q-webp.desc': 'PNG・JPEG を軽量な WebP に',
    'q-split.label': '分割する',
    'q-split.desc': '動画・音声を一定の長さごと、または N 等分に分ける',
    'opt.splitBy': '分割の方法',
    'split.byTime': '一定の長さごと',
    'split.byCount': 'N 等分',
    'opt.splitTime': '1つの長さ',
    'opt.splitTime.ph': '例 1:00 / 30（秒）',
    'opt.splitCount': '分割数',
    'opt.splitExact': 'ぴったり分割（再エンコードするので遅い）',
    'opt.split.hint': 'オフのときは再エンコードせずに高速で分割します。映像はキーフレーム単位で区切られるため、境目が数秒ずれることがあります。',
    'job.parts': '{n} 個に分割 合計 {size}（{sec} 秒）',
    'job.zip': 'ZIPでまとめて保存',
    'job.zipTooLarge': '合計が 4GB を超えるため ZIP にできません。個別に保存してください',
    'err.splitTime': '1つの長さは 1 秒以上で指定してください（例 1:00 / 30）',
    'err.tooManyParts': '分割数が多すぎます（{max} 個まで）。1つの長さを長くしてください',
    'err.noParts': '分割したファイルができませんでした。ログを確認してください',

    // プリセット：形式（ラベル・補足のうち翻訳が要るもの）
    'gif.sub': 'パレット最適化',
    'remux.label': 'MP4 に詰め替え',
    'remux.sub': '再エンコードなし・高速',
    'flac.sub': '可逆圧縮',
    'png.sub': '動画なら開始位置の1枚',
    'jpg.sub': '品質 92',
    'webp.sub': '品質 85',
    'custom.label': '引数を直接指定',
    'custom.sub': '上級者向け',
    'preset.customName': '{label} のカスタム',

    // マイプリセット・インポート
    'my.confirmDelete': 'マイプリセット「{name}」を削除しますか？',
    'my.namePrompt': 'マイプリセットの名前',
    'my.badValues': '保存できない値があります: {keys}',
    'my.confirmOverwrite': '「{name}」は既にあります。上書きしますか？',
    'my.tooMany': 'マイプリセットは {max} 件までです',
    'my.saveFailed': '保存に失敗しました（ブラウザの保存容量が不足している可能性があります）。不要なマイプリセットを削除してから再度お試しください。',
    'my.nothingToExport': 'エクスポートするマイプリセットがありません',
    'import.tooLarge': 'ファイルが大きすぎます（1MB まで）',
    'import.notOurs': 'このサイトでエクスポートしたファイルではありません',
    'import.noPresets': 'プリセットが見つかりません',
    'import.tooMany': 'プリセットが多すぎます（{max} 件まで）',
    'import.nothingValid': '読み込めるプリセットがありませんでした（形式や値が不正です）',
    'import.customConfirm': 'このファイルには ffmpeg の引数を直接指定するプリセットが {n} 件含まれています。\n信頼できる相手から受け取ったものか、内容を確認してください。\n\n{lines}\n\n取り込みますか？',
    'import.moreItems': '…ほか {n} 件',
    'import.overLimit': '取り込むとマイプリセットが {max} 件を超えます',
    'import.done': 'インポートしました（追加 {added} 件・同名の上書き {replaced} 件）',
    'import.doneSkipped': 'インポートしました（追加 {added} 件・同名の上書き {replaced} 件・不正なため除外 {skipped} 件）',
    'import.failed': 'インポートに失敗しました: {msg}',

    // 変換エラー
    'err.imageEncode': '画像の変換に失敗しました',
    'err.tooLong': '{target}MB に収めるには動画が長すぎます（約 {sec} 秒）。目標サイズを上げるか、範囲を短くしてください',
    'err.time': '時間の形式が不正です: {value}',
    'err.endBeforeStart': '終了位置は開始位置より後にしてください',
    'err.duration': '動画の長さを取得できませんでした',
    'err.ext': '出力拡張子に使えるのは次のものだけです: {list}',
    'err.ffmpeg': 'ffmpeg がエラーで終了しました（code {code}）。ログを確認してください',

    // カスタム引数の検証
    'arg.control': '制御文字（表示の向きを変える文字など）は使えません',
    'arg.empty': '引数が空です',
    'arg.lastOut': '最後の引数は {out} にしてください',
    'arg.url': 'URL やプロトコル指定は使えません: {arg}',
    'arg.filter': 'ファイルや URL を開くフィルタは使えません: {arg}',
    'arg.outOnce': '{out} は最後に 1 回だけ指定してください',
    'arg.standalone': '{in} / {out} は単独で指定してください',
    'arg.banned': '{arg} は指定できません',
    'arg.noValue': '{arg} に値がありません',
    'arg.inputOnlyIn': '-i に指定できるのは {in} だけです',
    'arg.inAfterI': '{in} は -i の後にだけ指定できます',
    'arg.format': '-f {arg} は使えません',
    'arg.extraOutput': '出力は最後の {out} だけにしてください（余分な引数: {arg}）',
    'arg.needIn': '-i {in} を指定してください',
  },

  en: {
    'page.title': 'Easy Video & Audio Converter — free, no upload',
    'page.description': 'Convert video, audio and image formats for free: MP4, MP3, GIF and more. Files are never uploaded — everything runs inside your browser.',
    'app.name': 'Easy Video & Audio Converter',
    'app.tagline': 'Convert video, audio and image formats for free. Your files never leave your computer.',
    'lang.switch': '日本語',
    'lang.switchTitle': '日本語に切り替え',

    'engine.loading': 'Loading engine…',
    'engine.idle': 'The engine (about 31 MB) loads when you choose a file',
    'engine.loadingBytes': 'Loading engine… {got} / {total} MB',
    'engine.ready': 'Engine ready',
    'engine.error': 'Failed to load: {msg}',
    'engine.restarting': 'Restarting engine…',

    'step1': 'Choose files',
    'drop.main': 'Drop files here, or click to choose',
    'drop.mainTouch': 'Tap to choose files',
    'drop.sub': 'Multiple files OK · video / audio / image',
    'step2': 'Convert to',
    'tab.quick': 'Common tasks',
    'tab.format': 'By format',
    'tab.my': 'My presets',
    'my.empty_html': 'Set things up under “By format”, then add them with “Save as my preset” below.<br>Presets are lost if you clear your browser data, so exporting them to a file is a good idea.',
    'my.export': 'Export (.json)',
    'my.import': 'Import',
    'my.delete': 'Delete',
    'selected': 'Selected: ',
    'selected.my': 'My preset “{name}”',

    'options': 'Options',
    'opt.start': 'Start',
    'opt.start.ph': 'e.g. 0:12 / 12.5',
    'opt.end': 'End',
    'opt.end.ph': 'blank = to the end',
    'opt.width': 'Width (px)',
    'opt.width.ph': 'Original',
    'opt.crf': 'Quality',
    'opt.crf.hint': 'Further left = higher quality, larger file',
    'opt.fps': 'Frame rate',
    'opt.abr': 'Audio bitrate',
    'opt.target': 'Target size (MB)',
    'opt.target.hint': 'e.g. Discord 10 MB, Gmail 25 MB',
    'opt.mute': 'Remove audio',
    'opt.custom_html': 'ffmpeg arguments (<code>{in}</code> and <code>{out}</code> are replaced)',
    'opt.customExt': 'Output extension',
    'opt.save': 'Save as my preset',

    'btn.run': 'Convert',
    'btn.running': 'Converting…',
    'btn.cancel': 'Cancel',
    'btn.clear': 'Clear list',
    'step3': 'Queue',
    'queue.empty': 'No files yet',
    'log': 'ffmpeg log',

    'job.pending': 'Waiting',
    'job.preparing': 'Preparing…',
    'job.converting': 'Converting…',
    'job.progress': 'Converting {pct}% ({sec} s)',
    'job.done': 'Done {size} ({sec} s)',
    'job.cancelled': 'Cancelled',
    'job.download': 'Download',
    'job.remove': 'Remove',
    'job.retry': 'Retry',
    'job.info': 'File info',
    'info.loading': 'Analyzing…',
    'info.failed': 'Could not analyze: {msg}',
    'info.noPreview': 'Your browser cannot play or show this format (it can still be converted)',
    'info.container': 'Format',
    'info.duration': 'Duration',
    'info.bitrate': 'Bitrate',
    'info.rotation': 'Rotation',
    'info.video': 'Video',
    'info.audio': 'Audio',
    'info.subtitle': 'Subtitles',
    'info.other': 'Other',
    'info.raw': 'ffmpeg output (details)',

    'foot.1': 'All conversion happens inside your browser; your files are never sent anywhere. Very large files (roughly over 1–2 GB) may fail partway through.',
    'foot.2_html': 'Powered by <a href="https://github.com/ffmpegwasm/ffmpeg.wasm" rel="noopener noreferrer">ffmpeg.wasm</a> / <a href="https://ffmpeg.org/" rel="noopener noreferrer">FFmpeg</a>. The bundled ffmpeg-core is licensed under GPL-2.0-or-later (<a href="THIRD_PARTY_NOTICES.txt">notices</a>).',

    'group.video': 'Video',
    'group.audio': 'Audio',
    'group.image': 'Image',
    'group.custom': 'Custom',

    'q-mp4.label': 'Convert to MP4',
    'q-mp4.desc': 'Turn iPhone MOV and other videos into MP4 that plays anywhere',
    'q-light.label': 'Shrink a video',
    'q-light.desc': 'Long side 1280 px with strong compression to cut file size',
    'q-size.label': 'Compress to a size',
    'q-size.desc': 'Fit within limits for Discord, email attachments, etc.',
    'q-sns.label': 'For social media',
    'q-sns.desc': 'For X / Instagram (long side 1920 px, 30 fps, H.264)',
    'q-mp3.label': 'Extract audio',
    'q-mp3.desc': 'Save just the audio of a video as MP3 (192 kbps)',
    'q-gif.label': 'Make a GIF',
    'q-gif.desc': 'Turn part of a video into a GIF (setting a range is recommended)',
    'q-still.label': 'Grab a still frame',
    'q-still.desc': 'Save the frame at the start position as PNG',
    'q-webp.label': 'Shrink an image',
    'q-webp.desc': 'Turn PNG / JPEG into lightweight WebP',
    'q-split.label': 'Split',
    'q-split.desc': 'Cut video or audio into pieces of a set length, or N equal parts',
    'opt.splitBy': 'Split by',
    'split.byTime': 'Fixed length',
    'split.byCount': 'N equal parts',
    'opt.splitTime': 'Length of each part',
    'opt.splitTime.ph': 'e.g. 1:00 / 30 (seconds)',
    'opt.splitCount': 'Number of parts',
    'opt.splitExact': 'Exact cuts (re-encodes, slower)',
    'opt.split.hint': 'When off, files are split quickly without re-encoding. Video is cut at keyframes, so boundaries may shift by a few seconds.',
    'job.parts': 'Split into {n} parts, {size} total ({sec} s)',
    'job.zip': 'Save all as ZIP',
    'job.zipTooLarge': 'The total is over 4 GB, so it cannot be zipped. Save the parts individually.',
    'err.splitTime': 'Each part must be at least 1 second (e.g. 1:00 / 30)',
    'err.tooManyParts': 'Too many parts ({max} max). Use a longer length per part.',
    'err.noParts': 'No split files were produced. See the log for details.',

    'gif.sub': 'Palette-optimized',
    'remux.label': 'Remux to MP4',
    'remux.sub': 'No re-encoding, fast',
    'flac.sub': 'Lossless',
    'png.sub': 'For videos, the frame at start',
    'jpg.sub': 'Quality 92',
    'webp.sub': 'Quality 85',
    'custom.label': 'Custom arguments',
    'custom.sub': 'Advanced',
    'preset.customName': 'Custom {label}',

    'my.confirmDelete': 'Delete my preset “{name}”?',
    'my.namePrompt': 'Name for this preset',
    'my.badValues': 'Some values cannot be saved: {keys}',
    'my.confirmOverwrite': '“{name}” already exists. Overwrite it?',
    'my.tooMany': 'You can have up to {max} presets',
    'my.saveFailed': 'Could not save (your browser storage may be full). Delete presets you no longer need and try again.',
    'my.nothingToExport': 'There are no presets to export',
    'import.tooLarge': 'File is too large (1 MB max)',
    'import.notOurs': 'This file was not exported from this site',
    'import.noPresets': 'No presets found',
    'import.tooMany': 'Too many presets ({max} max)',
    'import.nothingValid': 'No presets could be imported (invalid format or values)',
    'import.customConfirm': 'This file contains {n} preset(s) that pass arguments directly to ffmpeg.\nMake sure it came from someone you trust and check the contents.\n\n{lines}\n\nImport them?',
    'import.moreItems': '…and {n} more',
    'import.overLimit': 'Importing would exceed the limit of {max} presets',
    'import.done': 'Imported ({added} added, {replaced} replaced with the same name)',
    'import.doneSkipped': 'Imported ({added} added, {replaced} replaced with the same name, {skipped} skipped as invalid)',
    'import.failed': 'Import failed: {msg}',

    'err.imageEncode': 'Failed to convert the image',
    'err.tooLong': 'The video is too long to fit in {target} MB (about {sec} s). Raise the target size or shorten the range.',
    'err.time': 'Invalid time format: {value}',
    'err.endBeforeStart': 'End must be after start',
    'err.duration': 'Could not read the video length',
    'err.ext': 'Allowed output extensions: {list}',
    'err.ffmpeg': 'ffmpeg exited with an error (code {code}). See the log for details.',

    'arg.control': 'Control characters (such as text-direction marks) are not allowed',
    'arg.empty': 'Arguments are empty',
    'arg.lastOut': 'The last argument must be {out}',
    'arg.url': 'URLs and protocols are not allowed: {arg}',
    'arg.filter': 'Filters that open files or URLs are not allowed: {arg}',
    'arg.outOnce': '{out} must appear once, at the end',
    'arg.standalone': '{in} / {out} must be used on their own',
    'arg.banned': '{arg} is not allowed',
    'arg.noValue': '{arg} needs a value',
    'arg.inputOnlyIn': 'Only {in} can be used with -i',
    'arg.inAfterI': '{in} can only follow -i',
    'arg.format': '-f {arg} is not allowed',
    'arg.extraOutput': 'Only one output, the final {out}, is allowed (extra argument: {arg})',
    'arg.needIn': 'Please include -i {in}',
  },
};

let current = 'ja';

export function detectLang(saved) {
  if (LANGS.includes(saved)) return saved;
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || 'ja'];
  for (const l of prefs) {
    const base = String(l).toLowerCase().split('-')[0];
    if (LANGS.includes(base)) return base;
  }
  return 'en';
}

export function setLang(lang) { current = LANGS.includes(lang) ? lang : 'ja'; }
export function getLang() { return current; }

// {name} を vars で置き換える。{in} / {out} のように vars に無いものはそのまま残す
export function t(key, vars = {}) {
  const s = DICT[current][key] ?? DICT.ja[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}

// 翻訳キーと差し込み値を持つエラー（表示時に現在の言語で文章化する）
export class LocalizedError extends Error {
  constructor(key, vars = {}) {
    super(t(key, vars));
    this.key = key;
    this.vars = vars;
  }
}

// 静的な HTML 要素（data-i18n / data-i18n-html / data-i18n-placeholder / data-i18n-title）を翻訳
export function applyStatic(root = document) {
  for (const e of root.querySelectorAll('[data-i18n]')) e.textContent = t(e.dataset.i18n);
  for (const e of root.querySelectorAll('[data-i18n-html]')) e.innerHTML = t(e.dataset.i18nHtml);
  for (const e of root.querySelectorAll('[data-i18n-placeholder]')) e.placeholder = t(e.dataset.i18nPlaceholder);
  for (const e of root.querySelectorAll('[data-i18n-title]')) e.title = t(e.dataset.i18nTitle);
  document.documentElement.lang = current;
  document.title = t('page.title');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('page.description'));
}
