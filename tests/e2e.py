"""変換ページの自動テスト（Playwright + Chromium）

使い方:
  pip install playwright && playwright install chromium   # 初回のみ
  python3 -m http.server 8765 --bind 127.0.0.1           # リポジトリのルートで
  python3 tests/e2e.py                                    # 別のターミナルで

必要なもの: ffmpeg / ffprobe（テスト用の素材作りと、出力の検査に使う）
"""
import asyncio, base64, json, os, re, shutil, subprocess, sys, tempfile
from playwright.async_api import async_playwright

URL = os.environ.get('E2E_URL', 'http://127.0.0.1:8765/')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = tempfile.mkdtemp(prefix='kantan-e2e-')
results = []
COUNTER = [0]   # 出力ファイル名の連番


def ok(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)


def ff(*args):
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', *args], check=True)


def probe(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_format', '-show_streams', '-of', 'json', path],
                         check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def mean_volume(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-af', 'volumedetect', '-f', 'null', '-'],
                       capture_output=True, text=True)
    m = re.search(r'mean_volume: (-?[\d.]+) dB', r.stderr)
    return float(m.group(1)) if m else None


def make_media():
    m = {}
    # 奇数解像度・メタデータ付きの動画（12 秒、音声 44.1kHz）
    m['odd'] = os.path.join(WORK, 'odd.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=641x361:rate=30:duration=12',
       '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12:sample_rate=44100',
       '-c:v', 'libx264', '-pix_fmt', 'yuv444p', '-c:a', 'aac', '-shortest',
       '-metadata', 'title=SECRET-TITLE', '-metadata', 'location=+35.6895+139.6917/', '-metadata', 'comment=SECRET-COMMENT',
       m['odd'])
    # 音声なしの動画
    m['noaudio'] = os.path.join(WORK, 'noaudio.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', m['noaudio'])
    # 音声だけ（MP3・ジャケット画像付き）
    cover = os.path.join(WORK, 'cover.png')
    ff('-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1', cover)
    m['mp3'] = os.path.join(WORK, 'song.mp3')
    ff('-f', 'lavfi', '-i', 'sine=frequency=330:duration=9:sample_rate=44100', '-i', cover,
       '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '128k', '-c:v', 'png', '-disposition:v', 'attached_pic',
       '-id3v2_version', '3', '-metadata', 'title=SECRET-TITLE', m['mp3'])
    # 縦長の動画（720x1280）と静止画（640x360）
    m['portrait'] = os.path.join(WORK, 'portrait.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', m['portrait'])
    m['png'] = os.path.join(WORK, 'pic.png')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', m['png'])
    # ジャケット画像付きの MP3、画像なしの MP3、ジャケット画像（サムネイル）付きの MP4
    cover = os.path.join(WORK, 'cover-300.png')
    ff('-f', 'lavfi', '-i', 'color=c=red:size=300x300', '-frames:v', '1', cover)
    m['cover_mp3'] = os.path.join(WORK, 'cover-song.mp3')
    ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-i', cover, '-map', '0:a', '-map', '1:v',
       '-c:a', 'libmp3lame', '-b:a', '128k', '-c:v', 'png', '-disposition:v', 'attached_pic', '-id3v2_version', '3', m['cover_mp3'])
    m['plain_mp3'] = os.path.join(WORK, 'plain-song.mp3')
    ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:a', 'libmp3lame', '-b:a', '128k', m['plain_mp3'])
    m['cover_mp4'] = os.path.join(WORK, 'thumb-video.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=duration=3', '-i', cover,
       '-map', '0:v', '-map', '1:a', '-map', '2:v', '-c:v:0', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:v:1', 'png',
       '-disposition:v:1', 'attached_pic', '-shortest', m['cover_mp4'])
    # トリミング用：25fps・6 秒・音声あり
    m['trimsrc'] = os.path.join(WORK, 'trim-src.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', m['trimsrc'])
    # 音声だけの WebM（ブラウザの録音と同じ Opus）
    m['audio_webm'] = os.path.join(WORK, 'voice-only.webm')
    ff('-f', 'lavfi', '-i', 'sine=frequency=500:duration=3', '-c:a', 'libopus', '-b:a', '64k', m['audio_webm'])
    # 長さが書かれていない WebM（パイプに書き出すと Duration が入らない。ブラウザの録画と同じ）
    m['nodur_webm'] = os.path.join(WORK, 'no-duration.webm')
    with open(m['nodur_webm'], 'wb') as f:
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=3',
                        '-f', 'lavfi', '-i', 'sine=duration=3', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', '-shortest',
                        '-f', 'webm', 'pipe:1'], check=True, stdout=f)
    # 真っ黒な動画（切り出した PNG が 0.5KB 未満になる）
    m['black'] = os.path.join(WORK, 'all-black.mp4')
    ff('-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=25:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', m['black'])
    # キーフレームが先頭にしかない 6 秒の動画（再エンコードなしの分割では区切れない）
    m['onekey'] = os.path.join(WORK, 'one-keyframe.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
       '-g', '1000', '-keyint_min', '1000', '-sc_threshold', '0', m['onekey'])
    # 24fps の動画（SNS投稿用の 30fps に上げない）
    m['fps24'] = os.path.join(WORK, 'film-24fps.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', m['fps24'])
    # ウォーターマーク用：赤い画像（200x100）と、JPEG の写真
    m['wm_red'] = os.path.join(WORK, 'logo-red.png')
    ff('-f', 'lavfi', '-i', 'color=c=red:s=200x100', '-frames:v', '1', m['wm_red'])
    # 字幕（Shift_JIS・CRLF の SRT。書式タグ入り）
    m['srt'] = os.path.join(WORK, 'subs-sjis.srt')
    with open(m['srt'], 'wb') as f:
        f.write('1\r\n00:00:00,500 --> 00:00:01,500\r\nこんにちは、字幕です\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n<i>Second</i>\r\n'.encode('shift_jis'))
    # 大きい動画（長辺 2560px）・回転情報つきの縦動画（中身は横 640x360、表示は 360x640）・音声が途中までの動画
    m['big_black'] = os.path.join(WORK, 'big-black.mp4')
    ff('-f', 'lavfi', '-i', 'color=c=black:s=2560x1440:r=10:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', m['big_black'])
    rot_src = os.path.join(WORK, 'rot-src.mp4')
    ff('-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=25:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', rot_src)
    m['rot_black'] = os.path.join(WORK, 'rotated-black.mp4')
    ff('-display_rotation', '90', '-i', rot_src, '-c', 'copy', m['rot_black'])
    m['short_audio'] = os.path.join(WORK, 'short-audio.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=3',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', m['short_audio'])
    # 白地に 1px の赤い線の PNG（ウォーターマークで色がにじまないか）
    m['red_line'] = os.path.join(WORK, 'red-line.png')
    ff('-f', 'lavfi', '-i', 'color=c=white:s=320x180', '-vf', 'drawbox=x=10:y=50:w=300:h=1:color=red@1:t=fill', '-frames:v', '1', m['red_line'])
    # UTF-16（BOM 付き）の WebVTT。文字参照とタグ入り
    m['vtt16'] = os.path.join(WORK, 'subs-utf16.vtt')
    with open(m['vtt16'], 'wb') as f:
        f.write('\ufeffWEBVTT\n\n00:00.500 --> 00:01.500\nA &amp; B &lt;3 <b>bold</b>\n'.encode('utf-16-le'))
    m['photo_jpg'] = os.path.join(WORK, 'photo.jpg')
    ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', m['photo_jpg'])
    return m


def pixels(path, x, y, w, h, t=1):
    """動画・画像の指定範囲の画素（RGB のバイト列）"""
    pre = ['-ss', str(t)] if t else []
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', *pre, '-i', path, '-frames:v', '1', '-vf', f'crop={w}:{h}:{x}:{y}',
                        '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True)
    return r.stdout


PROMPT = {'answer': None}   # prompt に入力する文字列（None なら既定値のまま OK）
DIALOGS = []                 # 出たダイアログ（confirm・alert）の文言


async def on_dialog(d):
    DIALOGS.append(d.message)
    if d.type == 'prompt' and PROMPT['answer'] is not None:
        await d.accept(PROMPT['answer'])
    else:
        await d.accept()


async def fresh_page(ctx):
    page = await ctx.new_page()
    page.on('dialog', lambda d: asyncio.ensure_future(on_dialog(d)))
    await page.goto(URL + 'index.html')
    await page.wait_for_selector('#engine[data-state="ready"]', timeout=180000)
    return page


async def convert(page, path, preset, fields=None, tab='quick', expect='done'):
    """1 ファイルを変換して、出力を保存したパスを返す（失敗なら状態文言）"""
    if await page.eval_on_selector_all('.job', 'x => x.length'):
        await page.click('#clearBtn')
    await page.click(f'.tab[data-tab="{tab}"]')
    await page.click(f'[data-id="{preset}"]')
    # 範囲（開始・終了）は指定がなければ空に戻す（前の変換の値を引き継がない）
    await page.evaluate("""() => { for (const id of ['optStart', 'optEnd']) { const e = document.getElementById(id);
      e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } }""")
    for sel, val in (fields or {}).items():
        kind = await page.eval_on_selector(sel, 'e => e.tagName + ":" + e.type')
        if kind.endswith(':file'):
            await page.set_input_files(sel, val)
        elif kind == 'SELECT:select-one':
            await page.select_option(sel, val)
        elif kind.endswith('checkbox'):
            await page.set_checked(sel, bool(val))
        else:
            await page.fill(sel, str(val))
    await page.set_input_files('#fileInput', path)
    await page.click('#runBtn')
    await page.wait_for_function("document.querySelector('.job') && ['done','error'].includes(document.querySelector('.job').dataset.state)", timeout=300000)
    state = await page.eval_on_selector('.job', 'e => e.dataset.state')
    status = await page.eval_on_selector('.job .job-status', 'e => e.textContent')
    if state != 'done' or not await page.query_selector('.job a.dl'):   # 失敗、または分割（ZIP ボタンだけ）
        return None, status
    name = await page.eval_on_selector('.job a.dl', 'e => e.download')
    b64 = await page.evaluate("""async () => {
      const r = await fetch(document.querySelector('.job a.dl').href);
      const u = new Uint8Array(await r.arrayBuffer());
      let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    }""")
    COUNTER[0] += 1
    out = os.path.join(WORK, f'out-{COUNTER[0]}-{name}')
    with open(out, 'wb') as f:
        f.write(base64.b64decode(b64))
    return out, status


async def wait_js(page, expr, timeout=180):
    """CSP が有効なページでも使える待ち（wait_for_function はページ内で文字列を評価するので CSP に止められる）"""
    for _ in range(int(timeout * 10)):
        if await page.evaluate(expr):
            return True
        await asyncio.sleep(0.1)
    raise TimeoutError(expr)


def tags(path):
    i = probe(path)
    t = dict(i['format'].get('tags', {}))
    for s in i['streams']:
        t.update({f's.{k}': v for k, v in s.get('tags', {}).items()})
    return json.dumps(t, ensure_ascii=False)


def streams(info, kind):
    return [s for s in info['streams'] if s['codec_type'] == kind and not s.get('disposition', {}).get('attached_pic')]


def count_frames(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames',
                        '-of', 'csv=p=0', path], capture_output=True, text=True)
    return int(r.stdout.strip() or 0)


