// 照片上传纯逻辑单测：名额计算 + 结果文案。核心要求：失败必须有话说，绝不返回空串。
import { planUpload, summarizeUpload, describeFile, formatBytes } from '../src/storage/PhotoUpload.js';

let fail = 0;
const ok = (m) => console.log('  ✓', m);
const bad = (m) => {
  fail++;
  console.log('  ✗', m);
};
const eq = (a, b, m) => (a === b ? ok(m) : bad(`${m}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`));

// [1] 名额计算
{
  const p1 = planUpload(3, 0, 25);
  eq(p1.accepted, 3, '空墙上选 3 张 → 全收');
  eq(p1.rejectedByLimit, 0, '未超限');
  const p2 = planUpload(10, 20, 25);
  eq(p2.accepted, 5, '已有 20 张再选 10 张 → 只收 5 张');
  eq(p2.rejectedByLimit, 5, '超限 5 张');
  const p3 = planUpload(2, 25, 25);
  eq(p3.room, 0, '满额时 room=0');
  eq(p3.accepted, 0, '满额时一张都不收');
  const p4 = planUpload(0, 0, 25);
  eq(p4.accepted, 0, '没选文件 → 0');
  const p5 = planUpload(5, 30, 25); // 已有超限的极端情况
  eq(p5.accepted, 0, '已超上限时不为负');
  eq(p5.room, 0, '已超上限时 room 不为负');
}

// [2] 大小格式化与文件描述
{
  eq(formatBytes(0), '0 B', '0 字节');
  eq(formatBytes(900), '900 B', '小于 1KB');
  eq(formatBytes(2048), '2 KB', 'KB 级');
  eq(formatBytes(5 * 1024 * 1024), '5.0 MB', 'MB 级');
  eq(describeFile({ name: 'a.jpg', size: 1024 }), 'a.jpg（1 KB）', '描述带名字和大小');
  eq(describeFile({}), '未命名图片', '无名字兜底');
}

// [3] 文案：全部成功
{
  const t = summarizeUpload({ added: 3, total: 3, failures: [], limit: 25, rejectedByLimit: 0 });
  eq(t, '已添加 3 张照片。', '成功文案');
  if (!t.includes('3')) bad('成功文案必须带张数');
}

// [4] 文案：全部失败 —— 关键回归点：不能是空串
{
  const t = summarizeUpload({
    added: 0,
    total: 2,
    failures: [
      { name: 'a.heic', size: 2048, message: '图片解码失败（格式不支持或文件损坏）' },
      { name: 'b.heic', size: 2048, message: '图片解码失败（格式不支持或文件损坏）' },
    ],
    limit: 25,
    rejectedByLimit: 0,
  });
  if (!t) bad('全部失败时文案不能为空');
  if (!t.includes('上传失败')) bad('全部失败要明说「上传失败」');
  if (!t.includes('2 张')) bad('全部失败要带失败张数');
  if (!t.includes('a.heic')) bad('全部失败要指出第一个失败文件名');
  if (!t.includes('解码失败')) bad('全部失败要带原因');
  if (!t.includes('JPG/PNG')) bad('全部失败要给可操作建议');
  ok('全部失败文案完整：' + t);
}

// [5] 文案：部分成功
{
  const t = summarizeUpload({
    added: 2,
    total: 3,
    failures: [{ name: 'c.png', size: 1024, message: '读取超时' }],
    limit: 25,
    rejectedByLimit: 0,
  });
  if (!t.includes('已添加 2 张')) bad('部分成功要报成功数');
  if (!t.includes('1 张读取失败')) bad('部分成功要报失败数');
  if (!t.includes('c.png')) bad('部分成功要带失败文件名');
  ok('部分成功文案：' + t);
}

// [6] 文案：超限
{
  const t = summarizeUpload({ added: 5, total: 8, failures: [], limit: 25, rejectedByLimit: 3 });
  if (!t.includes('已添加 5 张')) bad('超限时也要报成功数');
  if (!t.includes('3 张因超出')) bad('超限要报未导入张数');
  ok('超限文案：' + t);
}

// [7] 空输入不产生噪音提示
{
  eq(summarizeUpload({ added: 0, total: 0, failures: [], limit: 25 }), '', '没选文件 → 不提示');
}

// [8] 错误对象缺 message 时也要有兜底文案
{
  const t = summarizeUpload({ added: 0, total: 1, failures: [{}], limit: 25 });
  if (!t.includes('无法读取')) bad('缺 message 时要用「无法读取」兜底');
  else ok('缺 message 兜底生效');
}

if (fail) {
  console.log(`\nphoto-upload 失败 ${fail} 项 ✗`);
  process.exit(1);
}
console.log('\nphoto-upload 全部通过 ✓');
