import type * as Wiki from '../shared/knowledge.ts';
// Consumer acceptance probes. Expected outcomes live here, never in retrieval code.
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {sampleWiki} from './wiki-samples.ts';
import {withWiki} from '../service/wiki-client.ts';

const {values:{port}}=parseArgs({options:{port:{type:'string'}}});
const isolated=port?null:await sampleWiki();
const checks:Wiki.Payload[]=[];
const calls:Record<string,number>={};
try {
  await withWiki(Number(port??isolated!.port),undefined,async(client,tools)=>{
    const call=(name:string,params?:Wiki.Payload)=>{
      calls[name]=(calls[name]??0)+1;
      return client(name,params);
    };
    const list=await call('wiki_list_baselines',{history:true,limit:20});
    assert.deepEqual(tools.map(t=>t.name),['wiki_list_baselines','wiki_browse','wiki_search','wiki_read','wiki_related']);
    const baseline=(id:string,purpose?:string)=>{
      const ref=list.results.find((v:Wiki.Payload)=>v.library_id===id&&(!purpose||v.purpose===purpose));
      assert.ok(ref,'需要本机示例 '+id+' 的 '+(purpose??'已发布版本')+'。请检查示例产物。');
      return ref;
    };
    function session(b:Wiki.Payload) {
      const {library_id,build_id,snapshot_id}=b;
      const read=async(tool:string,args?:Wiki.Payload):Promise<Wiki.Payload & {results:Wiki.Payload[]}>=>{
        const r=await call('wiki_'+tool,{library_id,build_id,...args});
        assert.deepEqual([r.library_id,r.build_id,r.snapshot_id],[library_id,build_id,snapshot_id]);
        assert.equal(r.runtime_observed,false);
        if(!b.purpose)assert.ok(r.warning);
        for(const row of r.results){
          if(row.reader)assert.ok(row.reader.includes('/read/'+library_id+'/'+build_id+'#'));
          assert.ok(!row.path,'不能将源码路径混入消费端');
        }
        return r;
      };
      const search=async (term:string)=>{
        const r=await read('search',{terms:[term],kind:'feature',limit:5});
        assert.equal(r.status,'ok',term);
        return r.results[0];
      };
      const facts=async(id:string,field?:string)=>{
        const r=await read('read',{id,section:'rules',field,limit:20});
        assert.ok(r.total>0,library_id+' '+id+' 未找到规则 '+field);
        return r.results;
      };
      const verify=(label:string,ids:string[],details:string[])=>{
        assert.ok(ids.length&&ids.every(Boolean));
        checks.push({label,library_id,build_id,snapshot_id,format:b.format,ids,details});
      };
      const overview=async (id:string)=>(await read('read',{id})).results[0];
      const allSteps=async (id:string)=>{
        const steps=[];
        let start=1;
        do{
          const page=await read('read',{id,section:'steps',limit:2,start});
          steps.push(...page.results);
          start=page.next_start;
        }while(start);
        assert.equal(new Set(steps.map(x=>x.step_id)).size,steps.length);
        return steps;
      };
      return {search,read,facts,verify,overview,allSteps};
    }
    {
      const {search,read,facts,verify,overview}=session(baseline('conduit'));
      const direct=await read('search',{terms:['新建文章']});
      assert.ok(direct.groups.detail&&direct.detail_hint);
      assert.ok(direct.terms.some((t:Wiki.Payload)=>t.expanded&&t.count>0));
      assert.ok(direct.results.every((x:Wiki.Payload)=>x.kind!=='detail'));
      const detail=await read('search',{terms:['新建文章'],kind:'detail'});
      assert.equal(detail.total,direct.groups.detail);
      assert.equal(detail.results[0].id,direct.detail_hint.id);
      const field=await read('search',{terms:['文章摘要']});
      assert.ok(field.results.some((x:Wiki.Payload)=>x.type==='rules'));
      const c=await search('新建文章');
      assert.equal(c.title,'New Article');
      const links=await read('related',{id:c.id,limit:10});
      const edit=links.results.find((x:Wiki.Payload)=>x.title==='Edit Article');
      assert.ok(edit);
      const shared=edit.paths.find((p:Wiki.Payload)=>p.kind==='shared_form');
      assert.ok(shared);
      const rule=async (id:string)=>(await facts(id,'description')).find((r:Wiki.Payload)=>r.layer==='接口契约');
      const a=await rule(c.id),b=await rule(edit.id);
      assert.ok(a&&b);
      assert.equal(a.field.required,true);
      assert.equal(b.field.required,false);
      assert.ok(a.reader.endsWith('/api')&&b.reader.endsWith('/api')&&a.reader!==b.reader);
      const j=await read('related',{relation:'journeys',id:c.id});
      const flow=await overview(j.results[0].id);
      assert.equal(flow.id,direct.results.find((x:Wiki.Payload)=>x.kind==='journey')!.id);
      assert.ok(flow.available_sections.includes('steps')&&flow.gaps.length&&!flow.steps);
      const branch=flow.outline.find((s:Wiki.Payload)=>s.next.length>1);
      const step=await read('read',{id:flow.id,section:'steps',step_id:branch.step_id});
      assert.equal(step.total,1);
      assert.ok(step.results[0].carry.includes('article.slug'));
      assert.deepEqual(step.results[0].next.map((n:Wiki.Payload)=>n.to_step),branch.next);
      const bad=await read('read',{id:flow.id,step_id:'no-such-step'});
      assert.ok(bad.status==='not_found'&&bad.available_steps.includes(branch.step_id));
      assert.equal((await overview(a.id)).effect,a.effect);
      const miss=await read('search',{terms:['没有这个能力_xyz40981']});
      assert.equal(miss.status,'not_found');
      verify('新建和编辑文章的摘要约束',[a.id,b.id,shared.via],[a.effect,b.effect,shared.reason]);
    }
    {
      const old=list.results.find((v:Wiki.Payload)=>v.library_id==='petclinic-general'&&!v.purpose);
      assert.ok(old,'缺少 Petclinic 静态示例');
      const {search,read,verify,overview}=session(old);
      const directory=await read('browse');
      assert.equal(directory.counts.journey,0);
      const objects=await read('search',{kind:'object',terms:['就诊']});
      const add=objects.results.find((x:Wiki.Payload)=>x.summary.includes('Add Visit'));
      const edit=objects.results.find((x:Wiki.Payload)=>x.summary.includes('Edit Visit'));
      assert.ok(add&&edit);
      assert.ok(add.id!==edit.id&&add.title===edit.title);
      assert.ok(add.entry!==edit.entry&&add.summary.includes(add.entry)&&edit.summary.includes(edit.entry));
      const obj=await overview(add.id);
      assert.ok(obj.counts.actions>0&&obj.operation_count===0&&obj.gaps.length);
      assert.equal((await read('related',{id:add.id,relation:'operations'})).status,'no_facts');
      assert.ok((await read('related',{id:add.id,relation:'features'})).results.some((x:Wiki.Payload)=>x.title==='Add Visit'));
      const page=await read('browse',{kind:'object',limit:1});
      const next=await read('browse',{kind:'object',limit:1,start:page.next_start});
      assert.notEqual(next.results[0].id,page.results[0].id);
      verify('同名就诊对象与缺少读写依据',[add.id,edit.id],[add.summary,edit.summary,obj.interpretation]);
      const c=await search('新增就诊');
      const actions=await read('read',{id:c.id,section:'actions'});
      const submit=actions.results.find((b:Wiki.Payload)=>b.action.includes('点击 Add Visit'));
      assert.ok(submit);
      assert.ok(submit.observations.some((o:Wiki.Observation)=>o.what.includes('/owners/:id')));
      assert.ok(submit.reader.endsWith('#'+submit.id));
      assert.ok(submit.gaps.length);
      const j=await read('related',{relation:'journeys',id:c.id});
      assert.equal(j.status,'not_collected');
      verify('已知提交后的导航，仍缺少完整回查旅程',[c.id,submit.id],[c.title,submit.observations[0].what,j.status]);
    }
    if(!isolated)return;
    {
      const {search,read,facts,verify,overview,allSteps}=session(baseline('petclinic-general','existing_product_behavior'));
      const c=await search('登记就诊');
      const action=await read('read',{id:c.id,section:'actions'});
      const submit=action.results.find((x:Wiki.Payload)=>x.action.includes('点击 Add Visit'));
      assert.ok(submit);
      const interfaces=await read('read',{id:submit.id,section:'interfaces'});
      assert.ok(interfaces.results.some((x:Wiki.Payload)=>x.operation.includes('POST')));
      const fields=await facts(c.id,'description');
      assert.ok(fields.some((r:Wiki.Payload)=>r.subject==='Description'));
      assert.ok(fields.some((r:Wiki.Payload)=>r.subject==='VisitFields'));
      const flows=await read('related',{relation:'journeys',id:c.id});
      const j=await overview(flows.results[0].id);
      assert.equal(j.readback.method,'indirect');
      j.steps=await allSteps(j.id);
      assert.equal(j.step_count,j.steps.length);
      assert.match(j.readback.limitation,/无法唯一/);
      assert.ok(j.steps.some((s:Wiki.Step)=>s.next.some((n:Wiki.Payload)=>n.exception)));
      const impact=await read('related',{id:c.id,relation:'causes'});
      const link=impact.results.find((x:Wiki.Payload)=>x.read.behavior_id===j.steps.find((s:Wiki.Step)=>s.step_id===j.readback.observe).behavior_id);
      assert.ok(link);
      assert.ok(link.except&&link.when);
      const data=await read('read',{id:link.write.behavior_id,section:'data'});
      assert.ok(data.total);
      verify('就诊描述、失败分支和间接回查',[...fields.map((x:Wiki.Payload)=>x.id),j.id,link.id],
        [fields.map((x:Wiki.Payload)=>x.subject).join(' / '),j.readback.limitation,link.except]);
    }
    for(const [lib,term,field,expect,flow] of [
      ['appointments','取消预约','取消生效',/按预约 id 删除.*未见.*回滚/,'从可管理的预约'],
      ['linkding','新增收藏','同址新增',/保留原 id.*归档状态/,'从相同网址'],
      ['fider','标记重复建议','标重时补票',/已投原帖.*不重复.*不允许投票/,'指定原帖']
    ] as const) {
      const {search,read,facts,verify}=session(baseline(lib));
      const c=await search(term);
      const rules=await facts(c.id,field);
      const rule=rules.find((r:Wiki.Payload)=>expect.test(r.effect));
      assert.ok(rule,lib+' '+term+' 缺少预期规则');
      let page=await read('related',{relation:'journeys',id:c.id,limit:10});
      let j=page.results.find((x:Wiki.Payload)=>x.title.includes(flow));
      while(!j&&page.truncated) {
        page=await read('related',{relation:'journeys',id:c.id,start:page.next_start,limit:10});
        j=page.results.find((x:Wiki.Payload)=>x.title.includes(flow));
      }
      assert.ok(j,lib+' '+term+' 缺少相关旅程');
      verify(term,[rule.id,j.id],[c.title,rule.effect,j.title]);
    }
  });
  console.log(JSON.stringify({mode:isolated?'isolated':'published',calls,checks},null,2));
} finally {await isolated?.close();}
