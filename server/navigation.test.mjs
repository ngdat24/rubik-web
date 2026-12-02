import {test} from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {createCloudHandler} from './cloud.mjs';
test('public navigation exposes only active season end and caches response',async()=>{
 let path;let endsAt='2026-12-08T17:00:00Z';const server=createServer(createCloudHandler({env:{SUPABASE_URL:'https://db.test',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'private'},fetcher:async url=>{path=new URL(url).searchParams;return Response.json([{ends_at:endsAt}]);}}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 const url='http://127.0.0.1:'+server.address().port+'/api/navigation-season';
 const response=await fetch(url);assert.equal(response.status,200);assert.deepEqual(await response.json(),{endsAt});
 assert.equal(path.get('select'),'ends_at');assert.match(path.get('starts_at'),/^lte\./);
 assert.equal(path.get('or'),`(ends_at.is.null,ends_at.gt.${path.get('starts_at').slice(4)})`);
 assert.match(response.headers.get('cache-control'),/s-maxage=60/);
 endsAt=null;
 const indefinite=await fetch(url);assert.equal(indefinite.status,200);assert.deepEqual(await indefinite.json(),{endsAt:null});
 }finally{server.close();}
});
