// A client's own Studio address: /brands/<market>/<brand>, e.g. /brands/global/<brand>
// for a brand's global team, /brands/<market>/<brand> for one market's team.
// Pure, no imports, so tests load it directly (docs/brand-addresses.md).
//
// The address names a brand of the master list (accounts.organisation_brands,
// read through accounts.studio_brands). "global" is the brand's own id; any
// other market is the brand id with the market after a hyphen, the form the
// master list already uses for a market's own brand ("<brand>-<market>"). The
// company is whichever company owns that brand and the person may open: the
// address is only a wish, checked on the server like the company cookie.
export const GLOBAL_MARKET='global';
const SLUG=/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export type BrandAddress={market:string;brand:string;/** The master list's brand id. */brandId:string;/** The canonical path, lower case. */path:string};
/** The address for a market and a brand as typed (any case), or null when either is not a plain slug. */
export function brandAddress(market:unknown,brand:unknown):BrandAddress|null{
 if(typeof market!=='string'||typeof brand!=='string')return null;
 const m=market.trim().toLowerCase(),b=brand.trim().toLowerCase();
 if(!SLUG.test(m)||!SLUG.test(b))return null;
 return {market:m,brand:b,brandId:m===GLOBAL_MARKET?b:`${b}-${m}`,path:`/brands/${m}/${b}`};
}
/** The companies that own a brand, from the brands of every company (org id → its brands). */
export function brandOwners(brandId:string,brandsByOrg:Map<string,{id:string}[]>):string[]{
 const out:string[]=[];
 for(const [org,list] of brandsByOrg)if(list.some(b=>b.id===brandId))out.push(org);
 return out;
}
/** Whether the workspace a request resolved to is already this address's brand (the page then shows Home). */
export function atBrand(ctx:{brand:{id:string}|null;brands:{id:string}[]},address:BrandAddress){
 return ctx.brand?.id===address.brandId&&ctx.brands.some(b=>b.id===address.brandId);
}
/** Where a page sends a person whose workspace could not be read (signed out, the staff code, no company). */
export function contextProblemPath(problem:'not_configured'|'signed_out'|'no_company'|'mfa_required',back:string){
 if(problem==='signed_out')return '/signin?next='+encodeURIComponent(back);
 if(problem==='mfa_required')return '/auth/code?next='+encodeURIComponent(back);
 if(problem==='no_company')return '/auth/no-company';
 return '/signin?problem=not_configured';
}
