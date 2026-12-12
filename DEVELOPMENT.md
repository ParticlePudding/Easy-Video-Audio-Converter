# かんたん動画・音声変換 — 開発者向け資料

使い方は [README.md](README.md) を見てください。ここには仕組み・公開手順・テスト・ライセンス対応など、開発と運用のための情報をまとめています。

[ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) を使った、ブラウザだけで動くメディア変換サイトです。
ファイルはサーバーに送信されず、すべて閲覧者のブラウザ内で処理されます。
静的ファイルだけで構成されているので、GitHub Pages にそのまま置けます（英語版の HTML も生成済みのものをリポジトリに入れるので、公開時のビルドは不要です）。

画面は日本語版と英語版の 2 つの HTML に分かれています（日本語版はルート、英語版は `en/`）。文言は `i18n.js` にまとめ、英語版の HTML は
スクリプトで日本語版から生成します（[日本語版と英語版](#日本語版と英語版)）。見た目は Material 3、アイコンは [Lucide](https://lucide.dev/) です。

| ページ | 日本語版 | 英語版 |
|---|---|---|
| 変換 | `index.html` | `en/index.html` |
| トリミング | `trim.html` | `en/trim.html` |

## できること

### よく使う（一般向け）

「MP4に変換」「動画を軽くする」「SNS投稿用」は、ブラウザが対応していれば **WebCodecs（ブラウザ内蔵のエンコーダー）で高速に変換** します（1080p で ffmpeg.wasm の 10〜20 倍程度）。H.264 のエンコードに対応していない環境、読めない形式、音声付きで AAC をエンコードできない環境（Firefox・Linux など）では、自動で ffmpeg.wasm に切り替えます（切り替えるのは変換を始める前に分かった場合だけ。変換を始めた後に失敗したときは、0% からやり直さず失敗として終えます）。オプション欄の「高速変換（WebCodecs）を使う」でオフにもできます。ファイルの読み書きには [Mediabunny](https://github.com/Vanilagy/mediabunny)（MPL-2.0）を使っています。

表の内容は初期値です。オプション欄で解像度（長辺の上限）・フレームレート（上限。元の動画のほうが低ければ上げない）・画質（CRF）・音声ビットレート・音声削除などを変えられます（プリセットごとに使う項目だけ表示）。

| プリセット | 内容 |
|---|---|
| MP4に変換 | H.264 / AAC 160kbps（iPhone の MOV などを汎用 MP4 に） |
| 動画を軽くする | 長辺 1280px・CRF 28・AAC 96kbps |
| 分割する | 一定の長さごと／N 等分。標準は再エンコードなしで高速（映像はキーフレーム単位）、「ぴったり分割」は再エンコードして指定位置で正確に区切る。個別保存または ZIP（無圧縮・4GB 未満）でまとめて保存 |
| 動画・音声を調整する | 回転・反転（右 90°／左 90°／180°／左右反転）、再生速度（0.5〜2.0 倍）、音量（ノーマライズ・±6dB）。動画は MP4（H.264 CRF 23 / AAC 192kbps）、音声だけなら MP3 192kbps で出力 |
| サイズを指定して圧縮 | 目標 MB と動画の長さからビットレートを計算（解像度も自動で調整） |
| SNS投稿用 | 長辺 1920px・30fps・H.264 High・AAC 128kbps（撮影情報の削除が初期オン） |
| 音声を取り出す | MP3 192kbps |
| 音声を軽くする | MP3 64kbps（32〜320kbps から選べる。動画なら音声だけ） |
| GIFアニメを作る | パレット最適化 GIF（幅・fps 指定可） |
| 静止画を切り出す | 開始位置のフレームを PNG で。◯秒おき・◯フレームおきに、範囲の中からまとめて切り出し（枚数の上限はメモリの上限と画像の大きさで決まる）、ZIP で保存することもできる |
| 画像を軽くする | WebP 品質 80 |
| つなげる | キューのファイルを上から順に 1 本に（↑↓ で並べ替え）。大きさとフレームレートは最初の動画に合わせ、縦横比が違うものは黒い余白、音声のないものは無音、映像のないものは黒い画面にする。全部が音声だけなら MP3 |
| 画面を切り抜く | 縦横比（9:16・1:1・4:5・3:4・16:9・4:3）と大きさを選び、プレビューで枠をドラッグして位置を決める。動画は MP4、画像は同じ形式で出力 |
| 音声を差し替える・BGM | 別の音声ファイルで差し替える、または元の音声に重ねる（音量・繰り返しを指定）。長さは動画に合わせる。映像は MP4 に入れられる形式なら再エンコードしない |
| 字幕を入れる | SRT・WebVTT（UTF-8 か Shift_JIS）を、字幕トラックとして追加（mov_text・速い）するか、映像に焼き込む。焼き込みは字幕をブラウザで透過 PNG にしてから重ねる（日本語も端末のフォントで描ける） |
| ウォーターマークを入れる | 文字・ロゴ画像・その両方を、動画や画像に重ねる。位置（四隅・中央・プレビューでドラッグした位置・全面に敷き詰め）・大きさ（幅に対する 5〜40%）・不透明度、文字の書体（ゴシック・明朝）と色を指定。キューに入れたファイルのプレビューで、スライダーで選んだ場面に透かしを重ねて仕上がりを確かめられます（ブラウザで再生できない形式はプレビューなし）。動画は MP4（H.264 CRF 23 / AAC 160kbps）、画像は同じ形式（PNG・JPEG・WebP）で出力。文字はブラウザで透過 PNG にしてから重ねるので、日本語も端末のフォントで描けます（フォントは同梱していません） |
| iPhone の写真（HEIC）を JPEG に | ブラウザが HEIC を読めればそれを（Safari など）、読めなければ libheif（WebAssembly・LGPL-3.0、使うときに初めて約 1.5MB を読み込む）で読み、JPEG（品質 90）にする。位置情報などの撮影情報は残らない。ffmpeg は使わない |

### 形式を指定（詳細）

| 種別 | 出力 |
|---|---|
| 動画 | MP4（H.264/AAC）、WebM（VP8/Opus）、GIF、MP4 への詰め替え（再エンコードなし） |
| 音声 | MP3、M4A（AAC）、Opus（Ogg）、WAV、FLAC |
| 画像 | PNG、JPEG、WebP（動画を入れた場合は開始位置の 1 フレーム） |
| カスタム | ffmpeg 引数を直接指定（`{in}` / `{out}` を置換） |

オプション：開始・終了位置での切り出し、横幅、画質（CRF）、フレームレート、音声ビットレート、音声削除、撮影情報（メタデータ）の削除（`-map_metadata -1`。カスタム以外のすべてで使用可）。
複数ファイルをまとめて投入でき、順番に変換されます。

### ffmpeg のコマンドを作る

「変換する」の横の「ffmpeg コマンドを作る」を押すと、いま選んでいるプリセット・設定（とキューの最初のファイル）と同じ処理をする ffmpeg のコマンドを表示します。パソコンに入れた ffmpeg で実行すれば、ブラウザより速く変換できます（コピーボタン付き）。

- 使うところ：Windows（PowerShell・コマンドプロンプト。`"` で囲む）／Mac・Linux（ターミナル。`'` で囲む）。最初はブラウザから推測
- 映像のエンコード：CPU（x264）のほか、NVIDIA（`h264_nvenc`）・Intel（`h264_qsv`）・AMD（`h264_amf`）・Mac（`h264_videotoolbox`）に置き換えられる。画質は CRF からの目安（NVENC は `-cq`、Quick Sync は `-global_quality`、AMF は `-qp_i/-qp_p`、VideoToolbox は `-q:v`）。サイズ指定圧縮のビットレートはそのまま
- ffmpeg.wasm のためだけの引数（`-protocol_whitelist file`・`-threads 1`）と、上書きの `-y` は付けない
- 長さを使うもの（サイズ指定圧縮・分割など）は、ファイルを選ぶと、そのファイルを調べてから作る。ファイルが無いときは `input.mp4` を例にする
- ウォーターマーク・字幕・つなげる・HEIC は、ブラウザの中で画像を作る（または複数のファイルをまとめる）ので、コマンドにはできない
- 作り方は `cmdgen.js`（単体テスト：`node tests/cmdgen.test.mjs`）

### ファイル情報

キューの各ファイルの「ファイル情報」から、変換前の中身を確認できます。

- プレビュー（ブラウザが再生・表示できる形式のみ）
- ffmpeg による解析：形式・長さ・ビットレート・回転、映像（コーデック・解像度・fps・ピクセル形式）、音声（コーデック・サンプリング周波数・チャンネル）
- ffmpeg の出力そのもの（上級者向け）

### メモリの上限（設定）と警告

- ヘッダーの歯車（設定）で、メモリの上限を「自動」か 256MB・512MB・1GB・1.5GB・2GB から選べます（ブラウザに保存。変換ページとトリミングで共通）
- 上限は次の 2 つに使います（変換そのものは止めません）
  - 大きいファイルの警告（上限を超えるファイルに注意を出す）
  - 静止画をまとめて切り出す枚数の上限（上限 ÷（PNG 1 枚の大きさ × 2）。書き出した画像とページ側の画像が同時にメモリに並ぶため）
- 「自動」は下の目安（端末のメモリの 1/6、最大 1.5GB）です

- 端末のメモリが少ないと、画面上部に注意を表示します（`navigator.deviceMemory` が 4GB 以下のとき。取得できないスマホ・タブレットは控えめに見積もる）
- 端末のメモリに対して大きいファイルを選ぶと、そのファイルに警告を表示します（自動の目安：メモリの 1/6、最大 1.5GB。メモリ不明のスマホは 400MB）。警告のみで、変換はそのまま実行できます
- 上限を自分で選んだときは、画面上部の端末のメモリの注意は出しません
- 実際にメモリ不足で失敗したときは「メモリが足りず失敗しました」と表示し、エンジンを自動で作り直すので、続けて別の変換ができます
- 判定は `memory.js`、設定画面は `settings.js` にまとめています（単体テスト：`node tests/memory.test.mjs`）

### スマホ・タブレット

- 画面幅に合わせてレイアウトが変わり、「変換する」ボタンは画面下に固定されます。
- タッチ操作の端末や通信量節約モードでは、エンジン（約31MB）を開いた時点ではなく、ファイルを選んだときに読み込みます。
- スマホはメモリが少ないため、パソコンより小さいファイルでも失敗することがあります（目安として数百MB以下を推奨）。

### トリミング（`trim.html`）

変換ページ右上の「トリミング」から開けます。波形を見ながら範囲を選んで、動画・音声を切り出します。
PC では画面の高さに合わせて 1 画面に収まるレイアウトで、ページのスクロールは不要です（動画プレビューの大きさが画面に合わせて伸び縮みします。音声ファイルではプレビューの代わりに波形を大きく表示）。

- 波形表示（動画は音声トラックから生成）。ブラウザで読めない形式や大きいファイルは ffmpeg で波形を作ります
- 範囲の指定：ハンドルのドラッグ・範囲ごとの移動・範囲外のドラッグで新規選択、開始／終了／長さを数値で入力、±0.1 秒ボタン、「現在位置を開始に／終了に」
- 選択範囲の再生・ループ再生、動画プレビューはタイムラインと同期
- 選択中の長さを大きく表示、タイムラインの拡大縮小（ボタン・スライダー・Ctrl＋ホイール）
- 書き出し：動画 → MP4（再エンコードして指定位置ぴったりで切る。画質・音声削除を選択可）、音声 → MP3 / WAV。書き出したファイルの実際の長さも表示
- 動画はフレーム番号も表示・指定できます（フレームレートは ffmpeg で取得。29.97fps などは 30000/1001 として正確に扱う）
  - 開始・終了・長さをフレーム番号で入力、±1 フレームボタン、`,` / `.` キーで 1 フレームずつ移動
  - フレーム番号は 0 から数え、終了フレームは「その手前まで」（長さ＝終了−開始）
  - ドラッグは既定でフレーム単位にそろい、書き出しはフレーム数も固定するので、指定したフレーム数ちょうどの MP4 になります
  - 可変フレームレートの動画（スマホで撮った動画など）では、フレーム番号は目安です
- キー操作：Space 再生/停止、← → 0.1 秒移動（Shift で 1 秒）、I / O で現在位置を開始 / 終了に、P 選択範囲を再生、L ループ、`,` / `.` 1 フレーム移動
- MP3 はエンコーダーの仕様上、末尾に数十ミリ秒の無音が付くことがあります。ぴったりの長さが必要な音声は WAV を使ってください

ffmpeg の読み込み処理（`engine.js`）と CSP は変換ページと共通です。

### マイプリセット

- 「よく使う」「形式を指定」「カスタム」で作った設定に名前を付けて保存できます（ブラウザの localStorage に保存）。
- **エクスポート**で JSON ファイルに書き出し、別のブラウザや PC で**インポート**できます。
  同じ名前のプリセットは上書きされます。
- 最後に使った設定・タブはリロード後も復元されます。

エクスポート形式：

```json
{
  "format": "kantan-henkan-presets",
  "version": 1,
  "presets": [
    { "name": "720p軽量", "preset": "mp4", "options": { "width": "720", "crf": "30", "abr": "128k" } }
  ]
}
```

`preset` には、よく使うプリセットの ID（`q-mp4` `q-light` `q-size` `q-sns` `q-adjust` `q-split` `q-mp3` `q-audio-light` `q-gif` `q-still` `q-webp`）か、
形式の ID（`mp4` `webm` `gif` `remux` `mp3` `m4a` `opus` `wav` `flac` `png` `jpg` `webp` `custom` など）を指定します。
`options` に指定できるキーは次のとおりです。どれも値を検証し、不正な値は捨てます。

| 用途 | キー |
|---|---|
| 範囲 | `start` `end` |
| 映像 | `width` `longEdge` `vfps` `fps` `crf` `target` `imgQuality` |
| 音声 | `abr` `mute` |
| 調整 | `rotate` `speed` `volume` |
| ウォーターマーク | `wmKind` `wmText` `wmFont` `wmColor` `wmPos` `wmX` `wmY`（自由な位置。0〜1000） `wmSize` `wmOpacity`（画像そのものは保存しません） |
| 切り抜き | `cropAspect` `cropScale` `cropX` `cropY` |
| 音声の差し替え・字幕 | `audioMode` `bgmVolume` `bgmLoop` `subMode` `subSize`（音声・字幕のファイルそのものは保存しません） |
| 分割 | `splitBy` `splitTime` `splitCount` `splitExact` |
| 静止画 | `stillBy`（`one` `time` `frames`） `stillEvery`（秒） `stillFrames` |
| その他 | `stripMeta`（撮影情報の削除）、`custom` `customExt`（カスタム引数） |

「高速変換（WebCodecs）を使う」はプリセットではなくブラウザごとの設定なので、マイプリセットには含めません。

## GitHub Pages で公開する

1. GitHub で新しいリポジトリを作成（Public）
2. このフォルダの中身をリポジトリのルートに置いて push
   ```sh
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
   git push -u origin main
   ```
3. リポジトリの **Settings → Pages** で
   - Source: **Deploy from a branch**
   - Branch: **main** / **/(root)**
4. 1〜2 分後に `https://<ユーザー名>.github.io/<リポジトリ名>/`（英語版は `…/en/`）で公開されます

別の URL で公開するときは、`tools/build-html.mjs` の `SITE` を公開先の URL に変えて `node tools/build-html.mjs` を実行してください
（検索エンジン向けの canonical / hreflang に使います）。

`vendor/core/ffmpeg-core.wasm` は約 31MB です。GitHub の 1 ファイル上限（100MB）内なので Git LFS は不要です
（LFS にすると Pages から正しく配信されないので使わないでください）。

## ローカルで試す

ES Modules と Web Worker を使うため、`file://` では動きません。簡易サーバーで開いてください。

```sh
python -m http.server 8000
# → http://localhost:8000/
```

### 自動テスト

Playwright + Chromium で、実際に変換して出力を ffprobe で検査します。ffmpeg / ffprobe と Node.js が必要です。

- カスタム引数の検証（`tests/custom-args.test.mjs`）：ブラウザを使わない単体テスト。URL・別ファイルの入出力・危険なフォーマットやフィルタ・制御文字などを拒否することを確かめます（`node tests/custom-args.test.mjs` で単独でも実行できます）
- メモリの上限（`tests/memory.test.mjs`）：設定の保存と静止画の枚数の上限の単体テスト
- 変換ページ：よく使うプリセット（調整・サイズ指定など）、メタデータ削除、映像のないファイル、高速変換（WebCodecs）、既存プリセット、マイプリセットの入力検証
- トリミング：MP4 のフレーム単位の書き出し（フレーム数がぴったりか）、MP3・WAV の書き出し
- 日英の HTML、言語の切り替えと案内、ライト／ダークの切り替え
- つなげる（並べ替え・大きさの違う動画・音声だけのファイル）、切り抜き（プレビューのドラッグ位置・偶数サイズ・画像）、音声の差し替えと BGM（映像は再エンコードしない）、字幕（Shift_JIS の SRT・追加と焼き込み）
- 大きい・縦・長さの合わない入力：長辺 2560px の動画への字幕の焼き込み、回転情報つきの縦動画（焼き込み・切り抜き・ウォーターマーク）、音声が途中までの動画への BGM、PNG の細い色の線、UTF-16 の WebVTT、長さの書かれていない WebM のプレビュー、スマホで HEIC をエンジンなしで変換
- ウォーターマーク：画像・文字（日本語入り）・その両方、書体と色、敷き詰めを指定の位置に重ねること、不透明度、JPEG の写真は JPEG のまま出すこと、プレビューでドラッグ・矢印キーで動かした位置のとおりに書き出すこと
- 失敗しやすいファイル：音声だけの WebM、長さの書かれていない WebM、とても小さい出力、キーフレームの少ない動画の分割、24fps の動画
- 読み上げ（完了・失敗を role=status の領域に出す）、トリミングのキーボード操作
- CSP を有効にしたままのエンジン読み込み・変換・書き出しと、CSP 違反が出ないこと（ほかのテストは操作のために CSP を外しています）
- HEIC：libheif を読み込んで読むこと（壊れたファイルの案内）。本物の HEIC でも確かめるときは、環境変数 `HEIC_SAMPLE` にファイルのパスを入れて実行します（サンプルはリポジトリに含めていません）

テストはまとまりごとに真っさらなブラウザ（localStorage・タブ・エンジン）で始まり、前のまとまりの状態には頼りません。

```sh
pip install playwright && playwright install chromium   # 初回のみ
python -m http.server 8765 --bind 127.0.0.1             # リポジトリのルートで
python tests/e2e.py                                     # 別のターミナルで
```

## 日本語版と英語版

HTML は言語ごとに別のファイルです。画面を直すときは **ルートの `index.html` / `trim.html`（日本語版）だけを編集** し、
次のコマンドで英語版を作り直します。`en/` の下のファイルは直接編集しないでください（次の生成で上書きされます）。

```sh
node tools/build-html.mjs          # en/index.html・en/trim.html を生成（日本語版の文言も i18n.js に合わせる）
node tools/build-html.mjs --check  # 生成し忘れがないか確認（自動テストでも実行）
```

- 文言を足すときは `i18n.js` の日英両方にキーを足し、HTML の要素に `data-i18n="キー"`（文字）、`data-i18n-html`（リンクなどを含む固定文言）、
  `data-i18n-title`、`data-i18n-placeholder`、`data-i18n-aria-label`（読み上げ用の名前）を付けます。`data-i18n` の要素の中には子要素を入れないでください（生成時に文字で置き換えます）。
- 生成時に次の誤りを見つけると、ファイルを書かずにエラーで止まります（`--check` と自動テストでも同じ）。
  - 日英どちらかの辞書にしか無いキーがある
  - HTML に辞書に無いキーを書いた
  - `data-i18n` の要素の中にタグを入れた、属性に `>` を含めたなどで、置き換えられない要素がある
  - `data-i18n-html` の文言に、`a`・`code`・`br`・`b`・`strong` 以外のタグがある
- 生成時に `<html lang>`、タイトル、説明文、canonical と hreflang（日本語・英語・x-default）、フッターの言語リンクの行き先を設定し、
  英語版では CSS・JS・ライセンス表記へのパスを `../` に向けます。JS・CSS・`vendor/` は両方の版で共通です。
- フッターの言語リンク（トリミングではスマホ表示のページ下部）で切り替えると選んだ言語を保存し、次から日本語版のトップページ（`/`）を開いたときは選んだ言語の版に移ります。`/en/` や `trim.html` など言語が決まっている URL を直接開いたとき（共有されたリンクなど）は、そのまま表示します。言語リンクは `?lang=ja` / `?lang=en` 付きで移動し、移動先の `lang-redirect.js` が選んだ言語を保存してから URL から外します（JS の読み込み前にリンクを押しても、すぐ別の版へ戻されないように）。このトップページでの移動は `lang-redirect.js` が `<head>` で描画前に行うので、日本語のページが一瞬見えたり、移る前のページで JS やエンジンの読み込みが始まったりしません。
- まだ選んでいない人で、ブラウザの言語がページと違うときは、上部にもう一方の版への案内を出します（自動では移りません。
  検索エンジンがどちらの版も読めるようにするため）。案内を閉じると次から出しません。

## ライト／ダーク

右上の月（ダーク表示中は太陽）のボタンで切り替えます。選んだテーマは保存され、両方のページと日英の両方に引き継ぎます。
まだ選んでいなければ端末の設定（ダークモード）に従い、設定が変わるとすぐ追従します。
`theme.js` を `<head>` で同期的に読み込み、描画の前に `<html data-theme="light|dark">` を決めるので、読み込み時に色がちらつきません。
色は `style.css` 冒頭の CSS 変数で、ダークは `:root[data-theme="dark"]` に定義しています。

## 設計メモ

- **シングルスレッド版の core を使用**しています。マルチスレッド版（`@ffmpeg/core-mt`）は `SharedArrayBuffer` が必要で、
  そのためには COOP/COEP ヘッダーが要りますが、GitHub Pages ではヘッダーを設定できないためです。
- ffmpeg.wasm の Worker は同一オリジンでないと起動できないため、CDN ではなく `vendor/` に同梱しています。
- 入力ファイルは `WORKERFS` でマウントし、wasm メモリへの丸ごとコピーを避けています。それでも wasm のメモリ上限があるため、
  目安として 1〜2GB を超えるファイルは失敗することがあります。
- このビルドでは `mjpeg` エンコーダと `libvpx-vp9` がクラッシュすることがあったため、
  JPEG は PNG で書き出してからブラウザの Canvas で JPEG 化し、WebM は VP8 にしています。
  また全プリセットで `-threads 1` を指定しています。

## セキュリティ

「ローカルのファイルを変換するだけ」のサイトなので、ffmpeg のネットワーク機能は使いません。
外部への送信は **CSP を一番外側の防御**とし、その内側に ffmpeg のソケットを止める仕組みと、引数の制限を重ねています。
CSP は外さないでください。

### 1. CSP（`index.html` の `<meta>`）

```
default-src 'none';
script-src 'self' blob: 'wasm-unsafe-eval';
worker-src blob:; child-src blob:;
connect-src 'self' blob:;
img-src 'self' blob: data:;
media-src blob:;
style-src 'self';
base-uri 'none'; form-action 'none'
```

- `fetch` / XHR / `sendBeacon` / WebSocket は自サイトと `blob:` のみ。画像・メディアの外部読み込みも不可。
- ffmpeg の Worker は `blob:` URL から起動しているので、ページの CSP が Worker 内にも引き継がれます。
- `child-src blob:` は `worker-src` に対応していない古いブラウザ向けです。
- GitHub Pages はヘッダーを設定できないため `<meta>` で指定しています（`frame-ancestors` や `report-uri` は効きません）。

### 2. Worker 内の通信 API を無効化（`tools/build-worker.mjs`）— ffmpeg のソケットを止める

`vendor/ffmpeg/worker.bundle.js` の先頭で、`fetch` / `XMLHttpRequest` / `importScripts` を `blob:` 以外に使えないようにし、
`WebSocket` / `EventSource` / `WebTransport` などを無効化しています。
ffmpeg-core（Emscripten）の `tcp://` などのソケットは WebSocket で実装されているため、CSP に関係なく接続できません。
差し替えに失敗した場合は Worker の起動自体を止めます（保護なしでは動かない）。
これは ffmpeg のソケットを止めるためのもので、Worker 内で任意の JavaScript が動いた場合のサンドボックスではありません
（その場合の防御は CSP です。ffmpeg の引数から JavaScript を実行させる手段はありません）。

### 3. ffmpeg の入出力の制限（`app.js`）— 誤用・悪意あるプリセット対策

- 入力（`-i`）と出力の直前に `-protocol_whitelist file` を付け、`tcp` `http` `data` `concat` などを拒否させています。
  ただし `movie` / `subtitles` フィルタや `tee` などは whitelist の対象外なので、次の引数制限で使えないようにしています。

### カスタム引数・インポートの制限

- カスタム引数は許可リスト方式で検証します。入力は `-i {in}` のみ、出力は最後の `{out}` の 1 つだけ（追加の出力は不可）。
  使えるオプションも許可リスト（`custom-args.js` の `VALUE_OPTS` と `NOARG_FLAGS`）にあるものだけです。
  値を取るかどうか分からないオプションを許すと、値を取らないオプション（`-benchmark` など）の後ろに置いたファイル名が、追加の出力として書き出されてしまうためです。
  引用符・エスケープを外したうえで URL・プロトコル指定（`://`、`tcp:` `data:` `pipe:` など）を拒否し、
  ファイルや URL を開くフィルタ（`movie` `subtitles` `ass` `sendcmd` `zmq` など、`@名前` 付きも含む）、
  `-f tee` / `lavfi` / `concat` などのフォーマット、`-protocol_whitelist` の上書き・`-attach`・`-filter_script` なども拒否します。
  制御文字（表示の向きを変える文字など）を含む引数も拒否します。
- 出力拡張子は動画・音声・画像・字幕の許可リストのみ（`.exe` `.html` などは作れません）。
- インポートは 1MB・200 件まで。値はすべて検証し、不正なものは除外します。
  カスタム引数を含むファイルは、取り込む前に中身を表示して確認を求めます。
- ブラウザに保存されていたカスタム引数は、ページを開いてから初めて実行する前に中身を表示して確認を求めます
  （同じオリジンのほかのページから保存内容を書き換えられた場合に、気づかずに実行しないように。下の「公開時の注意」）。
- 変換のたびに、増えたファイルを ffmpeg の仮想ファイルシステム（MEMFS）から下の階層まで消します（フィルタが `/tmp` などに書いたファイルも残しません）。
- 保存容量が足りずに保存できなかった場合は、元に戻してお知らせします。

### 公開時の注意

- `https://<ユーザー名>.github.io/` の配下は**同じオリジン**です。同じアカウントの他のページ（特に第三者のコードや
  信頼できないページ）に XSS があると、このサイトにも影響します。気になる場合は独自ドメインを割り当ててください。
- Settings → Pages で **Enforce HTTPS** を有効にしてください。

## 同梱ライブラリの更新

```sh
# libheif（HEIC の読み込み。app.js の loadLibheif が使うときに読み込む）
npm i libheif-js
cp node_modules/libheif-js/libheif-wasm/libheif.js node_modules/libheif-js/libheif-wasm/libheif.wasm vendor/libheif/
# → THIRD_PARTY_NOTICES.txt の 8. のバージョンも更新

# ffmpeg.wasm（@ffmpeg/util は使っていない。読み込み処理は engine.js に自前で実装）
npm i @ffmpeg/ffmpeg @ffmpeg/core
cp node_modules/@ffmpeg/ffmpeg/dist/esm/*.js vendor/ffmpeg/
cp node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.* vendor/core/
# engine.js の WASM_SIZE_HINT を新しい ffmpeg-core.wasm のサイズ（バイト）に合わせる
node tools/build-worker.mjs   # Worker を 1 ファイルにまとめ直す
# ffmpeg-core の版を上げたときだけ：tools/fetch-sources.sh の版と固定コミットを書き換えて実行し、
# できた tar.gz（GPL の対応ソース）を GitHub の Releases に添付する
bash tools/fetch-sources.sh

# Mediabunny（WebCodecs による高速変換）
npm i mediabunny
cp node_modules/mediabunny/dist/bundles/mediabunny.min.mjs vendor/mediabunny/

# Lucide（アイコン）：使っている SVG だけを上書きする
npm i lucide-static
for f in vendor/lucide/*.svg; do cp "node_modules/lucide-static/icons/$(basename "$f")" vendor/lucide/; done
```

更新したら `THIRD_PARTY_NOTICES.txt` の版を書き換え、`python3 tests/e2e.py` を実行してください。

アイコンは [Lucide](https://lucide.dev/)（ISC）の SVG を `vendor/lucide/` に同梱し、CSS の `mask` で文字色に塗っています。
アイコンを足すときは `lucide-static` の `icons/<名前>.svg` を `vendor/lucide/` にコピーし、`style.css` 末尾の
`[data-icon="<名前>"]` の行を追加して、要素に `data-icon="<名前>"` を付けます。

## 特許について

このサイトは FFmpeg（ffmpeg.wasm）をそのまま利用しているだけで、H.264/AVC・H.265/HEVC・AAC などの
コーデックに関する特許ライセンスは含まれていません。下記のライセンス（GPL・MIT ほか）は著作権の許諾であり、
特許の許諾ではありません。国や利用目的によって特許権者からのライセンスが必要な場合は、利用者ご自身の責任で
確認・取得してください。本サイトは無保証で提供されます。

## ライセンス

サイト本体（HTML・JS・CSS）は MIT ライセンスです。
同梱の `@ffmpeg/core` は GPL-2.0-or-later、Mediabunny は MPL-2.0、Lucide のアイコンは ISC です。詳しくは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)、
各ライセンスの全文は [licenses/](licenses/) を参照してください。

### GPL の対応ソースの公開（公開前に必須）

ffmpeg-core のバイナリを配布するので、同じ場所で対応するソースも入手できるようにします。

```sh
bash tools/fetch-sources.sh          # /tmp/ffmpeg-core-0.12.10-sources.tar.gz（約 80MB）ができる
```

GitHub の **Releases** で新しいリリースを作り、できた tar.gz を添付してください。
