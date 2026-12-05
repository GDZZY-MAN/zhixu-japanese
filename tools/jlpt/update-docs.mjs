import fs from 'node:fs';
const report=JSON.parse(fs.readFileSync('tools/jlpt/coverage.json','utf8'));
for(const file of ['README.md','tools/jlpt/README.md']){
 let text=fs.readFileSync(file,'utf8').replaceAll('7,115',report.total.toLocaleString('en-US')).replaceAll('734',String(report.omitted));
 for(const level of ['n5','n4','n3','n2','n1']){
  const label=level.toUpperCase(),count=report.counts[level].toLocaleString('en-US');
  text=text.replace(new RegExp('\\| '+label+' \\| [\\d,]+ \\|','g'),'| '+label+' | '+count+' |');
  text=text.replace(new RegExp(label+' [\\d,]+','g'),label+' '+count);
 }
 fs.writeFileSync(file,text);
}
