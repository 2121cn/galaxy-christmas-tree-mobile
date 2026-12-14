// 作品集（BundleShelf）纯函数单测：parseShelfIndex 解析清单 + hasShelfBundles 入口显隐。
import { parseShelfIndex, hasShelfBundles } from '../src/ui/BundleShelf.js';

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };

// [1] 合法清单：保留 id/name/file，过滤非法条目，name 缺省回退 id
{
  const idx = parseShelfIndex(JSON.stringify({
    bundles: [
      { id: 'b1', name: '给妈妈', file: 'b1.json' },
      { id: 'b2', file: 'b2.json' },              // 无 name → 回退 id
      { id: '', name: 'x', file: 'x.json' },       // 空 id → 丢弃
      { id: 'b3', name: 'y', file: '' },           // 空 file → 丢弃
      null,                                        // 非对象 → 丢弃
    ],
  }));
  idx && idx.length === 2 && idx[0].name === '给妈妈' && idx[1].name === 'b2'
    ? ok('parseShelfIndex 解析并过滤清单（name 缺省回退 id）')
    : bad('parseShelfIndex 清单解析异常: ' + JSON.stringify(idx));
}

// [2] 入口显隐：有合法条目 → 显示；空/null/非法 → 隐藏
{
  const shown = hasShelfBundles([{ id: 'b1', name: 'a', file: 'b1.json' }]);
  const hidden1 = hasShelfBundles([]);
  const hidden2 = hasShelfBundles(null);
  const hidden3 = hasShelfBundles(undefined);
  shown === true && hidden1 === false && hidden2 === false && hidden3 === false
    ? ok('hasShelfBundles：有条目显示、无条目/空隐藏')
    : bad(`hasShelfBundles 结果异常 shown=${shown} hidden=${hidden1},${hidden2},${hidden3}`);
}

// [3] 空 bundles 清单 → 无入口（"无 bundles 时入口隐藏"）
{
  const idx = parseShelfIndex(JSON.stringify({ bundles: [] }));
  idx !== null && idx.length === 0 && !hasShelfBundles(idx)
    ? ok('空 bundles 清单解析为空数组且入口隐藏')
    : bad('空 bundles 清单处理异常: ' + JSON.stringify(idx));
}

// [4] 非法输入 → null
{
  [
    parseShelfIndex(''),
    parseShelfIndex('   '),
    parseShelfIndex(null),
    parseShelfIndex(undefined),
    parseShelfIndex('not json'),
    parseShelfIndex('123'),
    parseShelfIndex('{"foo":1}'),
    parseShelfIndex('{"bundles":"notarray"}'),
  ].every((r) => r === null)
    ? ok('parseShelfIndex 非法输入均返回 null')
    : bad('parseShelfIndex 存在非法输入未返回 null');
}

console.log(fail === 0 ? '  shelf 校验通过 ✓' : `  shelf 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
