-- Hintojen haku käynnistyy tietokannan omasta ajastuksesta kerran tunnissa.
-- GitHubin ajastus voi viivästyä tai jäädä väliin, joten se on vain varalla.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Ajastuksen oma satunnainen salaisuus. Se syntyy tietokannassa eikä näy missään muualla.
select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'sync_prices_cron_secret',
  'Ajastettu työ todistaa tällä itsensä sync-prices-funktiolle'
);

-- Tarkistaa ajastuksen salaisuuden. Vain palvelimen (service_role) käytössä.
create function public.is_cron_secret(p_secret text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'sync_prices_cron_secret' and decrypted_secret = p_secret
  );
$$;
revoke execute on function public.is_cron_secret(text) from public, anon, authenticated;
grant execute on function public.is_cron_secret(text) to service_role;

-- Kutsuu sync-prices-funktiota. Ei tee mitään, ennen kuin Vaultissa on project_url.
create function private.request_price_sync()
returns bigint
language sql
security invoker
set search_path = ''
as $$
  select net.http_post(
    url := u.decrypted_secret || '/functions/v1/sync-prices',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets u, vault.decrypted_secrets s
  where u.name = 'project_url' and s.name = 'sync_prices_cron_secret';
$$;
revoke execute on function private.request_price_sync() from public, anon, authenticated;

select cron.schedule('sync-prices', '7 * * * *', 'select private.request_price_sync()');
