import type {Instrumentation} from 'next';
// Next.js calls this for every error it catches on the server itself: a page or
// layout that fails to render, a route handler or server action that throws past
// its own catch, the proxy. Each one is reported like a 500 from fail()
// (lib/error-alerts.ts, docs/error-alerts.md). Errors a route answers itself never
// reach here, so nothing is reported twice.
export const onRequestError:Instrumentation.onRequestError=async(error,request,context)=>{
 if(process.env.NEXT_RUNTIME!=='nodejs')return;
 const {reportProblem,routeOf}=await import('./lib/error-alerts');
 await reportProblem({kind:'request-error',status:500,error,where:routeOf(request.method||'GET',context.routePath||request.path.split('?')[0]),extra:{routeType:context.routeType}});
};
