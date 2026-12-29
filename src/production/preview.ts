import type {Review} from '../../shared/domain.ts'
import type {Bundle,Project} from '../../shared/knowledge.ts'
import {build,loadBuild} from '../build.ts'
import {summarizeRevision} from '../revise.ts'
import {produce,type ProductionEngine,type ProductionInput} from './index.ts'

// Only this adapter can write previews. The engine cannot publish or choose
// the user's baseline. All consumers continue reading ordinary product.v1 builds.
export async function runProduction(file:string|Project,out:string,input:ProductionInput,engine:ProductionEngine=produce,
  comparison?:{build:string;edits:number[]}){
  if(typeof file!=='string'&&file!==input.project)throw Error('预览与解析必须使用同一快照')
  // Verify the original preview before spending requests on earlier drafts.
  const final=comparison&&loadBuild(out,comparison.build,{project:input.project,checkPages:true})
  const last=comparison?.edits.findLastIndex(n=>n>0)??-1
  if(final&&(last<0||final.knowledge.snapshot_id!==input.project.snapshot.snapshot_id))throw Error('终稿与复查任务不匹配')
  const previews:string[]=[],reviews:Review[]=[]
  let previous:Bundle|undefined,reused=false
  function accept(current:Bundle,round:number,edits:number){
    if(previous){
      const {before,after,cleared,raised,remaining}=summarizeRevision(previous,current)
      reviews.push({round,edits,before,after,cleared:cleared.length,raised:raised.length,remaining:remaining.length})
    }
    if(previous?.knowledge.build_id!==current.knowledge.build_id)previews.push(current.knowledge.build_id)
    previous=current
  }
  for await(const {round,edits,candidates} of engine(input)){
    if(candidates?.format!=='product.v1'||candidates.plan?.snapshot_id!==input.project.snapshot.snapshot_id)
      throw Error('引擎必须交付当前快照的 product.v1 候选知识')
    const same=previous&&round>0&&!edits
    const result=same?null:await build(file,out,{candidates,previewOnly:true})
    if(result)reused=result.reused
    accept(result?loadBuild(out,result.build_id,{project:input.project,checkPages:true}):previous!,round,edits)
  }
  if(!previews.length)throw Error('引擎未交付可预览的产品知识')
  if(comparison&&final){
    for(let i=last;i<comparison.edits.length;i++)accept(final,i+1,comparison.edits[i])
  }
  return {previews,reviews,reused}
}