async def trim_export(page, fmt, fields):
    """トリミング画面で書き出して、出力のパスを返す（失敗なら None と状態文言）"""
    for sel, val in fields.items():
        await page.fill(sel, str(val))
        await page.dispatch_event(sel, 'change')
    await page.select_option('#fmt', fmt)
    await page.click('#exportBtn')
    await page.wait_for_function("document.querySelector('#exportStatus a.dl-link') || /失敗|エラー|できません/.test(document.getElementById('exportStatus').textContent)", timeout=180000)
    status = await page.eval_on_selector('#exportStatus', 'e => e.textContent')
    if not await page.query_selector('#exportStatus a.dl-link'):
        return None, status
    name = await page.eval_on_selector('#exportStatus a.dl-link', 'e => e.download')
    b64 = await page.evaluate("""async () => {
      const r = await fetch(document.querySelector('#exportStatus a.dl-link').href);
      const u = new Uint8Array(await r.arrayBuffer());
      let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    }""")
    COUNTER[0] += 1
    out = os.path.join(WORK, f'trim-{COUNTER[0]}-{name}')
    with open(out, 'wb') as f:
        f.write(base64.b64decode(b64))
    return out, status


async def main():
    # カスタム引数の検証（ブラウザを使わない単体テスト）
    r = subprocess.run(['node', 'tests/custom-args.test.mjs'], cwd=ROOT, capture_output=True, text=True)
    last = (r.stdout.strip().splitlines() or [''])[-1]
    ok(f'カスタム引数の検証の単体テスト（{last}）', r.returncode == 0, '\n'.join(l for l in r.stdout.splitlines() if l.startswith('FAIL')))
    r = subprocess.run(['node', 'tests/cmdgen.test.mjs'], cwd=ROOT, capture_output=True, text=True)
    last = (r.stdout.strip().splitlines() or [''])[-1]
    ok(f'コマンドを作る部分の単体テスト（{last}）', r.returncode == 0, '\n'.join(l for l in r.stdout.splitlines() if l.startswith('FAIL')))
    r = subprocess.run(['node', 'tests/memory.test.mjs'], cwd=ROOT, capture_output=True, text=True)
    last = (r.stdout.strip().splitlines() or [''])[-1]
    ok(f'メモリの上限の単体テスト（{last}）', r.returncode == 0, '\n'.join(l for l in r.stdout.splitlines() if l.startswith('FAIL')))

    media = make_media()
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)

        # --- 画面 -------------------------------------------------------------
        n = await page.eval_on_selector_all('#quickList .card', 'x => x.length')
        ok('よく使うカードは 17 枚', n == 17, n)
        # タブ：矢印キーで移動して開く、選択中だけが Tab キーで止まる、パネルと結び付いている
        await page.focus('#tab-quick')
        await page.keyboard.press('ArrowRight')
        st = await page.evaluate("[document.activeElement.id, document.getElementById('tab-format').getAttribute('aria-selected'), document.getElementById('panel-format').hidden, document.getElementById('tab-quick').tabIndex, document.getElementById('tab-format').getAttribute('aria-controls')]")
        ok('タブ：→ キーで「形式を指定」へ移って開く（tablist / tabpanel）', st == ['tab-format', 'true', False, -1, 'panel-format'], st)
        await page.keyboard.press('End'); await page.keyboard.press('ArrowRight')
        ok('タブ：End のあと → で先頭に戻る', await page.evaluate("document.activeElement.id") == 'tab-quick')
        ok('ファイル選択欄はボタンとして読み上げられる', await page.get_by_role('button', name='クリックして選択', exact=False).count() >= 1)
        await page.click('[data-id="q-adjust"]')
        vis = await page.evaluate("['optRotate','optSpeed','optVolume','optStripMeta','optStart'].map(id => !document.getElementById(id).closest('.field').hidden)")
        ok('調整プリセットで 回転・速度・音量・メタデータ・範囲 を表示', all(vis), vis)
        await page.click('[data-id="q-sns"]')
        ok('SNS投稿用ではメタデータ削除が初期オン', await page.is_checked('#optStripMeta'))
        await page.click('[data-id="q-mp4"]')
        ok('MP4に変換ではメタデータ削除が初期オフ', not await page.is_checked('#optStripMeta'))
        await page.click('.tab[data-tab="format"]')
        await page.click('[data-id="custom"]')
        ok('カスタムではメタデータ削除を出さない', await page.evaluate("document.getElementById('optStripMeta').closest('.field').hidden"))
        await page.click('.tab[data-tab="quick"]')

        # --- 動画・音声を調整する --------------------------------------------
        out, st = await convert(page, media['odd'], 'q-adjust', {'#optRotate': 'cw'})
        info = probe(out) if out else None
        v = streams(info, 'video')[0] if info else {}
        ok('右90°：奇数解像度 641x361 → 偶数の 360x640', out and (v.get('width'), v.get('height')) == (360, 640), (v.get('width'), v.get('height'), st))
        ok('出力は MP4（H.264 + AAC）', out and out.endswith('.mp4') and v.get('codec_name') == 'h264'
           and streams(info, 'audio')[0]['codec_name'] == 'aac', st)

        for rot, size in (('ccw', (360, 640)), ('r180', (640, 360)), ('hflip', (640, 360))):
            out, st = await convert(page, media['odd'], 'q-adjust', {'#optRotate': rot, '#optStart': '', '#optEnd': '3'})
            v = streams(probe(out), 'video')[0] if out else {}
            ok(f'回転 {rot} → {size}', out and (v.get('width'), v.get('height')) == size, (v.get('width'), v.get('height'), st))

        out, st = await convert(page, media['odd'], 'q-adjust', {'#optRotate': 'none', '#optStart': '2', '#optEnd': '8', '#optSpeed': '2'})
        d = float(probe(out)['format']['duration']) if out else 0
        ok('2.0x：範囲 6 秒 → 約 3 秒', out and abs(d - 3) < 0.35, f'{d:.2f}s {st}')
        out, st = await convert(page, media['odd'], 'q-adjust', {'#optStart': '2', '#optEnd': '5', '#optSpeed': '0.5'})
        d = float(probe(out)['format']['duration']) if out else 0
        ok('0.5x：範囲 3 秒 → 約 6 秒（範囲は入力側で切る）', out and abs(d - 6) < 0.35, f'{d:.2f}s {st}')

        base, _ = await convert(page, media['odd'], 'q-adjust', {'#optStart': '', '#optEnd': '', '#optSpeed': '1', '#optVolume': 'keep'})
        up, st1 = await convert(page, media['odd'], 'q-adjust', {'#optVolume': 'up'})
        down, st2 = await convert(page, media['odd'], 'q-adjust', {'#optVolume': 'down'})
        mb, mu, md = mean_volume(base), mean_volume(up) if up else None, mean_volume(down) if down else None
        ok('音量アップ ≈ +6dB', mu is not None and 5 < mu - mb < 7, f'{mb} → {mu}')
        ok('音量ダウン ≈ −6dB', md is not None and 5 < mb - md < 7, f'{mb} → {md}')
        out, st = await convert(page, media['odd'], 'q-adjust', {'#optVolume': 'norm'})
        a = streams(probe(out), 'audio')[0] if out else {}
        ok('ノーマライズ：成功し、周波数は元の 44.1kHz', out and a.get('sample_rate') == '44100', (a.get('sample_rate'), st))

        out, st = await convert(page, media['mp3'], 'q-adjust', {'#optRotate': 'cw', '#optSpeed': '1.5', '#optVolume': 'norm'})
        info = probe(out) if out else None
        ok('音声のみ（ジャケット付き MP3）＋回転指定 → MP3・映像なし', out and out.endswith('.mp3') and not streams(info, 'video')
           and info['streams'][0]['codec_name'] == 'mp3', st)
        d = float(info['format']['duration']) if info else 0
        ok('音声のみ 1.5x：9 秒 → 約 6 秒', info and abs(d - 6) < 0.35, f'{d:.2f}s')

        out, st = await convert(page, media['noaudio'], 'q-adjust', {'#optRotate': 'none', '#optSpeed': '2', '#optVolume': 'norm'})
        info = probe(out) if out else None
        ok('音声なし動画に 速度＋ノーマライズ → エラーにならず音声なしで出力', out and not streams(info, 'audio'), st)
        d = float(info['format']['duration']) if info else 0
        ok('音声なし動画 2.0x：6 秒 → 約 3 秒', info and abs(d - 3) < 0.35, f'{d:.2f}s')

        # --- メタデータ削除 ---------------------------------------------------
        await page.click('.tab[data-tab="quick"]')
        out, st = await convert(page, media['odd'], 'q-mp4', {'#optStripMeta': False, '#optStart': '', '#optEnd': '2'})
        ok('メタデータ削除オフ：タイトル等が残る', out and 'SECRET-TITLE' in tags(out), st)
        out, st = await convert(page, media['odd'], 'q-mp4', {'#optStripMeta': True})
        tg = tags(out) if out else ''
        ok('メタデータ削除オン（MP4）：タイトル・位置・コメントが消える', out and 'SECRET' not in tg and '+35.6895' not in tg, tg[:120])
        out, st = await convert(page, media['odd'], 'q-sns', {'#optEnd': '2'})
        ok('SNS投稿用（初期オン）：メタデータが消える', out and 'SECRET' not in tags(out), st)
        out, st = await convert(page, media['mp3'], 'q-mp3', {'#optStripMeta': True, '#optEnd': ''})
        ok('メタデータ削除オン（MP3）：タイトルが消える', out and 'SECRET' not in tags(out), st)
        out, st = await convert(page, media['odd'], 'q-adjust', {'#optStripMeta': True, '#optVolume': 'keep', '#optSpeed': '1', '#optEnd': '2'})
        ok('メタデータ削除オン（調整）：タイトルが消える', out and 'SECRET' not in tags(out), st)
        out, st = await convert(page, media['odd'], 'remux', {'#optStripMeta': True, '#optEnd': ''}, tab='format')
        ok('メタデータ削除オン（MP4 に詰め替え）：タイトルが消える', out and 'SECRET' not in tags(out), st)
        log = await page.eval_on_selector('#log', 'e => e.textContent')
        ok('ログの ffmpeg 引数に -map_metadata -1', '-map_metadata -1' in log)

        # --- よく使うプリセットのオプション -------------------------------------
        await page.click('.tab[data-tab="quick"]')
        async def vals():
            return await page.evaluate("[optLongEdge.value, optVfps.value, optCrf.value, optAbr.value]")
        await page.click('[data-id="q-light"]')
        ok('動画を軽くする：初期値 長辺1280・元のfps・CRF28・96k', await vals() == ['1280', '', '28', '96k'], await vals())
        await page.click('[data-id="q-mp4"]')
        ok('MP4に変換：初期値 元のまま・元のfps・CRF23・160k', await vals() == ['', '', '23', '160k'], await vals())
        await page.click('[data-id="q-sns"]')
        ok('SNS投稿用：初期値 長辺1920・30fps・CRF23・128k', await vals() == ['1920', '30', '23', '128k'], await vals())
        vis = await page.evaluate("['optLongEdge','optVfps','optCrf','optAbr','optMute'].map(id => !document.getElementById(id).closest('.field').hidden)")
        ok('SNS投稿用で 解像度・fps・画質・音声・音声削除 を表示', all(vis), vis)
        ok('「自動」はサイズ指定圧縮以外では選べない', await page.evaluate("document.querySelector('#optLongEdge option[value=auto]').hidden"))
        await page.click('[data-id="q-size"]')
        ok('サイズ指定圧縮：解像度の初期値は「自動」', await page.evaluate("optLongEdge.value") == 'auto')
        await page.click('[data-id="q-mp3"]')
        ok('音声を取り出す：初期値 192k', await page.evaluate("optAbr.value") == '192k')
        await page.click('[data-id="q-webp"]')
        ok('画像を軽くする：初期値 品質80', await page.evaluate("optImgQ.value") == '80')

        out, st = await convert(page, media['odd'], 'q-mp4', {'#optLongEdge': '640', '#optVfps': '15', '#optEnd': '2', '#optStart': ''})
        info = probe(out) if out else None
        v = streams(info, 'video')[0] if info else {}
        ok('MP4に変換：長辺640・15fps', out and (v.get('width'), v.get('height'), v.get('r_frame_rate')) == (640, 360, '15/1'),
           (v.get('width'), v.get('height'), v.get('r_frame_rate'), st))
        out, st = await convert(page, media['portrait'], 'q-light', {'#optLongEdge': '640'})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('動画を軽くする：縦長は高さが長辺（720x1280 → 360x640）', out and (v.get('width'), v.get('height')) == (360, 640), (v.get('width'), v.get('height'), st))
        out, st = await convert(page, media['portrait'], 'q-light', {})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('動画を軽くする：初期値（長辺1280）では 720x1280 のまま', out and (v.get('width'), v.get('height')) == (720, 1280), (v.get('width'), v.get('height'), st))
        out, st = await convert(page, media['odd'], 'q-sns', {'#optEnd': '2', '#optAbr': '96k'})
        info = probe(out) if out else None
        v = streams(info, 'video')[0] if info else {}
        a = streams(info, 'audio')[0] if info else {}
        ok('SNS投稿用：拡大しない（641x361 → 640x360）・30fps・音声 96k に変更', out and (v.get('width'), v.get('height'), v.get('r_frame_rate')) == (640, 360, '30/1')
           and abs(int(a.get('bit_rate', 0)) - 96000) < 15000, (v.get('width'), v.get('r_frame_rate'), a.get('bit_rate'), st))
        out, st = await convert(page, media['odd'], 'q-size', {'#optLongEdge': '', '#optMute': True, '#optTarget': '5', '#optEnd': '3'})
        info = probe(out) if out else None
        v = streams(info, 'video')[0] if info else {}
        ok('サイズ指定圧縮：解像度「元のまま」・音声削除', out and (v.get('width'), v.get('height')) == (640, 360) and not streams(info, 'audio'), (v.get('width'), st))
        # 音声のない動画では、目標サイズから音声の分を引かない（6 秒・1MB → 映像 1286 kbps）
        out, st = await convert(page, media['noaudio'], 'q-size', {'#optLongEdge': '', '#optMute': False, '#optTarget': '1', '#optStart': '', '#optEnd': ''})
        cmd = await page.evaluate("document.getElementById('log').textContent.split('\\n').filter(l => l.startsWith('$ ffmpeg')).pop()")
        ok('サイズ指定：音声のない動画は音声の分を引かず、-an で書き出す', out is not None and '-b:v 1286k' in cmd and ' -an ' in cmd and not streams(probe(out), 'audio'), cmd[-160:])
        out, st = await convert(page, media['odd'], 'q-mp3', {'#optAbr': '128k', '#optEnd': ''})
        br = int(probe(out)['format']['bit_rate']) if out else 0
        ok('音声を取り出す：128k', out and abs(br - 128000) < 10000, br)
        out, st = await convert(page, media['odd'], 'q-audio-light', {'#optEnd': ''})
        info = probe(out) if out else {}
        br = int(info.get('format', {}).get('bit_rate', 0))
        ok('音声を軽くする：初期値は 64kbps の MP3（動画からは音声だけ）', out and out.endswith('.mp3') and abs(br - 64000) < 8000
           and not streams(info, 'video'), (br, st))
        out, st = await convert(page, media['odd'], 'q-audio-light', {'#optAbr': '32k', '#optEnd': ''})
        br = int(probe(out)['format']['bit_rate']) if out else 0
        ok('音声を軽くする：32kbps も選べる', out and abs(br - 32000) < 6000, (br, st))
        out, st = await convert(page, media['odd'], 'q-still', {'#optWidth': '320', '#optStart': '1'})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('静止画を切り出す：横幅 320', out and (v.get('width'), v.get('height')) == (320, 180), (v.get('width'), v.get('height'), st))
        # 静止画をまとめて切り出す（◯秒おき・◯フレームおき）。出力は一覧＋ZIP
        parts = 'xs => xs.map(a => a.download)'
        out, st = await convert(page, media['odd'], 'q-still', {'#optStillBy': 'time', '#optStillEvery': '0.5', '#optStart': '1', '#optEnd': '3', '#optWidth': '320'})
        names = await page.eval_on_selector_all('.job .parts a', parts)
        ok('静止画：0.5 秒おき・1〜3 秒 → 4 枚（odd_001.png 〜）', len(names) == 4 and names[0] == 'odd_001.png' and names[-1] == 'odd_004.png' and '4 枚' in st, (st, names))
        first = await page.evaluate("async () => { const r = await fetch(document.querySelector('.job .parts a').href); const u = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }")
        fp = os.path.join(WORK, 'still-first.png')
        with open(fp, 'wb') as f:
            f.write(base64.b64decode(first))
        v = streams(probe(fp), 'video')[0]
        ok('静止画（まとめて）も横幅 320 の PNG', (v.get('codec_name'), v.get('width'), v.get('height')) == ('png', 320, 180), (v.get('codec_name'), v.get('width')))
        out, st = await convert(page, media['odd'], 'q-still', {'#optStillBy': 'frames', '#optStillFrames': '15', '#optStart': '0', '#optEnd': '2', '#optWidth': ''})
        names = await page.eval_on_selector_all('.job .parts a', parts)
        ok('静止画：15 フレームおき・30fps の 2 秒 → 4 枚', len(names) == 4, (st, names))
        # メモリの上限（ヘッダーの設定）
        async def set_mem(v):
            await page.click('#settingsBtn')
            await page.wait_for_selector('#settingsDialog[open]')
            await page.select_option('#memLimit', v)
            await page.click('#settingsDialog button[type="submit"]')
        await page.click('#settingsBtn')
        dlg = await page.evaluate("""() => ({ open: document.getElementById('settingsDialog').open,
          opts: [...document.querySelectorAll('#memLimit option')].map(o => o.value + '=' + o.textContent), value: document.getElementById('memLimit').value })""")
        ok('設定：歯車で開き、自動（この端末の目安）＋ 256MB〜2GB から選べる', dlg['open'] and dlg['value'] == 'auto' and len(dlg['opts']) == 6
           and dlg['opts'][0].startswith('auto=自動（この端末では') and dlg['opts'][1] == '256=256MB' and dlg['opts'][-1] == '2048=2GB', dlg)
        await page.keyboard.press('Escape')
        await set_mem('256')
        saved = await page.evaluate("localStorage.getItem('kantan-henkan.memLimit')")
        ok('設定：選んだ上限はブラウザに保存される', saved == '"256"' and not await page.evaluate("document.getElementById('settingsDialog').open"), saved)
        out, st = await convert(page, media['odd'], 'q-still', {'#optStillBy': 'time', '#optStillEvery': '0.01', '#optStart': '', '#optEnd': '', '#optWidth': ''})
        ok('静止画：上限 256MB で多すぎる（約 1,200 枚）は始める前に止め、上限を示す', out is None and '多すぎ' in st and '256MB' in st, st)
        await set_mem('2048')
        out, st = await convert(page, media['odd'], 'q-still', {'#optStillBy': 'frames', '#optStillFrames': '1', '#optStart': '0', '#optEnd': '11', '#optWidth': '160'})
        names = await page.eval_on_selector_all('.job .parts a', parts)
        ok('静止画：上限を上げ、小さい画像なら 300 枚を超えて切り出せる（11 秒 × 30fps）', len(names) > 300, (st, len(names)))
        await set_mem('auto')
        await page.select_option('#optStillBy', 'one')
        # ffmpeg のコマンドを作る：表示したコマンドを、パソコンの ffmpeg でそのまま実行できる
        async def make_cmd(preset, fields, os_='unix', gpu='cpu'):
            if await page.eval_on_selector_all('.job', 'x => x.length'):
                await page.click('#clearBtn')
            await page.click('.tab[data-tab="quick"]')
            await page.click(f'[data-id="{preset}"]')
            for sel, val in {'#optStart': '', '#optEnd': '', **fields}.items():
                await page.evaluate("([s, v]) => { const e = document.querySelector(s); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }", [sel, val])
            await page.set_input_files('#fileInput', media['odd'])
            await page.evaluate(f"document.getElementById('cmdOs').value = '{os_}'; document.getElementById('cmdGpu').value = '{gpu}'; document.getElementById('cmdPanel').hidden = true")
            await page.click('#cmdBtn')
            await page.wait_for_function("(() => { const v = document.getElementById('cmdText').value; return v.startsWith('ffmpeg') || (!v && document.getElementById('cmdNotes').textContent); })()", timeout=60000)
            return await page.evaluate("[document.getElementById('cmdText').value, document.getElementById('cmdNotes').textContent]")
        def run_cmd(cmd):
            d = tempfile.mkdtemp(prefix='cmd-', dir=WORK)
            shutil.copy(media['odd'], d)
            r = subprocess.run(['bash', '-c', cmd.replace('ffmpeg ', 'ffmpeg -nostdin -loglevel error ', 1)], cwd=d, capture_output=True, text=True)
            return r.returncode, sorted(f for f in os.listdir(d) if f != os.path.basename(media['odd'])), r.stderr[-300:]
        cmd, notes = await make_cmd('q-still', {'#optStillBy': 'time', '#optStillEvery': '0.5', '#optStart': '1', '#optEnd': '3', '#optWidth': '320'})
        rc, files, err = run_cmd(cmd)
        ok('コマンド：静止画 0.5 秒おきを、パソコンの ffmpeg で実行すると 4 枚（odd_001.png 〜）', rc == 0 and files == ['odd_001.png', 'odd_002.png', 'odd_003.png', 'odd_004.png']
           and '-protocol_whitelist' not in cmd and '-threads 1' not in cmd and ' -y ' not in cmd, (cmd, files, err))
        cmd, notes = await make_cmd('q-still', {'#optStillBy': 'time', '#optStillEvery': '0.01', '#optWidth': ''})
        ok('コマンド：静止画は 300 枚の上限を付けない（12 秒を 0.01 秒おき＝約 1,200 枚でも作れる）',
           cmd.startswith('ffmpeg') and '-frames:v' not in cmd and '0.01' in cmd, (cmd, notes))
        await page.select_option('#optStillBy', 'one')
        cmd, notes = await make_cmd('q-split', {'#optSplitBy': 'time', '#optSplitTime': '4', '#optSplitExact': True})
        rc, files, err = run_cmd(cmd)
        ok('コマンド：ぴったり分割（12 秒を 4 秒ごと）は 3 つ（odd_part001.mp4 〜）', rc == 0 and files == ['odd_part001.mp4', 'odd_part002.mp4', 'odd_part003.mp4'], (cmd, files, err))
        cmd, notes = await make_cmd('q-mp4', {'#optStart': '', '#optEnd': ''}, gpu='nvidia')
        ok('コマンド：NVIDIA を選ぶと h264_nvenc・-cq に替わり、注意書きが付く', '-c:v h264_nvenc' in cmd and '-cq 23' in cmd and '-crf' not in cmd and 'GPU' in notes, (cmd, notes))
        cmd, notes = await make_cmd('q-mp4', {}, os_='win')
        ok('コマンド：Windows 用は " で囲む', 'ffmpeg -hide_banner -i odd.mp4' in cmd and '"scale=trunc(iw/2)*2:trunc(ih/2)*2"' in cmd, cmd)
        cmd, notes = await make_cmd('q-watermark', {})
        ok('コマンド：ウォーターマークはコマンドにできないと案内する', cmd == '' and 'コマンドにはできません' in notes, notes)
        await page.evaluate("document.getElementById('cmdPanel').hidden = true")
        lo, _ = await convert(page, media['png'], 'q-webp', {'#optImgQ': '20', '#optWidth': ''})
        hi, _ = await convert(page, media['png'], 'q-webp', {'#optImgQ': '95'})
        ok('画像を軽くする：品質 20 のほうが 95 より小さい', lo and hi and os.path.getsize(lo) < os.path.getsize(hi), (lo and os.path.getsize(lo), hi and os.path.getsize(hi)))
        out, st = await convert(page, media['odd'], 'q-adjust', {'#optCrf': '30', '#optAbr': '96k', '#optStart': '', '#optEnd': '2', '#optRotate': 'none', '#optSpeed': '1', '#optVolume': 'keep'})
        a = streams(probe(out), 'audio')[0] if out else {}
        ok('動画・音声を調整する：音声 96k を反映', out and abs(int(a.get('bit_rate', 0)) - 96000) < 15000, (a.get('bit_rate'), st))
        log = await page.eval_on_selector('#log', 'e => e.textContent')
        ok('動画・音声を調整する：CRF 30 を反映', '-crf 30' in log)

        # まとまりごとに真っさらなブラウザ（localStorage・タブ・エンジン）で始める。
        # 前のまとまりの入力値や保存した設定に頼らず、同じタブでの変換の積み重ねでメモリも溜めない
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)

        # --- 映像のないファイル・ジャケット画像 -----------------------------------
        noVideo = 'このファイルには映像がありません'
        out, st = await convert(page, media['cover_mp3'], 'q-mp4', {'#optStart': '', '#optEnd': '', '#optMute': False})
        ok('ジャケット画像付き MP3 を「MP4に変換」→ 映像がない旨の案内', out is None and noVideo in st, st)
        out, st = await convert(page, media['plain_mp3'], 'q-light')
        ok('画像なし MP3 を「動画を軽くする」→ 映像がない旨の案内', out is None and noVideo in st, st)
        out, st = await convert(page, media['cover_mp3'], 'q-gif')
        ok('ジャケット画像付き MP3 を「GIFアニメを作る」→ 映像がない旨の案内', out is None and noVideo in st, st)
        out, st = await convert(page, media['cover_mp4'], 'q-mp4', {'#optFast': False})
        vs = [x for x in probe(out)['streams'] if x['codec_type'] == 'video'] if out else []
        ok('サムネイル画像付き MP4 は本来の映像（320x240）を変換し、画像は入れない',
           len(vs) == 1 and (vs[0].get('width'), vs[0].get('height')) == (320, 240), (st, [(x.get('codec_name'), x.get('width')) for x in vs]))
        out, st = await convert(page, media['cover_mp3'], 'q-mp3')
        ok('ジャケット画像付き MP3 は「音声を取り出す」なら変換できる', out is not None, st)
        await page.click('[data-id="q-mp4"]')
        if await page.is_visible('#optFast'):
            await page.set_checked('#optFast', True)

        # --- WebCodecs による高速変換 -------------------------------------------
        # この環境（Linux の Chromium）は AAC をエンコードできないので、音声を出さない変換で確かめる
        await page.click('.tab[data-tab="quick"]')
        await page.click('[data-id="q-mp4"]')
        fast_ok = await page.is_visible('#optFast')
        ok('高速変換：MP4に変換で設定を表示（この環境で H.264 エンコード可）', fast_ok)
        await page.click('[data-id="q-mp3"]')
        ok('高速変換：音声を取り出すでは表示しない', not await page.is_visible('#optFast'))
        if fast_ok:
            def video(path):
                return streams(probe(path), 'video')[0]
            out, st = await convert(page, media['odd'], 'q-mp4', {'#optFast': True, '#optMute': True, '#optLongEdge': '', '#optVfps': '',
                                                                   '#optStart': '', '#optEnd': '', '#optStripMeta': False})
            v = video(out) if out else {}
            ok('高速変換：音声削除の MP4 を WebCodecs で作る（641x361 → 640x360・H.264・音声なし）',
               out and 'WebCodecs' in st and (v.get('width'), v.get('height'), v.get('codec_name')) == (640, 360, 'h264')
               and not streams(probe(out), 'audio'), (st, v.get('width'), v.get('height')))
            out, st = await convert(page, media['portrait'], 'q-light', {'#optFast': True, '#optMute': True, '#optLongEdge': '640', '#optVfps': '15'})
            v = video(out) if out else {}
            ok('高速変換：長辺 640・15fps（縦長 720x1280 → 360x640）', out and 'WebCodecs' in st
               and (v.get('width'), v.get('height'), v.get('r_frame_rate')) == (360, 640, '15/1'), (st, v.get('width'), v.get('height'), v.get('r_frame_rate')))
            out, st = await convert(page, media['noaudio'], 'q-sns', {'#optFast': True, '#optStart': '1', '#optEnd': '4'})
            d = float(probe(out)['format']['duration']) if out else 0
            ok('高速変換：開始 1 秒〜終了 4 秒で約 3 秒', out and 'WebCodecs' in st and abs(d - 3) < 0.2, (st, d))
            out, st = await convert(page, media['odd'], 'q-mp4', {'#optFast': True, '#optMute': True, '#optStart': '', '#optEnd': '2', '#optStripMeta': True})
            ok('高速変換：メタデータ削除オンでタイトル等が残らない', out and 'WebCodecs' in st and 'SECRET' not in tags(out), st)
            out, st = await convert(page, media['odd'], 'q-mp4', {'#optFast': True, '#optMute': True, '#optStripMeta': False})
            ok('高速変換：メタデータ削除オフではタイトルが残る', out and 'WebCodecs' in st and 'SECRET-TITLE' in tags(out), st)
            out, st = await convert(page, media['odd'], 'q-mp4', {'#optFast': True, '#optMute': True, '#optStart': '30', '#optEnd': ''})
            ok('高速変換：開始がファイルの長さを超えたら空の MP4 を作らずエラー', out is None and '出力が空' in st, st)
            out, st = await convert(page, media['odd'], 'q-mp4', {'#optFast': False, '#optMute': True, '#optStart': '', '#optEnd': '2'})
            ok('高速変換オフ：ffmpeg.wasm で変換する', out and 'WebCodecs' not in st, st)
            ok('高速変換オフの設定はブラウザに保存', await page.evaluate("localStorage.getItem('kantan-henkan.useFast')") == 'false')
            out, st = await convert(page, media['odd'], 'q-mp4', {'#optFast': True, '#optMute': False})
            log = await page.eval_on_selector('#log', 'e => e.textContent')
            ok('高速変換：音声あり＆AAC 不可の環境では ffmpeg.wasm に自動で切り替える', out and 'WebCodecs' not in st
               and 'AAC encoding is not available' in log and streams(probe(out), 'audio'), st)
            await page.set_checked('#optFast', True)
            # 変換を始めた後に WebCodecs が失敗したら、ffmpeg.wasm で 0% からやり直さず、失敗として終える
            fp = await page.context.new_page()
            fp.on('dialog', lambda d: asyncio.ensure_future(on_dialog(d)))
            await fp.add_init_script('''(() => { const enc = VideoEncoder.prototype.encode; let n = 0;
              VideoEncoder.prototype.encode = function (...a) { if (++n === 5) throw new Error('injected encoder failure'); return enc.apply(this, a); }; })()''')
            await fp.goto(URL + 'index.html')
            await fp.wait_for_selector('#engine[data-state="ready"]', timeout=180000)
            out, st = await convert(fp, media['odd'], 'q-mp4', {'#optFast': True, '#optMute': True, '#optStart': '', '#optEnd': ''})
            log = await fp.eval_on_selector('#log', 'e => e.textContent')
            ok('高速変換：途中で失敗したら ffmpeg.wasm でやり直さず失敗で終える', out is None and '途中で失敗' in st
               and 'injected encoder failure' in log and '→ ffmpeg.wasm' not in log, (st, log[-300:]))
            await fp.close()

        # まとまりごとに真っさらなブラウザ（localStorage・タブ・エンジン）で始める。
        # 前のまとまりの入力値や保存した設定に頼らず、同じタブでの変換の積み重ねでメモリも溜めない
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)

        # --- 既存プリセットの回帰 ------------------------------------------------
        await page.click('.tab[data-tab="quick"]')
        for pid, ext in (('q-mp4', '.mp4'), ('q-mp3', '.mp3'), ('q-light', '.mp4'), ('q-still', '.png')):
            out, st = await convert(page, media['odd'], pid, {'#optStripMeta': False, '#optStart': '1', '#optEnd': '3'})
            ok(f'既存 {pid} が変換できる', out and out.endswith(ext), st)

        # --- マイプリセット：保存・読み込みの検証 -------------------------------
        imp = {
            'format': 'kantan-henkan-presets', 'version': 1,
            'presets': [
                {'name': 'ok-adjust', 'preset': 'q-adjust',
                 'options': {'rotate': 'hflip', 'speed': '1.25', 'volume': 'norm', 'stripMeta': True}},
                {'name': 'bad-values', 'preset': 'q-adjust',
                 'options': {'rotate': 'transpose=1,movie=x', 'speed': '3', 'volume': 'volume=99dB', 'stripMeta': 'yes'}},
                {'name': 'proto', 'preset': 'q-adjust', 'options': {'rotate': '__proto__', 'speed': 2, 'volume': 'toString'}},
                {'name': 'ok-quick', 'preset': 'q-size', 'options': {'longEdge': 'auto', 'vfps': '24', 'imgQuality': 75, 'abr': '160k'}},
                {'name': 'bad-quick', 'preset': 'q-mp4', 'options': {'longEdge': '1234', 'vfps': '29', 'imgQuality': '0', 'abr': '999k'}},
            ],
        }
        path = os.path.join(WORK, 'imp.json')
        with open(path, 'w') as f:
            json.dump(imp, f)
        await page.click('.tab[data-tab="my"]')
        await page.set_input_files('#importInput', path)
        await page.wait_for_function("(JSON.parse(localStorage.getItem('kantan-henkan.mypresets')) || []).some(m => m.name === 'ok-adjust')")
        stored = await page.evaluate("JSON.parse(localStorage.getItem('kantan-henkan.mypresets'))")
        by = {m['name']: m['options'] for m in stored}
        ok('インポート：正しい値はそのまま保存', by.get('ok-adjust') == {'rotate': 'hflip', 'speed': '1.25', 'volume': 'norm', 'stripMeta': True}, by.get('ok-adjust'))
        ok('インポート：不正な値は捨てる', by.get('bad-values') == {}, by.get('bad-values'))
        ok('インポート：__proto__ などは捨て、数値 2 は "2" に正規化', by.get('proto') == {'speed': '2'}, by.get('proto'))
        ok('インポート：解像度・fps・品質・160k の正しい値は保存', by.get('ok-quick') == {'longEdge': 'auto', 'vfps': '24', 'imgQuality': '75', 'abr': '160k'}, by.get('ok-quick'))
        ok('インポート：解像度・fps・品質・音声の不正な値は捨てる', by.get('bad-quick') == {}, by.get('bad-quick'))
        await page.click('.my-item:has-text("ok-adjust") .my-apply')
        vals = await page.evaluate("[optRotate.value, optSpeed.value, optVolume.value, optStripMeta.checked]")
        ok('マイプリセットを選ぶと値が復元される', vals == ['hflip', '1.25', 'norm', True], vals)

        # 保存（UI から）
        await page.click('.tab[data-tab="quick"]')
        await page.click('[data-id="q-adjust"]')
        await page.select_option('#optRotate', 'ccw'); await page.select_option('#optSpeed', '0.75')
        await page.select_option('#optVolume', 'down'); await page.set_checked('#optStripMeta', True)
        PROMPT['answer'] = 'saved-adjust'
        await page.click('#saveMyBtn')
        await page.wait_for_function("(JSON.parse(localStorage.getItem('kantan-henkan.mypresets')) || []).some(m => m.name === 'saved-adjust')")
        stored = await page.evaluate("JSON.parse(localStorage.getItem('kantan-henkan.mypresets'))")
        sv = next((m for m in stored if m['name'] == 'saved-adjust'), None)
        ok('UI から保存：新しいキーも保存される', sv and sv['options'].get('rotate') == 'ccw' and sv['options'].get('speed') == '0.75'
           and sv['options'].get('volume') == 'down' and sv['options'].get('stripMeta') is True, sv and sv['options'])

        # 起動時：保存状態・マイプリセットに不正値が入っていても弾く
        await page.evaluate("""() => {
          localStorage.setItem('kantan-henkan.state', JSON.stringify({ selection: { preset: 'q-adjust', my: null }, tab: 'quick',
            fields: { rotate: 'evil', speed: '9', volume: 'x', stripMeta: 'true', start: '1' } }));
          localStorage.setItem('kantan-henkan.mypresets', JSON.stringify([{ id: 'a', name: 'tampered', preset: 'q-adjust',
            options: { rotate: 'cw;rm', speed: 'NaN', volume: 'up', stripMeta: 1 } }]));
        }""")
        await page.reload()
        await page.wait_for_selector('#engine[data-state="ready"]', timeout=180000)
        vals = await page.evaluate("[optRotate.value, optSpeed.value, optVolume.value, optStripMeta.checked, optStart.value]")
        ok('起動時：保存状態の不正値は初期値のまま（正しい値だけ反映）', vals == ['none', '1', 'keep', False, '1'], vals)
        stored = await page.evaluate("JSON.parse(localStorage.getItem('kantan-henkan.mypresets'))")
        await page.click('.tab[data-tab="my"]')
        await page.click('.my-item:has-text("tampered") .my-apply')
        vals = await page.evaluate("[optRotate.value, optSpeed.value, optVolume.value, optStripMeta.checked]")
        ok('起動時：マイプリセットの不正値は捨て、正しい値（volume=up）だけ使う', vals == ['none', '1', 'up', False], vals)

        # まとまりごとに真っさらなブラウザ（localStorage・タブ・エンジン）で始める。
        # 前のまとまりの入力値や保存した設定に頼らず、同じタブでの変換の積み重ねでメモリも溜めない
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)

        # --- 映像・長さのないファイル、小さい出力、分割の個数、フレームレート -------------
        noVideo = 'このファイルには映像がありません'
        out, st = await convert(page, media['audio_webm'], 'png', {}, tab='format')
        ok('音声だけの WebM を PNG に → 「映像がありません」（音声がない、とは言わない）', out is None and noVideo in st, st)
        sr = await page.evaluate("document.getElementById('srStatus').textContent")
        ok('失敗はスクリーンリーダー用の領域（role=status）にも出す', 'voice-only.webm' in sr and noVideo in sr, sr)
        out, st = await convert(page, media['black'], 'q-still', {'#optWidth': '320', '#optStart': ''}, tab='quick')
        ok('真っ黒な動画の静止画（0.5KB 未満の PNG）も「出力が空」にしない', out is not None and os.path.getsize(out) < 512, (st, out and os.path.getsize(out)))
        sr = await page.evaluate("document.getElementById('srStatus').textContent")
        ok('完了はスクリーンリーダー用の領域にも出す', sr.startswith('all-black.mp4: 完了'), sr)
        out, st = await convert(page, media['nodur_webm'], 'q-adjust', {'#optRotate': 'cw'})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('長さの書かれていない WebM も「動画・音声を調整する」で変換できる', out and (v.get('width'), v.get('height')) == (240, 320), (st, v.get('width')))
        out, st = await convert(page, media['onekey'], 'q-split', {'#optSplitBy': 'time', '#optSplitTime': '2', '#optSplitExact': False})
        ok('時間指定の分割でも、キーフレームが足りず少なくなったら案内する', '指定は 3 個' in st, st)
        out, st = await convert(page, media['fps24'], 'q-sns', {'#optEnd': ''})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('SNS投稿用：24fps の動画は 30fps に上げない', out and v.get('r_frame_rate') == '24/1', (v.get('r_frame_rate'), st))
        # --- ウォーターマーク ---------------------------------------------------
        out, st = await convert(page, media['odd'], 'q-watermark', {'#optWmKind': 'image', '#optWmImage': media['wm_red'], '#optWmPos': 'br',
                                                                    '#optWmSize': '20', '#optWmOpacity': '100', '#optEnd': '2'})
        info = probe(out) if out else None
        v = streams(info, 'video')[0] if info else {}
        # 640x360 の 20% ＝ 128x64。右下（余白は短い辺の 3% ≒ 11px）なので、x 501〜629・y 285〜349 が赤い
        red = pixels(out, 540, 300, 4, 4) if out else b''
        corner = pixels(out, 20, 20, 4, 4) if out else b''
        is_red = lambda b: b and all(b[i] > 180 and b[i + 1] < 90 and b[i + 2] < 90 for i in range(0, len(b), 3))
        ok('ウォーターマーク（画像）：右下に幅 20% で重なり、MP4・偶数サイズ・音声あり',
           out and out.endswith('.mp4') and (v.get('width'), v.get('height')) == (640, 360) and is_red(red) and not is_red(corner)
           and streams(info, 'audio'), (st, v.get('width'), red[:6], corner[:6]))
        out, st = await convert(page, media['odd'], 'q-watermark', {'#optWmKind': 'image', '#optWmImage': media['wm_red'], '#optWmSize': '20', '#optWmOpacity': '40', '#optEnd': '2'})
        half = pixels(out, 540, 300, 4, 4) if out else b''
        ok('ウォーターマーク：不透明度 40% なら下の映像が透ける', out and half and not is_red(half), (st, half[:6]))
        out, st = await convert(page, media['black'], 'q-watermark', {'#optWmKind': 'text', '#optWmText': '© TEST 透かし', '#optWmPos': 'tl',
                                                                      '#optWmSize': '40', '#optWmOpacity': '100', '#optEnd': ''})
        region = pixels(out, 11, 11, 250, 60) if out else b''
        ok('ウォーターマーク（文字・日本語入り）：左上に白い文字が入る', out and max(region or b'\0') > 200, (st, max(region or b'\0')))
        rest = pixels(out, 400, 250, 100, 60) if out else b''
        ok('ウォーターマーク：ほかの場所は元のまま（黒）', out and max(rest or b'\xff') < 40, max(rest or b'\xff'))
        out, st = await convert(page, media['photo_jpg'], 'q-watermark', {'#optWmPos': 'c'})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('ウォーターマーク：JPEG の写真は JPEG のまま（同じ大きさ）', out and out.endswith('.jpg') and v.get('codec_name') == 'mjpeg'
           and (v.get('width'), v.get('height')) == (640, 360), (st, v.get('codec_name'), v.get('width')))
        # プレビュー：選んだ場面に透かしを重ねて表示し、ドラッグした位置で書き出す
        await page.click('#clearBtn')
        await page.click('[data-id="q-watermark"]')
        await page.select_option('#optWmKind', 'image')
        await page.set_input_files('#optWmImage', media['wm_red'])
        await page.select_option('#optWmSize', '20'); await page.select_option('#optWmOpacity', '100'); await page.select_option('#optWmPos', 'br')
        await page.fill('#optEnd', '2')
        await page.set_input_files('#fileInput', media['odd'])
        await page.wait_for_selector('#wmMark:not([hidden])', timeout=30000)
        await page.wait_for_selector('#pvSeekRow:not([hidden])', timeout=30000)
        await page.locator('#wmMark').scroll_into_view_if_needed()
        await page.wait_for_timeout(300)
        stage = await page.locator('#pvStage').bounding_box()
        mark = await page.locator('#wmMark').bounding_box()
        # 右下（余白 3%）に、表示の幅の 20% で置かれている
        ok('プレビュー：透かしを右下に、表示の幅の 20% で重ねる', abs(mark['width'] - stage['width'] * 0.2) < 2
           and abs((stage['x'] + stage['width']) - (mark['x'] + mark['width']) - min(stage['width'], stage['height']) * 0.03) < 2, (stage, mark))
        await page.mouse.move(mark['x'] + 5, mark['y'] + 5); await page.mouse.down()
        await page.mouse.move(stage['x'] + 5, stage['y'] + 5, steps=6); await page.mouse.up()
        pos = await page.evaluate("[optWmPos.value, Number(optWmX.value), Number(optWmY.value)]")
        ok('プレビュー：ドラッグすると位置が「自由」になり、左上の端まで動かせる', pos[0] == 'free' and pos[1] <= 5 and pos[2] <= 5, pos)
        await page.focus('#wmMark')
        for _ in range(3): await page.keyboard.press('Shift+ArrowRight')
        pos = await page.evaluate("[optWmPos.value, Number(optWmX.value)]")
        ok('プレビュー：矢印キーでも動かせる', pos[0] == 'free' and pos[1] > 0, pos)
        sr = await page.evaluate("document.getElementById('srStatus').textContent")
        ok('プレビュー：動かした位置を読み上げる', sr.startswith('位置：左から'), sr)
        fx = pos[1] / 1000
        await page.click('#runBtn')
        await page.wait_for_function("['done','error'].includes(document.querySelector('.job').dataset.state)", timeout=120000)
        b64 = await page.evaluate("""async () => { const u = new Uint8Array(await (await fetch(document.querySelector('.job a.dl').href)).arrayBuffer());
          let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }""")
        out = os.path.join(WORK, 'wm-free.mp4')
        with open(out, 'wb') as f:
            f.write(base64.b64decode(b64))
        x0 = round((640 - 128) * fx)
        ok('プレビューで決めた位置のとおりに書き出す（左上寄り・透かしの中は赤、元の右下は元のまま）',
           is_red(pixels(out, x0 + 60, 30, 4, 4)) and not is_red(pixels(out, 560, 310, 4, 4)), (fx, pixels(out, x0 + 60, 30, 2, 2)))
        await page.select_option('#optWmPos', 'br')

        DIALOGS.clear()
        await page.select_option('#optWmKind', 'text')
        await page.fill('#optWmText', '')
        await page.click('#clearBtn')
        await page.set_input_files('#fileInput', media['black'])
        await page.click('#runBtn')
        await page.wait_for_timeout(500)
        st = await page.eval_on_selector('.job', 'e => e.dataset.state')
        ok('ウォーターマーク：文字が空なら実行せずに案内する', st == 'pending' and any('文字を入力' in d for d in DIALOGS), (st, DIALOGS))

        # --- ウォーターマーク：画像と文字・書体と色・敷き詰め -------------------------------
        out, st = await convert(page, media['black'], 'q-watermark', {'#optWmKind': 'both', '#optWmImage': media['wm_red'], '#optWmText': 'LOGO',
                                                                      '#optWmFont': 'mincho', '#optWmColor': '#ffdd00', '#optWmPos': 'tl', '#optWmSize': '40', '#optWmOpacity': '100'})
        reg = pixels(out, 11, 11, 256, 40) if out else b''
        px3 = [reg[i:i + 3] for i in range(0, len(reg), 3)]
        ok('ウォーターマーク（画像と文字）：ロゴ（赤）と黄色の文字が並ぶ',
           any(c[0] > 180 and c[1] < 90 and c[2] < 90 for c in px3) and any(c[0] > 180 and c[1] > 160 and c[2] < 100 for c in px3), st)
        out, st = await convert(page, media['black'], 'q-watermark', {'#optWmKind': 'text', '#optWmText': 'TILE', '#optWmColor': '#ffffff', '#optWmPos': 'tile',
                                                                      '#optWmSize': '15', '#optWmOpacity': '100'})
        quads = [max(pixels(out, x, y, 160, 90) or b'\0') for x, y in ((0, 0), (320, 0), (0, 180), (320, 180))] if out else []
        ok('ウォーターマーク（敷き詰め）：画面の四方すべてに文字が入る', out and min(quads) > 200, (st, quads))

        # 変換を重ねるとタブのメモリが溜まるので、ここで真っさらなブラウザにする
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)
        # --- 画面を切り抜く -----------------------------------------------------------
        await page.click('[data-id="q-crop"]')
        await page.select_option('#optCropAspect', '9:16'); await page.select_option('#optCropScale', '100')
        await page.set_input_files('#fileInput', media['odd'])
        await page.wait_for_selector('#cropBox:not([hidden])', timeout=30000)
        await page.locator('#cropBox').scroll_into_view_if_needed()
        await page.wait_for_timeout(300)
        stage = await page.locator('#pvStage').bounding_box()
        box = await page.locator('#cropBox').bounding_box()
        ok('切り抜き：プレビューに 9:16 の枠を中央に表示', abs(box['width'] / box['height'] - 9 / 16) < 0.02
           and abs((box['x'] + box['width'] / 2) - (stage['x'] + stage['width'] / 2)) < 3, (stage, box))
        await page.mouse.move(box['x'] + 20, box['y'] + 20); await page.mouse.down()
        await page.mouse.move(stage['x'] - 50, box['y'] + 20, steps=6); await page.mouse.up()
        ok('切り抜き：枠をドラッグで左端へ動かせる', await page.evaluate("Number(optCropX.value)") == 0)
        out, st = await convert(page, media['odd'], 'q-crop', {'#optEnd': '2'})
        v = streams(probe(out), 'video')[0] if out else {}
        left = pixels(out, 10, 100, 4, 4) if out else b''
        ok('切り抜き：641x361 → 202x360（9:16・偶数）、左端の赤い帯が入る', out and (v.get('width'), v.get('height')) == (202, 360) and is_red(left),
           (st, v.get('width'), v.get('height'), left[:6]))
        out, st = await convert(page, media['photo_jpg'], 'q-crop', {'#optCropAspect': '1:1', '#optEnd': ''})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('切り抜き：写真（JPEG）を正方形に → 360x360 の JPEG', out and out.endswith('.jpg') and (v.get('width'), v.get('height')) == (360, 360), (st, v.get('width')))

        # --- つなげる ---------------------------------------------------------------
        await page.click('#clearBtn')
        await page.click('[data-id="q-concat"]')
        await page.set_input_files('#fileInput', [media['noaudio'], media['plain_mp3'], media['portrait']])
        ok('つなげる：順番を入れ替えるボタンを表示', await page.locator('.job-move button').first.is_visible())
        await page.locator('.job').nth(2).locator('[data-icon="arrow-up"]').click()
        await page.locator('.job').nth(1).locator('[data-icon="arrow-up"]').click()
        order = await page.eval_on_selector_all('.job .job-name', 'x => x.map(e => e.textContent)')
        ok('つなげる：↑ で順番を入れ替えられる', order == ['portrait.mp4', 'noaudio.mp4', 'plain-song.mp3'], order)
        await page.click('#runBtn')
        await page.wait_for_function("[...document.querySelectorAll('.job')].every(j => ['done','error'].includes(j.dataset.state))", timeout=300000)
        sts = await page.eval_on_selector_all('.job .job-status', 'x => x.map(e => e.textContent)')
        out = None
        if await page.query_selector('.job a.dl'):
            b64 = await page.evaluate("""async () => { const u = new Uint8Array(await (await fetch(document.querySelector('.job a.dl').href)).arrayBuffer());
              let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }""")
            out = os.path.join(WORK, 'joined.mp4')
            with open(out, 'wb') as f:
                f.write(base64.b64decode(b64))
        info = probe(out) if out else None
        v = streams(info, 'video')[0] if info else {}
        d = float(info['format']['duration']) if info else 0
        ok('つなげる：縦長 2 秒＋音声なし 6 秒＋MP3 4 秒 → 1 本・約 12 秒・大きさは 1 本目（720x1280）・音声あり',
           out and (v.get('width'), v.get('height')) == (720, 1280) and abs(d - 12) < 0.3 and streams(info, 'audio'), (sts, d, v.get('width')))
        ok('つなげる：2 件目以降は 1 件目の結果にまとめたと表示', len(sts) == 3 and all('まとめました' in x for x in sts[1:]), sts)
        out, st = await convert(page, [media['plain_mp3'], media['cover_mp3']], 'q-concat')
        d = float(probe(out)['format']['duration']) if out else 0
        ok('つなげる：音声だけなら MP3（4 秒＋4 秒）', out and out.endswith('.mp3') and abs(d - 8) < 0.3, (st, d))
        await page.click('#clearBtn')
        DIALOGS.clear()
        await page.set_input_files('#fileInput', media['odd'])
        await page.click('#runBtn')
        await page.wait_for_timeout(500)
        st = await page.eval_on_selector('.job', 'e => e.dataset.state')
        ok('つなげる：1 つだけでは実行せずに案内する', st == 'pending' and any('2 つ以上' in x for x in DIALOGS), (st, DIALOGS))

        # 変換を重ねるとタブのメモリが溜まるので、ここで真っさらなブラウザにする
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)
        # --- 音声を差し替える・BGM ---------------------------------------------------------
        out, st = await convert(page, media['noaudio'], 'q-audio', {'#optAudioFile': media['plain_mp3'], '#optAudioMode': 'replace', '#optBgmLoop': True})
        info = probe(out) if out else None
        a = streams(info, 'audio')[0] if info else {}
        v = streams(info, 'video')[0] if info else {}
        ok('音声の差し替え：音声なし 6 秒の動画に 4 秒の MP3 を繰り返して入れる（映像は再エンコードしない）',
           out and abs(float(a.get('duration', 0)) - 6) < 0.3 and (v.get('width'), v.get('codec_name')) == (320, 'h264'), (st, a.get('duration')))
        log = await page.eval_on_selector('#log', 'e => e.textContent')
        ok('音声の差し替え：映像は -c:v copy', '-c:v copy' in log.split('$ ffmpeg')[-1])
        out, st = await convert(page, media['portrait'], 'q-audio', {'#optAudioFile': media['plain_mp3'], '#optAudioMode': 'mix', '#optBgmVolume': '30'})
        info = probe(out) if out else None
        ok('BGM：元の音声に重ねて、長さは動画（2 秒）のまま', out and streams(info, 'audio') and abs(float(info['format']['duration']) - 2) < 0.2, st)

        # --- 字幕 -----------------------------------------------------------------------
        out, st = await convert(page, media['odd'], 'q-subs', {'#optSubFile': media['srt'], '#optSubMode': 'soft'})
        srt = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', out, '-map', '0:s:0', '-f', 'srt', '-'], capture_output=True, text=True).stdout if out else ''
        ok('字幕（追加）：Shift_JIS の SRT を読み、字幕トラックとして入れる（書式タグは外す）',
           out and 'こんにちは、字幕です' in srt and 'Second' in srt and '<i>' not in srt, (st, srt[:80]))
        out, st = await convert(page, media['black'], 'q-subs', {'#optSubFile': media['srt'], '#optSubMode': 'burn'})
        on = max(pixels(out, 0, 300, 640, 50, t=1) or b'\0') if out else 0
        off = max(pixels(out, 0, 300, 640, 50, t=1.8) or b'\xff') if out else 255
        ok('字幕（焼き込み）：表示する時間だけ、下のほうに白い文字が入る', out and on > 200 and off < 40, (st, on, off))

        # 長いファイル名でもキューのカードがはみ出さない（名前は … で省略し、ページに横スクロールを出さない）
        long_name = os.path.join(WORK, 'とても長いファイル名' * 6 + '.mp4')
        shutil.copy(media['noaudio'], long_name)
        await page.click('#clearBtn')
        await page.click('[data-id="q-concat"]')   # ↑↓ ボタンが出る状態でも
        await page.set_input_files('#fileInput', [long_name, media['noaudio']])
        st = await page.evaluate("""() => {
          const q = document.getElementById('queue').getBoundingClientRect();
          const jobs = [...document.querySelectorAll('.job')].map((j) => j.getBoundingClientRect().right);
          return [Math.max(...jobs) <= q.right + 1, document.documentElement.scrollWidth <= document.documentElement.clientWidth];
        }""")
        ok('長いファイル名でも、キューのカードがはみ出さない', st == [True, True], st)
        await page.click('#clearBtn')

        # --- 大きい・縦・長さの合わない入力（2 回目のレビューの回帰） ------------------------
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)
        out, st = await convert(page, media['big_black'], 'q-subs', {'#optSubFile': media['srt'], '#optSubMode': 'burn'})
        v = streams(probe(out), 'video')[0] if out else {}
        text = max(pixels(out, 900, 1250, 760, 160, t=1) or b'\0') if out else 0
        topleft = max(pixels(out, 0, 0, 800, 400, t=1) or b'\xff') if out else 255
        ok('字幕の焼き込み：長辺 2560px の動画でも、下の中央に映像の大きさで入る', out and v.get('width') == 2560 and text > 200 and topleft < 40,
           (st, v.get('width'), text, topleft))
        out, st = await convert(page, media['rot_black'], 'q-subs', {'#optSubFile': media['srt'], '#optSubMode': 'burn'})
        v = streams(probe(out), 'video')[0] if out else {}
        text = max(pixels(out, 20, 540, 320, 90, t=1) or b'\0') if out else 0
        ok('字幕の焼き込み：回転情報つきの縦動画は 360x640 になり、下に入る', out and (v.get('width'), v.get('height')) == (360, 640) and text > 200,
           (st, v.get('width'), v.get('height'), text))
        out, st = await convert(page, media['rot_black'], 'q-crop', {'#optCropAspect': '1:1', '#optCropScale': '100', '#optEnd': ''})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('切り抜き：回転情報つきの縦動画を正方形に → 360x360', out and (v.get('width'), v.get('height')) == (360, 360), (st, v.get('width'), v.get('height')))
        out, st = await convert(page, media['rot_black'], 'q-watermark', {'#optWmKind': 'image', '#optWmImage': media['wm_red'], '#optWmPos': 'tl',
                                                                          '#optWmSize': '20', '#optWmOpacity': '100'})
        v = streams(probe(out), 'video')[0] if out else {}
        ok('ウォーターマーク：回転情報つきの縦動画も、表示の向き（360x640）の左上に入る',
           out and (v.get('width'), v.get('height')) == (360, 640) and is_red(pixels(out, 30, 20, 4, 4)), (st, v.get('width')))
        out, st = await convert(page, media['red_line'], 'q-watermark', {'#optWmPos': 'br'})
        line = pixels(out, 100, 50, 1, 1, t=0) if out else b''
        above = pixels(out, 100, 48, 1, 1, t=0) if out else b''
        ok('ウォーターマーク：PNG の細い色の線がにじまない（RGB のまま合成）',
           out and line[0] > 230 and line[1] < 30 and line[2] < 30 and min(above) > 240, (st, list(line), list(above)))
        long_text = '透かし' * 20
        out, st = await convert(page, media['black'], 'q-watermark', {'#optWmKind': 'text', '#optWmText': long_text, '#optWmPos': 'br', '#optWmSize': '40'})
        right = max(pixels(out, 590, 330, 38, 30) or b'\0') if out else 0
        ok('ウォーターマーク：60 文字の長い文字も右端まで入る', out and right > 200, (st, right))
        out, st = await convert(page, media['short_audio'], 'q-audio', {'#optAudioFile': media['plain_mp3'], '#optAudioMode': 'mix', '#optBgmVolume': '30'})
        info = probe(out) if out else None
        vd = float(streams(info, 'video')[0].get('duration', 0)) if info else 0
        ok('BGM：元の音声が 3 秒しかない 6 秒の動画でも、6 秒のまま', out and abs(vd - 6) < 0.2 and abs(float(info['format']['duration']) - 6) < 0.3, (st, vd))
        out, st = await convert(page, media['odd'], 'q-subs', {'#optSubFile': media['vtt16'], '#optSubMode': 'soft'})
        srt = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', out, '-map', '0:s:0', '-f', 'srt', '-'], capture_output=True, text=True).stdout if out else ''
        ok('字幕：UTF-16 の WebVTT を読み、&amp; などの文字参照を戻す', out and 'A & B <3 bold' in srt, (st, srt[:80]))
        # 長さの書かれていない WebM もプレビューできる（場面のスライダーは出さない）
        await page.click('#clearBtn')
        await page.click('[data-id="q-watermark"]')
        await page.set_input_files('#fileInput', media['nodur_webm'])
        await page.wait_for_selector('#pvStage:not([hidden])', timeout=30000)
        ok('プレビュー：長さの書かれていない WebM も表示する（場面のスライダーは出さない）', await page.is_hidden('#pvSeekRow'))

        # 保存されていたカスタム引数は、このページで初めて実行する前に中身を見せて確認する
        await page.evaluate("""() => localStorage.setItem('kantan-henkan.mypresets', JSON.stringify([{ id: 'c1', name: 'stored-custom',
          preset: 'custom', options: { custom: '-i {in} -vn -c:a libmp3lame -b:a 96k {out}', customExt: 'mp3' } }]))""")
        await page.reload()
        await page.wait_for_selector('#engine[data-state="ready"]', timeout=180000)
        await page.click('.tab[data-tab="my"]')
        await page.click('.my-item:has-text("stored-custom") .my-apply')
        DIALOGS.clear()
        await page.set_input_files('#fileInput', media['plain_mp3'])
        await page.click('#runBtn')
        await page.wait_for_function("document.querySelector('.job') && ['done','error'].includes(document.querySelector('.job').dataset.state)", timeout=120000)
        ok('保存されていたカスタム引数は、実行前に内容を見せて確認する', any('-b:a 96k' in d for d in DIALOGS), DIALOGS)
        DIALOGS.clear()
        await page.click('#clearBtn')
        await page.set_input_files('#fileInput', media['plain_mp3'])
        await page.click('#runBtn')
        await page.wait_for_function("document.querySelector('.job') && ['done','error'].includes(document.querySelector('.job').dataset.state)", timeout=120000)
        ok('確認は同じページで 1 回だけ', not DIALOGS, DIALOGS)

        # トリミング：音声だけの WebM は音声として扱う／チェックボックスは Space で切り替わる
        await page.goto(URL + 'trim.html')
        await page.set_input_files('#fileInput', media['audio_webm'])
        await page.wait_for_selector('#exportBtn:not([disabled])', timeout=180000)
        fmts = await page.eval_on_selector_all('#fmt option', 'x => x.map(o => o.value)')
        ok('トリミング：音声だけの WebM は音声として扱う（書き出しは MP3・WAV）', fmts == ['mp3', 'wav'], fmts)
        await page.focus('#loop')
        before = await page.is_checked('#loop')
        await page.keyboard.press('Space')
        st = await page.evaluate("[document.getElementById('loop').checked, document.querySelector('audio:not([hidden]), video').paused]")
        ok('トリミング：チェックボックスにフォーカスがあれば Space で切り替わり、再生は始まらない', st == [not before, True], st)
        await page.focus('#zoom')
        z0 = await page.eval_on_selector('#zoom', 'e => e.value')
        await page.keyboard.press('ArrowRight')
        z1 = await page.eval_on_selector('#zoom', 'e => e.value')
        ok('トリミング：スライダーにフォーカスがあれば → で値が動く', z1 != z0, (z0, z1))
        out, st = await trim_export(page, 'wav', {})
        sr = await page.evaluate("document.getElementById('srStatus').textContent")
        ok('トリミング：書き出しの完了だけをスクリーンリーダー用の領域に出す（進捗は出さない）', out is not None and sr.startswith('完了'), sr)

        # --- CSP を有効にしたまま（ほかのテストは CSP を外している） ------------------------
        await ctx.close()
        ctx = await b.new_context(locale='ja-JP')
        page = await ctx.new_page()
        page.on('dialog', lambda d: asyncio.ensure_future(on_dialog(d)))
        violations = []
        page.on('console', lambda m: 'Content Security Policy' in m.text and violations.append(m.text))
        await page.goto(URL + 'index.html')
        await wait_js(page, "document.getElementById('engine').dataset.state === 'ready'")
        await page.click('[data-id="q-mp3"]')
        await page.set_input_files('#fileInput', media['plain_mp3'])
        await page.click('#runBtn')
        await wait_js(page, "['done','error'].includes(document.querySelector('.job')?.dataset.state)")
        st = await page.evaluate("[document.querySelector('.job').dataset.state, document.querySelector('.job .job-status').textContent]")
        ok('CSP 有効：エンジンを読み込んで変換できる', st[0] == 'done', st)
        # HEIC：ブラウザが読めないファイルは libheif（使うときに読み込む）で読む。壊れたファイルは案内を出す
        broken = os.path.join(WORK, 'broken.heic')
        with open(broken, 'wb') as f:
            f.write(os.urandom(2000))
        await page.click('#clearBtn')
        await page.click('[data-id="q-heic"]')
        await page.set_input_files('#fileInput', broken)
        await page.click('#runBtn')
        await wait_js(page, "['done','error'].includes(document.querySelector('.job')?.dataset.state)")
        st = await page.evaluate("[document.querySelector('.job .job-status').textContent, typeof globalThis.libheif]")
        ok('CSP 有効：HEIC は libheif を読み込んで読む（壊れたファイルは案内）', st == ['HEIC の画像を読み込めませんでした', 'function'], st)
        # スマホ（エンジンをすぐには読み込まない）でも、HEIC はエンジンを待たずに変換を始められる
        tctx = await b.new_context(locale='ja-JP', has_touch=True, is_mobile=True, viewport={'width': 400, 'height': 800})
        tpage = await tctx.new_page()
        await tpage.goto(URL + 'index.html')
        await wait_js(tpage, "document.documentElement.hasAttribute('data-ready')")
        await tpage.click('[data-id="q-heic"]')
        await tpage.set_input_files('#fileInput', broken)
        st = await tpage.evaluate("[document.getElementById('runBtn').disabled, document.getElementById('engine').dataset.state]")
        ok('HEIC：ffmpeg のエンジンを読み込まずに「変換する」を押せる', st == [False, 'idle'], st)
        await tpage.click('#runBtn')
        await wait_js(tpage, "['done','error'].includes(document.querySelector('.job')?.dataset.state)")
        st = await tpage.evaluate("[document.querySelector('.job .job-status').textContent, document.getElementById('engine').dataset.state]")
        ok('HEIC：変換してもエンジンは読み込まない', st == ['HEIC の画像を読み込めませんでした', 'idle'], st)
        await tctx.close()
        # 本物の HEIC で確かめるときは、環境変数 HEIC_SAMPLE にファイルのパスを入れる（リポジトリには含めない）
        if os.environ.get('HEIC_SAMPLE'):
            await page.click('#clearBtn')
            await page.set_input_files('#fileInput', os.environ['HEIC_SAMPLE'])
            await page.click('#runBtn')
            await wait_js(page, "['done','error'].includes(document.querySelector('.job')?.dataset.state)")
            st = await page.evaluate("[document.querySelector('.job').dataset.state, document.querySelector('.job a.dl')?.download]")
            ok('HEIC を JPEG に変換できる（HEIC_SAMPLE）', st[0] == 'done' and st[1].endswith('.jpg'), st)
        await page.goto(URL + 'trim.html')
        await page.set_input_files('#fileInput', media['trimsrc'])
        await wait_js(page, "!document.getElementById('exportBtn').disabled")
        await page.select_option('#fmt', 'wav')
        await page.click('#exportBtn')
        await wait_js(page, "!!document.querySelector('#exportStatus a.dl-link') || /失敗|できません/.test(document.getElementById('exportStatus').textContent)")
        ok('CSP 有効：トリミングで書き出せる', await page.evaluate("!!document.querySelector('#exportStatus a.dl-link')"))
        ok('CSP 有効：CSP 違反がコンソールに出ない', not violations, violations[:3])
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP')
        page = await fresh_page(ctx)

        # --- 日英の HTML ------------------------------------------------------
        r = subprocess.run(['node', 'tools/build-html.mjs', '--check'], cwd=ROOT, capture_output=True, text=True)
        ok('日英の HTML が i18n.js と一致（tools/build-html.mjs --check）', r.returncode == 0, r.stderr.strip())
        await page.click('#langLink')
        await page.wait_for_function("location.pathname.endsWith('/en/') && document.readyState === 'complete'")
        await page.wait_for_selector('#quickList .card', state='attached')
        label = await page.eval_on_selector('[data-id="q-adjust"] b', 'e => e.textContent')
        opts = await page.eval_on_selector_all('#optVolume option', 'x => x.map(o => o.textContent)')
        ok('英語版：カード名と選択肢が英語', label == 'Adjust video & audio' and opts[1] == 'Auto level (normalize)', (label, opts))
        head = await page.evaluate("[document.documentElement.lang, document.title, document.querySelector('h1').textContent]")
        ok('英語版：lang・タイトル・見出しが英語', head[0] == 'en' and 'Converter' in head[1] and head[2] == 'Easy Video & Audio Converter', head)
        css = await page.evaluate("getComputedStyle(document.querySelector('.panel')).borderRadius")
        ok('英語版：CSS（../style.css）が読める', css == '24px', css)
        reqs = []
        on_req = lambda r: reqs.append(r.url.replace(URL, '/'))
        page.on('request', on_req)
        await page.goto(URL + 'index.html')
        await page.wait_for_function("location.pathname.endsWith('/en/') && document.readyState === 'complete'")
        page.remove_listener('request', on_req)
        ok('英語を選んだ後にルートを開くと英語版へ移る', page.url.endswith('/en/'), page.url)
        before = reqs[:reqs.index('/en/')] if '/en/' in reqs else reqs
        ok('移る前の日本語版では JS（app.js）を読み込まない（描画前に移る）', not any(r.endswith('/app.js') for r in before), before)
        await page.click('#langLink')
        await page.wait_for_function("!location.pathname.includes('/en/') && document.readyState === 'complete'")
        ok('英語版から日本語版へ戻れる（選択も日本語に）', await page.evaluate("document.documentElement.lang") == 'ja', page.url)
        st = await page.evaluate("[location.search, JSON.parse(localStorage.getItem('kantan-henkan.lang'))]")
        ok('言語リンクの ?lang=ja は移動先で保存してから URL から外す', st == ['', 'ja'], st)
        # JS の読み込み前にリンクを押した場合と同じ：英語を保存した状態で ?lang=ja 付きの日本語版を開いても英語版へ戻さない
        await page.evaluate("localStorage.setItem('kantan-henkan.lang', JSON.stringify('en'))")
        await page.goto(URL + '?lang=ja')
        await page.wait_for_function("document.documentElement.hasAttribute('data-ready')")
        st = await page.evaluate("[location.pathname, document.documentElement.lang, JSON.parse(localStorage.getItem('kantan-henkan.lang'))]")
        ok('?lang=ja 付きなら、英語を保存していても日本語版のまま（選択も日本語に）', st == ['/', 'ja', 'ja'], st)
        await page.goto(URL + 'en/trim.html')
        await page.wait_for_function("document.documentElement.hasAttribute('data-ready')")   # 起動処理が終わるまで（移るならその前に移る）
        tl = await page.evaluate("[location.pathname, document.documentElement.lang, document.getElementById('langLink').getAttribute('href')]")
        ok('日本語を選んでいても、英語版の URL を直接開いたら英語版のまま（共有リンク）', tl[0].endswith('/en/trim.html') and tl[1] == 'en' and tl[2] == '../trim.html?lang=ja', tl)
        await page.goto(URL + 'en/')
        await page.wait_for_function("document.documentElement.hasAttribute('data-ready')")   # 起動処理が終わるまで（移るならその前に移る）
        ok('日本語を選んでいても /en/ は英語版のまま', await page.evaluate("location.pathname.endsWith('/en/') && document.documentElement.lang === 'en'"))
        await page.goto(URL + 'trim.html')
        await page.evaluate("localStorage.setItem('kantan-henkan.lang', JSON.stringify('en'))")
        await page.reload()
        await page.wait_for_function("document.documentElement.hasAttribute('data-ready')")   # 起動処理が終わるまで（移るならその前に移る）
        ok('英語を選んでいても、日本語版のトリミングを直接開いたらそのまま', await page.evaluate("location.pathname.endsWith('/trim.html') && !location.pathname.includes('/en/') && document.documentElement.lang === 'ja'"))
        await page.evaluate("localStorage.setItem('kantan-henkan.lang', JSON.stringify('ja'))")

        # --- トリミングの書き出し -----------------------------------------------
        await ctx.close()
        ctx = await b.new_context(bypass_csp=True, locale='ja-JP', viewport={'width': 1440, 'height': 900})
        page = await ctx.new_page()
        await page.goto(URL + 'trim.html')
        await page.set_input_files('#fileInput', media['trimsrc'])
        await page.wait_for_selector('#startF', state='visible', timeout=180000)
        await page.wait_for_selector('#exportBtn:not([disabled])', timeout=180000)
        # フレーム 25〜75（1.0〜3.0 秒）を書き出す。終了は「そのフレームの手前まで」なので 50 フレーム
        out, st = await trim_export(page, 'mp4', {'#endF': 75, '#startF': 25})
        n = count_frames(out) if out else 0
        a = streams(probe(out), 'audio') if out else []
        ok('トリミング：MP4 でフレーム 25〜75 を書き出すと、ぴったり 50 フレーム・音声あり', n == 50 and len(a) == 1, (n, st))
        out, st = await trim_export(page, 'mp3', {})
        d = float(probe(out)['format']['duration']) if out else 0
        ok('トリミング：MP3 で同じ範囲（2.0 秒）を書き出せる', out and streams(probe(out), 'audio')[0]['codec_name'] == 'mp3' and abs(d - 2.0) < 0.08, (d, st))
        out, st = await trim_export(page, 'wav', {})
        d = float(probe(out)['format']['duration']) if out else 0
        ok('トリミング：WAV で同じ範囲（2.0 秒）を書き出せる', out and streams(probe(out), 'audio')[0]['codec_name'].startswith('pcm_') and abs(d - 2.0) < 0.01, (d, st))

        # --- ライト／ダークの切り替え ---------------------------------------------
        # トリミングの数値入力と ± ボタンに、読み上げ用の名前（title）がある
        await page.goto(URL + 'trim.html')
        await page.wait_for_selector('#startIn', state='attached')
        names_ok = all([
            await page.get_by_role('spinbutton', name='開始（秒）', exact=True, include_hidden=True).count() == 1,
            await page.get_by_role('spinbutton', name='長さ（フレーム数）', exact=True, include_hidden=True).count() == 1,
            await page.get_by_role('button', name='終了を 0.1 秒戻す', exact=True, include_hidden=True).count() == 1,
            await page.get_by_role('button', name='開始を 1 フレーム進める', exact=True, include_hidden=True).count() == 1,
        ])
        ok('トリミング：数値入力と ± ボタンに読み上げ用の名前がある', names_ok)
        ok('言語ボタンはヘッダーから外した', await page.evaluate("!document.getElementById('langBtn')"))
        ctx3 = await b.new_context(bypass_csp=True, locale='ja-JP', color_scheme='light')
        p3 = await ctx3.new_page()
        await p3.goto(URL + 'index.html')
        await p3.wait_for_selector('#themeBtn')
        bg = "getComputedStyle(document.body).backgroundColor"
        st0 = await p3.evaluate(f"[document.documentElement.dataset.theme, {bg}]")
        ok('端末がライトならライトで始まる', st0 == ['light', 'rgb(251, 248, 255)'], st0)
        await p3.click('#themeBtn')
        st1 = await p3.evaluate(f"[document.documentElement.dataset.theme, {bg}, document.getElementById('themeBtn').getAttribute('aria-pressed')]")
        ok('テーマボタンでダークになる', st1 == ['dark', 'rgb(19, 18, 24)', 'true'], st1)
        await p3.goto(URL + 'trim.html')
        await p3.wait_for_selector('#themeBtn')
        ok('選んだテーマはトリミングにも引き継ぐ', await p3.evaluate("document.documentElement.dataset.theme") == 'dark')
        await p3.click('#themeBtn')
        await p3.reload()
        await p3.wait_for_selector('#themeBtn')
        ok('ライトに戻すと保存され、再読み込み後もライト', await p3.evaluate("document.documentElement.dataset.theme") == 'light')
        await ctx3.close()
        ctx4 = await b.new_context(bypass_csp=True, locale='ja-JP', color_scheme='dark')
        p4 = await ctx4.new_page()
        await p4.goto(URL + 'en/index.html')
        await p4.wait_for_selector('#themeBtn')
        st4 = await p4.evaluate(f"[document.documentElement.dataset.theme, {bg}, document.getElementById('themeBtn').title]")
        ok('まだ選んでいなければ端末のダーク設定に従う（英語版）', st4 == ['dark', 'rgb(19, 18, 24)', 'Dark mode'], st4)
        await ctx4.close()

        # ブラウザが英語で、まだ選んでいない人には英語版を案内する（自動では移らない）
        ctx2 = await b.new_context(bypass_csp=True, locale='en-US')
        p2 = await ctx2.new_page()
        await p2.goto(URL + 'index.html')
        await p2.wait_for_selector('.lang-suggest')
        sug = await p2.evaluate("[document.documentElement.lang, document.querySelector('.lang-suggest a').textContent, document.querySelector('.lang-suggest a').getAttribute('href')]")
        ok('英語ブラウザ：日本語版に英語版の案内を出す', sug[:2] == ['ja', 'Open the English version'] and sug[2].endswith('/en/?lang=en'), sug)
        await p2.click('.lang-suggest button')
        await p2.reload()
        await p2.wait_for_selector('#quickList .card', state='attached')
        n = await p2.evaluate("document.querySelectorAll('.lang-suggest').length")
        ok('案内を閉じたら次から出さない', n == 0, n)
        await p2.goto(URL + 'en/trim.html')
        await p2.wait_for_selector('#drop')
        ok('英語版のトリミングは案内なしでそのまま表示', await p2.evaluate("document.documentElement.lang + document.querySelectorAll('.lang-suggest').length") == 'en0')
        await ctx2.close()
        await b.close()

    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)} / {len(results)} passed')
    sys.exit(1 if failed else 0)


asyncio.run(main())
