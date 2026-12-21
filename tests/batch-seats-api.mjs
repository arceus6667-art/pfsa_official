import assert from 'node:assert/strict';
const url='https://rxiqubmkzqvspnzdasiz.supabase.co/functions/v1/pfsa-admissions';
async function req(body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});return {status:r.status,data:await r.json()};}
const first=await req({action:'catalog'});assert.equal(first.status,200);assert.equal(first.data.available_batch.capacity,25);assert(first.data.available_batch.remaining>0&&first.data.available_batch.remaining<=25);
const token=crypto.randomUUID()+crypto.randomUUID(),details={action:'submit',kind:'internship',programme:'mobile',name:'Isolated Seat API QA',email:'seat-api-qa-'+crypto.randomUUID()+'@example.invalid',phone:'+919000000001',city:'Synthetic Test',country:'Test',accepted:true,token};
const saved=await req(details);assert.equal(saved.status,200,JSON.stringify(saved.data));const app=saved.data.application;console.log(JSON.stringify({fixture_id:app.id,fixture_email:details.email}));
assert.equal(app.batch_name,first.data.available_batch.name);assert(app.seat_expires_at);assert.equal((await req(details)).data.application.id,app.id);
const status=await req({action:'status',id:app.id,token});assert.equal(status.status,200);assert.equal(status.data.application.batch_name,app.batch_name);assert(!('token_hash' in status.data.application));assert.equal((await req({action:'status',id:app.id,token:'f'.repeat(64)})).status,403);
const after=await req({action:'catalog'});assert.equal(after.data.available_batch.remaining,first.data.available_batch.remaining-1);
console.log(JSON.stringify({passed:'Live seat count, application assignment, seat deadline, retry idempotence, status recovery and capability isolation. No checkout, payment or email.',fixture_id:app.id}));
