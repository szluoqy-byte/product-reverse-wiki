import {digest,unique} from '../source.ts'
import {assertFacts} from '../boundary.ts'
import {compileNotes,layouts,readNote,type NoteIssue,type Receipt} from '../notes.ts'
import type {Project} from '../../shared/knowledge.ts'
import {narrative,type Kind,type Proposal} from './mapping.ts'

type Row=Proposal&{n:number;kind:Kind;quote:boolean;alternative?:string}
type Role='object'|'action'|'capability'
type Adjustment={n:number;kind:'rule_without_link'|'merged_object'|'shared_capability'|'shared_quote';detail:string}
interface Emission {row:Row; encoded:string[]; support?:boolean}
const ref=/^@[1-9]\d*$/
const reserved=/[\uE000\uE001]/u
function check(ok:unknown,message:string): asserts ok {if(!ok)throw Error(message)}
const explain=(error:unknown)=>error instanceof Error?error.message:String(error)

// Names are presentation. The symbols below exist only during compilation.
// A literal value, including an API expression with '|' characters, cannot
// add a column, introduce a foreign reference or be interpreted as a symbol.
function symbols(){
  const labels=new Map<string,string>()
  function symbol(tag:string,identity:unknown,display:string){
    const key='\uE000'+tag+digest(identity)+'\uE001'
    check(!labels.has(key)||labels.get(key)===display,'符号冲突')
    labels.set(key,display)
    return key
  }
  function render(s:string){
    return s.replace(/\uE000[a-z][a-f0-9]{64}\uE001/g,k=>{
      const label=labels.get(k)
      check(label!==undefined,'未知内部符号')
      return label
    })
  }
  return {symbol,render}
}

// Addresses are typed. A line may introduce an object and an action. Two
// different definitions at the same address are never resolved by order.
class Names {
  readonly refs=new Map<string,Set<string>>()
  readonly role:Role
  constructor(role:Role){this.role=role}
  add(row:Row,label:string,value:string){
    for(const key of [label,'@'+row.origins[0]]){
      if(!this.refs.has(key))this.refs.set(key,new Set())
      this.refs.get(key)!.add(value)
    }
  }
  get(key:string){
    const hits=this.refs.get(key)
    check(hits?.size,this.role+' 未定义 '+key)
    check(hits.size===1,this.role+' 引用有歧义 '+key)
    return [...hits][0]
  }
}

// Preserve the actual qualifiers, including uncertainty. Remove only citation
// syntax and its delimiters. Source ranges are carried separately by the host.
export function businessText(text:string){
  return text.replace(/\bF[1-9]\d*:[1-9]\d*(?:-[1-9]\d*)?\b/g,'')
    .replace(/(?:\[\s*\]|【\s*】|（\s*）|\(\s*\)|``)/g,'')
    .replace(/^[\s;,，；、]+|[\s;,，；、]+$/gu,'').trim()
}

function referenceSlots(kind:Kind,size:number){
  switch(kind){
    case 'A':return [4]
    case 'B':return [1,4]
    case 'I':case 'D':case 'F':case 'R':return [1]
    case 'L':return [1,2]
    case 'E':return [1,3]
    case 'J':return Array.from({length:(size-3)/2},(_,i)=>3+2*i)
    default:return []
  }
}

