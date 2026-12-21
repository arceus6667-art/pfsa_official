"use client";

import {useEffect,useState,type FormEvent} from 'react';

import {cloud} from '@/lib/pfsa-cloud';

import {enrollmentRequest} from '@/lib/enrollment';

import {AdminNativeAdmissions} from './admin-native-admissions';

import {type Admission} from '@/lib/native-admissions';

import {programmes} from '@/lib/pfsa-data';

import {generateCandidateId,generateTemporaryPassword} from '@/lib/provisioning-credentials';

type Enrollment={user_id:string;account_class:string;login_id:string|null;enrollment_status:string;must_change_password:boolean;created_at:string;name?:string;email?:string};

export function AdminEnrollment(){

 const [generatedId,setGeneratedId]=useState(''),[generatedPassword,setGeneratedPassword]=useState('');

 const [selected,setSelected]=useState<Admission|null>(null);

 const[batches,setBatches]=useState<string[]>([]),[accounts,setAccounts]=useState<Enrollment[]>([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[search,setSearch]=useState(''),[page,setPage]=useState(0),[reload,setReload]=useState(0);

 useEffect(()=>{let active=true;void(async()=>{const b=await cloud.from('pfsa_batches').select('name').order('start_date',{ascending:false});if(b.error)throw b.error;if(active){setBatches(b.data.map(x=>x.name));}})().catch(e=>setNotice(e.message));return()=>{active=false;};},[]);

 useEffect(()=>{let active=true;const timer=setTimeout(()=>{void(async()=>{let q=cloud.from('pfsa_enrollments').select('*').order('created_at',{ascending:false}).order('user_id').range(page*25,page*25+24);if(search.trim())q=q.ilike('login_id','%'+search.trim().replace(/[%_]/g,'')+'%');const{data,error}=await q;if(error)throw error;const profiles=await cloud.from('pfsa_profiles').select('id,name,email').in('id',data.map(x=>x.user_id));if(profiles.error)throw profiles.error;if(active)setAccounts(data.map(x=>({...x,...profiles.data.find(p=>p.id===x.user_id)})));})().catch(e=>setNotice(e.message));},200);return()=>{active=false;clearTimeout(timer);};},[search,page,reload]);

 async function perform(action:()=>Promise<unknown>,message:string){if(busy)return;setBusy(true);setNotice('');try{await action();setNotice(message);setReload(n=>n+1);}catch(e){setNotice(e instanceof Error?e.message:'Unable to save.');}finally{setBusy(false);}}

 async function provision(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget,f=new FormData(form),body:Record<string,unknown>={action:'provision'};for(const key of ['name','email','login_id','password','programme','batch','status','payment_reference'])body[key]=f.get(key);body.payment_confirmed=f.get('payment_confirmed')==='on';body.profile_validated=f.get('profile_validated')==='on';await perform(async()=>{const result=await enrollmentRequest(body);form.reset();setGeneratedId('');setGeneratedPassword('');return result;},'Paid account created. Email the User ID and temporary password securely to the validated student within 24 hours of payment confirmation and profile validation. A password change is required at first sign-in. This panel does not automatically email temporary passwords.');}

 async function generateCredentials(){await perform(async()=>{let candidate='';for(let attempt=0;attempt<10;attempt++){candidate=generateCandidateId();const {data,error}=await cloud.from('pfsa_enrollments').select('user_id').ilike('login_id',candidate).limit(1);if(error)throw error;if(!data.length){setGeneratedId(candidate);setGeneratedPassword(generateTemporaryPassword());return;}}throw Error('Unable to reserve a unique ID. Please retry.');},'Unique six-character User ID and secure temporary password generated. Copy the password before leaving this page; it is not stored here.');}

 return <section className="cloud-card"><h2>Enrollment &amp; access</h2><p>Existing students are classified as LEGACY_USER. Provision PAID_ENROLLMENT_USER accounts only after payment confirmation and profile validation. Existing learning and document records remain unchanged. Payments are processed through Cashfree Payments under Skill Set Go Edutech. Independently confirm the provider record; a screenshot or redirect alone is not verification. Email the Offer Letter and secure access credentials within 24 hours after payment confirmation and profile validation.</p><p role="status" aria-live="polite">{notice}</p><AdminNativeAdmissions onSelect={setSelected}/><details open><summary><b>Provision paid student account</b></summary><form key={selected?.id||"manual"} className="cloud-form" onSubmit={provision}><label>Full name<input name="name" defaultValue={selected?.name||""} required minLength={2} maxLength={120}/></label><label>Email address<input type="email" name="email" defaultValue={selected?.email||""} required autoComplete="off"/></label><button type="button" disabled={busy} onClick={()=>void generateCredentials()}>Generate User ID &amp; temporary password</button><label>User ID<input value={generatedId} onChange={e=>setGeneratedId(e.target.value)} name="login_id" required pattern="[A-Za-z0-9][A-Za-z0-9_.-]{2,63}" minLength={3} maxLength={64} autoCapitalize="none" autoComplete="off"/></label><label>Temporary password<input value={generatedPassword} onChange={e=>setGeneratedPassword(e.target.value)} type="text" name="password" required minLength={12} maxLength={128} autoComplete="new-password"/><small>Generated password is shown for secure handover. Include uppercase, lowercase, a number and a symbol. Share securely; passwords are not saved in this panel.</small></label><label>Internship domain<select name="programme" defaultValue={selected?.programme||""} required><option value="">Select a domain</option>{programmes.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label><label>Batch<select name="batch" required><option value="">Select a batch</option>{batches.map(b=><option key={b} value={b}>{b}{/^\d{2}\/20(2[7-9]|[3-9]\d)$/.test(b)?" · 25 candidates maximum":""}</option>)}</select></label><label>Enrollment status<select name="status" defaultValue="active"><option value="active">Active</option><option value="pending">Pending</option><option value="suspended">Suspended</option></select></label><label>Verified payment reference<input name="payment_reference" defaultValue={selected?.cf_payment_id||""} required maxLength={200}/></label><label><input type="checkbox" name="payment_confirmed" required/> I have independently confirmed the payment.</label><label><input type="checkbox" name="profile_validated" required/> I have validated this candidate’s profile and enrollment details.</label><button disabled={busy}>{busy?'Saving…':'Create paid student account'}</button></form></details><h3>Account classifications</h3><label>Search assigned User ID<input value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} placeholder="Enter a User ID"/></label><div style={{overflowX:'auto'}}><table><thead><tr><th>User ID / Account</th><th>Classification</th><th>Status</th><th>First login</th></tr></thead><tbody>{accounts.map(a=><tr key={a.user_id}><td><b>{a.name||a.login_id||'Existing email login'}</b><br/>{a.email}<br/><small>{a.login_id||'Email sign-in'} · {a.user_id}</small></td><td>{a.account_class}</td><td><select aria-label={'Enrollment status for '+(a.login_id||a.user_id)} value={a.enrollment_status} disabled={busy} onChange={e=>{const status=e.target.value;void perform(()=>enrollmentRequest({action:'update-status',user_id:a.user_id,status}),'Enrollment status saved.');}}><option value="active">Active</option><option value="pending">Pending</option><option value="suspended">Suspended</option></select></td><td>{a.must_change_password?'Password change required':'Ready'}</td></tr>)}</tbody></table></div><div style={{display:'flex',gap:16,alignItems:'center',marginTop:16}}><button disabled={busy||page===0} onClick={()=>setPage(n=>n-1)}>Previous</button><span>Page {page+1}</span><button disabled={busy||accounts.length<25} onClick={()=>setPage(n=>n+1)}>Next</button></div></section>;

}

