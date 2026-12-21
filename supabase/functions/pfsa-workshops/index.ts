import {createClient} from 'npm:@supabase/supabase-js@2.119.0';
import {paidRecord,validSignature,cashfreePhone} from './payment.ts';
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origin='https://prammanforensics.in';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}});
const clientId=()=>Deno.env.get('PFSA_CASHFREE_CLIENT_ID');const secret=()=>Deno.env.get('PFSA_CASHFREE_CLIENT_SECRET');
const environment=()=>Deno.env.get('PFSA_CASHFREE_ENV');
const configured=()=>!!clientId()&&!!secret()&&['production','sandbox'].includes(environment()||'');
let readinessCache:{checkedAt:number;ready:boolean}|undefined;
async function paymentsReady(){
 if(!configured()||environment()!=='production')return false;
 if(readinessCache&&Date.now()-readinessCache.checkedAt<60000)return readinessCache.ready;
 try{
  // Read-only credential probe: a nonexistent order must yield an authenticated 404, never create an order or charge.
  const r=await fetch('https://api.cashfree.com/pg/orders/pfsa_configuration_probe_no_order',{headers:{'x-api-version':'2026-01-01','x-client-id':clientId()!,'x-client-secret':secret()!},signal:AbortSignal.timeout(10000)});
  const ready=r.status===404;readinessCache={checkedAt:Date.now(),ready};return ready;
 }catch{return false;}
}
const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(n=>n.toString(16).padStart(2,'0')).join('');
const text=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
const fail=(message:string,status=400)=>{throw {safe:message,status};};
async function cf(path:string,options:RequestInit={}){
 if(!configured())fail('Secure workshop payments are not configured yet. Please check back shortly.',503);
 const response=await fetch((environment()==='sandbox'?'https://sandbox.cashfree.com/pg':'https://api.cashfree.com/pg')+path,{...options,signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','x-api-version':'2026-01-01','x-client-id':clientId()!,'x-client-secret':secret()!,...options.headers}});
 if(!response.ok)fail('Cashfree could not complete the request. No payment has been confirmed. Please retry or contact academy support.',502);
 return await response.json();
}
async function catalog(admin=false){
 const {data,error}=await service.rpc('pfsa_workshop_catalog',{include_private:admin});if(error)throw error;return data;
}
async function bookingFor(body:Record<string,unknown>){
 if(typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id)||typeof body.token!=='string'||body.token.length<60||body.token.length>100)fail('This booking link is invalid.',403);
 const {data,error}=await service.from('pfsa_workshop_bookings').select('*').eq('id',body.id).eq('token_hash',await hash(body.token as string)).maybeSingle();
 if(error)throw error;if(!data)fail('This booking could not be accessed. Use the original device or contact academy support.',403);return data;
}
async function publicBooking(b:Record<string,unknown>){
 const [{data:w,error:we},{data:s,error:se}]=await Promise.all([service.from('pfsa_workshops').select('title,whatsapp_url').eq('id',b.workshop_id).single(),service.from('pfsa_workshop_slots').select('starts_at').eq('id',b.slot_id).single()]);if(we||se)throw we||se;
 return {id:b.id,workshop_id:b.workshop_id,slot_id:b.slot_id,name:b.name,email:b.email,amount:b.amount,status:b.status==='pending'&&new Date(String(b.expires_at))<=new Date()?'expired':b.status,created_at:b.created_at,expires_at:b.expires_at,workshop_title:w.title,starts_at:s.starts_at,whatsapp_url:b.status==='confirmed'?w.whatsapp_url:null};
}
async function reconcile(b:Record<string,unknown>,fromWebhook=false){
 if(b.status==='confirmed'||b.status==='payment_review'||(!b.payment_session_id&&!fromWebhook))return b;
 const order=await cf('/orders/'+encodeURIComponent(String(b.cf_order_id)));
 if(order.order_status==='PAID'){
  const payments=await cf('/orders/'+encodeURIComponent(String(b.cf_order_id))+'/payments');
  const payment=paidRecord(order,payments,{cf_order_id:String(b.cf_order_id),amount:Number(b.amount)});
  if(!payment)fail('Cashfree payment details need reconciliation. Please contact academy support; do not pay again.',409);
  const {error}=await service.rpc('pfsa_workshop_confirm',{provider_order:b.cf_order_id,provider_payment:String(payment.cf_payment_id),paid_amount:Number(payment.payment_amount),paid_currency:payment.payment_currency});if(error)throw error;
  const r=await service.from('pfsa_workshop_bookings').select('*').eq('id',b.id).single();if(r.error)throw r.error;return r.data;
 }
 return b;
}
async function administrator(req:Request){
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');
 const {data,error}=await service.auth.getUser(token);if(error||!data.user)fail('Administrator sign-in required.',401);
 if(data.user.app_metadata?.pfsa_role!=='admin')fail('Administrator access required.',403);
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return json({error:'Method not allowed.'},405);
 try{
  if(Number(req.headers.get('content-length')||0)>16000) return json({error:'Request is too large.'},413);
  const raw=await req.text();if(raw.length>16000)return json({error:'Request is too large.'},413);
  if(new URL(req.url).pathname.endsWith('/webhook')){
   if(!configured())return json({error:'Payment integration not configured.'},503);
   if(!await validSignature(secret()!,req.headers.get('x-webhook-timestamp')||'',raw,req.headers.get('x-webhook-signature')||''))return json({error:'Invalid webhook signature.'},401);
   const event=JSON.parse(raw);const id=event?.data?.order?.order_id;
   if(typeof id!=='string'||!/^pfsa_ws_[a-f0-9]{32}$/.test(id))return json({received:true});
   const r=await service.from('pfsa_workshop_bookings').select('*').eq('cf_order_id',id).maybeSingle();if(r.error)throw r.error;
   if(r.data)await reconcile(r.data,true);return json({received:true});
  }
  let b;try{b=JSON.parse(raw);}catch{return json({error:'Enter valid request details.'},400);}if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'Enter valid request details.'},400);
  if(b.action==='catalog')return json({workshops:await catalog(),payments_ready:await paymentsReady(),mode:environment()||null});
  if(['admin-list','admin-save'].includes(b.action)){
   await administrator(req);
   if(b.action==='admin-list'){
    const search=text(b.search,120).replace(/[%_,()]/g,'');let query=service.from('pfsa_workshop_bookings').select('id,workshop_id,slot_id,name,email,phone,city,country,motivation,amount,status,cf_order_id,cf_payment_id,created_at,expires_at,confirmed_at',{count:'exact'}).order('created_at',{ascending:false});
    if(b.workshop_id)query=query.eq('workshop_id',b.workshop_id);if(search)query=query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
    const offset=Math.max(0,Math.min(100000,Number(b.offset)||0));const r=await query.range(offset,offset+24);if(r.error)throw r.error;
    return json({workshops:await catalog(true),bookings:r.data,count:r.count,payments_ready:await paymentsReady(),mode:environment()||null});
   }
   const d=b.workshop;
   if(!d||!Array.isArray(d.slots)||!d.slots.length||d.slots.length>12||!text(d.title,160)||!text(d.description,2000)||!/^[a-z0-9-]{3,100}$/.test(d.slug)||!Number.isFinite(Number(d.price))||Number(d.price)<1||Number(d.price)>100000||!Number.isInteger(Number(d.certificates))||Number(d.certificates)<0||Number(d.certificates)>10)fail('Enter valid workshop details and at least one session.');
   if(d.whatsapp_url&&!/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+(?:\?.*)?$/.test(d.whatsapp_url))fail('Use a valid WhatsApp group invite link.');
   for(const s of d.slots)if(!Number.isInteger(Number(s.capacity))||Number(s.capacity)<1||Number(s.capacity)>1000||!Number.isFinite(Date.parse(s.starts_at)))fail('Enter valid session dates and capacities.');
   const r=await service.rpc('pfsa_workshop_admin_save',{details:d});if(r.error)fail(r.error.message);return json({ok:true,id:r.data});
  }
  const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
  const bookingKey=['checkout','status'].includes(b.action)&&typeof b.id==='string'&&/^[a-f0-9-]{36}$/.test(b.id)?b.id:'registration';
  const rate=await service.rpc('pfsa_workshop_rate',{fingerprint:await hash('workshop:'+ip+':'+bookingKey)});if(rate.error)throw rate.error;if(!rate.data)fail('Too many requests. Please try again in ten minutes.',429);
  if(b.action==='register'){
   if(!await paymentsReady())fail('Secure workshop payments are not ready yet. Please check back shortly.',503);
   if(b.website||b.accepted!==true||typeof b.token!=='string'||b.token.length<60||b.token.length>100)fail('Please complete the registration details.');
   const details={workshop_id:b.workshop_id,slot_id:b.slot_id,name:text(b.name,120),email:text(b.email,254).toLowerCase(),phone:text(b.phone,20),city:text(b.city,100),country:text(b.country,100),motivation:text(b.motivation||'',1000)};
   if(details.name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)||!/^\+?[\d\s()-]{8,20}$/.test(details.phone)||details.phone.replace(/\D/g,'').length<8||!details.city||!details.country)fail('Enter your name, valid email, phone number, city and country.');
   const r=await service.rpc('pfsa_workshop_reserve',{details,access_hash:await hash(b.token)});if(r.error)fail(r.error.message);return json({booking:await publicBooking(r.data)});
  }
  if(b.action==='checkout'||b.action==='status'){
   let booking=await bookingFor(b);
   if(configured())booking=await reconcile(booking);
   if(b.action==='status'||booking.status==='confirmed'||booking.status==='payment_review')return json({booking:await publicBooking(booking)});
   if(booking.status!=='pending'||Date.parse(booking.expires_at)<=Date.now())fail('Your unpaid seat reservation has expired. Contact academy support to arrange another reservation.',409);
   if(!booking.payment_session_id){
    const expires=new Date(Date.parse(booking.expires_at)-5*60*1000);if(expires.getTime()<Date.now()+15*60*1000)fail('Your checkout window has elapsed. Please contact academy support before paying.',409);
    const order=await cf('/orders',{method:'POST',headers:{'x-idempotency-key':booking.id},body:JSON.stringify({order_id:booking.cf_order_id,order_amount:Number(booking.amount),order_currency:'INR',order_expiry_time:expires.toISOString(),customer_details:{customer_id:booking.id,customer_name:booking.name,customer_email:booking.email,customer_phone:cashfreePhone(booking.phone)},order_meta:{return_url:origin+'/workshops?payment=return',notify_url:Deno.env.get('SUPABASE_URL')+'/functions/v1/pfsa-workshops/webhook'},order_note:'Pramaan workshop registration'})});
    if(order.order_id!==booking.cf_order_id||!order.payment_session_id)fail('Cashfree checkout could not be prepared. Please retry.',502);
    const r=await service.from('pfsa_workshop_bookings').update({payment_session_id:order.payment_session_id}).eq('id',booking.id).select('*').single();if(r.error)throw r.error;booking=r.data;
   }
   return json({payment_session_id:booking.payment_session_id,mode:environment()});
  }
  return json({error:'Unknown action.'},400);
 }catch(e){const error=e as {safe?:string;status?:number};return json({error:error.safe||'Workshop service is temporarily unavailable. Please retry; no unverified payment has been approved.'},error.status||503);}
});

