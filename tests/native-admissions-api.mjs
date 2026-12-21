import assert from 'node:assert/strict';
if(process.stdin.isTTY)process.stdin.setRawMode(true);process.stdin.resume();console.log('Ready for administrator session on hidden stdin.');
const input=await new Promise(resolve=>{let buffer='';process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>{buffer+=chunk;const end=buffer.search(/[\r\n]/);if(end>=0)resolve(buffer.slice(0,end));});});
const {access_token}=JSON.parse(input);const base='https://rxiqubmkzqvspnzdasiz.supabase.co';
async function request(body,admin=false,path=''){const r=await fetch(base+'/functions/v1/pfsa-admissions'+path,{method:'POST',signal:AbortSignal.timeout(25000),headers:{'Content-Type':'application/json',...(admin?{Authorization:'Bearer '+access_token}:{})},body:typeof body==='string'?body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
const c=await request({action:'catalog'});assert.equal(c.status,200);assert.equal(c.data.internship_fee,1000);assert.equal(c.data.internships.length,6);assert.equal(c.data.courses.length,3);assert.equal(c.data.payments_ready,true);
assert.equal((await request({action:'admin-list'})).status,401);assert.equal((await request('{bad')).status,400);assert.equal((await request({data:{order:{order_id:'pfsa_adm_'+'a'.repeat(32)}}},false,'/webhook')).status,401);
const fixtures=[];
for(const kind of ['course','internship']){
 const token=crypto.randomUUID()+crypto.randomUUID(),body={action:'submit',kind,programme:kind==='course'?c.data.courses[0].id:'mobile',name:'Isolated Native API QA',email:'native-api-qa-'+crypto.randomUUID()+'@example.invalid',phone:'+919000000001',city:'Synthetic QA',country:'Test',accepted:true,token,amount:1};
 assert.equal((await request({...body,email:'invalid'})).status,400);const r=await request(body);assert.equal(r.status,200,JSON.stringify(r.data));const a=r.data.application;fixtures.push(a.id);console.log(JSON.stringify({fixture_id:a.id,kind}));
 assert.equal(a.amount,kind==='internship'?1000:null);assert.equal(a.payment_status,kind==='internship'?'pending':'not_required');assert(!('token_hash' in a));assert(!('cf_order_id' in a));
 assert.equal((await request(body)).data.application.id,a.id);assert.equal((await request({...body,token:crypto.randomUUID()+crypto.randomUUID()})).status,400);
 assert.equal((await request({action:'status',id:a.id,token})).status,200);assert.equal((await request({action:'status',id:a.id,token:'a'.repeat(64)})).status,403);
 const list=await request({action:'admin-list',search:body.email},true);assert.equal(list.status,200);assert(list.data.applications.some(x=>x.id===a.id));
 if(kind==='course'){const check=await request({action:'checkout',id:a.id,token});assert.equal(check.status,200);assert(!check.data.payment_session_id);assert.equal((await request({action:'admin-review',id:a.id,status:'under_review',notes:'Isolated QA only.'},true)).status,200);assert.equal((await request({action:'status',id:a.id,token})).data.application.review_status,'under_review');}
 else assert.equal((await request({action:'admin-review',id:a.id,status:'approved'},true)).status,400);
}
console.log(JSON.stringify({passed:'Catalog, six domains, course submission without payment, internship INR 1000, validation, retry idempotence, duplicate prevention, capability isolation, admin listing/review, unpaid approval denial, forged webhook rejection; no payment order or email sent.',fixtures}));process.stdin.destroy();
