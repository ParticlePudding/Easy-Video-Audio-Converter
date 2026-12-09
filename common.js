// =============================================================================
// 変換ページ（app.js）とトリミングページ（trim.js）で共通の小さな部品
// =============================================================================

// ブラウザへの保存（localStorage）。キーには "kantan-henkan." を付ける。
// 使えない環境（プライベートブラウズの一部など）では読み込みは既定値、保存は false を返す
export const APP_KEY = 'kantan-henkan';
export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(`${APP_KEY}.${key}`); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  // 保存に成功したら true（容量超過などで失敗したら false）
  set(key, value) {
    try { localStorage.setItem(`${APP_KEY}.${key}`, JSON.stringify(value)); return true; } catch { return false; }
  },
};

// ファイル名
export const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
export const baseName = (name) => name.replace(/\.[^.]+$/, '') || 'output';

// 表示用のサイズ（KB / MB / GB）
export const fmtSize = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GB`
  : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// MIME タイプが空のときに、拡張子で動画・音声を見分けるための一覧
export const VIDEO_EXTS = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv', 'avi', 'ts', 'mts', 'm2ts', '3gp', 'flv', 'wmv'];
export const AUDIO_EXTS = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'mka'];
