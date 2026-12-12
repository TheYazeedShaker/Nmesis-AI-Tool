import test from 'node:test';
import assert from 'node:assert/strict';
import {encode} from 'fast-png';
import {checkedLinkUrl,linkReference,pageImage,publicAddress,PRIVATE_ADDRESS} from '../lib/link-image.ts';
import {isPinterestHost} from '../lib/pinterest.ts';

// Key visual's "Image link" (lib/link-image.ts): any public link, a direct image or a page's sharing picture,
// with the Pinterest pin import kept for Pinterest links.
const png=encode({width:4,height:2,data:new Uint8Array(32).fill(200),channels:4});
const image=(type='image/png',bytes=png)=>new Response(bytes,{headers:{'content-type':type}});
const page=(html)=>new Response(html,{headers:{'content-type':'text/html; charset=utf-8'}});

test('only public addresses count: private, loopback, link-local, shared, reserved and their IPv6 forms are refused',()=>{
 for(const ip of ['8.8.8.8','1.1.1.1','151.101.1.69','2606:4700::1111','2a00:1450:4001:80b::200e'])assert.equal(publicAddress(ip),true,ip);
 for(const ip of ['0.0.0.0','10.1.2.3','100.64.0.1','127.0.0.1','169.254.169.254','172.16.0.1','172.31.255.255','192.168.1.1','192.0.2.5','198.18.0.1','203.0.113.9','224.0.0.1','255.255.255.255',
  '::','::1','fc00::1','fd12:3456::1','fe80::1','ff02::1','::ffff:127.0.0.1','::ffff:7f00:1','::ffff:10.0.0.1','64:ff9b::a9fe:a9fe','2002:c0a8:0101::1','2001:db8::1','not-an-ip'])assert.equal(publicAddress(ip),false,ip);
});

test('a link must be https on the standard port, with no user name, and not name a private host',()=>{
 assert.equal(checkedLinkUrl('https://www.behance.net/gallery/1/demo#top').href,'https://www.behance.net/gallery/1/demo');
 for(const u of ['http://example.com/a.jpg','https://user:pw@example.com/a.jpg','https://example.com:8443/a.jpg','https://127.0.0.1/a.jpg','https://[::1]/a.jpg','https://localhost/a.jpg','https://printer.local/a.jpg','https://intranet/a.jpg','https://169.254.169.254/latest/meta-data','not a link'])assert.throws(()=>checkedLinkUrl(u),u);
 assert.throws(()=>checkedLinkUrl('https://10.0.0.1/x'),{message:PRIVATE_ADDRESS});
});

test('Pinterest links keep the pin import; other links take the generic one',()=>{
 for(const h of ['www.pinterest.com','pinterest.co.uk','uk.pinterest.com','pin.it'])assert.equal(isPinterestHost(h),true,h);
 for(const h of ['www.behance.net','pinterest.com.evil.test','i.pinimg.com','example.com'])assert.equal(isPinterestHost(h),false,h);
});

test('a direct image link is read once and measured from its bytes',async()=>{
 const calls=[];const r=await linkReference('https://cdn.example.com/shots/demo-suv_front.png',async(url,init)=>{calls.push([url,init.headers.Accept]);return image()});
 assert.deepEqual([r.width,r.height,r.type,r.title],[4,2,'image/png','demo suv front']);assert.equal(calls.length,1);
});

test('a page gives its og:image (relative links resolve, http is asked for securely), then twitter:image',async()=>{
 const urls=[];const html='<html><head><title>Ignored</title><meta property="og:title" content="Night &amp; rain"><meta content="/covers/a.png?x=1&amp;y=2" property="og:image"></head></html>';
 const r=await linkReference('https://www.behance.net/gallery/123/demo',async url=>{urls.push(url);return urls.length===1?page(html):image()});
 assert.deepEqual(urls,['https://www.behance.net/gallery/123/demo','https://www.behance.net/covers/a.png?x=1&y=2']);assert.equal(r.title,'Night & rain');assert.equal(r.page,'https://www.behance.net/gallery/123/demo');
 assert.equal(pageImage('<meta name="twitter:image" content="http://img.example.com/b.jpg">',new URL('https://example.com/p')).image.href,'https://img.example.com/b.jpg');
 assert.equal(pageImage('<link rel="image_src" href="https://img.example.com/c.jpg"><title> A  page </title>',new URL('https://example.com/p')).title,'A page');
 assert.throws(()=>pageImage('<p>No picture</p>',new URL('https://example.com/p')),/no picture/);
});

test('every redirect is checked again: a jump to a private or insecure address is never requested',async()=>{
 for(const location of ['https://127.0.0.1/secret','https://169.254.169.254/latest/meta-data','http://example.com/a.png','https://localhost/x']){
  let calls=0;await assert.rejects(linkReference('https://example.com/a',async()=>{calls++;return new Response(null,{status:302,headers:{location}})}));assert.equal(calls,1,location);
 }
 let n=0;await assert.rejects(linkReference('https://example.com/a',async()=>{n++;return new Response(null,{status:301,headers:{location:'https://example.com/b'+n}})}),/redirects too many times/);assert.equal(n,6);
 // A page's picture on a private address is refused before it is requested.
 let pageCalls=0;await assert.rejects(linkReference('https://example.com/p',async()=>{pageCalls++;return page('<meta property="og:image" content="https://10.0.0.5/x.png">')}),{message:PRIVATE_ADDRESS});assert.equal(pageCalls,1);
});

test('the connection guard refusing a private address reads as that, not a crash',async()=>{
 await assert.rejects(linkReference('https://example.com/a.png',async()=>{throw Object.assign(new Error('x'),{code:'EPRIVATE'})}),{message:PRIVATE_ADDRESS});
 await assert.rejects(linkReference('https://example.com/a.png',async()=>{throw new TypeError('fetch failed')}),/could not be reached/);
});

test('only PNG, JPEG or WebP pictures, within 40 MB; pages within 2 MB; errors in plain words',async()=>{
 await assert.rejects(linkReference('https://example.com/a.gif',async()=>image('image/gif')),/format isn’t supported/);
 await assert.rejects(linkReference('https://example.com/a.pdf',async()=>new Response('x',{headers:{'content-type':'application/pdf'}})),/no picture/);
 await assert.rejects(linkReference('https://example.com/a.png',async()=>new Response(png,{headers:{'content-type':'image/png','content-length':'50000000'}})),/larger than 40 MB/);
 await assert.rejects(linkReference('https://example.com/p',async()=>page('x'.repeat(2_100_000))),/too large to read/);
 await assert.rejects(linkReference('https://example.com/a.png',async()=>image('image/png',new Uint8Array([1,2,3,4]))),/could not be read/);
 await assert.rejects(linkReference('https://example.com/a',async()=>new Response(null,{status:403})),/private or blocks imports/);
});

test('the connection itself refuses a name that resolves to a private address (no DNS trick gets past the check)',async()=>{
 const {guardedFetch}=await import('../lib/link-image.ts');
 await assert.rejects(guardedFetch('https://localhost/',{signal:AbortSignal.timeout(5000),headers:{}}),e=>e.code==='EPRIVATE');
});
