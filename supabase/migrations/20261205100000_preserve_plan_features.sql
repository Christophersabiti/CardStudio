-- Plan edits from the admin catalog used to insert every new version with empty
-- features, silently removing QR colours, logos, SVG export and scan totals from
-- paid plans. A new version now inherits the features of the newest earlier
-- version of the same plan that has any, so a version already emptied by the old
-- behaviour regains them the next time it is saved.
create or replace function public.admin_commercial_update(actor uuid,action text,target uuid,body jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare next_plan uuid; next_version integer; starts_at timestamptz; previous_terms jsonb; inherited_features jsonb;
begin
 perform pg_advisory_xact_lock(70060201);
 if not exists(select 1 from public.users where id=actor and app_role='superadmin' and status='active' and not clerk_disabled) then raise exception 'Superadmin required' using errcode='42501'; end if;
 if action='settings' then
  update public.commercial_settings set quotas_enabled=(body->>'quotas_enabled')::boolean,checkout_enabled=(body->>'checkout_enabled')::boolean,trial_enabled=(body->>'trial_enabled')::boolean,trial_days=(body->>'trial_days')::integer,trial_plan_id=nullif(body->>'trial_plan_id','')::uuid,updated_at=now() where id;
 elsif action='account' then
  if target=actor then raise exception 'You cannot change your own access here' using errcode='23514'; end if;
  if not exists(select 1 from public.users where id=target and status<>'deleted') then raise exception 'Account unavailable'; end if;
  update public.users set app_role=body->>'app_role',status=body->>'status' where id=target;
  if not exists(select 1 from public.users where app_role='superadmin' and status='active' and not clerk_disabled) then raise exception 'Keep an active superadmin' using errcode='23514'; end if;
 elsif action='plan' then
  starts_at:=coalesce(nullif(body->>'effective_at','')::timestamptz,now());
  select to_jsonb(p)||jsonb_build_object('price',to_jsonb(pp)) into previous_terms from public.plans p left join lateral (select x.* from public.plan_prices x where x.plan_id=p.id order by x.effective_at desc limit 1) pp on true where p.code=body->>'code' and p.enabled and p.effective_at<=now() order by p.effective_at desc,p.version desc limit 1;
  select coalesce(max(version),0)+1 into next_version from public.plans where code=body->>'code';
  select p.features into inherited_features from public.plans p where p.code=body->>'code' and p.features<>'{}'::jsonb order by p.version desc limit 1;
  insert into public.plans(code,version,name,enabled,active_cards,active_groups,active_qr_codes,monthly_cards,monthly_qr_codes,storage_bytes,monthly_stamps,effective_at,features)
   values(body->>'code',next_version,body->>'name',(body->>'enabled')::boolean,(body->>'active_cards')::integer,(body->>'active_groups')::integer,(body->>'active_qr_codes')::integer,(body->>'monthly_cards')::integer,(body->>'monthly_qr_codes')::integer,(body->>'storage_bytes')::bigint,(body->>'monthly_stamps')::integer,starts_at,coalesce(inherited_features,'{}'::jsonb)) returning id into next_plan;
  if body->>'code'<>'free' then
   insert into public.plan_prices(plan_id,currency,currency_exponent,interval,amount_minor,enabled,effective_at) values(next_plan,body->>'currency',(body->>'currency_exponent')::smallint,body->>'interval',(body->>'amount_minor')::bigint,(body->>'enabled')::boolean,starts_at);
  end if;
 else raise exception 'Unknown administrative action'; end if;
 if not exists(select 1 from public.plans where code='free' and enabled and effective_at<=now()) then raise exception 'An effective Free plan is required'; end if;
 insert into public.admin_audit(actor_id,action,target_id,details) values(actor,action,coalesce(next_plan,target)::text,case when action='plan' then jsonb_build_object('before',coalesce(previous_terms,'null'::jsonb),'after',body) else body end);
end $$;

revoke all on function public.admin_commercial_update(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_commercial_update(uuid,text,uuid,jsonb) to service_role;
