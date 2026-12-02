begin;

create function public.grant_starter_sakura_skin()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.user_inventory(user_id,kind,item_id)
    values(new.user_id,'skin','s1_epic_maglev_coil_01')
    on conflict (user_id,kind,item_id) do nothing;
  return new;
end;
$$;

revoke all on function public.grant_starter_sakura_skin() from public,anon,authenticated;
grant execute on function public.grant_starter_sakura_skin() to service_role;

create trigger grant_starter_sakura_skin after insert on public.user_wallets
  for each row execute function public.grant_starter_sakura_skin();

commit;
