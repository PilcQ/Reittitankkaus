begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'a@test.example'),
  ('00000000-0000-0000-0000-000000000002', 'b@test.example');
insert into public.saved_routes (id, user_id, name, origin_name, origin, destination_name, destination, route, is_default)
values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000001', 'Mökki', 'Lahti',
   'SRID=4326;POINT(25.66 60.98)', 'Kuopio', 'SRID=4326;POINT(27.68 62.89)',
   'SRID=4326;LINESTRING(25.66 60.98,27.68 62.89)', false),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000001', 'Työ', 'Lahti',
   'SRID=4326;POINT(25.66 60.98)', 'Helsinki', 'SRID=4326;POINT(24.94 60.17)',
   'SRID=4326;LINESTRING(25.66 60.98,24.94 60.17)', true),
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-000000000001', 'Ilman lähtönimeä', null,
   'SRID=4326;POINT(25 61)', null, 'SRID=4326;POINT(24 60)', 'SRID=4326;LINESTRING(25 61,24 60)', false);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select is(public.get_route_line('00000000-0000-0000-0000-00000000000a'),
  '{"type":"LineString","coordinates":[[25.66,60.98],[27.68,62.89]]}'::jsonb, 'Reitin viiva on GeoJSON');
select results_eq('select name, detail, lat, lon from public.get_saved_places()',
  $$ values ('Työ', 'Helsinki', 60.17::float8, 24.94::float8), ('Mökki', 'Kuopio', 62.89, 27.68),
     ('Ilman lähtönimeä', null, 60, 24), ('Lahti', null, 60.98, 25.66) $$,
  'Oletusreitin määränpää on ensin, ja sama lähtöpaikka on kerran');
select throws_ok($$ select public.consume_place_search('00000000-0000-0000-0000-000000000001', 9) $$,
  '42501', null, 'Käyttäjä ei voi kutsua päivärajaa');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select is(public.get_route_line('00000000-0000-0000-0000-00000000000a'), null, 'Toisen reitti ei näy');
select is((select count(*)::int from public.get_saved_places()), 0, 'Toisen paikat eivät näy');

set local role service_role;
select ok(public.consume_route_search('00000000-0000-0000-0000-000000000001', 1), 'Reittihaku sallitaan');
select ok(public.consume_place_search('00000000-0000-0000-0000-000000000001', 1), 'Paikkahaulla on oma rajansa');
select ok(not public.consume_place_search('00000000-0000-0000-0000-000000000001', 1), 'Paikkahaun raja toimii');

set local role anon;
select is(public.record_visit('00000000-0000-0000-0000-0000000000f1'), 1, 'Ensimmäinen laite');
select is(public.record_visit('00000000-0000-0000-0000-0000000000f1'), 1, 'Sama laite lasketaan kerran');
select is(public.record_visit('00000000-0000-0000-0000-0000000000f2'), 2, 'Toinen laite');
select throws_ok('select * from private.visits', '42501', null, 'Tunnisteita ei voi lukea');

reset role;
update private.visits set day = day - 8 where device = '00000000-0000-0000-0000-0000000000f1';
set local role anon;
select is(public.record_visit('00000000-0000-0000-0000-0000000000f2'), 1, 'Yli viikon vanha käynti poistuu');

reset role;
select * from finish();
rollback;
