create schema if not exists studyroom_private;
revoke all on schema studyroom_private from public, anon, authenticated;
grant usage on schema studyroom_private to service_role;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'studyroom_key_encryption_v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'base64'), 'studyroom_key_encryption_v1');
  end if;
end $$;

create function studyroom_private.encryption_secret() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'studyroom_key_encryption_v1'
$$;
revoke all on function studyroom_private.encryption_secret() from public, anon, authenticated;
grant execute on function studyroom_private.encryption_secret() to service_role;

create function public.studio_encryption_secret() returns text
language sql stable security invoker set search_path = '' as $$
  select studyroom_private.encryption_secret()
$$;
revoke all on function public.studio_encryption_secret() from public, anon, authenticated;
grant execute on function public.studio_encryption_secret() to service_role;
grant delete on public.studio_keys to service_role;