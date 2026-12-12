// メモリの上限（memory.js）の単体テスト。ブラウザは使わない。
//   node tests/memory.test.mjs
// tests/e2e.py からも実行される。
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
Object.defineProperty(globalThis, 'navigator', { value: { deviceMemory: 8, maxTouchPoints: 0 } });
globalThis.matchMedia = () => ({ matches: false });
let events = 0;
globalThis.dispatchEvent = (e) => { if (e.type === 'memlimitchange') events++; };
const m = await import('../memory.js');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) pass++; else fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || !detail ? '' : `  [${detail}]`}`);
};
const MB = 1024 ** 2;

ok('自動：設定がなければ auto で、端末から決めた値（8GB → 約 1.3GB）', m.memLimitSetting() === 'auto' && m.fileSizeLimit() === m.autoMemoryLimit() && m.formatLimit(m.fileSizeLimit()) === '1.3GB', m.fileSizeLimit());
ok('設定：256MB を選ぶと保存され、変更を知らせる', m.setMemLimitSetting('256') && mem['kantan-henkan.memLimit'] === '"256"' && events === 1);
ok('設定：上限は選んだ値になる', m.fileSizeLimit() === 256 * MB && m.isTooLarge(300 * MB) && !m.isTooLarge(200 * MB));
ok('設定：自分で決めたときは、端末のメモリの注意を出さない', m.lowMemoryNotice() === null);
ok('設定：選択肢にない値は保存しない', !m.setMemLimitSetting('99999') && m.memLimitSetting() === '256');
mem['kantan-henkan.memLimit'] = '"abc"';
ok('設定：保存値が壊れていたら自動に戻す', m.memLimitSetting() === 'auto');
m.setMemLimitSetting('2048');
ok('設定：2GB', m.fileSizeLimit() === 2048 * MB && m.formatLimit(m.fileSizeLimit()) === '2GB');

m.setMemLimitSetting('256');
const hd = m.maxStillsFor(1920, 1080);
ok('静止画：256MB・フル HD は 2 倍で見て約 43 枚', hd === 43, hd);
ok('静止画：小さい画像ほど多く切り出せる', m.maxStillsFor(320, 180) > hd * 30, m.maxStillsFor(320, 180));
ok('静止画：大きさが分からなければフル HD とみなす', m.maxStillsFor(0, 0) === hd);
ok('静止画：極端に小さくても上限は 5000 枚', m.maxStillsFor(2, 2) === m.MAX_STILLS_CAP);
m.setMemLimitSetting('2048');
ok('静止画：上限を上げると枚数も増える', m.maxStillsFor(1920, 1080) === 345, m.maxStillsFor(1920, 1080));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
