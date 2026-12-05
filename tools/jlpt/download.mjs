import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const dir=new URL('../../jlpt-source/',import.meta.url);
await fs.mkdir(dir,{recursive:true});
let pin;
try{pin=JSON.parse(await fs.readFile(new URL('source-lock.json',dir),'utf8'));}catch{
 const response=await fetch('https://api.github.com/repos/stephenmk/yomitan-jlpt-vocab/commits/main',{headers:{'User-Agent':'Kotoba-local-build'},signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error(`Source revision HTTP ${response.status}`);
 pin={commit:(await response.json()).sha,repository:'https://github.com/stephenmk/yomitan-jlpt-vocab',files:{}};
}
for(const file of ['README.md','LICENSE.txt','original_data/n5.csv','original_data/n4.csv','original_data/n3.csv','original_data/n2.csv','original_data/n1.csv']){
 const name=file.split('/').at(-1);const target=new URL(name,dir);
 let buffer;try{buffer=await fs.readFile(target);}catch{
 const response=await fetch(`https://raw.githubusercontent.com/stephenmk/yomitan-jlpt-vocab/${pin.commit}/${file}`,{signal:AbortSignal.timeout(45000)});
 if(!response.ok)throw new Error(`Download ${file} HTTP ${response.status}`);
 buffer=Buffer.from(await response.arrayBuffer());await fs.writeFile(target,buffer);
 }
 const sha256=createHash('sha256').update(buffer).digest('hex');
 if(pin.files[name]&&pin.files[name].sha256!==sha256)throw new Error(`Checksum mismatch ${name}`);
 pin.files[name]={path:file,sha256,bytes:buffer.length};console.log(`${name}: ${buffer.length}`);
}
await fs.writeFile(new URL('source-lock.json',dir),JSON.stringify(pin,null,2));
await fs.writeFile(new URL('source-lock.json',import.meta.url),JSON.stringify(pin,null,2));
