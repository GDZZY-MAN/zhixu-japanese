import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {parseCsv} from '../lexicon/csv.mjs';
import {openZip} from '../lexicon/zip.mjs';
import {normalizeKana,normalizeWritten,extractRecord,selectStudyEntry} from '../lexicon/extract.mjs';
const legacyPath='tools/jlpt/legacy-words.json';
if(!fs.existsSync(legacyPath))fs.copyFileSync('dist/data/words.json',legacyPath);
const old=JSON.parse(fs.readFileSync(legacyPath,'utf8'));
const lock=JSON.parse(fs.readFileSync('jlpt-source/source-lock.json','utf8'));
const exact=new Map(old.map(w=>[`${normalizeWritten(w.written)}\0${normalizeKana(w.kana)}`,w]));
const wanted=new Map();
for(const level of ['n5','n4','n3','n2','n1'])for(const row of parseCsv(fs.readFileSync(`jlpt-source/${level}.csv`,'utf8'))){
 const key=`${row.jmdict_seq}\0${normalizeKana(row.kana)}`;
 if(!wanted.has(key))wanted.set(key,{seq:String(row.jmdict_seq),kana:row.kana,written:row.kanji||row.kana,levels:[],rows:[]});
 const item=wanted.get(key);if(!item.levels.includes(level))item.levels.push(level);item.rows.push(row);
}
const candidates=new Map();
for(const bank of openZip('lexicon-source/jitendex-zh.zip').filter(x=>/^term_bank_\d+\.json$/.test(x.name))){
 for(const row of JSON.parse(bank.read().toString('utf8'))){
  const key=`${row[6]}\0${normalizeKana(row[1]||row[0])}`;if(!wanted.has(key))continue;
  const entry=extractRecord(row);if(!entry.meanings.length)continue;
  const item=wanted.get(key);entry.matchScore=normalizeWritten(entry.written)===normalizeWritten(item.written)?100:90;
  if(!candidates.has(key))candidates.set(key,[]);candidates.get(key).push(entry);
 }
}
const words=[],omitted=[],used=new Set();
for(const [key,item] of wanted){
 const selected=selectStudyEntry(candidates.get(key)||[]);
 let prior=old.find(w=>normalizeKana(w.kana)===normalizeKana(item.kana)&&(w.lexicalSource?.entryIds||w.lexicalSource?.upstreamMatch?.entryIds||[]).includes(item.seq));
 if(!prior){
  const fallback=exact.get(`${normalizeWritten(item.written)}\0${normalizeKana(item.kana)}`);
  const ids=fallback?.lexicalSource?.entryIds??fallback?.lexicalSource?.upstreamMatch?.entryIds??[];
  const compatibleEditorial=fallback?.lexicalSource?.dictionary==='本项目编写或校订'&&selected&&fallback.meanings.some(a=>selected.meanings.some(b=>a.includes(b)||b.includes(a)));
  if(fallback&&(ids.includes(item.seq)||compatibleEditorial))prior=fallback;
 }
 if(prior&&used.has(prior.id))prior=null;
 const meaning=prior?.meanings?.length?prior.meanings:selected?.meanings;
 const example=prior?.example?.ja?prior.example:selected?.example;
 if(!meaning?.length||!example?.ja||!example?.zh){omitted.push({written:item.written,kana:item.kana,levels:item.levels,reason:!meaning?.length?'missing-verified-Chinese-gloss':'missing-bilingual-example'});continue;}
 const id=prior?.id??`jlpt-${createHash('sha256').update(key).digest('hex').slice(0,16)}`;
 used.add(id);
 const written=prior?.written??selected.matchedWritten??item.written;
 words.push({...prior,id,written,kana:prior?.kana??item.kana,readings:prior?.readings??[item.kana],variants:prior?.variants??[written,item.written,item.kana],jlpt:item.levels[0],levels:item.levels,core:undefined,sourceFlags:[],meanings:meaning,pos:prior?.pos||selected?.pos||'词语',example,
 source:{title:'Jonathan Waller JLPT 社区分级词表',url:`https://github.com/stephenmk/yomitan-jlpt-vocab/blob/${lock.commit}/original_data/${item.levels[0]}.csv`,jmdictId:item.seq,levels:item.levels},
 lexicalSource:prior?.lexicalSource??{dictionary:'Jitendex 日中辞典社区本地化',url:'https://github.com/greyindex/jitendex-yomitan-zh/releases/tag/v2026.08.11-zh.4',entryIds:[item.seq],license:'CC-BY-SA-4.0'}});
}
words.sort((a,b)=>Number(b.jlpt.slice(1))-Number(a.jlpt.slice(1))||a.kana.localeCompare(b.kana,'ja'));
for(const word of words)if(word.source.jmdictId==='1000430'){
 word.meanings=['那个；嗯（犹豫、思考时的停顿语）'];word.pos='感叹词';
 word.lexicalSource={dictionary:'本项目编写或校订',license:'CC-BY-SA-4.0',upstreamMatch:word.lexicalSource};
}
fs.writeFileSync('dist/data/words.json',JSON.stringify(words));
fs.writeFileSync('dist/data/words-source.json',JSON.stringify(words.map(({id,kana,written,readings,variants,levels,jlpt,source})=>({id,kana,written,readings,variants,levels,jlpt,source}))));
const counts=Object.fromEntries(['n5','n4','n3','n2','n1'].map(l=>[l,words.filter(w=>w.levels.includes(l)).length]));
const report={commit:lock.commit,total:words.length,counts,referenceEntries:wanted.size,omitted:omitted.length,note:'收录已具备中文释义、双语例句和明确 JMdict/读音匹配的学习词条；社区推定分级，非官方固定考纲。',omittedEntries:omitted};
fs.writeFileSync('tools/jlpt/coverage.json',JSON.stringify(report,null,2));
const attribution=JSON.parse(fs.readFileSync('dist/data/attribution.json','utf8'));
attribution.curriculum={type:'JLPT',levels:['N5','N4','N3','N2','N1'],counts,total:words.length,referenceEntries:wanted.size,excludedIncompleteEntries:omitted.length,official:false};
attribution.sources=attribution.sources.filter(s=>!s.title?.includes('Jonathan Waller'));
attribution.sources.push({title:'Jonathan Waller / stephenmk JLPT 社区分级',url:lock.repository,commit:lock.commit,license:'CC-BY-SA-4.0',note:report.note});
attribution.notices=attribution.notices.filter(n=>!n.includes('大纲'));attribution.notices.unshift(report.note);
attribution.coverage={total:words.length,definitions:words.length,examples:words.length};
attribution.editorialExamples=words.filter(w=>w.example.source==='本项目编写').length;
attribution.editorialMeanings=words.filter(w=>w.lexicalSource.dictionary==='本项目编写或校订').length;
fs.copyFileSync('jlpt-source/LICENSE.txt','dist/data/licenses/jlpt-LICENSE.txt');
fs.copyFileSync('jlpt-source/README.md','dist/data/licenses/jlpt-README.md');
attribution.licenseFiles=[...new Set([...attribution.licenseFiles,'data/licenses/jlpt-LICENSE.txt','data/licenses/jlpt-README.md'])];
fs.writeFileSync('dist/data/attribution.json',JSON.stringify(attribution,null,2));
fs.writeFileSync('dist/data/lexicon-attribution.json',JSON.stringify(attribution,null,2));
console.log(JSON.stringify({words:words.length,counts,referenceEntries:wanted.size,omitted:omitted.length,reused:words.filter(w=>w.id.startsWith('cjt-')).length}));
