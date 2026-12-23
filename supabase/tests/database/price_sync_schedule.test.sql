begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select is((select schedule from cron.job where jobname = 'sync-prices' and active), '7 * * * *', 'Haku on ajastettu kerran tunnissa');
select is(private.request_price_sync(), null, 'Ilman project_url-arvoa ei kutsuta mitään');

select vault.create_secret('http://127.0.0.1:9', 'project_url');
select isnt(private.request_price_sync(), null, 'project_url käynnistää kutsun');

set local role service_role;
select ok(not public.is_cron_secret('wrong'), 'Väärä salaisuus hylätään');
select ok(public.is_cron_secret(
  (select decrypted_secret from vault.decrypted_secrets where name = 'sync_prices_cron_secret')), 'Oikea salaisuus kelpaa');

reset role;
set local role authenticated;
select throws_ok($$ select public.is_cron_secret('x') $$, '42501', null, 'Käyttäjä ei voi kokeilla salaisuuksia');

select * from finish();
rollback;
