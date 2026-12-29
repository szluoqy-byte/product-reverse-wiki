// Keep exact spans, including punctuation and whitespace inside a selection.
// A selector has meaning only within its owning, already admitted sentence.
export function passages(body:string,splitClauses=false,prefix=''){
  const offsets=[0],length=body.trimEnd().length
  for(const m of body.matchAll(splitClauses?/[，。；！？]|[!?;](?=\s|$)/gu:/[。；！？]|[!?;](?=\s|$)/gu)){
    const end=m.index+1
    if(end<length)offsets.push(end)
  }
  const label=offsets.map((start,i)=>'['+prefix+(i+1)+']'+body.slice(start,offsets[i+1])).join('')
  function select(key:string){
    const match=/^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(key)
    if(!match)return ''
    const start=Number(match[1]),end=Number(match[2]??start)
    if(start>end||end>offsets.length)return ''
    return body.slice(offsets[start-1],offsets[end]).trim()
  }
  return {body,label,select,texts:offsets.map((start,i)=>body.slice(start,offsets[i+1]).trim()).filter(Boolean)}
}
