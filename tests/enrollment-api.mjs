import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
const url='https://rxiqubmkzqvspnzdasiz.supabase.co',key='sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q';
const client=()=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const admin=client(),student=client(),anon=client();
const temp='QA-Temporary-82!Blue',password='QA-Permanent-93!Green',suffix=Date.now();
const email=`pfsa-enrollment-qa-${suffix}@example.invalid`,login_id=`qa-enroll-${suffix}`;
let fixture;
async function invoke(c,body){const r=await c.functions.invoke('pfsa-enrollment',{body});if(r.error){let message=r.error.message;try{message=(await r.error.context.json()).error||message;}catch{}throw Error(message);}return r.data;}
try{
 const signed=await admin.auth.signInWithPassword({email:'admin@skillsetgoedutech.in',password:process.env.PFSA_TEST_ADMIN_PASSWORD});assert.ifError(signed.error);assert.equal(signed.data.user.app_metadata.pfsa_role,'admin');
 const created=await invoke(admin,{action:'provision',email,login_id,name:'Disposable Enrollment QA',password:temp,programme:'mobile',batch:'A2/2026',status:'active',payment_confirmed:true,profile_validated:true,payment_reference:'QA-NO-REAL-PAYMENT'});fixture=created.user_id;console.log(JSON.stringify({fixture_id:fixture,email,login_id}));
 const initial=await invoke(anon,{action:'login',identifier:login_id,password:temp});assert.ok(initial.session.access_token);assert.ifError((await student.auth.setSession(initial.session)).error);
 const before=await student.rpc('pfsa_access_status');assert.ifError(before.error);assert.equal(before.data.must_change_password,true);assert.equal(before.data.authorized,false);
 const locked=await student.from('pfsa_records').select('id');assert.ifError(locked.error);assert.equal(locked.data.length,0);
 const forbidden=await student.functions.invoke('pfsa-enrollment',{body:{action:'provision'}});assert.ok(forbidden.error);
 await assert.rejects(()=>invoke(student,{action:'change-password',password:temp}),/different/);
 await invoke(student,{action:'change-password',password});await student.auth.signOut({scope:'local'});
 const next=await invoke(anon,{action:'login',identifier:login_id.toUpperCase(),password});assert.ifError((await student.auth.setSession(next.session)).error);
 const access=await student.rpc('pfsa_access_status');assert.equal(access.data.authorized,true);assert.equal(access.data.must_change_password,false);assert.equal(access.data.account_class,'PAID_ENROLLMENT_USER');
 const profile=await student.from('pfsa_profiles').select('name,cohort').single();assert.ifError(profile.error);assert.equal(profile.data.cohort,'A2/2026');
 const app=await student.from('pfsa_records').select('*').eq('kind','application').single();assert.ifError(app.error);assert.equal(app.data.data.programme,'mobile');
 const elevated=await student.from('pfsa_enrollments').update({account_class:'LEGACY_USER'}).eq('user_id',fixture).select();assert.ok(elevated.error||!elevated.data?.length);
 const signup=await anon.auth.signUp({email:`unregistered-qa-${suffix}@example.invalid`,password});assert.ok(signup.error);assert.equal(signup.data.user,null);
 const retired=await student.rpc('pfsa_choose_start',{start_mode:'early',terms_accepted:true,transaction_reference:'QA',screenshot_path:''});assert.ok(retired.error);
 await invoke(admin,{action:'update-status',user_id:fixture,status:'suspended'});const suspended=await student.rpc('pfsa_access_status');assert.equal(suspended.data.authorized,false);
 const denied=await student.from('pfsa_records').select('id');assert.equal(denied.data.length,0);
 console.log('PASS: admin provisioning, User ID login, first-login data block, same-password rejection, password change, paid access, role protection, signup denial, retired early flow, suspension.');
}finally{
 await Promise.allSettled([student.auth.signOut({scope:'local'}),admin.auth.signOut({scope:'local'})]);
 if(fixture)console.log('CLEANUP_REQUIRED '+fixture+' '+email);
}
