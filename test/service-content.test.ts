import test from 'node:test';
import assert from 'node:assert/strict';
import type {Index,ProductStatement} from '../shared/knowledge.ts';
import type {Candidates} from '../service/wiki-discovery.ts';
import {sourceHints} from '../service/wiki-provenance.ts';
import {jointSearch} from '../service/wiki-joint.ts';
import {jointV1} from '../experiments/knowledge-bench/versions/joint-v1.ts';

function corpus(){
  const index:Index=new Map(),statements:ProductStatement[]=[];
  const meta={basis:'inferred',gaps:[],evidence_ids:['src']};
  const action=(id:string,title:string,after:string)=>{
    const [capability_id,context_id,object_id]=['feature.','context.','object.'].map(k=>k+id);
    const evidence_ids=['src.'+id];
    index.set(capability_id,{type:'capabilities',row:{...meta,id:capability_id,name:title}});
    index.set(context_id,{type:'contexts',row:{...meta,id:context_id,actor:'operator'}});
    index.set(object_id,{type:'objects',row:{...meta,id:object_id,name:id}});
    index.set(id,{type:'behaviors',row:{...meta,id,capability_id,context_id,object_id,action:title,after,evidence_ids}});
    statements.push({id:'n.'+id,type:'A',body:title+' '+after,record_ids:[capability_id,context_id,id],evidence_ids});
    return index.get(id)!.row;
  };
  const input=(terms:string[],sources:Candidates['sources']=[],hidden=''):Candidates=>({
    terms,sources,index,statements,ordered:[],limit:4,allowed:id=>index.has(id)&&hidden!==id
  });
  return {index,action,input,statements};
}

test('A feedback match returns the full action and branches without changing ranked IDs',()=>{
  const {action,input,statements}=corpus();
  const job=action('job','交接','提交后询问是否继续，继续进入下一页，取消回到列表');
  job.observations=[{where:'窗口',when:'继续',what:'进入下一页'},{where:'窗口',when:'取消',what:'回到列表'},
    {where:'窗口',when:'过期',what:'重新登记'}];
  statements.push({id:'n.2',type:'F',body:'确认弹窗 交接',record_ids:['job'],evidence_ids:job.evidence_ids});
  const q=input(['确认弹窗']);
  const before=jointV1(q),after=jointSearch(q);
  assert.deepEqual(after.map(h=>h.id),before.map(h=>h.id));
  assert.equal(before.find(h=>h.id==='job')?.preview?.summary,'确认弹窗 交接');
  assert.equal(after.find(h=>h.id==='job')?.preview?.summary,job.after+'\n过期 → 重新登记');
  // A filtered parent cannot leak its action body into the remaining quote.
  assert.ok(!JSON.stringify(jointSearch(input(['确认弹窗'],[],'feature.job'))).includes('回到列表'));
});

test('An oversized result falls back to complete feedback clauses and never joins different actions',()=>{
  const {action,input}=corpus();
  const a=action('first','受理申请','信息'.repeat(200));
  a.observations=[{where:'受理页',when:'通过',what:'进入办理'},{where:'受理页',when:'拒绝',what:'返回申请'}];
  action('second','另一申请','另一条记录不得拼入');
  const hits=jointSearch(input(['受理申请']));
  const body=hits.find(h=>h.id==='feature.first')!.preview!.summary;
  assert.equal(body,'通过 → 进入办理\n拒绝 → 返回申请');
  a.observations[1].what='细节'.repeat(180);
  assert.equal(jointSearch(input(['受理申请'])).find(h=>h.id==='feature.first')?.preview?.summary,undefined);
});

const src=(id:string,path:string,anchor='',repo='r')=>({id:'src.'+id,repo,path,anchor});
test('Source hints are confined to the published inputs and never disclose source anchors',()=>{
  const {statements,action,input}=corpus();
  action('a','Open editor','Open editor and select a draft');
  action('b','Rotate draft','Rotate draft and store settings');
  action('c','Show notifications','Notify on change');
  const sources=[src('a','ui/Editor.jsx','"../model/notes"'),src('b','ui/Editor.jsx'),src('c','lib/model/notes.py')];
  const links=sourceHints(statements,sources);
  assert.equal([...links('a')].find(x=>x.id==='b')?.by,'same_file');
  assert.equal([...links('c')].find(x=>x.id==='a')?.by,'file_reference');
  const items=jointSearch(input(['Open editor','draft options'],sources));
  assert.ok(!JSON.stringify(items).includes('model/notes'));
  assert.ok(!items.some(h=>h.refs&&'from_id'in h.refs));
  const filtered=sourceHints(statements.slice(1),sources);
  assert.deepEqual([...filtered('c')],[]);
  const cross=sourceHints(statements,[sources[0],src('b','ui/Editor.jsx','','r2'),src('c','lib/model/notes.py','','r2')]);
  assert.deepEqual([...cross('a')],[]);
  const ambiguous=sourceHints(statements,[...sources,src('other','data/model/notes.rb')]);
  assert.deepEqual([...ambiguous('c')],[]);
});

