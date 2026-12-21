// Reads an existing administrator test session from stdin. Never writes credentials, creates payment orders or sends emails.
import assert from 'node:assert/strict';
if(process.stdin.isTTY)process.stdin.setRawMode(true);
process.stdin.resume();
console.log('Ready for administrator session on hidden stdin.');
const input=await new Promise(resolve=>{let buffer='';process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>{buffer+=chunk;const end=buffer.search(/[\r\n]/);if(end>=0)resolve(buffer.slice(0,end));});});
const {access_token}=JSON.parse(input);
const base='https://rxiqubmkzqvspnzdasiz.supabase.co';
async function request(body,admin=false,path=''){
 const response=await fetch(base+'/functions/v1/pfsa-workshops'+path,{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json',...(admin?{Authorization:'Bearer '+access_token}:{})},body:typeof body==='string'?body:JSON.stringify(body)});
 return {status:response.status,data:await response.json()};
}
const catalog=await request({action:'catalog'});assert.equal(catalog.status,200);assert.equal(catalog.data.payments_ready,true);assert.equal(catalog.data.mode,'production');
const live=catalog.data.workshops.find(w=>w.slug==='master-autopsy-with-ai');assert.equal(live.price,99);assert.equal(live.slots.length,4);assert(live.slots.every(s=>s.capacity===40));assert(!('whatsapp_url' in live));
assert.equal((await request({action:'admin-list'})).status,401);
assert.equal((await request('{invalid-json')).status,400);
assert.equal((await request({action:'status',id:crypto.randomUUID(),token:'invalid'.repeat(12)})).status,403);
assert.equal((await request({data:{order:{order_id:'pfsa_ws_'+'a'.repeat(32)}}},false,'/webhook')).status,401);
const invalid=await request({action:'register',accepted:true,token:crypto.randomUUID()+crypto.randomUUID(),workshop_id:live.id,slot_id:live.slots[0].id,name:'QA',email:'invalid',phone:'+919000000001',city:'Test',country:'Test'});assert.equal(invalid.status,400);
const listing=await request({action:'admin-list',offset:0},true);assert.equal(listing.status,200);assert(Array.isArray(listing.data.bookings));
const bookingToken=crypto.randomUUID()+crypto.randomUUID();
const bookingDetails={action:'register',accepted:true,token:bookingToken,workshop_id:live.id,slot_id:live.slots[0].id,name:'Isolated Workshop API QA',email:'workshop-api-qa-'+crypto.randomUUID()+'@example.invalid',phone:'+919000000001',city:'Synthetic test','country':'Test','motivation':'Isolated API test only; no payment or attendance.',amount:1};
const registered=await request(bookingDetails);assert.equal(registered.status,200);const bookingId=registered.data.booking.id;
console.log(JSON.stringify({booking_fixture_id:bookingId,booking_fixture_email:bookingDetails.email}));
assert.equal(Number(registered.data.booking.amount),99);assert.equal(registered.data.booking.whatsapp_url,null);
const repeated=await request(bookingDetails);assert.equal(repeated.status,200);assert.equal(repeated.data.booking.id,bookingId);
const ownStatus=await request({action:'status',id:bookingId,token:bookingToken});assert.equal(ownStatus.status,200);assert.equal(ownStatus.data.booking.status,'pending');
assert.equal((await request({action:'status',id:bookingId,token:crypto.randomUUID()+crypto.randomUUID()})).status,403);
const draft={slug:'qa-workshop-'+crypto.randomUUID().slice(0,8),title:'Isolated workshop QA draft',description:'Synthetic unpublished test workshop. No candidates, payments or emails.',price:99,certificates:2,published:false,registration_open:false,whatsapp_url:'https://chat.whatsapp.com/IsolatedFixtureOnly',slots:[{starts_at:'2030-12-27T10:00:00+05:30',capacity:40}]};
const created=await request({action:'admin-save',workshop:draft},true);assert.equal(created.status,200);const fixtureId=created.data.id;
try{
 const saved=await request({action:'admin-list',workshop_id:fixtureId},true);assert.equal(saved.status,200);const own=saved.data.workshops.find(w=>w.id===fixtureId);assert.equal(own.whatsapp_url,draft.whatsapp_url);assert.equal(own.slots[0].capacity,40);
 const updated=await request({action:'admin-save',workshop:{...draft,id:fixtureId,title:'Isolated workshop QA edited',slots:own.slots}},true);assert.equal(updated.status,200);
 assert(!(await request({action:'catalog'})).data.workshops.some(w=>w.id===fixtureId));
 console.log(JSON.stringify({passed:['public catalog and INR 99','four 40-seat slots','production credential probe','anonymous admin denial','invalid request rejection','private booking denial','forged webhook rejection','invalid registration rejection','valid registration and recovery','registration retry idempotence','client price tampering ignored','booking token isolation','administrator listing','administrator draft creation and editing','private WhatsApp link excluded','draft hidden from public'],fixture_id:fixtureId,fixture_slug:draft.slug,booking_fixture_id:bookingId}));
}catch(error){console.log(JSON.stringify({fixture_id:fixtureId,fixture_slug:draft.slug,error:String(error)}));process.exitCode=1;}
process.stdin.destroy();

