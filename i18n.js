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
    'theme.toggle': 'ライト／ダークを切り替え',
    'lang.suggest': '日本語版もあります。',
    'lang.suggestLink': '日本語で表示',
    'lang.suggestClose': '閉じる',

    // エンジン
    'engine.loading': 'エンジンを読み込み中…',
    'engine.idle': 'エンジン未読込（約31MB）',
    'engine.idleLong': 'ファイルを選ぶとエンジン（約31MB）を読み込みます',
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
    'btn.runOne': '1 件を変換する',
    'btn.runN': '{n} 件を変換する',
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
    'preview.original': '元のファイル',
    'preview.result': '変換後',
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
    'foot.2_html': 'Powered by <a href="https://github.com/ffmpegwasm/ffmpeg.wasm" rel="noopener noreferrer">ffmpeg.wasm</a> / <a href="https://ffmpeg.org/" rel="noopener noreferrer">FFmpeg</a>。同梱の ffmpeg-core は GPL-2.0-or-later です（<a href="{notices}">ライセンス表記</a>）。',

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
    'opt.long': '解像度（長辺）',
    'opt.long.hint': '縦長の動画では高さ。元より大きくはしません',
    'long.orig': '元のまま',
    'long.auto': '自動（サイズに合わせる）',
    'long.3840': '3840px（4K）',
    'long.1920': '1920px（フルHD）',
    'long.1280': '1280px（HD）',
    'long.854': '854px（480p）',
    'opt.vfps': 'フレームレート',
    'vfps.orig': '元のまま',
    'opt.imgq': '画像の品質（1〜100）',
    'opt.imgq.hint': '大きいほど高画質・大きいファイル',
    'opt.fast': '高速変換（WebCodecs）を使う',
    'opt.fast.hint': 'ブラウザ内蔵のエンコーダーで大幅に速く変換します。使えないファイルや環境では自動で通常の変換になります',
    'job.progressFast': '高速変換中 {pct}%（{sec} 秒）',
    'job.doneFast': '完了 {size}（{sec} 秒・WebCodecs で高速変換）',
    'q-adjust.label': '動画・音声を調整する',
    'q-adjust.desc': '回転・反転、再生速度、音量をまとめて調整',
    'opt.rotate': '回転・反転',
    'opt.rotate.hint': '音声だけのファイルでは使われません',
    'rotate.none': 'なし',
    'rotate.cw': '右に 90°',
    'rotate.ccw': '左に 90°',
    'rotate.r180': '180°',
    'rotate.hflip': '左右反転',
    'opt.speed': '再生速度',
    'speed.normal': '1.0x（標準）',
    'opt.volume': '音量',
    'volume.keep': '変更しない',
    'volume.norm': '自動調整（ノーマライズ）',
    'volume.up': '音量アップ（+6dB）',
    'volume.down': '音量ダウン（−6dB）',
    'opt.stripMeta': '撮影情報（メタデータ）を削除',
    'opt.stripMeta.hint': '撮影日時・位置情報・機種名などを出力に残しません',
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

    // メモリ
    'mem.banner': 'この端末はメモリが少なめです（約 {gb}GB）。大きなファイルは途中で失敗することがあります。目安：{limit} 以下のファイル',
    'mem.bannerTouch': 'スマホ・タブレットはメモリが限られるため、大きなファイルは途中で失敗することがあります。目安：{limit} 以下のファイル',
    'mem.fileWarn': '大きいファイルのため、この端末ではメモリ不足で失敗するかもしれません（目安 {limit} 以下）',
    'err.oom': 'メモリが足りず失敗しました。範囲を短くする・解像度を下げる・ほかのタブを閉じる・パソコンで変換する、などを試してください',
    'err.noAudio': 'このファイルには音声トラックがありません',
    'err.noStream': '出力できる映像・音声がありません（形式や範囲を確認してください）',
    'err.noVideo': 'このファイルには映像がありません。音声だけのファイルは「音声を取り出す」か、「形式を指定」の音声の形式を使ってください',
    'err.empty': '出力が空でした。開始位置がファイルの長さを超えていないか確認してください',
    'err.oddSize': '縦横のピクセル数が奇数のため書き出せませんでした',
    'err.badInput': 'ファイルを読み取れませんでした（壊れているか、対応していない形式です）',
    'err.startBeyond': '開始位置がファイルの長さ（{dur} 秒）を超えています',
    'job.partsFewer': '{n} 個に分割（指定は {req} 個。再エンコードなしではキーフレームでしか区切れないため）合計 {size}（{sec} 秒）',
    'trim.busy': '書き出し中は別のファイルを開けません。終わるまで待つか、中止してください',
    'trim.description': '動画・音声を波形を見ながら切り出し。ファイルはアップロードされず、ブラウザの中だけで処理します。',
    'trim.sep': ' ・ ',
    'trim.actualFramesParen': '（{n} フレーム）',

    // トリミング
    'nav.toTrim': 'トリミング',
    'nav.toConvert': '変換ツール',
    'trim.title': 'トリミング',
    'trim.tagline': '波形を見ながら範囲を選んで、動画・音声を切り出します。ファイルはパソコンの外に送信されません',
    'trim.engineIdle': 'エンジン未読込（約31MB）',
    'trim.engineIdleLong': 'エンジンはファイルを開くと読み込みます（約31MB）',
    'trim.drop': 'ここにドロップ、またはクリックしてファイルを選択',
    'trim.dropTouch': 'タップしてファイルを選択',
    'trim.dropSub': '動画（MP4 など）・音声（MP3 / WAV など）',
    'trim.openOther': '別のファイルを開く',
    'trim.noPlay': 'このブラウザでは再生できない形式です。波形と数値で範囲を指定して書き出せます。',
    'trim.noWave': '音声がないか読み取れないため、波形は表示できません（範囲の指定と書き出しはできます）。',
    'trim.noDuration': 'ファイルの長さを読み取れませんでした。動画・音声ファイルか確認してください。',
    'trim.selLength': '選択の長さ',
    'trim.sec': '秒',
    'trim.playSel': '選択範囲を再生',
    'trim.stop': '停止',
    'trim.play': '再生',
    'trim.pause': '一時停止',
    'trim.loop': 'ループ',
    'trim.stickyPreview': 'プレビューを上に固定',
    'trim.leaveConfirm': '編集中の内容（選んだ範囲など）は失われます。このページを離れますか？',
    'trim.position': '現在位置',
    'trim.zoom': '拡大・縮小（Ctrl＋ホイールでも可）',
    'trim.zoomIn': '拡大',
    'trim.zoomOut': '縮小',
    'trim.fit': '全体',
    'trim.tlHelp': 'ハンドルをドラッグで開始・終了、範囲の中をドラッグで移動、範囲の外をドラッグで新しく選択、クリックで再生位置を移動',
    'trim.start': '開始',
    'trim.end': '終了',
    'trim.length': '長さ',
    'trim.setStart': '現在位置を開始に',
    'trim.setEnd': '現在位置を終了に',
    'trim.lengthHint': '開始はそのままで終了を合わせます',
    'trim.snap': 'ドラッグのそろえ方',
    'trim.snap.frame': 'フレーム単位',
    'trim.snap.tenth': '0.1 秒単位',
    'trim.snap.off': 'そろえない（0.01 秒）',
    'trim.frames': 'フレーム',
    'trim.frameUnit': 'f',
    'trim.license': 'ライセンス表記',
    'trim.frameShort': 'フレーム',
    'trim.fpsInfo': 'フレームレート {fps} fps',
    'trim.vfr': '（可変フレームレートの動画のため、フレーム番号は目安です）',
    'trim.frameHint': 'フレーム番号は 0 から数えます。終了フレームは「そのフレームの手前まで」で、長さ＝終了−開始です。',
    'trim.actualFrames': '{n} フレーム',
    'trim.format': '書き出し形式',
    'trim.fmt.mp4': 'MP4（動画）',
    'trim.fmt.mp3': 'MP3（音声）',
    'trim.fmt.wav': 'WAV（音声・無圧縮）',
    'trim.quality': '画質',
    'trim.qHigh': '高画質（CRF 18・ほぼ劣化なし）',
    'trim.qStd': '標準（CRF 23）',
    'trim.qLow': '軽量（CRF 28・小さめ）',
    'trim.quality.hint': '解像度・フレームレートは元のまま。H.264 で再エンコードします（CRF は小さいほど高画質・大きいファイル）',
    'trim.export': '書き出す',
    'trim.exporting': '書き出し中…',
    'trim.preparing': '準備中…',
    'trim.progress': '書き出し中 {pct}%',
    'trim.done': '完了 {size}（{sec} 秒）',
    'trim.actual': '書き出した長さ {len} 秒',
    'trim.failed': '書き出せませんでした: {msg}',
    'trim.keys': 'キー操作：Space 再生/停止 ・ ← → 0.1 秒移動（Shift で 1 秒）・ I / O 現在位置を開始 / 終了に ・ , / . 1 フレーム戻る / 進む（動画）・ P 選択範囲を再生 ・ L ループ ・ Home / End 範囲の先頭 / 末尾へ',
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
    'theme.toggle': 'Switch between light and dark',
    'lang.suggest': 'This tool is also available in English.',
    'lang.suggestLink': 'Open the English version',
    'lang.suggestClose': 'Close',

    'engine.loading': 'Loading engine…',
    'engine.idle': 'Engine not loaded (about 31 MB)',
    'engine.idleLong': 'The engine (about 31 MB) loads when you choose a file',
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
    'btn.runOne': 'Convert 1 file',
    'btn.runN': 'Convert {n} files',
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
    'preview.original': 'Original',
    'preview.result': 'Converted',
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
    'foot.2_html': 'Powered by <a href="https://github.com/ffmpegwasm/ffmpeg.wasm" rel="noopener noreferrer">ffmpeg.wasm</a> / <a href="https://ffmpeg.org/" rel="noopener noreferrer">FFmpeg</a>. The bundled ffmpeg-core is licensed under GPL-2.0-or-later (<a href="{notices}">notices</a>).',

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
    'opt.long': 'Resolution (long side)',
    'opt.long.hint': 'Height for vertical videos. Never upscales',
    'long.orig': 'Original',
    'long.auto': 'Auto (fit the size)',
    'long.3840': '3840px (4K)',
    'long.1920': '1920px (Full HD)',
    'long.1280': '1280px (HD)',
    'long.854': '854px (480p)',
    'opt.vfps': 'Frame rate',
    'vfps.orig': 'Original',
    'opt.imgq': 'Image quality (1-100)',
    'opt.imgq.hint': 'Higher = better quality, larger file',
    'opt.fast': 'Use fast conversion (WebCodecs)',
    'opt.fast.hint': 'Uses the encoder built into your browser, which is much faster. Falls back to the normal conversion when a file or browser is not supported',
    'job.progressFast': 'Fast converting {pct}% ({sec} s)',
    'job.doneFast': 'Done {size} ({sec} s, fast via WebCodecs)',
    'q-adjust.label': 'Adjust video & audio',
    'q-adjust.desc': 'Rotate or flip, change speed, adjust volume',
    'opt.rotate': 'Rotate / flip',
    'opt.rotate.hint': 'Not used for audio-only files',
    'rotate.none': 'None',
    'rotate.cw': '90° right',
    'rotate.ccw': '90° left',
    'rotate.r180': '180°',
    'rotate.hflip': 'Flip horizontally',
    'opt.speed': 'Speed',
    'speed.normal': '1.0x (normal)',
    'opt.volume': 'Volume',
    'volume.keep': 'No change',
    'volume.norm': 'Auto level (normalize)',
    'volume.up': 'Louder (+6 dB)',
    'volume.down': 'Quieter (−6 dB)',
    'opt.stripMeta': 'Remove metadata (shooting info)',
    'opt.stripMeta.hint': 'Leaves out date, location, device model and similar details',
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

    'mem.banner': 'This device has limited memory (about {gb} GB). Large files may fail partway through. Recommended: files up to {limit}',
    'mem.bannerTouch': 'Phones and tablets have limited memory, so large files may fail partway through. Recommended: files up to {limit}',
    'mem.fileWarn': 'This file is large and may fail on this device due to limited memory (recommended: up to {limit})',
    'err.oom': 'Ran out of memory. Try a shorter range, a lower resolution, closing other tabs, or converting on a computer.',
    'err.noAudio': 'This file has no audio track',
    'err.noStream': 'There is no video or audio to output (check the format and range)',
    'err.noVideo': 'This file has no video. For audio-only files, use “Extract audio” or an audio format under “By format”.',
    'err.empty': 'The output was empty. Check that the start position is within the file length.',
    'err.oddSize': 'Could not export because the width or height is an odd number of pixels',
    'err.badInput': 'Could not read the file (it may be damaged or in an unsupported format)',
    'err.startBeyond': 'The start position is beyond the file length ({dur} s)',
    'job.partsFewer': 'Split into {n} parts (asked for {req}; without re-encoding, cuts can only fall on keyframes), {size} total ({sec} s)',
    'trim.busy': 'You cannot open another file while exporting. Wait for it to finish or cancel.',
    'trim.description': 'Cut video and audio while looking at the waveform. Files are never uploaded — everything runs in your browser.',
    'trim.sep': ' · ',
    'trim.actualFramesParen': ' ({n} frames)',

    'nav.toTrim': 'Trim',
    'nav.toConvert': 'Converter',
    'trim.title': 'Trim',
    'trim.tagline': 'Pick a range on the waveform and cut video or audio. Your files never leave your computer.',
    'trim.engineIdle': 'Engine not loaded (about 31 MB)',
    'trim.engineIdleLong': 'The engine (about 31 MB) loads when you open a file',
    'trim.drop': 'Drop a file here, or click to choose',
    'trim.dropTouch': 'Tap to choose a file',
    'trim.dropSub': 'Video (MP4, etc.) or audio (MP3 / WAV, etc.)',
    'trim.openOther': 'Open another file',
    'trim.noPlay': 'Your browser cannot play this format. You can still set the range with the waveform and numbers, and export.',
    'trim.noWave': 'No waveform (the file has no readable audio). You can still set the range and export.',
    'trim.noDuration': 'Could not read the length of this file. Please check it is a video or audio file.',
    'trim.selLength': 'Selection',
    'trim.sec': 's',
    'trim.playSel': 'Play selection',
    'trim.stop': 'Stop',
    'trim.play': 'Play',
    'trim.pause': 'Pause',
    'trim.loop': 'Loop',
    'trim.stickyPreview': 'Pin preview to top',
    'trim.leaveConfirm': 'Your edits (such as the selected range) will be lost. Leave this page?',
    'trim.position': 'Position',
    'trim.zoom': 'Zoom (Ctrl + wheel also works)',
    'trim.zoomIn': 'Zoom in',
    'trim.zoomOut': 'Zoom out',
    'trim.fit': 'Fit',
    'trim.tlHelp': 'Drag handles to set start/end, drag inside to move, drag outside to make a new range, click to move the playhead',
    'trim.start': 'Start',
    'trim.end': 'End',
    'trim.length': 'Length',
    'trim.setStart': 'Set start here',
    'trim.setEnd': 'Set end here',
    'trim.lengthHint': 'Keeps the start and moves the end',
    'trim.snap': 'Snap dragging to',
    'trim.snap.frame': 'Frames',
    'trim.snap.tenth': '0.1 s',
    'trim.snap.off': 'Off (0.01 s)',
    'trim.frames': 'frames',
    'trim.frameUnit': 'f',
    'trim.license': 'Licenses',
    'trim.frameShort': 'frame',
    'trim.fpsInfo': 'Frame rate {fps} fps',
    'trim.vfr': '(variable frame rate video, so frame numbers are approximate)',
    'trim.frameHint': 'Frames are counted from 0. The end frame is exclusive (the range stops just before it), so length = end − start.',
    'trim.actualFrames': '{n} frames',
    'trim.format': 'Export as',
    'trim.fmt.mp4': 'MP4 (video)',
    'trim.fmt.mp3': 'MP3 (audio)',
    'trim.fmt.wav': 'WAV (audio, uncompressed)',
    'trim.quality': 'Quality',
    'trim.qHigh': 'High (CRF 18, near-original look)',
    'trim.qStd': 'Standard (CRF 23)',
    'trim.qLow': 'Small (CRF 28, smaller file)',
    'trim.quality.hint': 'Resolution and frame rate stay the same. Re-encoded to H.264 (lower CRF = higher quality, larger file)',
    'trim.export': 'Export',
    'trim.exporting': 'Exporting…',
    'trim.preparing': 'Preparing…',
    'trim.progress': 'Exporting {pct}%',
    'trim.done': 'Done {size} ({sec} s)',
    'trim.actual': 'exported length {len} s',
    'trim.failed': 'Export failed: {msg}',
    'trim.keys': 'Keys: Space play/pause · ← → move 0.1 s (Shift: 1 s) · I / O set start / end · , / . previous / next frame (video) · P play selection · L loop · Home / End jump to start / end',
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

