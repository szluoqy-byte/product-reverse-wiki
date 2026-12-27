// No reference, review decision, or missed-knowledge data is read here.
import {paths,checkProtocol,sampleTrial} from './experiment.ts';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sample} from './samples.ts';
import {replay} from './recorded.ts';
import {verifyFreeze} from '../src/trial.ts';
import {digest} from '../src/source.ts';
import {progressFiles} from './progress.ts';
import {selectRecords} from '../src/assurance.ts';
import {exportReader} from './reader.ts';

const {source,config,out,name}=paths(process.argv[2]);
const first=await sample(name+'/project',name,{suite:'first'});
const seal=JSON.parse(readFileSync(join(source,'freeze.json'),'utf8'));
const {result,trial,profiles,stages}=await replay(config,source,out,seal.trial.revisions.length);
if(result.previews[0]!==first.build_id) throw Error('初次构建与重放首轮不一致');
verifyFreeze(seal,trial);
const discovery=JSON.parse(readFileSync(join(source,'discovery.json'),'utf8'));
const sampleList=sampleTrial(stages,seal.sample);
checkProtocol(source,seal,sampleList);
if(digest(discovery)!==seal.discovery_digest||digest(sampleList)!==seal.sample.digest)
  throw Error('分工清单或抽查样本与封存不符');
if(seal.outputs){
  const selection=selectRecords(stages.at(-1)!,seal.outputs.limit);
  if(digest(selection)!==seal.outputs.digest)throw Error('末版知识抽样和封存不符');
  writeFileSync(join(out,'record-sample.json'),JSON.stringify(selection,null,2)+'\n');
}
const summary={trial,profiles,rounds:result.rounds};
const {data,text}=progressFiles(stages,result.rounds);
writeFileSync(join(out,'progress.json'),JSON.stringify(data,null,2)+'\n');
writeFileSync(join(out,'progress.md'),text);
writeFileSync(join(out,'trial.json'),JSON.stringify(summary,null,2)+'\n');
writeFileSync(join(out,'sample.json'),JSON.stringify(sampleList,null,2)+'\n');
const {reader}=exportReader(out,stages.at(-1)!);
console.log(JSON.stringify({verified:true,preview:result.preview,wiki:result.wiki,reader,
  suite:result.directory,progress:join(out,'progress.md'),profiles},null,2));