export function linkAnnotations(project:Project,lines:string[],proposals:Proposal[]){
  const {symbol,render}=symbols()
  const rows:Row[]=[],issues:NoteIssue[]=[],adjustments:Adjustment[]=[],emissions:Emission[]=[]
  const objects=new Names('object'),actions=new Names('action'),caps=new Names('capability')
  const converted=proposals.map(({origins,cells,refs})=>({origins,line:[...cells,refs.join(' ')].join('|')}))
  const invalid=new Set<number>()
  function guard(n:number,fn:()=>void){
    if(invalid.has(n))return
    try{fn()}catch(error){invalid.add(n);issues.push({n,reason:explain(error)})}
  }
  for(const [i,p] of proposals.entries())guard(i+1,()=>{
    const cells=p.cells.slice(),kind=cells[0] as Kind
    check(Object.hasOwn(layouts,kind),'未知的记录类型')
    check(!cells.some(c=>reserved.test(c)),'非法控制字符')
    assertFacts(cells)
    const count=layouts[kind].split('|').length+1
    // A redundant paraphrase followed by the exact-text marker has an
    // unambiguous interpretation only in the final free-text field.
    let alternative:string|undefined
    if(narrative[kind]===count-1&&cells.length===count+1&&cells.at(-1)==='^')
      alternative=cells.splice(count-1,1)[0]
    check(cells.length===count||kind==='J'&&cells.length>count&&(cells.length-count)%2===0||
      (kind==='A'||kind==='B')&&cells.length===8||kind==='A'&&cells.length===7,kind+' 业务栏数量错误')
    const proseEnd=narrative[kind]===cells.length-1||(kind==='A'||kind==='B')&&cells.length===8
    if(proseEnd&&/[。；.!！]\s*\^$/.test(cells.at(-1)!)){
      alternative=cells.at(-1)!.slice(0,-1).trimEnd()
      cells[cells.length-1]='^'
    }
    const slots=referenceSlots(kind,cells.length)
    for(const [idx,v] of cells.entries()){
      check(v&&v!=='?'&&(v!=='-'||kind==='O'&&idx>=3||kind==='R'&&idx===1),'业务栏为空或仅有占位符')
      check(!ref.test(v)||slots.includes(idx),'声明引用出现在非引用栏')
      check(v!=='^'||idx===cells.length-1&&proseEnd,'^ 只能用于指定的正文栏')
    }
    if(kind==='A'||kind==='K')check(cells[1].split('/').every(x=>x.trim()&&x.trim()!=='-'),'层级存在空名')
    const quote=cells.at(-1)==='^'
    if(quote){
      const [n]=p.origins
      check(p.origins.length===1,'不能将多个来源合写为一段原文')
      const body=businessText(lines[n-1])
      check(body&&!reserved.test(body)&&/[\p{L}\p{N}]/u.test(body),'没有可绑定的业务正文')
      assertFacts(body)
      cells[cells.length-1]=symbol('t',body,body)
    }
    rows.push({...p,n:i+1,kind,cells,quote,alternative})
  })

  // Optional object attributes can yield the source text to a more
  // specific record, without losing the identity declaration it needs.
  const quoted=Map.groupBy(rows.filter(r=>r.quote),r=>r.origins[0])
  for(const group of quoted.values()){
    const owner=group.find(r=>r.kind!=='O'&&!r.alternative)??group.find(r=>r.kind!=='O')??group[0]
    for(const r of group)if(r!==owner)guard(r.n,()=>{
      const brief=r.alternative
      check(r.kind==='O'||brief&&!/^([-?^]|静态可见异常|已实现|部分实现|仅声明|未知|依赖环境)$/.test(brief)&&!ref.test(brief),'同一段原文不能重复展开')
      r.cells[r.cells.length-1]=r.kind==='O'?'-':brief!
      r.quote=false
      adjustments.push({n:r.n,kind:'shared_quote',detail:'原句由候选 '+owner.n+' 单独承载'})
    })
  }
  const byObject=Map.groupBy(rows.filter(r=>r.kind==='O'),r=>digest(r.cells.slice(1,3)))
  const attributes=new Map<string,string[]>()
  for(const [key,group] of byObject){
    const [,label,identity]=group[0].cells
    const object=symbol('o',key,label)
    const states=unique(group.flatMap(r=>r.cells[3].split('、')).map(s=>s.trim()).filter(s=>s&&s!=='-')).sort()
    const attrs=unique(group.map(r=>render(r.cells[4])).filter(s=>s!=='-')).sort()
    if(attrs.length)attributes.set(object,attrs)
    const attr=attrs.length?symbol('t',attrs,attrs.join('。')):'-'
    for(const row of group){
      objects.add(row,label,object)
      if(group.length>1)adjustments.push({n:row.n,kind:'merged_object',detail:label})
      // Same identity may acquire additional attributes across batches. Only
      // the shared record gets the union. Each statement keeps its own proof.
      emissions.push({row,encoded:['O',object,identity,states.join('、')||'-',attr]})
    }
  }
  const capability=(r:Row)=>symbol('k',[r.cells[1].split('/').map(x=>x.trim()),r.cells[2]],r.cells[2])
  for(const row of rows.filter(x=>x.kind==='K')){
    const [,path,name,entry]=row.cells,key=capability(row)
    caps.add(row,name,key)
    emissions.push({row,encoded:['K',path,key,entry]})
  }

  // One capability can own several actions with distinct actors, objects
  // or entry points. Materialise its inventory without scoring a duplicate K.
  const declarations:{row:Row;cap:string;entity:string;standalone:boolean}[]=[]
  for(const kind of ['A','B'])for(const row of rows.filter(x=>x.kind===kind))guard(row.n,()=>{
    const [,path,name,,target,entry]=row.cells
    const cap=kind==='A'?capability(row):caps.get(path)
    // An explicit list can use the compiler's first-object index only when
    // each member resolves. An exact label always beats list splitting.
    const names=objects.refs.has(target)?[target]:target.split('、').map(s=>s.trim())
    const missing=names.some(name=>!objects.refs.has(name))
    check(!missing||!/@\d/.test(target),'object 未定义 '+target)
    const entity=missing&&kind==='A'?target:names.map(name=>objects.get(name)).join('、')
    const standalone=missing||row.cells.length===7
    if(kind==='A'&&!standalone){
      if(caps.refs.get(name)?.has(cap))adjustments.push({n:row.n,kind:'shared_capability',detail:name})
      caps.add(row,name,cap)
      emissions.push({row,encoded:['K',path,cap,entry],support:true})
    }
    declarations.push({row,cap,entity,standalone})
  })
  // Same name and entry with different conditions are distinct alternatives.
  const byAction=Map.groupBy(declarations,({row,cap,entity})=>
    digest([cap,row.cells[2],row.cells[3],entity,row.cells[5]]))
  for(const [key,group] of byAction){
    const variants=new Set(group.map(({row})=>digest(row.cells.slice(6))))
    for(const {row,cap,entity,standalone} of group){
      const [,path,name,actor,,...tail]=row.cells
      const action=symbol('b',variants.size>1?[key,tail]:key,name)
      actions.add(row,name,action)
      row.cells[4]=entity
      if(row.kind==='B')row.cells[1]=cap
      emissions.push({row,encoded:[standalone?'A':'B',standalone?path:cap,action,actor,entity,...tail]})
    }
  }
  const detached=new Set<number>()
  for(const row of rows.filter(x=>!['O','A','B','K'].includes(x.kind)))guard(row.n,()=>{
    const {kind,cells}=row
    for(const idx of referenceSlots(kind,cells.length)){
      const key=cells[idx]
      if(kind==='R'&&key==='-')continue
      if(kind==='E'&&idx===3)cells[idx]=objects.get(key)
      else if(kind==='R'&&row.origins.length===1&&actions.refs.get(key)?.size!==1){
        // Explicitly scoped rule with its own cited text. Losing an optional
        // binding must never create a guessed edge or invalidate the rule.
        const [n]=row.origins
        if(!row.quote){
          // An optional, unresolved action cannot support a paraphrase. Use
          // the scoped original once if no other row already owns its text.
          check(!quoted.has(n)&&!detached.has(n),'动作无法绑定，原文已有承载记录 '+key)
          const body=businessText(lines[n-1])
          check(body&&!reserved.test(body)&&/[\p{L}\p{N}]/u.test(body),'独立规则缺少原文')
          assertFacts(body)
          cells[5]=symbol('t',body,body)
          row.quote=true
          detached.add(n)
        }
        adjustments.push({n:row.n,kind:'rule_without_link',detail:key})
        cells[idx]='-'
      }else cells[idx]=actions.get(key)
    }
    emissions.push({row,encoded:cells})
  })

  const line=(cells:string[],r:Row)=>[...cells,r.refs.join(' ')].join('|')
  const compiled=compileNotes(project,{format:'notes.v1',snapshot_id:project.snapshot.snapshot_id,
    lines:emissions.map(e=>line(e.encoded,e.row))})
  for(const issue of compiled.issues){
    const {row}=emissions[issue.n-1]
    if(!invalid.has(row.n))issues.push({n:row.n,reason:render(issue.reason)})
    invalid.add(row.n)
  }
  for(const r of rows)converted[r.n-1].line=render(line(r.cells,r))
  const accepted:Receipt[]=[]
  function decode(obj:Record<string,unknown>){
    for(const [key,v] of Object.entries(obj)){
      if(typeof v==='string')obj[key]=render(v)
      else if(v&&typeof v==='object')decode(v as Record<string,unknown>)
    }
  }
  const suite=compiled.suite
  const statements=compiled.accepted.flatMap((result,i)=>{
    const {row,support}=emissions[result.n-1]
    if(support||invalid.has(row.n))return []
    const text=render(readNote(line(row.cells,row)))
    const receipt={...result,n:row.n,type:row.kind,text}
    accepted.push(receipt)
    const statement=suite?.statements[i]
    if(!statement)return []
    return [{n:row.n,value:{...statement,type:row.kind,body:text.slice(0,-1-row.refs.join(' ').length)}}]
  })
  if(suite){
    for(const record of suite.parts.notes.records){
      const attrs=record.dimension==='objects'&&attributes.get(record.fields.name)
      decode(record.fields)
      if(attrs)record.fields.attributes=attrs
    }
    for(const task of suite.plan.tasks)decode(task.features)
    suite.statements=statements.sort((a,b)=>a.n-b.n).map(x=>x.value)
  }
  accepted.sort((a,b)=>a.n-b.n)
  issues.sort((a,b)=>a.n-b.n)
  const verbatim=rows.filter(r=>r.quote&&!invalid.has(r.n)).map(r=>r.n)
  return {suite,converted,accepted,issues,adjustments,verbatim,input_digest:digest(proposals)}
}
