import type * as Wiki from '../shared/knowledge.ts';
const maxText = 500;

// Keep packet's CR, LF and CRLF numbering without materializing all lines.
function* lines(body:string) {
  let from = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\n' && body[i] !== '\r') continue;
    yield body.slice(from,i);
    if (body[i] === '\r' && body[i+1] === '\n') i++;
    from = i+1;
  }
  if (from < body.length) yield body.slice(from);
}

function excerpt(text:string,lower:string,index:number,length:number) {
  if (text.length <= maxText) return text;
  // Lowercasing can expand characters such as İ. Recover the original offset.
  if (text.length !== lower.length) {
    let offset = 0, original = 0;
    for (const char of text) {
      offset += char.toLowerCase().length;
      if (offset > index) break;
      original += char.length;
    }
    index = original;
  }
  const width = maxText-2;
  const padding = Math.max(0,Math.floor((width-length)/2));
  let from = Math.min(text.length-width,Math.max(0,index-padding));
  let end = from+width;
  if (text.codePointAt(from-1)! > 0xffff) from++;
  if (text.codePointAt(end-1)! > 0xffff) end--;
  return (from ? '…' : '') + text.slice(from,end) + (end < text.length ? '…' : '');
}

export function locate(project:Wiki.Project,term:string,{repo,limit=30,start=1}:{repo?:string;limit?:number;start?:number}={}) {
  if (typeof term !== 'string' || !term.trim() || term.includes('\r') || term.includes('\n'))
    throw Error('检索词须为单行非空字符串');
  if (repo !== undefined && (typeof repo !== 'string' || !Object.hasOwn(project.sources,repo)))
    throw Error('仓库超出已选源码范围');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw Error('limit 须为 1 到 100 的整数');
  if (!Number.isSafeInteger(start) || start < 1) throw Error('start 须为正整数');

  const needle = term.toLowerCase();
  const matches = [];
  let total = 0;
  for (const [name,source] of Object.entries(project.sources)) {
    if (repo !== undefined && repo !== name) continue;
    for (const [path,body] of source.files) {
      const blob = source.blobs.get(path);
      if (!blob) throw Error('文件缺少快照 blob');
      let line = 0;
      for (const text of lines(body)) {
        line++;
        const lower = text.toLowerCase();
        const index = lower.indexOf(needle);
        if (index < 0) continue;
        total++;
        if (total < start || matches.length === limit) continue;
        matches.push({repo:name,path,blob,line,text:excerpt(text,lower,index,needle.length)});
      }
    }
  }
  if (start > Math.max(1,total)) throw Error('start 超出命中范围');
  return {snapshot_id:project.snapshot.snapshot_id,total,truncated:total > start-1+matches.length,matches};
}
