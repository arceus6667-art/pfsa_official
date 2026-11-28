import {createClient} from 'npm:@supabase/supabase-js@2.119.0';
const url=Deno.env.get('SUPABASE_URL')!;
const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const strong=(p:unknown)=>typeof p==='string'&&p.length>=12&&p.length<=128&&/[a-z]/.test(p)&&/[A-Z]/.test(p)&&/[0-9]/.test(p)&&/[^A-Za-z0-9]/.test(p);
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const b=await req.json();
  if(b.action==='login'){
   const identifier=String(b.identifier||'').trim();
   if(identifier.length>254||typeof b.password!=='string'||b.password.length>128)return reply({error:'Invalid User ID or password.'},401);
   const key=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identifier.toLowerCase()));
   const fingerprint=Array.from(new Uint8Array(key)).map(n=>n.toString(16).padStart(2,'0')).join('');
   const rate=await service.rpc('pfsa_login_attempt',{fingerprint});
   if(rate.error)return reply({error:'Sign-in is temporarily unavailable.'},503);
   if(!rate.data)return reply({error:'Too many attempts. Please try again in ten minutes.'},429);
   const found=await service.rpc('pfsa_resolve_login',{identifier});
   if(found.error)return reply({error:'Sign-in is temporarily unavailable.'},503);
   const email=found.data||'unassigned-user@invalid.example';
   const client=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
   const result=await client.auth.signInWithPassword({email,password:b.password});
   if(result.error||!result.data.session)return reply({error:'Invalid User ID or password.'},401);
   return reply({session:result.data.session});
  }
  const token=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');
  const checked=await service.auth.getUser(token);
  if(checked.error||!checked.data.user)return reply({error:'Sign in first.'},401);
  const actor=checked.data.user;
  if(b.action==='change-password'){
   if(!strong(b.password))return reply({error:'Use 12–128 characters with uppercase, lowercase, a number and a symbol.'},400);
   const account=await service.from('pfsa_enrollments').select('must_change_password').eq('user_id',actor.id).maybeSingle();
   if(account.error||!account.data?.must_change_password)return reply({error:'No initial password change is pending.'},400);
   // Verify the proposed password is different from the temporary password.
   const probe=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
   const same=await probe.auth.signInWithPassword({email:actor.email!,password:b.password});
   if(same.data.session){await probe.auth.signOut({scope:'local'});return reply({error:'Choose a password different from your temporary password.'},400);}
   const changed=await service.auth.admin.updateUserById(actor.id,{password:b.password});
   if(changed.error)return reply({error:'Unable to save your new password. Please try again.'},400);
   const finished=await service.from('pfsa_enrollments').update({must_change_password:false}).eq('user_id',actor.id);
   if(finished.error)return reply({error:'Your password was saved. Contact staff to release the first-login restriction.'},500);
   return reply({ok:true});
  }
  if(actor.app_metadata.pfsa_role!=='admin')return reply({error:'Administrator access required.'},403);
  if(b.action==='provision'){
   if(!strong(b.password))return reply({error:'Use a temporary password of 12–128 characters with uppercase, lowercase, a number and a symbol.'},400);
   const details={login_id:String(b.login_id||'').trim(),name:String(b.name||'').trim(),programme:b.programme,batch:b.batch,status:b.status,payment_confirmed:b.payment_confirmed===true,profile_validated:b.profile_validated===true,payment_reference:String(b.payment_reference||'').trim()};
   const email=String(b.email||'').trim().toLowerCase();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:'Enter a valid email address.'},400);
   const reservation=crypto.randomUUID();
   const reserved=await service.rpc('pfsa_reserve_enrollment',{token:reservation,email_address:email,details,administrator:actor.id});
   if(reserved.error)return reply({error:reserved.error.message},400);
   const created=await service.auth.admin.createUser({id:reservation,email,password:b.password,email_confirm:true,user_metadata:{name:details.name}});
   if(created.error)return reply({error:'Account could not be created. Check that the email and User ID are not already assigned, then try again. No existing account has been changed.'},400);
   return reply({ok:true,user_id:created.data.user.id,login_id:details.login_id});
  }
  if(b.action==='update-status'){
   if(!['active','pending','suspended'].includes(b.status))return reply({error:'Invalid enrollment status.'},400);
   if(b.user_id===actor.id)return reply({error:'You cannot change your own administrator access.'},400);
   const target=await service.auth.admin.getUserById(b.user_id);
   if(target.error||target.data.user.app_metadata.pfsa_role==='admin')return reply({error:'Select a student account.'},400);
   const changed=await service.from('pfsa_enrollments').update({enrollment_status:b.status}).eq('user_id',b.user_id).select('user_id').single();
   if(changed.error)return reply({error:'Unable to update enrollment.'},400);
   return reply({ok:true});
  }
  return reply({error:'Unknown action.'},400);
 }catch{return reply({error:'Unable to process this request.'},400);}
});