test('High fanout files, path prefixes, unquoted paths and lone names cannot create source hints',()=>{
  const {action,statements}=corpus();
  for(let i=0;i<20;i++)action('id'+i,'record '+i,'value');
  const broad=sourceHints(statements,statements.map((_,i)=>src('id'+i,'shared/api.proto')));
  assert.deepEqual([...broad('id0')],[]);
  const unrelated=sourceHints(statements,[src('id0','a/b.ts','model/notes "notes" "model/notebook"'),
    src('id1','x/model/notes.py')]);
  assert.deepEqual([...unrelated('id0')],[]);
});

test('Conditions and effects stay together when rule labels repeat',()=>{
  const {input,index,statements}=corpus();
  const subject='主题',layer='工作台',when='当天有记录',effect='工作台显示记录编号';
  index.set('r',{type:'rules',row:{id:'r',subject,layer,when,effect,basis:'inferred',evidence_ids:['s'],gaps:[]}});
  statements.push({id:'s',type:'R',body:subject+layer+when+effect,record_ids:['r'],evidence_ids:['s']});
  const result=jointSearch(input([subject]));
  assert.equal(result[0].preview?.summary,when+' · '+effect);
});

test('A literal operation variant needs the whole subject and a visible binding',()=>{
  for(const [request,word,other] of [
    ['创建预约','添加预约','添加申请'],['create class','add class','add classroom']
  ]){
    const {action,input}=corpus();
    action('known','catalog','catalog is open');
    action('found',word,word+' · exact procedure');
    action('other',other,'unrelated');
    const terms=[request,'catalog'];
    const hits=jointSearch(input(terms));
    assert.ok(hits.some(h=>h.id==='found'&&h.matches.some(m=>m.by==='operation_variant'&&m.term===request)));
    assert.ok(!hits.some(h=>h.id==='other'));
    assert.ok(!JSON.stringify(jointSearch(input(terms,[],'feature.found'))).includes('exact procedure'));
    assert.ok(!JSON.stringify(jointSearch(input(['catalog','/create/class']))).includes('exact procedure'));
  }
});

test('A compound query keeps leading hits and exposes a bounded complementary outcome',()=>{
  const {action,input}=corpus();
  for(let i=0;i<9;i++)action('a'+i,'查询会场信息 '+i,'查询会场信息，查看会场属性');
  const feedback='会场信息未填写时返回申请页，已填写时可登记并显示编号';
  action('branch','登记场地',feedback);
  const args=input(['查询会场','会场信息']);
  const hits=jointSearch(args);
  const heads=hits.filter(x=>x.type==='capabilities').slice(0,4);
  const details=hits.filter(x=>x.type==='behaviors').slice(0,4);
  assert.deepEqual(heads.slice(0,3).map(x=>x.id),['feature.a0','feature.a1','feature.a2']);
  assert.deepEqual(jointSearch(args),hits);
  const body=new Set<string>();
  for(const page of [heads,details]){
    let total=0;
    for(const h of page){
      const previews=h.preview?.nearby??[];
      assert.ok(previews.length<=2);
      for(const item of previews){
        assert.ok(!body.has(item.body));
        body.add(item.body);
        total+=JSON.stringify(item).length;
      }
      if(h.preview?.summary)body.add(h.preview.summary);
    }
    assert.ok(total<=520);
  }
  assert.ok(body.has(feedback));
  assert.ok(!JSON.stringify(jointSearch(input(args.terms,[],'branch'))).includes(feedback));
});

test('Object lists stay with their owner and an exact ID still bypasses page reranking',()=>{
  const {action,index,input,statements}=corpus();
  for(let i=0;i<8;i++)action('r'+i,'检索航线 '+i,'检索航线与目的地信息');
  const body='航线图包含航线、承运方、城市、始发地、目的地、时间、班次、航站楼、里程、有效状态等信息';
  index.set('atlas',{type:'objects',row:{id:'atlas',name:'航线图',attributes:['始发地','目的地'],
    basis:'inferred',gaps:[],evidence_ids:['source']}});
  statements.push({type:'O',id:'n.atlas',record_ids:['atlas'],body,evidence_ids:['source']});
  const q=input(['检索航线','目的地信息']);
  const hits=jointSearch(q);
  const seen=[...hits.filter(h=>h.type!=='behaviors').slice(0,4),...hits.filter(h=>h.type==='behaviors').slice(0,4)];
  assert.ok(JSON.stringify(seen).includes(body));
  assert.ok(!JSON.stringify(jointSearch(input(q.terms,[],'atlas'))).includes(body));
  const exact={id:'atlas',title:'航线图',type:'objects',matches:[{term:'atlas',by:'id'}],rank:0,position:0};
  const pinned=jointSearch({...q,ordered:[exact],terms:['atlas']});
  assert.equal(pinned[0].id,'atlas');
  assert.equal(pinned[0].preview,undefined);
});
