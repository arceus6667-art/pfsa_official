import {cloud} from './pfsa-cloud';

export type WorkshopSlot={id:string;starts_at:string;capacity:number;available:number};
export type Workshop={id:string;slug:string;title:string;description:string;price:number;certificates:number;published:boolean;registration_open:boolean;whatsapp_url?:string|null;slots:WorkshopSlot[]};
export type WorkshopBooking={id:string;name:string;email:string;status:string;amount:number;created_at:string;expires_at:string;slot_id:string;workshop_id:string;phone?:string;city?:string;country?:string;motivation?:string;cf_payment_id?:string|null;cf_order_id?:string;confirmed_at?:string|null;whatsapp_url?:string|null;workshop_title?:string;starts_at?:string};
type WorkshopResponse={workshops:Workshop[];bookings:WorkshopBooking[];booking:WorkshopBooking;payments_ready:boolean;mode:'production'|'sandbox';count:number;payment_session_id:string;error?:string};
export const workshopTime=(date:string)=>new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'}).format(new Date(date));
export const workshopDate=(date:string)=>new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(date));
export async function workshopRequest(body:Record<string,unknown>,admin=false){
 const session=admin?(await cloud.auth.getSession()).data.session:null;
 if(admin&&!session)throw Error('Please sign in as an administrator.');
 const response=await fetch('https://rxiqubmkzqvspnzdasiz.supabase.co/functions/v1/pfsa-workshops',{method:'POST',headers:{'Content-Type':'application/json',apikey:'sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q',...(session?{Authorization:`Bearer ${session.access_token}`}:{})},body:JSON.stringify(body)});
 const data=await response.json() as WorkshopResponse;if(!response.ok)throw Error(data.error||'Unable to complete this request. Please try again.');return data;
}
type CheckoutWindow=Window&{Cashfree?:(options:{mode:'production'|'sandbox'})=>{checkout:(options:{paymentSessionId:string;redirectTarget:string})=>Promise<unknown>}};
let sdk:Promise<void>|undefined;
export async function openWorkshopCheckout(sessionId:string,mode:'production'|'sandbox'){
 const w=window as CheckoutWindow;
 if(!w.Cashfree){if(!sdk)sdk=new Promise<void>((resolve,reject)=>{const s=document.createElement('script');s.src='https://sdk.cashfree.com/js/v3/cashfree.js';s.async=true;s.onload=()=>resolve();s.onerror=()=>{sdk=undefined;s.remove();reject(Error('Cashfree could not load. Please check your connection and retry.'));};document.head.appendChild(s);});await sdk;}
 if(!w.Cashfree)throw Error('Cashfree checkout is unavailable. Please retry.');
 await w.Cashfree({mode}).checkout({paymentSessionId:sessionId,redirectTarget:'_self'});
}

