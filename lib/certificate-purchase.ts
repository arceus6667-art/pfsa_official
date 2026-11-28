export const CERTIFICATE_BUNDLE='Certificate of Completion + Letter of Recommendation';
export const CERTIFICATE_PRICE=500;
export const PAYMENT_LABELS={pending:'Pending',under_verification:'Under Verification',verified:'Verified',failed:'Failed',rejected:'Rejected'} as const;
export type CertificatePaymentStatus=keyof typeof PAYMENT_LABELS;
export type CertificateOrder={id:string;user_id:string;programme:string;product:string;amount:number;currency:string;status:CertificatePaymentStatus;payment_url:string;cf_order_id:string|null;cf_payment_id:string|null;verified_at:string|null;created_at:string};
export type CertificateState={account_class:'LEGACY_USER'|'PAID_ENROLLMENT_USER';programme:string|null;entitlements:{included:boolean;certificate:boolean;lor:boolean;owned_certificate:boolean;owned_lor:boolean};submitted:number;reviewed:number;completion_approved:boolean;historical_records:number;partial_review:boolean;checkout:CertificateOrder|null;payment_url:string;can_purchase:boolean};
export function historicalPaymentLabel(status:unknown){return status==='approved'?'Verified':status==='follow-up'?'Under Verification':PAYMENT_LABELS[status as CertificatePaymentStatus]||'Under Verification';}
