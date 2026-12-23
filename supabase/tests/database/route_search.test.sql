begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'a@test.example'),
  ('00000000-0000-0000-0000-000000000002', 'b@test.example');

-- Reitti kulkee itään leveyspiiriä 60.7 pitkin. 0.01 leveysastetta on noin 1,11 km.
insert into public.stations (provider, provider_station_id, name, location, is_active) values
  ('test', 'near',     'Lähellä',      'SRID=4326;POINT(24.20 60.709)', true),
  ('test', 'cheap',    'Halvin',       'SRID=4326;POINT(24.80 60.691)', true),
  ('test', 'far',      'Kaukana',      'SRID=4326;POINT(24.50 60.80)',  true),
  ('test', 'stale',    'Vanha hinta',  'SRID=4326;POINT(24.50 60.70)',  true),
  ('test', 'inactive', 'Suljettu',     'SRID=4326;POINT(24.60 60.70)',  false),
  ('test', 'diesel',   'Vain diesel',  'SRID=4326;POINT(24.40 60.70)',  true);

insert into public.fuel_prices (station_id, fuel_type, price_eur, reported_at)
select s.id, v.fuel::public.fuel_type, v.price, now() - v.age
from (values
  ('near',     '95E10',  1.799, interval '1 hour'),
  ('cheap',    '95E10',  1.699, interval '2 hours'),
  ('far',      '95E10',  1.500, interval '1 hour'),
  ('stale',    '95E10',  1.400, interval '40 days'),
  ('inactive', '95E10',  1.300, interval '1 hour'),
  ('diesel',   'Diesel', 1.650, interval '1 hour')
) as v (sid, fuel, price, age)
join public.stations s on s.provider_station_id = v.sid;

insert into public.saved_routes (id, user_id, name, origin, destination, route, is_default) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Työ',
   'SRID=4326;POINT(24 60.7)', 'SRID=4326;POINT(25 60.7)',
   'SRID=4326;LINESTRING(24 60.7, 24.25 60.7, 24.5 60.7, 24.75 60.7, 25 60.7)', true),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'Mökki',
   'SRID=4326;POINT(24 60.7)', 'SRID=4326;POINT(25 60.7)',
   'SRID=4326;LINESTRING(24 60.7, 25 60.7)', true);

-- RLS päällä
select ok((select bool_and(relrowsecurity) from pg_class
  where oid in ('public.stations'::regclass, 'public.fuel_prices'::regclass, 'public.saved_routes'::regclass)),
  'RLS on päällä kaikissa tauluissa');

-- Käyttäjä A
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';

select results_eq(
  $$ select name from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001') $$,
  $$ values ('Halvin'), ('Lähellä'), ('Vanha hinta'), ('Vain diesel') $$,
  'Halvin ensin, hinnattomat lopussa; kaukainen ja suljettu jäävät pois');
select results_eq(
  $$ select name from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', 'Diesel') where price_eur is not null $$,
  $$ values ('Vain diesel') $$, 'Polttoaine voidaan vaihtaa');
select results_eq(
  $$ select name from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', p_max_detour_km => 15) where price_eur is not null $$,
  $$ values ('Kaukana'), ('Halvin'), ('Lähellä') $$, 'Suurempi poikkeama tuo kaukaisen aseman mukaan');
select is_empty(
  $$ select 1 from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', p_max_detour_km => 0.5) where price_eur is not null $$,
  'Pieni poikkeama rajaa hinnalliset pois');
select results_eq(
  $$ select provider_station_id, price_eur, reported_at from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', p_max_detour_km => 0.5) $$,
  $$ values ('stale', null::numeric, null::timestamptz), ('diesel', null, null) $$,
  'Hinnattoman aseman hinta ja aika ovat tyhjiä, ja lähteen tunnus on mukana');
select results_eq(
  $$ select name from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', p_limit => 2) $$,
  $$ values ('Halvin'), ('Lähellä') $$, 'Hinnalliset mahtuvat rajaan ennen hinnattomia');
select results_eq(
  $$ select name from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', p_max_price_age_hours => 1000) where price_eur is not null $$,
  $$ values ('Vanha hinta'), ('Halvin'), ('Lähellä') $$, 'Hinnan ikäraja toimii');
