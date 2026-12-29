import type {Project} from '../shared/knowledge.ts'
import type {noteIndex} from '../src/notes.ts'
import {refsOf} from '../src/production/document.ts'
import {parseLocation} from '../src/production/reading.ts'

type File=ReturnType<typeof noteIndex>['files'][number]
type Seen=Map<string,Map<number,string>>
type Hit={key:string;line:number;call:boolean}
type Clue={row:number;priority:number;words:Map<string,number>}

// The prose is in Chinese regardless of the source language. An unresolved
// transfer is a search cue only. Never expose text from an unseen occurrence.
const transfer=/交接|传递|传入|带入|回调|转交|跳转|回查|接收|消费|联动|关联|影响|重定向|提交后|保存后|成功后|完成后|随后|下一步|沿用|继续|触发|异步|通知|事件|下游/
const unresolved=/尚未|未见|未.{0,12}(显示|看到|明确|确认|核实|证实|展开|查到)|待核实|无法确认|不明确|去向未知/
const word=/[\p{L}_$][\p{L}\p{N}_$]*/gu
const transport=/交接|传递|传入|回调|转交|跳转|回查|接收|消费|重定向|异步|下游/
const called=(text:string,end:number)=>/^\s*\(/.test(text.slice(end,end+6))

function clues(lines:string[],seen:Seen){
  const selected:Clue[]=[]
  for(const [i,line] of lines.entries()){
    if(!transfer.test(line))continue
    const words=new Map<string,number>()
    for(const ref of refsOf(line)){
      const loc=parseLocation(ref),known=loc&&seen.get(loc.key)
      if(!loc||!known||loc.last-loc.first>=known.size)continue
      for(let n=loc.first;n<=loc.last;n++){
        const text=known.get(n)
        if(!text)continue
        for(const m of text.matchAll(word)){
          const t=m[0]
          if(t.length<4||t.length>64)continue
          const score=(line.includes(t)?4:0)+(called(text,m.index+t.length)?4:0)+(/[a-z][A-Z]|\w_\w/.test(t)?2:0)
          if(score)words.set(t,Math.max(score,words.get(t)??0))
        }
      }
    }
    if(words.size)selected.push({row:i+1,priority:(unresolved.test(line)?2:0)+(transport.test(line)?1:0),words})
  }
  return selected.sort((a,b)=>b.priority-a.priority).slice(0,48)
}

export function handoffHints(project:Project,files:File[],seen:Seen,lines:string[],candidate?:(hit:Hit&{row:number})=>void){
  const queue=clues(lines,seen)
  if(!queue.length)return ''
  // Scan the already selected snapshot once, bounding retained hits for
  // ubiquitous words. No path lookup on the working tree and no seen writes.
  const hits=new Map<string,Hit[]>()
  for(const {words} of queue)for(const key of words.keys())hits.set(key,[])
  for(const f of files){
    const body=project.sources[f.repo].files.get(f.path)!
    let line=1
    for(const m of body.matchAll(/\r\n?|\n|[\p{L}_$][\p{L}\p{N}_$]*/gu)){
      const token=m[0]
      if(token[0]==='\n'||token[0]==='\r'){line++;continue}
      const list=hits.get(token)
      if(!list||list.length>32)continue
      list.push({key:f.key,line,call:called(body,m.index+token.length)})
    }
  }
  const used=new Set<string>(),notes:string[]=[]
  for(const {row,words} of queue){
    const targets=new Map<string,{hit:Hit;score:number;term:string;matches:Set<string>}>()
    for(const [term,weight] of words){
      const list=hits.get(term)!
      if(list.length>32)continue
      const spread=new Set(list.map(x=>x.key)).size
      for(const hit of list){
        if(seen.get(hit.key)?.has(hit.line)||used.has(hit.key))continue
        const score=weight+(hit.call?3:0)-Math.log2(spread*list.length)
        if(score<0)continue
        const prior=targets.get(hit.key)
        const matches=prior?.matches??new Set<string>()
        matches.add(term)
        if(!prior||prior.score<score)targets.set(hit.key,{hit,score,term,matches})
      }
    }
    const best=[...targets.values()].sort((a,b)=>b.score+b.matches.size-a.score-a.matches.size).slice(0,2)
    if(!best.length)continue
    notes.push('正文 '+row+' → '+best.map(({hit,term})=>{
      candidate?.({...hit,row})
      used.add(hit.key)
      return term+' '+hit.key+' 第 '+hit.line+' 行附近'
    }).join('，'))
    if(notes.length>=12)break
  }
  return notes.length?'\n以下是由已读位置查到的同名线索，可能无关，不是引文。用 read_source 核实后才能使用。\n'+notes.join('\n'):''
}
