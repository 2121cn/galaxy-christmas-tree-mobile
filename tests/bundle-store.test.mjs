// 作品包存储（BundleStore）单测：
//  - 纯函数 resolveBundleName / bundleNameFromFile 的文件名→名称推导；
//  - BundleStore 内存路径（node 无 IndexedDB，走 memory 兜底）的 put/list/get/remove/clear + 排序；
//  - Bundle 格式往返（buildBundle → item.bundle → store → get → JSON 往返字段不丢）。
// IndexedDB 实际读写在本机 node 里没有，未验证（见报告）。
import { buildBundle, parseBundleText, BUNDLE_APP_ID } from '../src/storage/Bundle.js';
import {
  BundleStore,
  resolveBundleName,
  bundleNameFromFile,
  sortByCreatedAtDesc,
} from '../src/storage/BundleStore.js';

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };
const img = (n) => `data:image/jpeg;base64,${n}`;

// [1] bundleNameFromFile：去扩展名 + 去时间戳后缀
{
  const cases = [
    ['galaxy-christmas-tree-20261212-2140.json', 'galaxy-christmas-tree'],
    ['galaxy-tree-shelf-20261212150026.json', 'galaxy-tree-shelf'],
    ['给妈妈-20261212-2140.json', '给妈妈'],
    ['给妈妈.json', '给妈妈'],
    ['my-bundle_20261212_2140.json', 'my-bundle'],
  ];
  const all = cases.every(([inp, want]) => bundleNameFromFile(inp) === want);
  all ? ok('bundleNameFromFile 去掉扩展名与时间戳后缀') : bad('bundleNameFromFile 推导异常: ' + JSON.stringify(cases.map(([i]) => [i, bundleNameFromFile(i)])));
}

// [2] bundleNameFromFile 边界：无时间戳为空、纯时间戳为空、非字符串为空
{
  const empty = [
    bundleNameFromFile(''),
    bundleNameFromFile(null),
    bundleNameFromFile(undefined),
    bundleNameFromFile('20261212-2140.json'),
    bundleNameFromFile('   '),
  ].every((r) => r === '');
  empty ? ok('bundleNameFromFile 空/纯时间戳/非法输入返回空串') : bad('bundleNameFromFile 边界异常');
}

// [3] resolveBundleName：文件名 → greeting → 「作品包 N」
{
  const a = resolveBundleName('给妈妈-20261212-2140.json', 'Merry Christmas', 1);
  const b = resolveBundleName('20261212-2140.json', 'Merry Christmas', 2);
  const c = resolveBundleName('20261212-2140.json', '', 3);
  const d = resolveBundleName('', '', 4);
  a === '给妈妈' && b === 'Merry Christmas' && c === '作品包 3' && d === '作品包 4'
    ? ok('resolveBundleName 文件名优先 → greeting → 作品包 N 兜底')
    : bad(`resolveBundleName 异常: ${JSON.stringify([a, b, c, d])}`);
}

// [4] sortByCreatedAtDesc：新→旧，缺失按 0，不改原数组
{
  const items = [{ id: 'a', createdAt: 100 }, { id: 'b', createdAt: 300 }, { id: 'c' }, { id: 'd', createdAt: 200 }];
  const sorted = sortByCreatedAtDesc(items);
  const ids = sorted.map((x) => x.id).join(',');
  ids === 'b,d,a,c' && items[0].id === 'a'
    ? ok('sortByCreatedAtDesc 新→旧且不改原数组')
    : bad(`sortByCreatedAtDesc 异常: ${ids}`);
}

// [5] Bundle 格式往返：buildBundle → 存 item.bundle → get → JSON 往返字段不丢
{
  const store = new BundleStore();
  await store.init(); // node 无 IndexedDB → no-op，走 memory
  const bundle = buildBundle({
    photos: [img('A'), img('B')],
    greeting: 'Merry Christmas',
    blessing: { to: '妈妈', lines: ['圣诞快乐'], sender: '我', fireworkText: '新年好' },
    themeId: 'auroraIce',
  });
  const item = {
    id: 'import-1',
    name: '给妈妈',
    createdAt: 1700000000000,
    source: 'import',
    bundle: {
      photos: bundle.photos,
      greeting: bundle.greeting,
      blessing: bundle.blessing,
      themeId: bundle.themeId,
    },
  };
  await store.put(item);
  const got = JSON.parse(JSON.stringify(await store.get(item.id)));
  got && got.bundle.photos.length === 2 && got.bundle.photos[0] === img('A')
    && got.bundle.greeting === 'Merry Christmas' && got.bundle.blessing.to === '妈妈'
    && got.bundle.blessing.lines[0] === '圣诞快乐' && got.bundle.themeId === 'auroraIce'
    && got.source === 'import'
    ? ok('Bundle 格式往返（buildBundle→store→get→JSON）字段完整')
    : bad('Bundle 格式往返异常: ' + JSON.stringify(got));
}

// [6] BundleStore 增删改查：put 2 条 → list 排序 → remove 后列表变化 → clear 清空
{
  const store = new BundleStore();
  await store.init();
  await store.put({ id: 'i1', name: '旧', createdAt: 100, source: 'import', bundle: { photos: [img('1')] } });
  await store.put({ id: 'i2', name: '新', createdAt: 200, source: 'import', bundle: { photos: [img('2')] } });

  const list1 = await store.list();
  const orderOk = list1.length === 2 && list1[0].id === 'i2' && list1[1].id === 'i1';

  const removed = await store.remove('i2');
  const list2 = await store.list();
  const afterRemoveOk = removed === true && list2.length === 1 && list2[0].id === 'i1';

  await store.clear();
  const list3 = await store.list();
  const clearedOk = list3.length === 0;

  orderOk && afterRemoveOk && clearedOk
    ? ok('BundleStore 内存路径 put/list/remove/clear + 排序正确')
    : bad(`BundleStore 增删查异常 order=${orderOk} remove=${afterRemoveOk} clear=${clearedOk}`);
}

// [7] BundleStore 优雅失败：非法 id 的 get/remove/put 不抛异常
{
  const store = new BundleStore();
  await store.init();
  const r = await Promise.all([
    store.get(null), store.get(''), store.remove(null), store.put(null), store.put({}),
  ]);
  const graceful = r[0] === null && r[1] === null && r[2] === false && r[3] === null && r[4] === null;
  graceful ? ok('BundleStore 非法输入优雅失败（不抛异常）') : bad('BundleStore 非法输入未优雅失败: ' + JSON.stringify(r));
}

console.log(fail === 0 ? '  bundle-store 校验通过 ✓' : `  bundle-store 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
