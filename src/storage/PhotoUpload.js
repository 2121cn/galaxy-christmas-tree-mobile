// 照片上传的纯逻辑：名额计算 + 结果文案（不碰 DOM，可单独单测）。
// 目的：上传失败必须让用户看见，绝不静默吞掉。

/** 计算本次能收下几张、超限几张 */
export function planUpload(fileCount, currentCount, limit) {
  const room = Math.max(0, Math.floor(limit - currentCount));
  const accepted = Math.min(Math.max(0, fileCount), room);
  const rejectedByLimit = Math.max(0, fileCount - accepted);
  return { room, accepted, rejectedByLimit };
}

export function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** 文件的可读描述：名字（大小），用于错误提示 */
export function describeFile(file) {
  const name = (file && file.name) || '未命名图片';
  const size = file && typeof file.size === 'number' ? formatBytes(file.size) : '';
  return size ? `${name}（${size}）` : name;
}

/**
 * 汇总一次上传的结果，返回给用户看的文案（空串表示无需提示）。
 * @param {{added:number,total:number,failures:Array<{name?:string,size?:number,message?:string}>,limit:number,rejectedByLimit?:number}} r
 */
export function summarizeUpload({ added = 0, total = 0, failures = [], limit = 0, rejectedByLimit = 0 } = {}) {
  if (!total && !added) return '';
  const why = (first) => {
    const who = describeFile(first || {});
    const msg = (first && first.message) || '无法读取';
    return `${who}：${msg}`;
  };

  let text;
  if (added > 0 && failures.length === 0) {
    text = `已添加 ${added} 张照片。`;
  } else if (added > 0) {
    text = `已添加 ${added} 张；${failures.length} 张读取失败（${why(failures[0])}）。`;
  } else if (failures.length > 0) {
    text = `上传失败：${failures.length} 张都没读进来（${why(failures[0])}）。可换成 JPG/PNG 再试，或先删掉部分已有照片。`;
  } else {
    text = limit > 0 ? `最多 ${limit} 张，请先删除部分照片后再上传。` : '没有可导入的照片。';
  }
  if (rejectedByLimit > 0) {
    text += `另有 ${rejectedByLimit} 张因超出 ${limit} 张上限未导入。`;
  }
  return text;
}
