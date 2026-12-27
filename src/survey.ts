import type * as Wiki from '../shared/knowledge.ts';
import {digest} from './source.ts';
import {packet} from './host.ts';

const format = 'survey.v1';

export function survey(project:Wiki.Project,{budget=1800}={}) {
  if (!Number.isSafeInteger(budget) || budget < 1) throw Error('budget 须为正整数');
  const {snapshot_id,files} = packet(project);
  type Span={path:string;start:number;end:number;blob:string};
  const chunks:{id:string;repo:string;lines:number;spans:Span[]}[] = [];
  let lines = 0;
  const repos = Map.groupBy(files,file=>file.repo);
  for (const repo of [...repos.keys()].sort()) {
    let spans:Span[] = [], used = 0;
    function flush() {
      if (!spans.length) return;
      const id = 'C-'+digest([format,snapshot_id,budget,repo,spans]).slice(0,20);
      chunks.push({id,repo,lines:used,spans});
      spans = [];
      used = 0;
    }
    const filesByPath = repos.get(repo)!.sort((a,b)=>a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    for (const {path,blob,lines:count} of filesByPath) {
      if (!blob) throw Error('文件缺少快照 blob');
      lines += count;
      // Empty files use packet's [1,0] range and take no line budget.
      let start = 1;
      do {
        if (used === budget && count) flush();
        const end = Math.min(count,start-1+(budget-used));
        spans.push({path,start,end,blob});
        used += end-start+1;
        start = end+1;
      } while (start <= count);
    }
    flush();
  }
  return {format,snapshot_id,files:files!.length,lines,chunks};
}

export function readChunk(project:Wiki.Project,id:string,{budget=1800}={}) {
  if (typeof id !== 'string' || !/^C-[a-f0-9]{20}$/.test(id)) throw Error('分片 ID 无效');
  const {snapshot_id,chunks} = survey(project,{budget});
  const chunk = chunks.find(entry=>entry.id===id);
  if (!chunk) throw Error('分片不属于当前快照或 budget 不一致');
  const spans = chunk.spans.map(span=>{
    const {path,start,end} = span;
    const {lines} = packet(project,chunk.repo,path,{start,limit:Math.max(1,end-start+1)});
    return {...span,lines};
  });
  return {snapshot_id,...chunk,spans};
}
