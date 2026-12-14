// 作品集 APK 保存位置配置单测：参数解析、配置容错、优先级、文件名兜底。
import path from 'node:path';
import {
  DEFAULT_OUT_DIR,
  DEFAULT_OUT_NAME,
  parseBuildArgs,
  parseConfigText,
  formatConfig,
  resolveOut,
  sanitizeName,
} from '../apk/shelf-config.mjs';

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };
const throws = (fn) => {
  try { fn(); return false; } catch { return true; }
};

// [1] 参数解析：空格与等号两种写法都认，未知参数要抛
{
  const a = parseBuildArgs([
    '--bundle', 'x.json:名字',
    '--out-dir=/data/自定义',
    '--out-name', 'my.apk',
    '--out-label', '作品集',
  ]);
  const b = parseBuildArgs(['--show-out-dir']);
  const c = parseBuildArgs(['--set-out-dir', '/sdcard/下载']);
  a.bundles[0] === 'x.json:名字'
    && a.outDir === '/data/自定义'
    && a.outName === 'my.apk'
    && a.outLabel === '作品集'
    && b.showOutDir === true
    && c.setOutDir === '/sdcard/下载'
    ? ok('parseBuildArgs：--key value / --key=value / show / set 都正确')
    : bad('parseBuildArgs 解析异常：' + JSON.stringify({ a, b, c }));
  throws(() => parseBuildArgs(['--out-dir'])) && throws(() => parseBuildArgs(['--bogus']))
    ? ok('parseBuildArgs：缺参数与未知参数均抛错')
    : bad('parseBuildArgs 未对缺参数/未知参数抛错');
}

// [2] 配置容错：空/坏 JSON/非对象 → 默认值 + error 文案，不抛
{
  const empty = parseConfigText('');
  const broken = parseConfigText('{oops');
  const arr = parseConfigText('[]');
  const nullv = parseConfigText('null');
  [empty, broken, arr, nullv].every(
    (c) => c.outDir === DEFAULT_OUT_DIR && c.outName === DEFAULT_OUT_NAME && c.error
  )
    ? ok('parseConfigText：空/坏 JSON/数组/null 均回退默认值并带 error')
    : bad('parseConfigText 容错异常：' + JSON.stringify({ empty, broken, arr, nullv }));
}

// [3] 配置读取：缺字段回退；合法值原样保留
{
  const part = parseConfigText('{"outDir":"/sdcard/我的位置"}');
  const full = parseConfigText('{"outDir":"/sdcard/a","outName":"b.apk"}');
  part.outDir === '/sdcard/我的位置' && part.outName === DEFAULT_OUT_NAME && !part.error
    && full.outDir === '/sdcard/a' && full.outName === 'b.apk'
    ? ok('parseConfigText：缺字段各自回退，合法值保留')
    : bad('parseConfigText 字段回退异常：' + JSON.stringify({ part, full }));
}

// [4] 优先级：命令行 ＞ 配置文件 ＞ 默认
{
  const cfg = { outDir: '/sdcard/配置位', outName: '配置名.apk' };
  const cli = resolveOut({ cliDir: '/sdcard/命令行', cliName: 'cli.apk', config: cfg, rootDir: '/root' });
  const fromCfg = resolveOut({ config: cfg, rootDir: '/root' });
  const dflt = resolveOut({ rootDir: '/root' });
  cli.file === path.join('/sdcard/命令行', 'cli.apk')
    && fromCfg.file === path.join('/sdcard/配置位', '配置名.apk')
    && dflt.dir === DEFAULT_OUT_DIR && dflt.name === DEFAULT_OUT_NAME
    ? ok('resolveOut：命令行 ＞ 配置 ＞ 默认 的优先级正确')
    : bad('resolveOut 优先级异常：' + JSON.stringify({ cli, fromCfg, dflt }));
}

// [5] 相对目录按项目根解析；文件名去掉路径分隔符（防写到上一层）
{
  const rel = resolveOut({ cliDir: 'dist/out', rootDir: '/proj' });
  const evil = resolveOut({ cliName: '../../escape.apk', rootDir: '/proj' });
  const hidden = resolveOut({ cliName: '.hidden.apk', rootDir: '/proj' });
  rel.dir === path.resolve('/proj', 'dist/out')
    && evil.name === 'escape.apk'
    && hidden.name === 'hidden.apk'
    && sanitizeName('a/b\\c.apk') === 'a-b-c.apk'
    ? ok('resolveOut：相对目录落到项目根；文件名不允许跳出目录')
    : bad('resolveOut 路径处理异常：' + JSON.stringify({ rel, evil, hidden }));
}

// [6] formatConfig：稳定 2 空格 + 换行，且能被 parseConfigText 读回
{
  const text = formatConfig({ outDir: '/sdcard/教学区', outName: 'x.apk' });
  const back = parseConfigText(text);
  text.endsWith('\n') && text.includes('\n  "outDir"')
    && back.outDir === '/sdcard/教学区' && back.outName === 'x.apk'
    ? ok('formatConfig 与 parseConfigText 往返一致')
    : bad('formatConfig 往返异常：' + JSON.stringify(text));
}

console.log(fail === 0 ? '  shelf-out 校验通过 ✓' : `  shelf-out 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
