import type * as Wiki from '../shared/knowledge.ts';
// Blind evaluation only. Production extraction never imports benchmark data.
import {digest} from './source.ts';
import {intentGuide,screenIntents} from './intent.ts';
import {classifyIntents,intentCounts} from './assurance.ts';

const check=(ok:unknown,why:string)=>{if(!ok)throw Error(why);};
const labels=['design','product','uncertain'];

// Unrelated anonymous keys, no reference labels, reasons, roles or prescreen
// flags. Prevent a scorer from changing a record's text between two runs.
export function maskIntents(corpus:Wiki.Payload){
  check(corpus.format==='intent-benchmark.v1'&&Array.isArray(corpus.items)&&corpus.items.length,'需要非空表达集');
  const seen=new Set();
  const entries=corpus.items.map(({text}:Wiki.Payload)=>{
    check(typeof text==='string'&&text.trim()&&!seen.has(text.trim()),'空白或重复表述');
    seen.add(text.trim());
    return {key:digest(['intent-item.v1',text]).slice(0,16),text};
  }).sort((a:Wiki.Payload,b:Wiki.Payload)=>a.key<b.key?-1:a.key>b.key?1:0);
  check(new Set(entries.map((x:Wiki.Payload)=>x.key)).size===entries.length,'表达键冲突');
  return {format:'intent-blind.v1',instruction:intentGuide,labels:[...labels],entries};
}

export function checkJudgments(batch:Wiki.Payload,review:Wiki.Payload){
  check(review?.format==='intent-judgments.v1'&&review.batch_digest===digest(batch)
    &&review.decisions&&typeof review.decisions==='object'&&!Array.isArray(review.decisions),'模型复核的输入已变化');
  const remaining=new Set(Object.keys(review.decisions));
  for(const {key} of batch.entries){
    const x=review.decisions[key];
    check(remaining.delete(key)&&labels.includes(x?.intent)&&typeof x.note==='string'&&x.note.trim(),'缺少有效裁决与理由 '+key);
  }
  check(!remaining.size,'包含非选集表达');
}

export function evaluateIntents(corpus:Wiki.Payload,review:Wiki.Payload){
  const batch=maskIntents(corpus);
  checkJudgments(batch,review);
  const first=classifyIntents(corpus),extra=classifyIntents(corpus,screenIntents);
  const empty=()=>({total:0,design:0,product:0,uncertain:0});
  const semantic:Wiki.Payload={design:empty(),product:empty()},cascade=structuredClone(semantic);
  const byText=new Map<string,string>(batch.entries.map((x:Wiki.Payload)=>[x.text,review.decisions[x.key].intent]));
  const disagreements=[];
  for(const {id,truth,text} of corpus.items){
    const intent=byText.get(text)!,tier=extra.results[id];
    // A cheap alternative is to look at leads only. Count what that loses
    // separately from asking the model about every expression.
    const decision=tier==='blocked'?'design':tier==='review'?intent:'product';
    semantic[truth].total++;semantic[truth][intent]++;
    cascade[truth].total++;cascade[truth][decision]++;
    if(intent!==truth||decision!==truth)disagreements.push({id,truth,screen:tier,semantic:intent,cascade:decision});
  }
  return {corpus_digest:digest(corpus),first:intentCounts(corpus,first),screen:intentCounts(corpus,extra),
    semantic,cascade,disagreements};
}
