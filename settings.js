// =============================================================================
// 設定（ヘッダーの歯車ボタン）。変換ページとトリミングページで共通
// - メモリの上限：大きいファイルの注意・静止画の枚数の上限・変換前の見積もりに使う（memory.js）
// =============================================================================
import { t } from './i18n.js';
import { MEM_LIMIT_CHOICES, memLimitSetting, setMemLimitSetting, autoMemoryLimit, formatLimit, choiceLabel } from './memory.js';

export function initSettings() {
  const btn = document.getElementById('settingsBtn');
  const dlg = document.getElementById('settingsDialog');
  const sel = document.getElementById('memLimit');
  if (!btn || !dlg || !sel) return;
  // 選択肢の文言（自動のときは、この端末での目安も出す）
  const render = () => {
    for (const opt of sel.options) {
      opt.textContent = opt.value === 'auto'
        ? t('settings.memAuto', { limit: formatLimit(autoMemoryLimit()) })
        : choiceLabel(opt.value);
    }
    sel.value = memLimitSetting();
  };
  sel.replaceChildren(...MEM_LIMIT_CHOICES.map((v) => {
    const o = document.createElement('option');
    o.value = v;
    return o;
  }));
  render();
  btn.addEventListener('click', () => { render(); dlg.showModal(); });
  sel.addEventListener('change', () => setMemLimitSetting(sel.value));
  // 枠の外（背景）をクリックしても閉じる
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}