// 表示言語は HTML ごとに固定（日本語版はルート、英語版は en/ に置く。tools/build-html.mjs が生成）
const pageLang = typeof document !== 'undefined' && LANGS.includes(document.documentElement.lang) ? document.documentElement.lang : 'ja';
let current = pageLang;

// ブラウザの言語設定から、合いそうな言語を選ぶ（日本語以外は英語）
export function detectLang() {
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || 'ja'];
  for (const l of prefs) {
    const base = String(l).toLowerCase().split('-')[0];
    if (LANGS.includes(base)) return base;
  }
  return 'en';
}

export function getLang() { return current; }

// 辞書の検査用（tools/build-html.mjs）：言語ごとのキーの一覧
export function dictKeys(lang) { return Object.keys(DICT[lang] || {}); }

// 指定した言語の文言（HTML の生成と、もう一方の言語での案内に使う）
export function tIn(lang, key, vars = {}) {
  const s = DICT[lang]?.[key] ?? DICT.ja[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}

// {name} を vars で置き換える。{in} / {out} のように vars に無いものはそのまま残す
export function t(key, vars = {}) { return tIn(current, key, vars); }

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
  for (const e of root.querySelectorAll('[data-i18n-html]')) e.innerHTML = t(e.dataset.i18nHtml, { notices: NOTICES_URL });
  for (const e of root.querySelectorAll('[data-i18n-placeholder]')) e.placeholder = t(e.dataset.i18nPlaceholder);
  for (const e of root.querySelectorAll('[data-i18n-title]')) e.title = t(e.dataset.i18nTitle);
}

