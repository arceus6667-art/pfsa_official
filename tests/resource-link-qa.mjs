import fs from 'node:fs/promises';
const guides=JSON.parse(await fs.readFile('lib/domain-guides.json','utf8'));
const reading=JSON.parse(await fs.readFile('lib/domain-reading.json','utf8'));
const items=[...guides.flatMap(g=>[{domain:g.programme,kind:'guide',url:'https://prammanforensics.in'+g.url},{domain:g.programme,kind:'dataset',url:'https://prammanforensics.in'+g.dataset}]),...Object.entries(reading).flatMap(([domain,books])=>books.map(b=>({domain,kind:b.kind,title:b.title,url:b.url})))];
const results=[];
for(let i=0;i<items.length;i+=5){await Promise.all(items.slice(i,i+5).map(async x=>{const start=performance.now();try{const r=await fetch(x.url,{signal:AbortSignal.timeout(25000)});const type=r.headers.get('content-type');const data=new Uint8Array(await r.arrayBuffer());results.push({...x,status:r.status,type,bytes:data.length,ms:Math.round(performance.now()-start),pdf:data[0]===37&&data[1]===80&&data[2]===68&&data[3]===70,finalUrl:r.url});}catch(e){results.push({...x,error:e.message});}}));}
await fs.writeFile(process.argv[2],JSON.stringify(results,null,2));console.log(JSON.stringify(results.map(({domain,kind,status,error,bytes,pdf})=>({domain,kind,status,error,bytes,pdf})),null,2));
