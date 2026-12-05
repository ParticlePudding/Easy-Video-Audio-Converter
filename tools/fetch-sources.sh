#!/usr/bin/env bash
# 同梱している ffmpeg-core（@ffmpeg/core 0.12.10）の「対応するソースコード」一式を取得して
# tar.gz にまとめる。できたファイルを GitHub Releases に添付して公開すること（GPL-2.0 第 3 条）。
#
# 使い方: bash tools/fetch-sources.sh [出力先ディレクトリ（既定: /tmp/ffmpeg-core-0.12.10-sources）]   （git と tar が必要。数百 MB になります）
set -euo pipefail

OUT="${1:-${TMPDIR:-/tmp}/ffmpeg-core-0.12.10-sources}"   # リポジトリ外に作る（誤ってコミット・配信しないため）
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
cd "$OUT"

# name  repo  ref(タグ/ブランチ)  固定コミット(空ならタグそのまま)
SOURCES=(
  "ffmpeg.wasm https://github.com/ffmpegwasm/ffmpeg.wasm.git main 71aa99d37c02a7b4c435275ca9ef50e612f6efa1"
  "FFmpeg      https://github.com/FFmpeg/FFmpeg.git           n5.1.4        -"
  "x264        https://github.com/ffmpegwasm/x264.git         4-cores       33cac6b77d5b9259c552156013a817ab23119612"
  "x265        https://github.com/ffmpegwasm/x265.git         3.4           2bb5520e9596f361bf0ed81b3b8da0d7fd999069"
  "libvpx      https://github.com/ffmpegwasm/libvpx.git       v1.13.1       -"
  "lame        https://github.com/ffmpegwasm/lame.git         master        2badea1974ae36cb8312afe99cff1e6b3b5decee"
  "ogg         https://github.com/ffmpegwasm/Ogg.git          v1.3.4        -"
  "theora      https://github.com/ffmpegwasm/theora.git       v1.1.1        -"
  "opus        https://github.com/ffmpegwasm/opus.git         v1.3.1        -"
  "vorbis      https://github.com/ffmpegwasm/vorbis.git       v1.3.3        -"
  "zlib        https://github.com/ffmpegwasm/zlib.git         v1.2.11       -"
  "libwebp     https://github.com/ffmpegwasm/libwebp.git      v1.3.2        -"
  "freetype2   https://github.com/ffmpegwasm/freetype2.git    VER-2-10-4    -"
  "fribidi     https://github.com/fribidi/fribidi.git         v1.0.9        -"
  "harfbuzz    https://github.com/harfbuzz/harfbuzz.git       5.2.0         -"
  "libass      https://github.com/libass/libass.git           0.15.0        -"
  "zimg        https://github.com/sekrit-twc/zimg.git         release-3.0.5 -"
)

for line in "${SOURCES[@]}"; do
  read -r name repo ref commit <<<"$line"
  echo "==> $name ($ref${commit:+ @ $commit})"
  rm -rf "$name"
  if [[ "$commit" == "-" ]]; then
    git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$ref" --recurse-submodules --shallow-submodules "$repo" "$name"
  else
    git -c advice.detachedHead=false clone --quiet --filter=blob:none --no-checkout "$repo" "$name"
    git -c advice.detachedHead=false -C "$name" checkout --quiet "$commit"
    git -C "$name" submodule update --quiet --init --recursive --depth 1
  fi
  git -C "$name" rev-parse HEAD > "$name.commit"
  rm -rf "$name/.git"
done

cd "$(dirname "$OUT")"
tar -czf "$OUT.tar.gz" "$(basename "$OUT")"
echo "作成しました: $OUT.tar.gz"
echo "GitHub の Releases に添付し、THIRD_PARTY_NOTICES.txt の記載と一致していることを確認してください。"
