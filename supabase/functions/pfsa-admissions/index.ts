import {createClient} from 'npm:@supabase/supabase-js@2.119.0';
import {paidRecord,validSignature,cashfreePhone} from './payment.ts';
import {internships,courseOptions} from './catalog.ts';
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}});
const fail=(message:string,status=400):never=>{throw{safe:message,status};};
const trim=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(n=>n.toString(16).padStart(2,'0')).join('');
const client=()=>Deno.env.get('PFSA_CASHFREE_CLIENT_ID');const secret=()=>Deno.env.get('PFSA_CASHFREE_CLIENT_SECRET');
const ready=()=>!!client()&&!!secret()&&Deno.env.get('PFSA_CASHFREE_ENV')==='production';
async function cashfree(path:string,options:RequestInit={}){
 if(!ready())fail('Secure enrollment payments are temporarily unavailable. Please try again later.',503);
 const r=await fetch('https://api.cashfree.com/pg'+path,{...options,signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','x-client-id':client()!,'x-client-secret':secret()!,'x-api-version':'2026-01-01',...options.headers}});
 if(!r.ok)fail('Cashfree could not complete this request. Please retry; do not make another payment if an amount was debited.',502);
 return await r.json();
}
function safeApplication(r:Record<string,unknown>){
 return {id:r.id,kind:r.kind,programme:r.programme,name:r.name,email:r.email,amount:r.amount,payment_status:r.payment_status,review_status:r.review_status,created_at:r.created_at,paid_at:r.paid_at,batch_name:r.batch_name,seat_expires_at:r.seat_expires_at};
}
async function ownApplication(body:Record<string,unknown>){
 if(typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id)||typeof body.token!=='string'||body.token.length<60||body.token.length>100)fail('Your application reference is invalid.',403);
 const r=await service.from('pfsa_admission_requests').select('*').eq('id',body.id).eq('token_hash',await hash(body.token as string)).maybeSingle();if(r.error)throw r.error;
 if(!r.data)fail('This application could not be accessed. Use the original device or contact academy support.',403);return r.data;
}
async function reconcile(app:Record<string,unknown>,webhook=false){
 if(app.kind!=='internship'||app.payment_status==='verified'||(!app.payment_session_id&&!webhook))return app;
 const order=await cashfree('/orders/'+encodeURIComponent(String(app.cf_order_id)));
 if(order.order_status==='PAID'){
  const payments=await cashfree('/orders/'+encodeURIComponent(String(app.cf_order_id))+'/payments');
  const paid=paidRecord(order,payments,{cf_order_id:String(app.cf_order_id),amount:Number(app.amount)});
  if(!paid)fail('Payment reconciliation needs academy support. Do not pay again.',409);
  const r=await service.rpc('pfsa_native_admission_confirm',{provider_order:app.cf_order_id,provider_payment:String(paid.cf_payment_id),paid_amount:Number(paid.payment_amount),paid_currency:paid.payment_currency});if(r.error)throw r.error;
  const row=await service.from('pfsa_admission_requests').select('*').eq('id',app.id).single();if(row.error)throw row.error;return row.data;
 }
 return app;
}
async function admin(req:Request){
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');const r=await service.auth.getUser(token);
 if(r.error||!r.data.user)fail('Administrator sign-in required.',401);
 if(r.data.user.app_metadata?.pfsa_role!=='admin')fail('Administrator access required.',403);return r.data.user;
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return reply({error:'Method not allowed.'},405);
 try{
  if(Number(req.headers.get('content-length')||0)>18000)return reply({error:'Request is too large.'},413);
  const raw=await req.text();if(raw.length>18000)return reply({error:'Request is too large.'},413);
  if(new URL(req.url).pathname.endsWith('/webhook')){
   if(!ready())return reply({error:'Payment integration unavailable.'},503);
   if(!await validSignature(secret()!,req.headers.get('x-webhook-timestamp')||'',raw,req.headers.get('x-webhook-signature')||''))return reply({error:'Invalid webhook signature.'},401);
   const event=JSON.parse(raw),order=event?.data?.order?.order_id;
   if(typeof order==='string'&&/^pfsa_adm_[a-f0-9]{32}$/.test(order)){const r=await service.from('pfsa_admission_requests').select('*').eq('cf_order_id',order).maybeSingle();if(r.error)throw r.error;if(r.data)await reconcile(r.data,true);}
   return reply({received:true});
  }
  let b;try{b=JSON.parse(raw);}catch{return reply({error:'Enter valid request details.'},400);}if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'Enter valid request details.'},400);
  if(b.action==='catalog'){
   const r=await service.from('pfsa_native_enrollment_settings').select('internship_fee').eq('singleton',true).single();if(r.error)throw r.error;
   const seats=await service.rpc('pfsa_admission_availability');if(seats.error)throw seats.error;
   return reply({internships,courses:courseOptions,internship_fee:Number(r.data.internship_fee),payments_ready:ready(),...seats.data});
  }
  if(b.action==='admin-list'||b.action==='admin-review'){
   const actor=await admin(req);
   if(b.action==='admin-list'){
    let q=service.from('pfsa_admission_requests').select('id,kind,programme,name,email,phone,city,country,institution,education,message,amount,payment_status,review_status,admin_notes,cf_order_id,cf_payment_id,created_at,paid_at,reviewed_at,batch_name,seat_expires_at',{count:'exact'}).order('created_at',{ascending:false});
    if(['internship','course'].includes(b.kind))q=q.eq('kind',b.kind);
    const search=trim(b.search,100).replace(/[^\p{L}\p{N}@. +_-]/gu,'').replace(/[%_]/g,'');if(search)q=q.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
    const offset=Math.max(0,Math.min(100000,Math.floor(Number(b.offset)||0)));const r=await q.range(offset,offset+24);if(r.error)throw r.error;
    return reply({applications:r.data,count:r.count});
   }
   if(!['submitted','under_review','approved','rejected'].includes(b.status))fail('Choose a valid review status.');
   const found=await service.from('pfsa_admission_requests').select('id,kind,payment_status').eq('id',b.id).single();if(found.error)fail('Application not found.');
   if(b.status==='approved'&&found.data.kind==='internship'&&found.data.payment_status!=='verified')fail('Cashfree must verify the internship payment before approval.');
   const r=await service.from('pfsa_admission_requests').update({review_status:b.status,admin_notes:trim(b.notes||'',2000),reviewed_by:actor.id,reviewed_at:new Date().toISOString()}).eq('id',b.id);if(r.error)throw r.error;
   return reply({ok:true});
  }
  const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
  const key=typeof b.id==='string'&&/^[a-f0-9-]{36}$/.test(b.id)?b.id:'submit';const rate=await service.rpc('pfsa_workshop_rate',{fingerprint:await hash('admissions:'+ip+':'+key)});if(rate.error)throw rate.error;if(!rate.data)fail('Too many attempts. Please try again in ten minutes.',429);
  if(b.action==='submit'){
   if(b.website||b.accepted!==true||typeof b.token!=='string'||b.token.length<60||b.token.length>100||!['internship','course'].includes(b.kind))fail('Complete the required application details.');
   const options=b.kind==='internship'?internships:courseOptions;if(!options.some(p=>p.id===b.programme))fail('Select a valid programme.');
   const details={kind:b.kind,programme:b.programme,name:trim(b.name,120),email:trim(b.email,254).toLowerCase(),phone:trim(b.phone,20),city:trim(b.city,100),country:trim(b.country,100),institution:trim(b.institution||'',200),education:trim(b.education||'',200),message:trim(b.message||'',2000)};
   if(details.name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)||!/^\+?[\d\s()-]{8,20}$/.test(details.phone)||details.phone.replace(/\D/g,'').length<8||!details.city||!details.country)fail('Enter your name, valid email, phone number, city and country.');
   const r=await service.rpc('pfsa_native_admission_submit',{details,access_hash:await hash(b.token)});if(r.error)fail(r.error.message);
   return reply({application:safeApplication(r.data)});
  }
  if(b.action==='status'||b.action==='checkout'){
   let app=await ownApplication(b);if(ready())app=await reconcile(app);
   if(b.action==='status'||app.payment_status==='verified'||app.kind==='course')return reply({application:safeApplication(app)});
   if(app.review_status==='rejected')fail('This application has been closed. Contact academy support before making a payment.',409);
   if(!app.payment_session_id){
    const expiry=new Date(Date.parse(app.created_at)+7*86400000);if(expiry.getTime()<=Date.now()+15*60000)fail('This payment window has expired. Contact academy support before paying.',409);
    const order=await cashfree('/orders',{method:'POST',headers:{'x-idempotency-key':app.id},body:JSON.stringify({order_id:app.cf_order_id,order_amount:Number(app.amount),order_currency:'INR',order_expiry_time:expiry.toISOString(),customer_details:{customer_id:app.id,customer_name:app.name,customer_email:app.email,customer_phone:cashfreePhone(app.phone)},order_meta:{return_url:'https://prammanforensics.in/enroll?type=internship&payment=return',notify_url:Deno.env.get('SUPABASE_URL')+'/functions/v1/pfsa-admissions/webhook'},order_note:'Pramaan Digital Forensics Internship enrollment'})});
    if(order.order_id!==app.cf_order_id||!order.payment_session_id)fail('Unable to prepare secure checkout. Please retry.',502);
    const r=await service.from('pfsa_admission_requests').update({payment_session_id:order.payment_session_id}).eq('id',app.id).select('*').single();if(r.error)throw r.error;app=r.data;
   }
   return reply({payment_session_id:app.payment_session_id,mode:'production'});
  }
  return reply({error:'Unknown action.'},400);
 }catch(e){const error=e as{safe?:string;status?:number};return reply({error:error.safe||'Enrollment is temporarily unavailable. Please retry or contact academy support; no unverified payment has been approved.'},error.status||503);}
});
