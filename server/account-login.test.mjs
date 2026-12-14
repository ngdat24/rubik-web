import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCloudHandler} from './cloud.mjs';

const url = 'https://auth-fixture.test';
const env = {
  ACCOUNT_LOGIN_ENABLED:'1', SUPABASE_URL:url, SUPABASE_ANON_KEY:'public-fixture',
  SUPABASE_SERVICE_ROLE_KEY:'service-fixture',
};

async function signIn({name, password, known=true, allowed=true, valid=true, enabled=true}) {
  const calls = [];
  const handler = createCloudHandler({env:{...env, ACCOUNT_LOGIN_ENABLED:enabled?'1':'0'}, fetcher:async (target, options) => {
    const path = target.slice(url.length);
    const body = JSON.parse(options.body);
    calls.push({path,body,key:options.headers.apikey});
    if(path.endsWith('/consume_account_login_quota'))return Response.json(allowed);
    if(path.endsWith('/account_login_email'))return Response.json(known?'fixture@example.test':null);
    if(path.endsWith('grant_type=password'))return valid&&known
      ? Response.json({access_token:'access',refresh_token:'refresh',user:{email:'fixture@example.test'}})
      : Response.json({error:'upstream detail'}, {status:400});
    throw new Error('Unexpected upstream request');
  }});
  let result;
  const res = {setHeader(){},end(value){result={status:this.statusCode,body:JSON.parse(value)};}};
  await handler({headers:{host:'rubik.test'},method:'POST',url:'/api/session-login',body:{name,password},socket:{remoteAddress:'127.0.0.1'}},res);
  return {result,calls};
}

test('signs in with a normalized name while keeping the email lookup private', async () => {
  const {result,calls}=await signIn({name:'  Dragon_1 ',password:'fixture pass'});
  assert.deepEqual(result,{status:200,body:{access_token:'access',refresh_token:'refresh'}});
  assert.deepEqual(calls[1].body,{p_name:'dragon_1'});
  assert.equal(calls[1].key,'service-fixture');
  assert.equal(calls[2].key,'public-fixture');
  assert.match(calls[0].body.p_ip,/^[0-9a-f]{64}$/);
  assert.match(calls[0].body.p_name,/^[0-9a-f]{64}$/);
});

test('bad credentials do not reveal whether a name exists, and rate limiting runs first', async () => {
  const input={name:'dragon_1',password:'incorrect'};
  const unknown=await signIn({...input,known:false});
  const invalid=await signIn({...input,valid:false});
  assert.deepEqual(unknown.result,invalid.result);
  assert.equal(unknown.result.status,401);
  const limited=await signIn({...input,allowed:false});
  assert.equal(limited.result.status,429);
  assert.equal(limited.calls.length,1);
  const disabled=await signIn({...input,enabled:false});
  assert.equal(disabled.result.status,404);
  assert.equal(disabled.calls.length,0);
});

const signupBody={name:' Dragon_1 ',password:'fixture pass'};
async function signup({body=signupBody,enabled='1',allowed=true,taken=false,conflict=false,token,anonymous=true}={}) {
  const calls=[];
  const handler=createCloudHandler({env:{...env,ACCOUNT_LOGIN_ENABLED:enabled},fetcher:async(target,options)=>{
    const path=target.slice(url.length);
    calls.push({path,method:options.method,body:options.body&&JSON.parse(options.body),headers:options.headers});
    if(path.endsWith('/consume_account_login_quota'))return Response.json(allowed);
    if(path.endsWith('/account_login_email'))return Response.json(taken?'existing@example.test':null);
    if(path==='/auth/v1/user')return token==='expired'?Response.json({}, {status:401}):
      Response.json({id:'guest',is_anonymous:anonymous,user_metadata:{lang:'vi'}});
    if(path.startsWith('/auth/v1/admin/users')){
      if(options.method==='DELETE')return new Response(null,{status:204});
      return Response.json({id:options.method==='PUT'?'guest':'new'});
    }
    if(path.endsWith('/claim_account_login_name'))return conflict?
      Response.json({code:'23505'},{status:409}):Response.json('dragon_1');
    if(path.endsWith('grant_type=password'))return Response.json({access_token:'a',refresh_token:'r',user:{id:token&&anonymous?'guest':'new'}});
    throw new Error('Unexpected request');
  }});
  let result;
  const headers={host:'rubik.test',...(token?{authorization:'Bearer '+token}:{})};
  await handler({headers,method:'POST',url:'/api/session-signup',body,socket:{remoteAddress:'127.0.0.1'}},
    {setHeader(){},end(value){result={status:this.statusCode,body:JSON.parse(value)};}});
  return {result,calls};
}

