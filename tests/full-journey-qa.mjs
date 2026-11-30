// Live API QA: disposable @example.invalid candidates only. Never makes payments or sends email.
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {createInterface} from 'node:readline/promises';
const io=createInterface({input:process.stdin,output:process.stdout});
const config=JSON.parse(await io.question('QA configuration on stdin: '));
const url='https://rxiqubmkzqvspnzdasiz.supabase.co',key='sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q';
const make=()=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const admin=make(),anon=make(),fixtures=[],uploads=[],results=[];
const temp='QA-Temporary-82!Blue',password='QA-Permanent-93!Green';
const domains=['computer-cyber','mobile','network','cloud','database','iot','legacy'];
const log=(name)=>{results.push({name,status:'PASS'});console.log('PASS '+name);};
const ok=async(p)=>{const r=await p;assert.ifError(r.error);return r.data;};
const invoke=async(c,b)=>{const r=await c.functions.invoke('pfsa-enrollment',{body:b});if(r.error){let msg=r.error.message;try{msg=(await r.error.context.json()).error||msg;}catch{}throw Error(msg);}return r.data;};
try{
 await ok(admin.auth.signInWithPassword({email:'admin@skillsetgoedutech.in',password:config.adminPassword}));
 for(let i=0;i<domains.length;i++){
  if(config.resume){const domain=domains[i],email=`full-qa-${config.run}-${domain}@example.invalid`,client=make();const signed=await ok(client.auth.signInWithPassword({email,password}));fixtures.push({id:signed.user.id,email,login_id:`Q${config.run.slice(-4)}${i}`,domain,client});continue;}
  const domain=domains[i],email=`full-qa-${config.run}-${domain}@example.invalid`,login_id=`Q${config.run.slice(-4)}${i}`;
  assert.equal(login_id.length,6);
  const payload={action:'provision',email,login_id,name:'Isolated QA '+domain,password:temp,programme:domain==='legacy'?'mobile':domain,batch:'A1/2026',status:'active',payment_confirmed:true,profile_validated:true,payment_reference:'SIMULATION-NO-TRANSACTION-'+config.run+'-'+i};
  const created=await invoke(admin,payload),client=make();fixtures.push({id:created.user_id,email,login_id,domain,client});
  console.log(JSON.stringify({fixture:created.user_id,email,login_id,domain}));
  const initial=await invoke(anon,{action:'login',identifier:login_id,password:temp});await ok(client.auth.setSession(initial.session));
  const locked=await ok(client.rpc('pfsa_access_status'));assert.equal(locked.must_change_password,true);assert.equal(locked.authorized,false);assert.equal((await ok(client.from('pfsa_records').select('id'))).length,0);
  await assert.rejects(()=>invoke(client,{action:'change-password',password:temp}),/different/);
  await invoke(client,{action:'change-password',password});await client.auth.signOut({scope:'local'});
  const permanent=await invoke(anon,{action:'login',identifier:login_id.toLowerCase(),password});await ok(client.auth.setSession(permanent.session));
  const access=await ok(client.rpc('pfsa_resolve_portal_access'));assert.equal(access.authorized,true);
  const profile=await ok(client.from('pfsa_profiles').select('*').single());assert.equal(profile.id,created.user_id);assert.equal(profile.name,payload.name);
  const application=await ok(client.from('pfsa_records').select('*').eq('kind','application').single());assert.equal(application.data.programme,payload.programme);
  await assert.rejects(()=>invoke(admin,payload));
 }
 log('7 isolated candidates provisioned; six-character IDs, first-password gate, secure password change, duplicate rejection and domain/profile mapping');
 console.log('FIXTURES_READY');if(!config.resume)await io.question('Apply isolated legacy/ended-batch fixture adjustments, then enter continue: ');
 for(const f of fixtures){
  if(config.securityOnly||(config.onlyLegacy&&f.domain!=='legacy'))continue;
  const c=f.client,domain=f.domain==='legacy'?'mobile':f.domain;
  const access=await ok(c.rpc('pfsa_resolve_portal_access'));assert.equal(access.authorized,true);assert.equal(access.account_class,f.domain==='legacy'?'LEGACY_USER':'PAID_ENROLLMENT_USER');
  const all=await ok(c.from('pfsa_records').select('*'));assert.ok(all.filter(r=>r.user_id&&r.user_id!==f.id).every(r=>['task','resource'].includes(r.kind)));
  const tasks=all.filter(r=>r.kind==='task'&&r.data.programme===domain);assert.equal(new Set(tasks.map(r=>Number(r.data.week))).size,4);
  const initialState=await ok(c.rpc('pfsa_certificate_state'));assert.equal(initialState.entitlements.included,f.domain!=='legacy');
  if(f.domain!=='legacy'){const buy=await c.rpc('pfsa_begin_certificate_checkout',{accept_terms:true});assert.ok(buy.error);}
  for(let week=1;week<=4;week++){
   const path=`${f.id}/full-qa-${config.run}/week-${week}.txt`;await ok(c.storage.from('pfsa-files').upload(path,new Blob([`Synthetic task evidence ${domain}, week ${week}. Isolated system QA; not real academic work.`],{type:'text/plain'})));uploads.push({client:c,path});
   const existing=all.find(r=>r.kind==='submission'&&Number(r.data.week)===week);const submitted=existing||await ok(c.from('pfsa_records').insert({kind:'submission',user_id:f.id,data:{programme:domain,week,status:'submitted',description:'Isolated synthetic QA assignment.',path,filename:`week-${week}.txt`}}).select().single());
   const before=await c.rpc('pfsa_admin_approve_completion',{candidate:f.id,domain_id:domain,review_note:'Candidate cannot approve'});assert.ok(before.error);
   await ok(admin.from('pfsa_records').update({data:{...submitted.data,status:'reviewed',marks:80+week,feedback:'Isolated administrator assessment feedback.'}}).eq('id',submitted.id).select().single());
   const feedback=await ok(c.from('pfsa_records').select('data').eq('id',submitted.id).single());assert.equal(feedback.data.marks,80+week);
   const signed=await ok(c.storage.from('pfsa-files').createSignedUrl(path,60));assert.equal((await fetch(signed.signedUrl)).status,200);
   const other=fixtures.find(x=>x.id!==f.id).client;assert.ok((await other.storage.from('pfsa-files').createSignedUrl(path,60)).error);
  }
  const state=await ok(c.rpc('pfsa_certificate_state'));assert.equal(state.submitted,4);assert.equal(state.reviewed,4);
  if(f.domain==='legacy'){const order=initialState.checkout||await ok(c.rpc('pfsa_begin_certificate_checkout',{accept_terms:true}));const repeat=await c.rpc('pfsa_begin_certificate_checkout',{accept_terms:true});assert.ok(repeat.error||repeat.data.id===order.id);assert.equal(order.amount,500);assert.equal(order.status,'pending');assert.match(order.payment_url,/payments\.cashfree\.com/);const invalid=await admin.rpc('pfsa_admin_verify_cashfree',{candidate:f.id,provider_order_id:'QA-NO-TRANSACTION',provider_payment_id:'QA-NO-TRANSACTION',paid_amount:500,paid_currency:'INR',registered_payer_email:f.email,record_checked:false,review_note:'Synthetic negative verification test'});assert.ok(invalid.error);}
  await ok(admin.rpc('pfsa_admin_approve_completion',{candidate:f.id,domain_id:domain,review_note:'Isolated QA completion approval after four assessed submissions.'}));
  if(f.domain!=='legacy'){
   const docs=await ok(c.from('pfsa_records').select('*').eq('kind','document'));assert.ok(docs.some(d=>d.data.type==='Certificate of Completion'));assert.ok(docs.some(d=>d.data.type==='Letter of Recommendation'));
   const ids=docs.map(d=>d.id).sort();await ok(admin.rpc('pfsa_admin_approve_completion',{candidate:f.id,domain_id:domain,review_note:'Repeat isolated QA approval to test idempotence.'}));assert.deepEqual((await ok(c.from('pfsa_records').select('id').eq('kind','document'))).map(d=>d.id).sort(),ids);
   for(const d of docs){assert.equal(d.user_id,f.id);assert.equal(d.data.programme,domain);assert.equal(d.data.candidate,'Isolated QA '+f.domain);}
  }
  const restored=make();const session=await ok(c.auth.getSession());await ok(restored.auth.setSession(session.session));assert.equal((await ok(restored.rpc('pfsa_resolve_portal_access'))).authorized,true);await restored.auth.dispose();
  log(`${f.domain}: four tasks, protected uploads/downloads, assessment feedback, 100% submissions, completion approval and document entitlement/idempotency`);
 }
 const student=fixtures[0].client;
 assert.ok((await student.functions.invoke('pfsa-enrollment',{body:{action:'provision'}})).error);
 const escalation=await student.from('pfsa_enrollments').update({account_class:'LEGACY_USER'}).eq('user_id',fixtures[0].id).select();assert.ok(escalation.error||!escalation.data.length);assert.equal((await ok(student.rpc('pfsa_resolve_portal_access'))).account_class,'PAID_ENROLLMENT_USER');
 const denied=await anon.from('pfsa_records').select('id');assert.ok(denied.error||denied.data.length===0);
 const signup=await anon.auth.signUp({email:`unregistered-${config.run}@example.invalid`,password});assert.ok(signup.error);assert.equal(signup.data.user,null);
 const unsafe=await student.storage.from('pfsa-files').upload(fixtures[0].id+'/bad.exe',new Blob(['MZ synthetic forbidden extension'],{type:'application/octet-stream'}));if(!unsafe.error)await student.storage.from('pfsa-files').remove([fixtures[0].id+'/bad.exe']);assert.ok(unsafe.error,'Backend allowed executable upload');
 log('Unauthorized signup, role escalation, cross-user files, anonymous records and forbidden upload are blocked');
 console.log('JOURNEY_TESTS_COMPLETE');await io.question('Browser and community tests may use these accounts. Enter finish to sign out: ');
}finally{
 for(const u of uploads){const r=await u.client.storage.from('pfsa-files').remove([u.path]);if(r.error)console.log('CLEANUP_UPLOAD '+u.path);}
 await Promise.allSettled([admin,...fixtures.map(f=>f.client)].map(c=>c.auth.signOut({scope:'local'})));
 await Promise.allSettled([admin,anon,...fixtures.map(f=>f.client)].map(c=>c.auth.dispose()));
 console.log('CLEANUP_FIXTURES '+JSON.stringify(fixtures.map(({id,email,login_id,domain})=>({id,email,login_id,domain}))));io.close();
}
