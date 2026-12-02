begin;

insert into auth.users(id,email) values
  ('e6222222-2222-4222-8222-222222222222','starter-sakura@example.invalid');
insert into public.profiles(id,name) values
  ('e6222222-2222-4222-8222-222222222222','Starter Sakura Test');

set local role service_role;
do $$
declare
  player uuid := 'e6222222-2222-4222-8222-222222222222';
  skin_id text := 's1_epic_maglev_coil_01';
  shop jsonb;
begin
  shop := public.skin_shop_action(player,'get','{}',null);
  if not exists (
    select 1 from jsonb_array_elements(shop->'inventory') as item
    where item->>'id'=skin_id and item->'skin'->>'name'='Phú Sĩ Anh Đào'
      and item->'equipped'='false'::jsonb and item->'expiresAt'='null'::jsonb
  ) then raise exception 'New wallet is missing the permanent starter skin'; end if;

  perform public.skin_shop_action(player,'equip_skin',jsonb_build_object('id',skin_id),gen_random_uuid());
  perform public.skin_shop_action(player,'get','{}',null);
  if (select count(*) from public.user_inventory
      where user_id=player and kind='skin' and item_id=skin_id and is_equipped) <> 1
  then raise exception 'Repeated wallet initialization did not preserve the equipped starter skin'; end if;
end;
$$;

rollback;