select is((select count(*)::int from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001', p_limit => 1)),
  1, 'Tulosten määrä rajautuu');
select ok((select distance_from_route_m between 950 and 1050
  from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001') where name = 'Halvin'),
  'Etäisyys reitistä on noin kilometrin');
select ok((select abs(route_fraction - 0.8) < 0.01
  from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000001') where name = 'Halvin'),
  'Sijainti reitillä on noin 80 %');
select results_eq(
  $$ select name from public.get_cheapest_along_line(
       '{"type":"LineString","coordinates":[[24,60.7],[24.5,60.7]]}', '95E10') where price_eur is not null $$,
  $$ values ('Lähellä') $$, 'Kertaluonteinen viiva toimii');
select throws_ok(
  $$ select * from public.get_cheapest_along_line('{"type":"Point","coordinates":[24,60.7]}', '95E10') $$,
  '22023', null, 'Muu kuin LineString hylätään');
select throws_ok(
  $$ select * from public.get_cheapest_along_line('{"type":"LineString","coordinates":[[24,60.7],[25,60.7]]}', '95E10', 51) $$,
  '22023', null, 'Liian suuri poikkeama hylätään');

select results_eq('select name from public.saved_routes', $$ values ('Työ') $$, 'Näkee vain omat reitit');
select throws_ok(
  $$ select * from public.get_cheapest_along_route('10000000-0000-0000-0000-000000000002') $$,
  'P0002', null, 'Toisen reitillä ei voi hakea');
select throws_ok(
  $$ insert into public.saved_routes (user_id, name, origin, destination, route) values
     ('00000000-0000-0000-0000-000000000002', 'x', 'SRID=4326;POINT(24 60)', 'SRID=4326;POINT(25 60)', 'SRID=4326;LINESTRING(24 60, 25 60)') $$,
  '42501', null, 'Toiselle ei voi lisätä reittiä');
select throws_ok(
  $$ update public.saved_routes set user_id = '00000000-0000-0000-0000-000000000002' $$,
  '42501', null, 'Reittiä ei voi siirtää toiselle');
select is_empty(
  $$ update public.saved_routes set name = 'x' where id = '10000000-0000-0000-0000-000000000002' returning 1 $$,
  'Toisen reittiä ei voi muokata');
select is_empty(
  $$ delete from public.saved_routes where id = '10000000-0000-0000-0000-000000000002' returning 1 $$,
  'Toisen reittiä ei voi poistaa');

select lives_ok(
  $$ insert into public.saved_routes (id, name, origin, destination, route, is_default) values
     ('10000000-0000-0000-0000-000000000003', 'Kauppa', 'SRID=4326;POINT(24 60)', 'SRID=4326;POINT(25 60)', 'SRID=4326;LINESTRING(24 60, 25 60)', true) $$,
  'Oman reitin voi lisätä ilman user_id:tä');
select results_eq('select name from public.saved_routes where is_default', $$ values ('Kauppa') $$,
  'Uusi oletusreitti korvaa vanhan');
select lives_ok(
  $$ update public.saved_routes set is_default = true where name = 'Työ' $$, 'Oletuksen voi vaihtaa');
select results_eq('select name from public.saved_routes where is_default', $$ values ('Työ') $$,
  'Oletuksia on vain yksi');

select throws_ok($$ update public.fuel_prices set price_eur = 0.01 $$, '42501', null, 'Käyttäjä ei voi muuttaa hintoja');
select throws_ok($$ delete from public.stations $$, '42501', null, 'Käyttäjä ei voi poistaa asemia');

-- Kirjautumaton
reset role;
set local role anon;
select throws_ok('select * from public.stations', '42501', null, 'Kirjautumaton ei lue asemia');
select throws_ok('select * from public.saved_routes', '42501', null, 'Kirjautumaton ei lue reittejä');
select throws_ok(
  $$ select * from public.get_cheapest_along_line('{"type":"LineString","coordinates":[[24,60.7],[25,60.7]]}', '95E10') $$,
  '42501', null, 'Kirjautumaton ei voi hakea');
select lives_ok('select public.keepalive()', 'Hereilläpito toimii ilman kirjautumista');

-- Käyttäjän B oletusreitti on ennallaan
reset role;
select ok((select is_default from public.saved_routes where id = '10000000-0000-0000-0000-000000000002'),
  'Oletuksen vaihto ei koske muiden reittejä');

select * from finish();
rollback;
