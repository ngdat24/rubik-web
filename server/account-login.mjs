import {createHmac, randomUUID} from 'node:crypto';
import {isIP} from 'node:net';

export function normalizeLoginName(value) {
  if (typeof value !== 'string') return undefined;
  const name = value.trim().toLowerCase();
  return /^[a-z0-9_]{3,30}$/.test(name) ? name : undefined;
}

async function readCredentials(req) {
  let raw = req.body;
  if (raw === undefined) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += Buffer.byteLength(chunk);
      if (length > 2048) return undefined;
      chunks.push(Buffer.from(chunk));
    }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw) > 2048) return undefined;
    try { raw = JSON.parse(raw); } catch { return undefined; }
  }
  if (Buffer.byteLength(JSON.stringify(raw ?? null)) > 2048) return undefined;
  const name = normalizeLoginName(raw?.name);
  const password = raw?.password;
  if (!name || typeof password !== 'string' || password.length < 1 || Buffer.byteLength(password) > 256) return undefined;
  return {name, password};
}

export async function signInByLoginName(req, {env, request, fetcher, send}) {
  const invalid = () => send(401, {error:'Tên đăng nhập hoặc mật khẩu không đúng.'});
  if (req.method !== 'POST') return send(405, {error:'Phương thức không hợp lệ.'});
  const credentials = await readCredentials(req);
  if (!credentials) return invalid();
  const allowed = await consumeQuota(req, env, request, credentials.name, false);
  if (!allowed) return send(429, {error:'Thử đăng nhập quá nhiều lần. Hãy thử lại sau.'});
  const email = await request('/rest/v1/rpc/account_login_email', {method:'POST',body:{p_name:credentials.name}});
  const response = await passwordGrant(env, fetcher, email, credentials.password);
  if (response.status === 429) return send(429, {error:'Thử đăng nhập quá nhiều lần. Hãy thử lại sau.'});
  if (response.status >= 500) return send(503, {error:'Máy chủ đăng nhập tạm thời không phản hồi.'});
  if (!response.ok || !email) return invalid();
  const session = await response.json();
  if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string') return invalid();
  return send(200, {access_token:session.access_token,refresh_token:session.refresh_token});
}

function consumeQuota(req, env, request, name, signup) {
  const forwarded = env.VERCEL === '1' && typeof req.headers['x-vercel-forwarded-for'] === 'string'
    ? req.headers['x-vercel-forwarded-for'].split(',')[0].trim() : '';
  const ip = isIP(forwarded) ? forwarded : req.socket?.remoteAddress ?? 'unknown';
  const secret = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  const digest = (label, value) => createHmac('sha256', secret).update(label + ':' + value).digest('hex');
  return request('/rest/v1/rpc/consume_account_login_quota', {method:'POST', body:{
    p_ip:digest(signup?'signup-ip':'ip',ip), p_name:digest(signup?'signup-name':'account',name),
  }});
}

function passwordGrant(env, fetcher, email, password) {
  return fetcher(env.SUPABASE_URL + '/auth/v1/token?grant_type=password', {
    method:'POST',
    headers:{apikey:env.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({email:email ?? 'rubik-no-account@example.invalid',password}),
    signal:AbortSignal.timeout(10000),
  });
}

export async function signUpByLoginName(req, {env,request,fetcher,send}) {
  if (req.method !== 'POST') return send(405,{error:'Phương thức không hợp lệ.'});
  const credentials = await readCredentials(req);
  if (!credentials || [...credentials.password].length < 10 || Buffer.byteLength(credentials.password) > 72)
    return send(400,{error:'Tên đăng nhập hoặc mật khẩu không hợp lệ.'});
  const {name,password} = credentials;
  if (!await consumeQuota(req,env,request,name,true))
    return send(429,{error:'Bạn đã gửi quá nhiều yêu cầu. Hãy thử lại sau.'});

  let guest;
  if (req.headers.authorization !== undefined) {
    const token = /^Bearer (\S{1,8192})$/.exec(req.headers.authorization)?.[1];
    if (!token) return send(401,{error:'Cần phiên hồ sơ hợp lệ.'});
    const current = await request('/auth/v1/user',{auth:token});
    if (!current?.id) return send(401,{error:'Cần phiên hồ sơ hợp lệ.'});
    if (current.is_anonymous === true) guest = current;
  }
  const taken = () => send(409,{error:'Tên đăng nhập này đã được sử dụng.'});
  if (await request('/rest/v1/rpc/account_login_email',{method:'POST',body:{p_name:name}})) return taken();

  const email = name+'.'+randomUUID().slice(0,8)+'@users.rubiklab.internal';
  const users = '/auth/v1/admin/users';
  const account = await request(guest ? users+'/'+encodeURIComponent(guest.id) : users,{
    method:guest?'PUT':'POST',
    body:{email,password,email_confirm:true,user_metadata:{
      ...guest?.user_metadata,rubik_signup_name:name,auth_kind:'password',
    }},
  });
  const unavailable = () => send(503,{error:'Không thể tạo phiên. Hãy thử đăng nhập lại.'});
  if (!account?.id || (guest && guest.id !== account.id)) return unavailable();
  try {
    const claimed = await request('/rest/v1/rpc/claim_account_login_name',{
      method:'POST',body:{p_user:account.id,p_name:name},
    });
    if (claimed !== name) return taken();
  } catch (error) {
    // A guest owns existing data. Only roll back a newly created user on a definite conflict.
    if (error.status !== 409) throw error;
    if (!guest) await request(users+'/'+encodeURIComponent(account.id),{method:'DELETE'});
    return taken();
  }
  const response = await passwordGrant(env,fetcher,email,password);
  if (!response.ok) return unavailable();
  const session = await response.json();
  if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string'
      || (session.user && session.user.id !== account.id)) return unavailable();
  return send(200,{access_token:session.access_token,refresh_token:session.refresh_token});
}