test('signup normalizes the name, uses separate quota and returns only session tokens',async()=>{
  const {result,calls}=await signup();
  assert.deepEqual(result,{status:200,body:{access_token:'a',refresh_token:'r'}});
  const login=await signIn(signupBody);
  for(const key of ['p_name','p_ip'])assert.notEqual(calls[0].body[key],login.calls[0].body[key]);
  assert.deepEqual(calls[1].body,{p_name:'dragon_1'});
  assert.equal(calls[2].method,'POST');
  assert.equal(calls[2].headers.apikey,'service-fixture');
  assert.match(calls[2].body.email,/^dragon_1\.[a-f0-9]{8}@users\.rubiklab\.internal$/);
  assert.equal(calls[2].body.email_confirm,true);
  assert.deepEqual(calls[3].body,{p_user:'new',p_name:'dragon_1'});
  assert.equal(calls[4].headers.apikey,'public-fixture');
  assert.deepEqual(calls[4].body,{email:calls[2].body.email,password:signupBody.password});
});

test('signup rejects invalid or oversized input before upstream requests',async()=>{
  for(const change of [{password:'short'},{password:'😀'.repeat(6)},{password:'ề'.repeat(25)},{name:'x!'},{padding:'x'.repeat(2048)}]){
    const {result,calls}=await signup({body:{...signupBody,...change}});
    assert.equal(result.status,400);
    assert.equal(calls.length,0);
  }
  assert.equal((await signup({body:{...signupBody,password:'x'.repeat(72)}})).result.status,200);
});

test('signup checks flag, quota, session and unique name before admin writes',async()=>{
  for(const [options,status,count] of [[{enabled:'google-only'},404,0],[{allowed:false},429,1],[{token:'expired'},401,2],[{taken:true},409,2]]){
    const {result,calls}=await signup(options);
    assert.equal(result.status,status);
    assert.equal(calls.length,count);
  }
});

test('signup rolls back the new user on name conflict but never deletes a guest',async()=>{
  const fresh=await signup({conflict:true});
  assert.equal(fresh.result.status,409);
  assert.equal(fresh.calls.at(-1).method,'DELETE');
  assert.equal(fresh.calls.at(-1).path,'/auth/v1/admin/users/new');
  const guest=await signup({conflict:true,token:'guest-token'});
  assert.equal(guest.result.status,409);
  assert.ok(!guest.calls.some(c=>c.method==='DELETE'));
});

test('signup upgrades only verified anonymous users in place',async()=>{
  const {result,calls}=await signup({token:'guest-token'});
  assert.equal(result.status,200);
  assert.equal(calls[1].headers.Authorization,'Bearer guest-token');
  assert.equal(calls[3].path,'/auth/v1/admin/users/guest');
  assert.equal(calls[3].method,'PUT');
  assert.equal(calls[3].body.user_metadata.lang,'vi');
  assert.equal(calls[4].body.p_user,'guest');
  const existing=await signup({token:'member',anonymous:false});
  assert.equal(existing.calls[3].method,'POST');
  assert.equal(existing.calls[3].path,'/auth/v1/admin/users');
});
