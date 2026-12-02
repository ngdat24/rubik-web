begin;

-- Serialize with shop wallet operations and season maintenance.
select pg_advisory_xact_lock(584027,2);

alter table public.shop_seasons
  alter column ends_at drop not null,
  alter column legacy_shop_unlock_at drop not null;

-- NULL keeps the season open and its skins out of regular shop rotation.
update public.shop_seasons set ends_at=null,legacy_shop_unlock_at=null where id='season_01';

-- Keep the public Prometheus naming wrapper and the private implementation grants.
create or replace function public.skin_shop_action_before_prometheus(p_user uuid, p_action text, p_data jsonb, p_reference uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  wallet public.user_wallets; day_shop public.shop_daily_offers;
  crate_progress public.shop_crate_progress; progress public.season_gacha_progress;
  season public.shop_seasons; receipt public.shop_receipts; offer jsonb; utility record;
  drop_data jsonb; result jsonb := '[]'; inventory jsonb; selected_currency text; selected_tier text;
  current_shop_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  selected_crate text; quantity integer; cost integer; roll integer; milestone integer;
  rules jsonb:=public.shop_catalog(); crate_rule jsonb; wheel jsonb; per_spin integer;
  purple_pity integer; gold_pity integer; season_valid boolean := false; crate_catalog jsonb; effect_ids text[];
begin
  wallet:=public.economy_lock_wallet(p_user);

  if p_action <> 'get' then
    if p_reference is null then raise exception 'invalid_action'; end if;
    select * into receipt from public.shop_receipts where user_id = p_user and request_id = p_reference;
    if found and (receipt.action <> p_action or receipt.data <> p_data) then raise exception 'invalid_action'; end if;
  end if;

  insert into public.shop_daily_offers(user_id,shop_day,offers)
    values(p_user,current_shop_day,public.shop_make_offers(p_user,current_shop_day,wallet.shop_seed,0,'[]'))
    on conflict do nothing;
  select * into day_shop from public.shop_daily_offers offers where offers.user_id = p_user and offers.shop_day = current_shop_day;
  select * into season from public.shop_seasons where now() >= starts_at and (ends_at is null or now() < ends_at);
  if found then
    select count(distinct s.tier) = 5 and count(*) filter(where s.tier = 'gold') = 1
      and count(*) filter(where s.tier = 'red') = 1
      and coalesce(bool_and(s.season_id = season.id) filter(where s.tier in ('gold','red')),false)
      into season_valid from public.shop_season_pool pool join public.shop_skins s on s.id = pool.skin_id
      where pool.season_id = season.id;
    select * into progress from public.season_gacha_progress
      where user_id = p_user and season_id = season.id;
  end if;

  if receipt.request_id is not null then
    result := receipt.result;
  elsif p_action = 'buy_skin' then
    select value into offer from jsonb_array_elements(day_shop.offers)
      where value->>'id' = p_data->>'offerId' and value->'skin' <> 'null'::jsonb and value->>'purchased' = 'false';
    if not found then raise exception 'offer_unavailable'; end if;
    insert into public.user_inventory(user_id,kind,item_id) values(p_user,'skin',offer->'skin'->>'id')
      on conflict do nothing;
    if not found then raise exception 'already_owned'; end if;
    perform public.shop_change_balance(p_user,offer->>'currency',-(offer->>'price')::integer,'buy_skin',p_reference);
    select jsonb_agg(case when value = offer then value || '{"purchased":true}'::jsonb else value end order by ordinality)
      into day_shop.offers from jsonb_array_elements(day_shop.offers) with ordinality;
    update public.shop_daily_offers d set offers = day_shop.offers
      where d.user_id = p_user and d.shop_day = day_shop.shop_day;
  elsif p_action = 'reroll' then
    if day_shop.rerolls >= 4 then raise exception 'reroll_limit'; end if;
    if not exists(select 1 from jsonb_array_elements(day_shop.offers)
      where value->'skin' <> 'null'::jsonb and value->>'purchased' = 'false') then raise exception 'offer_unavailable'; end if;
    cost := (rules->'reroll'->>day_shop.rerolls)::integer;
    perform public.shop_change_balance(p_user,'CB',-cost,'reroll',p_reference);
    day_shop.rerolls := day_shop.rerolls+1;
    day_shop.offers := public.shop_make_offers(p_user,current_shop_day,wallet.shop_seed,day_shop.rerolls,day_shop.offers);
    update public.shop_daily_offers d set rerolls = day_shop.rerolls, offers = day_shop.offers
      where d.user_id = p_user and d.shop_day = day_shop.shop_day;
  elsif p_action = 'buy_utility' then
    select * into utility from public.shop_utility_catalog() where id = p_data->>'id';
    if not found then raise exception 'offer_unavailable'; end if;
    selected_currency := p_data->>'currency';
    cost := case selected_currency when 'CB' then utility.cb when 'ZN' then utility.zn end;
    if cost is null then raise exception 'invalid_action'; end if;
    if utility.days is null and exists(select 1 from public.user_inventory
      where user_id = p_user and kind = 'utility' and item_id = utility.id) then raise exception 'already_owned'; end if;
    perform public.shop_change_balance(p_user,selected_currency,-cost,'buy_utility',p_reference);
    insert into public.user_inventory as owned(user_id,kind,item_id,expires_at)
      values(p_user,'utility',utility.id,now()+make_interval(days => utility.days))
      on conflict (user_id,kind,item_id) do update set expires_at =
        greatest(owned.expires_at,now()) + make_interval(days => utility.days);
  elsif p_action = 'equip_skin' then
    if p_data->>'id' is not null and not exists(select 1 from public.user_inventory
      where user_id = p_user and kind = 'skin' and item_id = p_data->>'id') then raise exception 'not_owned'; end if;
    update public.user_inventory set is_equipped = false where user_id = p_user and kind = 'skin' and is_equipped;
    update public.user_inventory set is_equipped = true where user_id = p_user and kind = 'skin' and item_id = p_data->>'id';
  elsif p_action = 'equip_utility' then
    if p_data->>'slot' = 'sound' then
      effect_ids := array['fx_sound_purple_01'] || array(select sound_pack_id from public.shop_seasons);
    elsif p_data->>'slot' = 'trail' then
      effect_ids := array['fx_trail_purple_01','fx_trail_gold_01'];
    else raise exception 'invalid_action';
    end if;
    if p_data->>'id' is not null and not exists(select 1 from public.user_inventory
      where user_id = p_user and kind = 'utility' and item_id = p_data->>'id' and item_id = any(effect_ids))
      then raise exception 'not_owned'; end if;
    update public.user_inventory set is_equipped = item_id is not distinct from p_data->>'id'
      where user_id = p_user and kind = 'utility' and item_id = any(effect_ids);
  elsif p_action = 'open_crate' then
    selected_crate := p_data->>'crate'; quantity := (p_data->>'quantity')::integer;
    crate_rule:=rules->'crates'->selected_crate;
    cost:=case quantity when 1 then (crate_rule->>'single')::integer
      when (crate_rule->>'quantity')::integer then (crate_rule->>'batch')::integer end;
    purple_pity:=(crate_rule->>'purple')::integer;
    gold_pity:=nullif((crate_rule->>'gold')::integer,0);
    if cost is null then raise exception 'invalid_action'; end if;
    if (select count(distinct s.tier) from public.shop_skins s where selected_crate = any(s.crates)) <
      jsonb_array_length(crate_rule->'bands') then raise exception 'catalog_unavailable'; end if;
    perform public.shop_change_balance(p_user,crate_rule->>'currency',-cost,'open_crate',p_reference);
    insert into public.shop_crate_progress(user_id,crate) values(p_user,selected_crate) on conflict do nothing;
    select * into strict crate_progress from public.shop_crate_progress cp where cp.user_id = p_user and cp.crate = selected_crate;
    for draw in 1..quantity loop
      roll := public.shop_roll();
      selected_tier := public.shop_band(crate_rule->'bands',roll);
      if crate_progress.gold_misses+1 >= gold_pity then selected_tier := 'gold';
      elsif selected_tier not in ('gold','purple') and crate_progress.purple_misses+1 >= purple_pity then selected_tier := 'purple';
      end if;
      result := result || jsonb_build_array(public.shop_pick_skin(p_user,selected_tier,selected_crate,null,p_reference));
      crate_progress.purple_misses := case when selected_tier in ('gold','purple') then 0 else crate_progress.purple_misses+1 end;
      crate_progress.gold_misses := case when gold_pity is null or selected_tier = 'gold' then 0 else crate_progress.gold_misses+1 end;
    end loop;
    update public.shop_crate_progress cp set purple_misses = crate_progress.purple_misses, gold_misses = crate_progress.gold_misses
      where cp.user_id = p_user and cp.crate = selected_crate;
  elsif p_action = 'spin' then
    if not season_valid or p_data->>'season' is distinct from season.id then raise exception 'season_unavailable'; end if;
    if 30 = any(progress.claimed_milestones) then raise exception 'season_complete'; end if;
    wheel:=rules->'wheel';
    quantity:=coalesce((p_data->>'quantity')::integer,1);
    if not wheel->'batches' @> jsonb_build_array(quantity) then raise exception 'invalid_action'; end if;
    per_spin:=(wheel->>'single')::integer;
    progress.spin_count:=coalesce(progress.spin_count,0);
    progress.claimed_milestones:=coalesce(progress.claimed_milestones,'{}');
    quantity:=least(quantity,30-progress.spin_count);
    if wallet.zenith_balance < quantity*per_spin then raise exception 'insufficient_balance'; end if;
    for draw in 1..quantity loop
      perform public.shop_change_balance(p_user,'ZN',-per_spin,'season_spin',p_reference);
      progress.spin_count:=progress.spin_count+1;
      if progress.spin_count=30 then selected_tier:='red';
      elsif progress.spin_count=20 and not 20=any(progress.claimed_milestones) then selected_tier:='gold';
      else selected_tier:=public.shop_band(wheel->'bands',public.shop_roll()); end if;

      if selected_tier in ('cb100','cb200') then
        drop_data:=public.shop_change_balance(p_user,'CB',substring(selected_tier from 3)::integer,'season_spin_prize',p_reference);
      else
        drop_data:=public.shop_pick_skin(p_user,selected_tier,null,season.id,p_reference,false);
      end if;
      result:=result || jsonb_build_array(drop_data);
      foreach milestone in array array[5,10,15,20,30] loop
        if milestone=any(progress.claimed_milestones)
          or (progress.spin_count<milestone and selected_tier<>'red' and not (milestone=20 and selected_tier='gold'))
          then continue; end if;
        case milestone
          when 5 then drop_data:=public.shop_change_balance(p_user,'CB',(wheel->'milestoneCB'->>'5')::integer,'season_milestone',p_reference);
          when 10 then drop_data:=public.shop_pick_skin(p_user,'purple',null,season.id,p_reference,true);
          when 15 then
            insert into public.user_inventory(user_id,kind,item_id) values(p_user,'utility',season.sound_pack_id) on conflict do nothing;
            drop_data:=public.shop_change_balance(p_user,'CB',(wheel->'milestoneCB'->>'15')::integer,'season_milestone',p_reference)
              || jsonb_build_object('utility',season.sound_pack_id);
          when 20 then
            drop_data:=case when selected_tier='gold' then '{}'::jsonb
              else public.shop_pick_skin(p_user,'gold',null,season.id,p_reference,true) end;
          when 30 then drop_data:='{}';
        end case;
        progress.claimed_milestones:=array_append(progress.claimed_milestones,milestone);
        result:=result || jsonb_build_array(drop_data || jsonb_build_object('milestone',milestone));
      end loop;
      exit when selected_tier='red';
    end loop;
    insert into public.season_gacha_progress(user_id,season_id,spin_count,claimed_milestones)
      values(p_user,season.id,progress.spin_count,progress.claimed_milestones)
      on conflict(user_id,season_id) do update set spin_count = excluded.spin_count, claimed_milestones = excluded.claimed_milestones;
  elsif p_action <> 'get' then raise exception 'invalid_action';
  end if;

  if p_action <> 'get' and receipt.request_id is null then
    insert into public.shop_receipts(user_id,request_id,action,data,result) values(p_user,p_reference,p_action,p_data,result);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',owned.item_id,'kind',owned.kind,'equipped',owned.is_equipped,
    'expiresAt',owned.expires_at,'skin',to_jsonb(skin)) order by owned.kind,owned.item_id),'[]')
    into inventory from public.user_inventory owned left join public.shop_skins skin on owned.kind = 'skin' and skin.id = owned.item_id
    where owned.user_id = p_user and (owned.expires_at is null or owned.expires_at > now());
  select jsonb_object_agg(c.id,jsonb_build_object('enabled',
    (select count(distinct s.tier) from public.shop_skins s where c.id = any(s.crates)) >= c.tiers,
    'purpleMisses',coalesce(cp.purple_misses,0),'goldMisses',coalesce(cp.gold_misses,0)))
    into crate_catalog from (values ('core',3),('maglev',4),('quantum',3)) c(id,tiers)
    left join public.shop_crate_progress cp on cp.user_id = p_user and cp.crate = c.id;
  select * into strict wallet from public.user_wallets where user_id = p_user;
  return jsonb_build_object('cb',wallet.cubit_balance,'zn',wallet.zenith_balance,
    'catalog',rules,'offers',day_shop.offers,'rerolls',day_shop.rerolls,'inventory',inventory,'result',result,'crates',crate_catalog,
    'season',case when season_valid then jsonb_build_object('id',season.id,'name',season.name,'endsAt',season.ends_at,
      'spins',coalesce(progress.spin_count,0),'milestones',coalesce(progress.claimed_milestones,'{}')) end);
