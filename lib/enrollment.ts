import {cloud} from './pfsa-cloud';
export const enrollmentFormDefault='https://forms.gle/Q3NUwxC8e2dmo4sD8';
export const enrollmentTitle='Updated Internship Enrollment Policy';
export const enrollmentDescription='Pramaan Forensics Academy has updated its internship enrollment process and program policies. New applicants are required to complete the official registration and payment process before receiving access to the internship portal.';
export type AccessStatus={authorized:boolean;must_change_password:boolean;account_class:'LEGACY_USER'|'PAID_ENROLLMENT_USER'|null;enrollment_status:string|null};
export async function accessStatus():Promise<AccessStatus>{const{data,error}=await cloud.rpc('pfsa_access_status');if(error)throw error;return data;}
export async function requirePortalAccess(){
 const status=await accessStatus();
 if(status.must_change_password){window.location.replace('/change-password');return false;}
 if(!status.authorized){window.location.replace('/register');return false;}
 return true;
}
export async function enrollmentRequest(body:Record<string,unknown>){
 const{data,error}=await cloud.functions.invoke('pfsa-enrollment',{body});
 if(error){let message='Unable to process this request. Please try again.';try{message=(await error.context.json()).error||message;}catch{}throw Error(message);}
 if(data?.error)throw Error(data.error);return data;
}
export async function signInIdentifier(identifier:string,password:string){
 // Preserve the existing native email sign-in path and its session / security behavior.
 if(identifier.includes('@')){const{error}=await cloud.auth.signInWithPassword({email:identifier.trim(),password});if(error)throw error;return;}
 const data=await enrollmentRequest({action:'login',identifier:identifier.trim(),password});
 const{error}=await cloud.auth.setSession({access_token:data.session.access_token,refresh_token:data.session.refresh_token});if(error)throw error;
}
