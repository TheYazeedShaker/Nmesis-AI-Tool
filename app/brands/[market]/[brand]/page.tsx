import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {HomePage} from '@/components/workspace/pages';
import {getStudioContext} from '@/lib/studio-context';
import {atBrand,brandAddress,contextProblemPath} from '@/lib/brand-address';
type Params={params:Promise<{market:string;brand:string}>};
export const metadata:Metadata={title:'Home · Nmesis Studio'};
// A client's own address, /brands/<market>/<brand> (lib/brand-address.ts,
// docs/brand-addresses.md): Home, worked as that brand. Signed out, the proxy has
// already sent the person to sign in and back here. When the workspace is not yet
// that brand, ./open checks on the server that this person may open it, keeps the
// choice like the company switcher, and comes back here; anything else lands on
// the person's own workspace with a notice.
export default async function Page({params}:Params){
 const p=await params,address=brandAddress(p.market,p.brand);
 if(!address)redirect('/?opened=refused');
 if(address.market!==p.market||address.brand!==p.brand)redirect(address.path);
 const got=await getStudioContext();
 if(!got.ok)redirect(contextProblemPath(got.problem,address.path));
 if(!atBrand(got.ctx,address))redirect(address.path+'/open');
 return <HomePage/>;
}