end;
$$;

create or replace function public.economy_close_season(p_id text)
returns public.economy_closed_seasons language plpgsql security invoker set search_path = '' as $$
declare
  season public.shop_seasons; receipt public.economy_closed_seasons; pending record; wallet record;
  ref uuid; affected integer:=0; refunded integer:=0; prior_setting text;
begin
  perform pg_advisory_xact_lock(584027,2);
  select * into receipt from public.economy_closed_seasons where season_id=p_id;
  if found then return receipt; end if;
  select * into season from public.shop_seasons where id=p_id;
  if not found or season.ends_at is null or season.ends_at>statement_timestamp() then raise exception 'season_not_closed'; end if;
  if exists(select 1 from public.shop_seasons older where older.ends_at<season.ends_at
    and not exists(select 1 from public.economy_closed_seasons closed where closed.season_id=older.id))
    then raise exception 'older_season_pending'; end if;
  prior_setting:=current_setting('rubik.economy_maintenance',true);
  perform set_config('rubik.economy_maintenance','on',true);
  perform public.economy_close_time_limits(season.ends_at);
  perform public.economy_close_weeks_through(season.ends_at);

  for pending in select round_id from public.economy_race_escrow
    where state='locked' and to_timestamp(start_ms/1000.0)<season.ends_at order by round_id
  loop
    perform public.economy_settle_race(pending.round_id,floor(extract(epoch from season.ends_at)*1000)::bigint,true);
    refunded:=refunded+1;
  end loop;
  ref:=gen_random_uuid();
  for wallet in select * from public.user_wallets order by user_id
  loop
    perform public.economy_change_balance(wallet.user_id,'CB',wallet.cubit_balance/2-wallet.cubit_balance,'season_reset',ref);
    perform public.economy_change_balance(wallet.user_id,'ZN',-wallet.zenith_balance,'season_reset',ref);
    affected:=affected+1;
  end loop;
  insert into public.economy_closed_seasons(season_id,reference_id,cut_off,wallets,refunds)
    values(p_id,ref,season.ends_at,affected,refunded) returning * into receipt;
  perform set_config('rubik.economy_maintenance',coalesce(prior_setting,''),true);
  return receipt;
end;
$$;

commit;
