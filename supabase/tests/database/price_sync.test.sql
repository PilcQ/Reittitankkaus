begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'a@test.example');
insert into public.saved_routes (name, user_id, origin, destination, route, is_default) values
  ('Mökki', '00000000-0000-0000-0000-000000000001', 'SRID=4326;POINT(24 60)', 'SRID=4326;POINT(25 60)', 'SRID=4326;LINESTRING(24 60, 25 60)', false),
  ('Työ', '00000000-0000-0000-0000-000000000001', 'SRID=4326;POINT(26 60)', 'SRID=4326;POINT(27 60)', 'SRID=4326;LINESTRING(26 60, 27 60)', true);

set local role service_role;

select results_eq(
  $$ select * from public.upsert_station_prices('test', '[
    {"id":"a","name":"A","city":"Lahti","lat":60.98,"lon":25.66,"prices":[
      {"fuel_type":"95E10","price_eur":1.759,"reported_at":"2026-12-20T10:00:00Z"},
      {"fuel_type":"Diesel","price_eur":1.699,"reported_at":"2026-12-20T10:00:00Z"}]},
    {"id":"b","name":"B","lat":61.5,"lon":23.8,"prices":[]}]') $$,
  $$ values (2, 2) $$, 'Asemat ja hinnat tallentuvat');
select is((select round(st_y(location::geometry)::numeric, 2) from public.stations where provider_station_id = 'a'),
  60.98, 'Leveys- ja pituusaste eivät vaihdu');

select results_eq(
  $$ select * from public.upsert_station_prices('test', '[
    {"id":"a","name":"A2","lat":60.98,"lon":25.66,"prices":[
      {"fuel_type":"95E10","price_eur":1.500,"reported_at":"2026-12-19T10:00:00Z"},
      {"fuel_type":"Diesel","price_eur":1.650,"reported_at":"2026-12-21T10:00:00Z"}]}]') $$,
  $$ values (1, 1) $$, 'Vain uudempi hinta päivittyy');
select is((select price_eur from public.fuel_prices where fuel_type = '95E10'), 1.759, 'Vanhempi hinta ei korvaa uudempaa');
select is((select price_eur from public.fuel_prices where fuel_type = 'Diesel'), 1.650, 'Uudempi hinta korvaa vanhan');
select is((select name from public.stations where provider_station_id = 'a'), 'A2', 'Aseman nimi päivittyy');
select lives_ok(
  $$ select * from public.upsert_station_prices('test', '[
    {"id":"c","name":"C","lat":60,"lon":25,"prices":[]},{"id":"c","name":"C","lat":60,"lon":25,"prices":[]}]') $$,
  'Sama asema kahdesti ei kaada erää');

update public.stations set fetched_at = now() - interval '31 days' where provider_station_id = 'a';
select is(public.delete_expired_stations(30), 1, 'Yli 30 päivää vanha asema poistuu');
select is((select count(*)::int from public.fuel_prices), 0, 'Hinnat poistuvat aseman mukana');
select throws_ok('select public.delete_expired_stations(0)', '22023', null, 'Nollaikä hylätään');

select results_eq('select max_detour_km from public.get_routes_to_sync(1)', 'values (2.0)', 'Reitit saa synkronointiin');
select is((select line #>> '{coordinates,0,0}' from public.get_routes_to_sync(1)), '26', 'Oletusreitti tulee ensin');

select ok(public.consume_route_search('00000000-0000-0000-0000-000000000001', 2), 'Ensimmäinen haku sallitaan');
select ok(public.consume_route_search('00000000-0000-0000-0000-000000000001', 2), 'Toinen haku sallitaan');
select ok(not public.consume_route_search('00000000-0000-0000-0000-000000000001', 2), 'Kolmas haku ylittää rajan');

reset role;
set local role authenticated;
select throws_ok($$ select * from public.upsert_station_prices('test', '[]') $$, '42501', null, 'Käyttäjä ei voi kirjoittaa hintoja');
select throws_ok('select * from public.get_routes_to_sync()', '42501', null, 'Käyttäjä ei näe synkronoitavia reittejä');
select throws_ok('delete from public.route_search_usage', '42501', null, 'Käyttäjä ei voi nollata päivärajaa');

select * from finish();
rollback;
