import {timingSafeEqual} from 'node:crypto';
import {verifySolve} from './verify-solve.mjs';
import {parseShopAction,shopErrors} from './shop.mjs';
import {parseChampionClaim,championErrors} from './champion.mjs';
import {handleRace} from './race.mjs';
import {handleTimeLimit,TIME_LIMIT_MODES} from './time-limit.mjs';
import {preparePracticeAction,practiceErrorMessages} from './practice.mjs';
import {normalizeLoginName,signInByLoginName,signUpByLoginName} from './account-login.mjs';

class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
export function createCloudHandler({env=process.env,fetcher=fetch}={}){
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
    const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
    try{
      const origin=req.headers.origin;
      if(origin&&new URL(origin).host!==req.headers.host)throw new HttpError(403,'Sai nguồn truy cập.');
      const base=env.SUPABASE_URL,key=env.SUPABASE_ANON_KEY,secret=env.SUPABASE_SECRET_KEY??env.SUPABASE_SERVICE_ROLE_KEY;
      if(!base||!key||!secret)throw new HttpError(503,'Chưa cấu hình server Supabase.');
      const request=async(path,{method='GET',body,auth=secret,afterRollover=false}={})=>{
        const response=await fetcher(base+path,{method,headers:{apikey:auth===secret?secret:key,...(auth.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+auth}),'Content-Type':'application/json',Prefer:path.startsWith('/rest/v1/profiles?')?'resolution=merge-duplicates,return=representation':'return=representation'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
        const value=response.status===204?null:await response.json();
        if(!response.ok){
          if(value?.code==='P0001'&&value.message==='season_reset_pending'){
            if(afterRollover||path==='/rest/v1/rpc/economy_maintain')
              throw new HttpError(503,'Đang chốt mùa giải. Hãy thử lại.');
            await request('/rest/v1/rpc/economy_maintain',{method:'POST',body:{}});
            return request(path,{method,body,auth,afterRollover:true});
          }
          if(response.status===401||response.status===403)throw new HttpError(auth===secret?503:401,auth===secret?'Khóa server Supabase chưa được cấu hình đúng.':'Phiên hồ sơ hết hạn; hãy tải lại trang.');
          if(value?.code==='23505')throw new HttpError(409,path.startsWith('/rest/v1/profiles?')||path==='/rest/v1/rpc/claim_account_login_name'?'Tên này đã có người dùng. Hãy chọn tên khác.':'ID đã được sử dụng.');
          if(value?.code==='P0001'&&path==='/rest/v1/rpc/claim_account_login_name'&&value.message==='confirmed_password_required')
            throw new HttpError(403,'Hãy xác minh email và đặt mật khẩu trước.');
          if(value?.code==='P0001'&&path==='/rest/v1/rpc/send_community_chat'){
            if(value.message==='chat_profile_required')throw new HttpError(403,'Hãy liên kết Google và đặt tên hiển thị để gửi tin.');
            if(value.message==='chat_rate_limit')throw new HttpError(429,'Chờ 3 giây giữa hai tin nhắn.');
          }
          if(value?.code==='40001')throw new HttpError(409,'Dữ liệu đã thay đổi trên thiết bị khác. Hãy tải bản server trước khi sửa tiếp.');
          if(value?.code==='54000')throw new HttpError(413,'Đã đạt giới hạn 10.000 bản ghi mỗi tài khoản.');
          if(value?.code==='P0001'&&path.startsWith('/rest/v1/rpc/champion_')&&Object.hasOwn(championErrors,value.message))
            throw new HttpError(value.message==='champion_not_granted'?403:409,championErrors[value.message]);
          if(value?.code==='P0001'&&path==='/rest/v1/rpc/skin_shop_action'&&Object.hasOwn(shopErrors,value.message))
            throw new HttpError(value.message==='profile_required'?403:409,shopErrors[value.message]);
          if(value?.code==='P0001'&&value.message==='insufficient_balance'&&path.startsWith('/rest/v1/profiles?'))
            throw new HttpError(409,'Cần 500 CB để đổi tên.');
          if(value?.code==='PGRST202'&&path==='/rest/v1/rpc/leaderboard_with_nameplates')
            return request('/rest/v1/rpc/leaderboard',{method,body,auth});
          if(value?.code==='PGRST202'&&path==='/rest/v1/rpc/save_solve_with_quests')
            return request('/rest/v1/rpc/save_solve',{method,body,auth});
          if(value?.code==='PGRST202'&&path==='/rest/v1/rpc/time_limit_with_quests')
            return request('/rest/v1/rpc/time_limit_action',{method,body,auth});
          if(value?.code==='P0001'&&value.message==='profile_required'&&
            ['/rest/v1/rpc/economy_wallet_snapshot','/rest/v1/rpc/economy_progress_snapshot','/rest/v1/rpc/economy_quest_heartbeat'].includes(path))
            throw new HttpError(403,'Đặt tên hồ sơ để mở ví.');
          if(value?.code==='P0001'&&path.startsWith('/rest/v1/rpc/practice_')&&Object.hasOwn(practiceErrorMessages,value.message))
            throw new HttpError(value.message==='profile_required'?403:409,practiceErrorMessages[value.message]);
          if(value?.code==='P0001'&&path==='/rest/v1/rpc/skin_inventory'){
            if(value.message==='profile_required')throw new HttpError(403,'Đặt tên hồ sơ để sử dụng kho skin.');
            if(value.message==='skin_not_owned')throw new HttpError(409,'Bạn chưa sở hữu skin này.');
          }
          if(value?.code==='P0001'&&path==='/rest/v1/rpc/one_on_one_action')
            throw new HttpError(409,value.message==='insufficient_balance'?'Một người chơi không đủ tiền đặt cược.':value.message);
          if(value?.code==='PGRST202'&&path==='/rest/v1/rpc/lobby_action_with_nameplates')
            return request('/rest/v1/rpc/lobby_action_with_escrow',{method,body,auth});
          if(value?.code==='PGRST202'&&path==='/rest/v1/rpc/lobby_action_with_escrow'&&
            body?.p_action!=='stake'&&!body?.p_payload?.stake)
            return request('/rest/v1/rpc/lobby_action',{method,body,auth});
          if(value?.code==='P0001'&&['/rest/v1/rpc/lobby_action','/rest/v1/rpc/lobby_action_with_escrow','/rest/v1/rpc/lobby_action_with_nameplates'].includes(path))throw new HttpError(value.message==='Room not found'?404:409,
            value.message==='Set your player name first'?'Hãy đặt tên trước khi vào phòng.':
            value.message==='Room code collision'?'Mã phòng trùng, hãy tạo lại.':
            value.message==='Room not found'?'Phòng đã đóng hoặc không tồn tại.':
            value.message==='Room full'?'Phòng đã đủ hai người.':
            value.message==='insufficient_balance'?'Một người chơi không đủ CB để đặt cược.':
            value.message==='Wager changed'?'Mức cược đã đổi. Kiểm tra mức mới trước khi sẵn sàng.':
            value.message==='Invalid wager change'?'Không thể đổi mức cược lúc này.':
            value.message==='Room limit'?'Bạn đang có quá nhiều phòng mở. Hãy rời phòng cũ.':
            value.message==='Connection replaced'?'Phòng đang mở ở tab khác. Hãy vào lại phòng tại tab này.':
            'Phòng hoặc lựa chọn đã đổi. Hãy đợi đồng bộ rồi thử lại.');
          if(value?.code==='P0001'&&['/rest/v1/rpc/time_limit_action','/rest/v1/rpc/time_limit_with_quests'].includes(path))throw new HttpError(409,
            value.message==='Set your player name first'?'Hãy đặt tên trước khi bắt đầu Time Limit.':
            value.message==='Time Limit start limit'?'Bạn đã bắt đầu quá nhiều lượt trong giờ qua. Hãy thử lại sau.':
            'Lượt không tồn tại, không thuộc hồ sơ này, hoặc khối gửi sai thứ tự/quá hạn.');
          if(value?.code==='P0001'&&path==='/rest/v1/rpc/race_action')throw new HttpError(409,
            value.message==='Set your player name first'?'Hãy đặt tên ở trang luyện tập trước khi vào phòng.':
            value.message==='Room limit: 3 per hour'?'Bạn đã tạo 3 phòng trong giờ qua. Hãy dùng phòng đã có hoặc đợi thêm.':
            value.message==='Room not found or expired'?'Phòng không tồn tại hoặc đã hết hạn 1 giờ.':
            'Phòng đã đầy/đóng, bạn không thuộc phòng, hoặc kết quả sai thứ tự/quá hạn.');
          throw new HttpError(502,'Không truy cập được cơ sở dữ liệu.');
        }
        return value;
      };
      const url=new URL(req.url,'https://'+req.headers.host),route=url.pathname.split('/').at(-1);
      if(route==='session-login'||route==='session-signup'||route==='login-name'){
        if(env.ACCOUNT_LOGIN_ENABLED!=='1')throw new HttpError(404,'Không có API này.');
        if(route==='session-signup')return await signUpByLoginName(req,{env,request,fetcher,send});
        if(route==='session-login')return await signInByLoginName(req,{env,request,fetcher,send});
        if(!['GET','POST'].includes(req.method))throw new HttpError(405,'Phương thức không hợp lệ.');
      }
      if(route==='economy-maintenance'){
        if(req.method!=='GET')throw new HttpError(405,'Phương thức không hợp lệ.');
        const cron=env.CRON_SECRET,token=/^Bearer (\S+)$/.exec(req.headers.authorization??'')?.[1];
        if(!cron||!token||Buffer.byteLength(token)!==Buffer.byteLength(cron)||
          !timingSafeEqual(Buffer.from(token),Buffer.from(cron)))throw new HttpError(401,'Tác vụ không được xác thực.');
        return send(200,await request('/rest/v1/rpc/economy_maintain',{method:'POST',body:{}}));
      }
      if(route==='navigation-season'&&req.method==='GET'){
        const now=encodeURIComponent(new Date().toISOString());
        const rows=await request('/rest/v1/shop_seasons?select=ends_at&starts_at=lte.'+now+'&or=(ends_at.is.null,ends_at.gt.'+now+')&order=ends_at.asc&limit=1');
        res.setHeader('Cache-Control','public, s-maxage=60, stale-while-revalidate=60');
        return send(200,{endsAt:rows[0]?.ends_at??null});
      }
      if(route==='skin-appearance'&&req.method==='GET'){
        const id=url.searchParams.get('id')??'';
        if(!/^[a-z0-9_-]{1,80}$/.test(id))throw new HttpError(400,'Mã skin không hợp lệ.');
        const skin=await request('/rest/v1/rpc/shop_skin_appearance',{method:'POST',body:{p_id:id}});
        if(!skin)throw new HttpError(404,'Không tìm thấy skin.');
        res.setHeader('Cache-Control','public, s-maxage=60, stale-while-revalidate=60');
        return send(200,skin);
      }
      if(route==='weekly-leaderboard'&&req.method==='GET'){
        const size=Number(url.searchParams.get('size')),week=url.searchParams.get('week')??'current';
        if(!Number.isInteger(size)||size<2||size>10||!['current','previous'].includes(week))
          throw new HttpError(400,'Danh mục bảng tuần không hợp lệ.');
        const board=await request('/rest/v1/rpc/economy_weekly_board',{method:'POST',
          body:{p_size:size,p_previous:week==='previous'}});
        res.setHeader('Cache-Control','public, s-maxage=15, stale-while-revalidate=15');
        return send(200,board);
      }
      if(route==='time-limit-leaderboard'&&req.method==='GET'){
        const mode=url.searchParams.get('mode');if(!TIME_LIMIT_MODES.includes(mode))throw new HttpError(400,'Danh mục Time Limit không hợp lệ.');
        const rows=await request('/rest/v1/rpc/time_limit_leaderboard',{method:'POST',body:{p_mode:mode}});
        if(url.searchParams.get('fresh')!=='1')res.setHeader('Cache-Control','public, s-maxage=15, stale-while-revalidate=15');return send(200,{rows});
      }
      if(route==='leaderboard'&&req.method==='GET'){
        const size=Number(url.searchParams.get('size'));if(![2,3].includes(size))throw new HttpError(400,'Chỉ có bảng 2×2 và 3×3.');
        const limit=url.searchParams.get('limit')??'10';
        if(!['10','1000'].includes(limit))throw new HttpError(400,'Invalid limit.');
        const rpc=limit==='1000'?'leaderboard_top1000':'leaderboard_with_nameplates';
        const rows=await request('/rest/v1/rpc/'+rpc,{method:'POST',body:{p_size:size}});
        res.setHeader('Cache-Control','public, s-maxage=15, stale-while-revalidate=15');return send(200,{rows});
      }
      if(route==='chat'&&req.method==='GET'){
        const before=url.searchParams.get('before'),after=url.searchParams.get('after');
        if((before&&after)||[before,after].some(v=>v!==null&&!/^[1-9]\d{0,14}$/.test(v)))throw new HttpError(400,'Vị trí tin nhắn không hợp lệ.');
        const query=new URLSearchParams({select:'id,display_name,message,created_at',limit:'15',
          order:after?'id.asc':'id.desc',created_at:'gt.'+new Date(Date.now()-172800000).toISOString()});
        if(before||after)query.set('id',before?'lt.'+before:'gt.'+after);
        const rows=await request('/rest/v1/community_chat?'+query);
        return send(200,{rows:after?rows:rows.reverse()});
      }
      if(route==='chat'&&req.method!=='POST')throw new HttpError(405,'Phương thức không hợp lệ.');
      if(!['player','solves','account','race','race-match','time-limit','practice','wallet','quests','skins','shop','champion','login-name','chat'].includes(route)||!['GET','POST','DELETE'].includes(req.method))throw new HttpError(404,'Không có API này.');
      const token=/^Bearer (\S+)$/.exec(req.headers.authorization??'')?.[1];if(!token||token.length>8192)throw new HttpError(401,'Cần phiên hồ sơ hợp lệ.');
      const user=await request('/auth/v1/user',{auth:token});if(!user?.id||(!user.email_confirmed_at&&user.is_anonymous!==true))throw new HttpError(401,'Phiên hồ sơ không hợp lệ. Hãy tải lại trang.');
      const allowed=await request('/rest/v1/rpc/consume_quota',{method:'POST',body:{p_user:user.id,p_kind:req.method==='GET'?'read':'write'}});
      if(!allowed)throw new HttpError(429,'Thao tác quá nhanh, thử lại sau một phút.');
      let body={};
      if(req.method==='POST'){
        if(req.body!==undefined){if(typeof req.body==='string'&&Buffer.byteLength(req.body)>300000)throw new HttpError(413,'Dữ liệu quá lớn.');body=typeof req.body==='string'?JSON.parse(req.body):req.body;}
        else{let length=0;const chunks=[];for await(const chunk of req){length+=chunk.length;if(length>300000)throw new HttpError(413,'Dữ liệu quá lớn.');chunks.push(chunk);}body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
        if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError(400,'Dữ liệu không hợp lệ.');
        if(Buffer.byteLength(JSON.stringify(body))>300000)throw new HttpError(413,'Dữ liệu quá lớn.');
      }
      if(route==='chat'){
        const message=typeof body.message==='string'?body.message.trim():'';
        if(!message||Array.from(message).length>300||message.includes('\u0000'))throw new HttpError(400,'Tin nhắn cần từ 1 đến 300 ký tự.');
        return send(201,await request('/rest/v1/rpc/send_community_chat',{method:'POST',body:{p_user:user.id,p_message:message}}));
      }
      if(route==='champion'){
        if(!['GET','POST'].includes(req.method))throw new HttpError(405,'Phương thức không hợp lệ.');
        const choice=req.method==='POST'?parseChampionClaim(body):undefined;
        if(req.method==='POST'&&!choice)throw new HttpError(400,championErrors.invalid_champion);
        return send(200,await request('/rest/v1/rpc/champion_'+(choice?body.action:'snapshot'),{
          method:'POST',body:{...choice,p_user:user.id}
        }));
      }
      if(route==='login-name'){
        if(req.method==='GET'){
          const rows=await request('/rest/v1/account_login_names?select=login_name&user_id=eq.'+encodeURIComponent(user.id));
          return send(200,{name:rows[0]?.login_name??null});
        }
        const name=normalizeLoginName(body.name);
        if(!name)throw new HttpError(400,'Tên đăng nhập cần 3–30 ký tự a–z, 0–9 hoặc dấu gạch dưới.');
        return send(200,{name:await request('/rest/v1/rpc/claim_account_login_name',{method:'POST',body:{p_user:user.id,p_name:name}})});
      }
      if(route==='shop'){
        if(!['GET','POST'].includes(req.method))throw new HttpError(405,'Phương thức không hợp lệ.');
        const action=parseShopAction(req.method,body);
        if(!action)throw new HttpError(400,shopErrors.invalid_action);
        return send(200,await request('/rest/v1/rpc/skin_shop_action',{method:'POST',body:{
          p_user:user.id,p_action:action.action,p_data:action.data,p_reference:action.reference
        }}));
      }
      if(route==='quests'){
        if(req.method!=='GET'&&req.method!=='POST')throw new HttpError(405,'Phương thức không hợp lệ.');
        const operation=req.method==='POST'?'economy_quest_heartbeat':'economy_progress_snapshot';
        return send(200,await request('/rest/v1/rpc/'+operation,{method:'POST',body:{p_user:user.id}}));
      }
      if(route==='wallet'){
        if(req.method!=='GET')throw new HttpError(405,'Phương thức không hợp lệ.');
        return send(200,await request('/rest/v1/rpc/economy_wallet_snapshot',{method:'POST',body:{p_user:user.id}}));
      }
      if(route==='practice'){
        if(req.method!=='POST')throw new HttpError(405,'Phương thức không hợp lệ.');
        let action;
        try{action=preparePracticeAction(body);}
        catch(error){throw new HttpError(400,error.message);}
        const result=await request('/rest/v1/rpc/practice_'+action.method,{
          method:'POST',body:{...action.input,p_user:user.id}
        });
        return send(200,action.method==='issue'?{...result,genVersion:action.genVersion}:result);
      }
      if(route==='skins'){
        if(!['GET','POST'].includes(req.method))throw new HttpError(405,'Phương thức không hợp lệ.');
        const equip=req.method==='POST',skin=equip?body.skinId:null;
        if(skin!==null&&(typeof skin!=='string'||!/^[a-z0-9_-]{1,80}$/.test(skin)))throw new HttpError(400,'Mã skin không hợp lệ.');
        return send(200,await request('/rest/v1/rpc/skin_inventory',{method:'POST',body:{
          p_user:user.id,p_equip:equip,p_skin:skin
        }}));
      }
      if(route==='race-match'||route==='race'||route==='time-limit'){
        if(!['GET','POST'].includes(req.method))throw new HttpError(405,'Phương thức không hợp lệ.');
        if(route==='race-match'){
          if(env.ONE_ON_ONE_MATCHES_ENABLED!=='1')throw new HttpError(404,'Chế độ này chưa mở.');
          const {handleOneOnOne}=await import('./one-on-one.mjs');
          try{return send(200,await handleOneOnOne({request,user,method:req.method,body,url}));}
          catch(error){if(error instanceof HttpError)throw error;throw new HttpError(400,error.message??'Không xử lý được trận đấu.');}
        }
        try{return send(200,await (route==='race'?handleRace:handleTimeLimit)({request,user,method:req.method,body,url}));}
        catch(error){if(error instanceof HttpError)throw error;throw new HttpError(400,error.message??'Không xử lý được trận đấu.');}
      }
      if(route==='account'&&req.method==='DELETE'){
        // Room snapshots include participant names and input records. Remove
        // shared rooms containing this account as part of data deletion too.
        await request('/rest/v1/race_rooms?players=cs.'+encodeURIComponent(JSON.stringify([{id:user.id}])) ,{method:'DELETE'});
        await request('/rest/v1/race_lobbies?players=cs.'+encodeURIComponent(JSON.stringify([{id:user.id}])) ,{method:'DELETE'});
        if(env.ONE_ON_ONE_MATCHES_ENABLED==='1')
          await request('/rest/v1/rpc/one_on_one_forget',{method:'POST',body:{p_user:user.id}});
        await request('/auth/v1/admin/users/'+encodeURIComponent(user.id),{method:'DELETE'});return send(200,{ok:true});
      }
      if(route==='player'){
        if(req.method==='POST'){
          const name=typeof body.name==='string'?body.name.trim().normalize('NFC'):'';
          if(!name||name.length>30||/[\p{Cc}\p{Cf}]/u.test(name))throw new HttpError(400,'Tên cần 1–30 ký tự, không chứa ký tự điều khiển.');
          // Scoped conflict target: request bodies never choose the owning account.
          await request('/rest/v1/profiles?on_conflict=id',{method:'POST',body:{id:user.id,name}});
        }else if(req.method!=='GET')throw new HttpError(405,'Phương thức không hợp lệ.');
        const profiles=await request('/rest/v1/profiles?id=eq.'+encodeURIComponent(user.id)+'&select=id,name');
        return send(200,profiles[0]??{id:user.id,name:null});
      }
      if(route==='solves'&&req.method==='GET'){
        if(url.searchParams.has('since')){
          const since=Number(url.searchParams.get('since'));
          if(!Number.isSafeInteger(since)||since<0)throw new HttpError(400,'Mốc đồng bộ không hợp lệ.');
          const rows=await request('/rest/v1/solves?user_id=eq.'+encodeURIComponent(user.id)+'&select=id,solve,penalty_override,deleted,revision,sync_version&sync_version=gt.'+since+'&order=sync_version.asc&limit=500');
          const cursor=rows.at(-1)?.sync_version??since;
          return send(200,{rows,cursor,hasMore:rows.length===500});
        }
        // Old deployed clients retain the full-history endpoint during rollout.
        const offset=Number(url.searchParams.get('offset')??0);if(!Number.isInteger(offset)||offset<0||offset>10000)throw new HttpError(400,'Trang không hợp lệ.');
        const rows=await request('/rest/v1/solves?user_id=eq.'+encodeURIComponent(user.id)+'&select=id,solve,penalty_override,deleted,revision&order=id.asc&limit=500&offset='+offset);
        return send(200,{rows});
      }
      if(route==='solves'&&req.method==='POST'){
        let solve;try{solve=verifySolve(body.solve);}catch(error){throw new HttpError(400,error.message);}
        if(body.penaltyOverride!==null&&!['none','+2','DNF'].includes(body.penaltyOverride))throw new HttpError(400,'Phạt chỉnh không hợp lệ.');
        if(typeof body.deleted!=='boolean'||typeof body.ranked!=='boolean'||(body.revision!==null&&(!Number.isSafeInteger(body.revision)||body.revision<1)))throw new HttpError(400,'Metadata không hợp lệ.');
        const operation=body.ranked?'save_solve_with_quests':'save_solve';
        const rows=await request('/rest/v1/rpc/'+operation,{method:'POST',body:{p_user:user.id,p_solve:solve,p_override:body.penaltyOverride,p_deleted:body.deleted,p_ranked:body.ranked&&[2,3].includes(solve.size),p_expected:body.revision}});
        return send(200,{row:rows[0]});
      }
      throw new HttpError(405,'Phương thức không hợp lệ.');
    }catch(error){send(error instanceof HttpError?error.status:400,{error:error instanceof HttpError?error.message:'Yêu cầu không hợp lệ hoặc dịch vụ chưa sẵn sàng.'});}
  };
}
