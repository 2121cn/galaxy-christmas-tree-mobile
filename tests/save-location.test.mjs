// 保存位置纯函数单测：路径选择 + 提示文案 + 重名换名规则。
// 写法与 tests/shelf.test.mjs 一致：ok/bad 计数，最后按 exit code 判定。
import {
  SAVE_PATH,
  MAX_NAME_ATTEMPTS,
  normalizeDirName,
  formatSaveDirLabel,
  candidateName,
  pickSaveTarget,
  formatSavedMessage,
} from '../src/storage/SaveLocation.js';

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => { fail++; console.log('  ✗', m); };

// [1] 有目录 → 走目录，提示带目录名和文件名
{
  const target = pickSaveTarget({ hasBridge: true, dirName: '教学区', fileName: 'a.json', sizeText: '（约 2 KB）' });
  const msg = formatSavedMessage(target);
  target.kind === SAVE_PATH.DIR
    && target.dirName === '教学区'
    && msg === '已保存到 教学区：a.json（约 2 KB）'
    ? ok('有目录时走目录，提示「已保存到 <目录名>：<文件名>」')
    : bad(`有目录时路径/提示异常：${JSON.stringify(target)} -> ${msg}`);
}

// [2] 无目录 → 走默认下载目录
{
  const target = pickSaveTarget({ hasBridge: true, dirName: '', fileName: 'a.html', sizeText: '（约 3 MB）' });
  const msg = formatSavedMessage(target);
  target.kind === SAVE_PATH.DOWNLOAD
    && msg === '已保存到下载目录：a.html（约 3 MB）'
    ? ok('没选过目录时走默认下载目录')
    : bad(`无目录时路径/提示异常：${JSON.stringify(target)} -> ${msg}`);
}

// [3] 无桥接（网页版）→ 走浏览器下载，不产生「已保存到…」提示
{
  const target = pickSaveTarget({ hasBridge: false, dirName: '教学区', fileName: 'a.json' });
  const msg = formatSavedMessage(target);
  target.kind === SAVE_PATH.BROWSER && target.dirName === '' && msg === ''
    ? ok('无桥接（网页版）时走浏览器下载，不显示本地保存提示')
    : bad(`网页版路径/提示异常：${JSON.stringify(target)} -> ${msg}`);
}

// [4] 目录名为空 / 全空白 → 不显示「已保存到 ：」空提示
{
  const target = pickSaveTarget({ hasBridge: true, dirName: '   ', fileName: 'a.json' });
  const msg = formatSavedMessage(target);
  const noBlank = !/已保存到\s+：/.test(msg);
  target.kind === SAVE_PATH.DOWNLOAD && msg === '已保存到下载目录：a.json' && noBlank
    ? ok('目录名为空时退回下载目录文案，不出现空目录提示')
    : bad(`空目录名处理异常：${JSON.stringify(target)} -> ${msg}`);
}

// [4b] 即便外部硬塞 kind=DIR + 空目录名，formatSavedMessage 也不产出空提示
{
  const msg = formatSavedMessage({ kind: SAVE_PATH.DIR, dirName: '', fileName: 'a.json' });
  !/已保存到\s*：/.test(msg) && msg === '已保存到下载目录：a.json'
    ? ok('DIR 但目录名缺失时格式化函数仍不产出空提示')
    : bad('DIR + 空目录名仍产出异常提示：' + msg);
}

// [5] 重名换名：原名 → 名字-2.ext → 名字-3.ext，最多 3 次
{
  const first = candidateName('galaxy.json', 1);
  const second = candidateName('galaxy.json', 2);
  const third = candidateName('galaxy.json', 3);
  first === 'galaxy.json' && second === 'galaxy-2.json' && third === 'galaxy-3.json' && MAX_NAME_ATTEMPTS === 3
    ? ok('重名换名规则：原名 / 名字-2.ext / 名字-3.ext，最多 3 次')
    : bad(`重名换名异常：${first} / ${second} / ${third} / ${MAX_NAME_ATTEMPTS}`);
}

// [5b] 无扩展名与隐藏文件不拆错
{
  const noExt = candidateName('poster', 2);
  const hidden = candidateName('.gitignore', 2);
  noExt === 'poster-2' && hidden === '.gitignore-2'
    ? ok('无扩展名/隐藏文件的换名不拆错')
    : bad(`无扩展名/隐藏文件换名异常：${noExt} / ${hidden}`);
}

// [6] 目录名标签与去空白
{
  normalizeDirName('  教学区  ') === '教学区'
    && formatSaveDirLabel('  教学区  ') === '教学区'
    && formatSaveDirLabel('') === '下载目录'
    && formatSaveDirLabel(undefined) === '下载目录'
    ? ok('保存位置标签：有目录显示目录名，没选过显示「下载目录」')
    : bad('保存位置标签异常');
}

// [7] 作品包走下载目录时保留「已保存作品包：…」措辞
{
  const target = pickSaveTarget({ hasBridge: true, dirName: '', fileName: 'b.json', sizeText: '（约 1 KB）' });
  const msg = formatSavedMessage(target, { bundle: true });
  msg === '已保存作品包：b.json（约 1 KB）'
    ? ok('作品包默认目录提示保持原措辞')
    : bad('作品包提示异常：' + msg);
}

console.log(fail === 0 ? '  save-location 校验通过 ✓' : `  save-location 校验失败 ${fail} 项 ✗`);
process.exit(fail === 0 ? 0 : 1);
