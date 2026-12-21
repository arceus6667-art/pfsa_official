import {cloud} from './pfsa-cloud';
export type Admission={id:string;kind:'internship'|'course';programme:string;name:string;email:string;amount:number|null;payment_status:string;review_status:string;created_at:string;batch_name:string|null;seat_expires_at:string|null;phone?:string;city?:string;country?:string;institution?:string;education?:string;message?:string;admin_notes?:string;cf_payment_id?:string;cf_order_id?:string};
export type AdmissionBatch={name:string;start_date:string;capacity:number;remaining:number;enrollment_open:boolean};
export type AdmissionCatalog={internships:{id:string;title:string}[];courses:{id:string;title:string}[];internship_fee:number;payments_ready:boolean;available_batch:AdmissionBatch;closed_batches:AdmissionBatch[]};
export async function admissionRequest(body:Record<string,unknown>,admin=false){
 const session=admin?(await cloud.auth.getSession()).data.session:null;
 if(admin&&!session)throw Error('Please sign in as an administrator.');
 const response=await fetch('https://rxiqubmkzqvspnzdasiz.supabase.co/functions/v1/pfsa-admissions',{method:'POST',headers:{'Content-Type':'application/json',apikey:'sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q',...(session?{Authorization:`Bearer ${session.access_token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to complete this request. Please retry.');return data as AdmissionCatalog&{application:Admission;applications:Admission[];count:number;payment_session_id?:string;mode:'production'};
}
