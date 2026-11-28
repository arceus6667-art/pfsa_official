import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
const url='https://rxiqubmkzqvspnzdasiz.supabase.co',key='sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q';
const client=()=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const admin=client();
try{
 const login=await admin.auth.signInWithPassword({email:'admin@skillsetgoedutech.in',password:process.env.PFSA_TEST_ADMIN_PASSWORD});assert.ifError(login.error);
 for(const kind of ['paid','legacy']){
  const email=`certificate-ui-${kind}@example.invalid`,login_id=`certificate-ui-${kind}`,temp='QA-Cert-Temporary82!';
  const r=await admin.functions.invoke('pfsa-enrollment',{body:{action:'provision',email,login_id,name:'Certificate UI '+kind,password:temp,programme:'mobile',batch:'A1/2026',status:'active',payment_confirmed:true,profile_validated:true,payment_reference:'TEST-ONLY-NO-REAL-PAYMENT-'+kind}});
  if(r.error){let msg=r.error.message;try{msg=(await r.error.context.json()).error;}catch{}throw Error(msg);}const id=r.data.user_id;console.log(JSON.stringify({kind,id,email,login_id}));
  const student=client();assert.ifError((await student.auth.signInWithPassword({email,password:temp})).error);
  const changed=await student.functions.invoke('pfsa-enrollment',{body:{action:'change-password',password:'QA-Cert-Permanent93!'}});assert.ifError(changed.error);await student.auth.signOut({scope:'local'});
 }
}finally{await admin.auth.signOut({scope:'local'});}
