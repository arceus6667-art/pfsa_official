// Payment checks are shared with controlled tests. Never trust checkout redirects.
export function cashfreePhone(value:string){const digits=value.replace(/\D/g,'');return digits.length===12&&digits.startsWith('91')?digits.slice(2):digits;}
export function paidRecord(order:Record<string,unknown>,payments:Record<string,unknown>[],expected:{cf_order_id:string;amount:number}){
 if(order.order_id!==expected.cf_order_id||order.order_status!=='PAID'||order.order_currency!=='INR'||Number(order.order_amount)!==Number(expected.amount))return null;
 return payments.find(p=>p.order_id===expected.cf_order_id&&p.payment_status==='SUCCESS'&&p.payment_currency==='INR'&&Number(p.payment_amount)===Number(expected.amount)&&/^[0-9]+$/.test(String(p.cf_payment_id)))||null;
}
export async function validSignature(secret:string,timestamp:string,raw:string,signature:string){
 if(!/^\d{10,16}$/.test(timestamp)||!signature)return false;
 try{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));return await crypto.subtle.verify('HMAC',key,bytes,new TextEncoder().encode(timestamp+raw));}catch{return false;}
}

