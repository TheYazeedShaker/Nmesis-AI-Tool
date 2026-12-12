import {clientText} from './client-text';
import type {Visual} from './studio';
// Image requests made with Higgsfield before it was removed. Nothing creates
// new ones; past rows are only read so their visuals stay in the Library.
type ImageData={visual:Visual;body?:Record<string,unknown>;quoteAt?:number;fingerprint?:string;parentId?:string;pricingDescription?:string};
export type ImageRow={id:string;owner:string;payer:string;status:string;data:string;provider_id:string|null;estimate:number;credits:number;hold_id:string|null;reserved_day:string|null;created_at:number;updated_at:number;lock_until:number;error:string|null};
// A request that never finished cannot finish now, so it reads as failed.
export function publicImage(row:ImageRow):Visual{const d=JSON.parse(row.data) as ImageData,ready=row.status==='ready';return{...d.visual,provider:undefined,status:ready?'ready':'failed',jobStatus:row.status,credits:row.credits,revision:row.updated_at,error:ready?undefined:clientText(row.error)||'This image engine is no longer available.'}}