// ライセンス表記へのリンク（日本語版・英語版のどちらのページからでも同じファイルを指す）
const NOTICES_URL = typeof document !== 'undefined' ? new URL('./THIRD_PARTY_NOTICES.txt', import.meta.url).href : 'THIRD_PARTY_NOTICES.txt';

// 言語の切り替え（別の HTML へ移動）
// - フッターの言語リンク（#langLink）を押したら、選んだ言語を保存してから移動する
// - 日本語版のトップページ（/ と /index.html）を開いたときだけ、前に選んだ言語の版へ移る。
//   /en/ や trim.html など言語が決まっている URL を直接開いたとき（共有されたリンクなど）はそのまま表示する
// - まだ選んでいなくて、ブラウザの言語がこのページと違えば、もう一方の版を案内する
// 日本語版はルート、英語版は en/ にあり、ファイル名は同じ
function alternateUrl() {
  const name = location.pathname.split('/').pop();
  const file = name === 'index.html' ? '' : name;
  return new URL((current === 'ja' ? 'en/' : '../') + file, location.href).href;
}

export function initLanguage(store) {
  const other = current === 'ja' ? 'en' : 'ja';
  const altHref = alternateUrl();
  document.getElementById('langLink')?.addEventListener('click', () => store.set('lang', other));
  const saved = store.get('lang', null);
  const atTop = current === 'ja' && /\/(index\.html)?$/.test(location.pathname);
  if (atTop && LANGS.includes(saved) && saved !== current) { location.replace(altHref); return; }
  if (saved || store.get('langSuggestClosed', false) || detectLang() === current) return;
  const box = document.createElement('div');
  box.className = 'lang-suggest';
  box.lang = other;
  box.setAttribute('role', 'note');
  const text = document.createElement('span');
  text.textContent = tIn(other, 'lang.suggest');
  const go = document.createElement('a');
  go.href = altHref;
  go.hreflang = other;
  go.textContent = tIn(other, 'lang.suggestLink');
  go.addEventListener('click', () => store.set('lang', other));
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-only';
  close.dataset.icon = 'x';
  close.title = tIn(other, 'lang.suggestClose');
  close.setAttribute('aria-label', close.title);
  close.addEventListener('click', () => { store.set('langSuggestClosed', true); box.remove(); });
  box.append(text, go, close);
  document.querySelector('header')?.before(box);
}
