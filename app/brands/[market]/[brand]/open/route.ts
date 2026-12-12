export const runtime='nodejs';
import {cookies} from 'next/headers';
import {BRAND_COOKIE,ORG_COOKIE,sessionUser} from '@/lib/studio-context';
import {getDirectory} from '@/lib/accounts/directory';
import {openCompany} from '@/lib/accounts/context';
import {cookieOptions} from '@/lib/auth/supabase';
import {redirect} from '@/lib/auth/respond';
import {brandAddress,brandOwners} from '@/lib/brand-address';
// Opens a client's own address (/brands/<market>/<brand>): the companies that
// own that brand are tried, the one already chosen first, and the first this
// person may open (lib/accounts/context.ts openCompany: an active member; staff:
// a client that grants support access) is kept, with the brand, in the same
// cookies as the company switcher. Then back to the address. A brand no company
// of theirs owns lands on their own workspace with the deep link's notice; staff
// hear when support access is missing, or when no company has that brand yet.
const DAYS=90;
export async function GET(request:Request,{params}:{params:Promise<{market:string;brand:string}>}){
 try{
  const p=await params,address=brandAddress(p.market,p.brand);
  if(!address)return redirect(request,'/?opened=refused');
  const user=await sessionUser(),directory=getDirectory();
  if(!user)return redirect(request,'/signin?next='+encodeURIComponent(address.path));
  if(!directory)return redirect(request,'/signin?problem=not_configured');
  const jar=await cookies(),current=jar.get(ORG_COOKIE)?.value||'';
  const owners=brandOwners(address.brandId,await directory.brands()).sort((a,b)=>Number(b===current)-Number(a===current));
  let support=false,staff=false;
  for(const orgId of owners){
   const opened=await openCompany({user,orgId,brandId:address.brandId,directory});
   if(opened.ok){
    if(opened.ctx.brand?.id!==address.brandId)continue;
    jar.set(ORG_COOKIE,opened.ctx.org.id,{...cookieOptions(),maxAge:60*60*24*DAYS});
    jar.set(BRAND_COOKIE,address.brandId,{...cookieOptions(),maxAge:60*60*24*DAYS});
    return redirect(request,address.path);
   }
   if(opened.reason==='mfa_required')return redirect(request,'/auth/code?next='+encodeURIComponent(address.path));
   if(opened.reason==='no_company')return redirect(request,'/auth/no-company');
   if(opened.reason==='no_support')support=true;
  }
  if(support)return redirect(request,'/?opened=support');
  // Only staff learn that no company has the brand (everyone else hears the same refusal either way).
  if(!owners.length&&await directory.staffRole(user.id))staff=true;
  return redirect(request,staff?'/?opened=no-brand':'/?opened=refused');
 }catch(e){console.error('Brand address failed',e instanceof Error?e.name:'UnknownError');return redirect(request,'/?opened=failed')}
}
