-- Web-sovellus: reitin viiva kartalle, valmiit paikat, paikkahaun päiväraja ja käyttäjämäärä.

-- Tallennetun reitin viiva GeoJSON-muodossa. RLS rajaa omiin reitteihin.
create function public.get_route_line(p_route_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select extensions.st_asgeojson(r.route)::jsonb from public.saved_routes r where r.id = p_route_id;
$$;

-- Omien reittien määränpäät ja lähtöpaikat paikkahaun valmiiksi vaihtoehdoiksi.
create function public.get_saved_places()
returns table (name text, detail text, lat double precision, lon double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  select x.name, x.detail,
    extensions.st_y(x.location::extensions.geometry), extensions.st_x(x.location::extensions.geometry)
  from (
    select r.name, r.destination_name as detail, r.destination as location, r.is_default, r.created_at, 0 as kind
    from public.saved_routes r
    union all
    select * from (
      select distinct on (r.origin_name)
        r.origin_name, null::text, r.origin, r.is_default, r.created_at, 1
      from public.saved_routes r
      where r.origin_name is not null
      order by r.origin_name, r.created_at desc
    ) origins
  ) x
  order by x.kind, x.is_default desc, x.created_at
  limit 10;
$$;

-- Paikkahaulla on oma päiväraja, koska kirjoittaessa haetaan useita kertoja.
alter table public.route_search_usage add column place_count integer not null default 0;

create function public.consume_place_search(p_user_id uuid, p_daily_limit integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Helsinki')::date;
begin
  if p_daily_limit is null or p_daily_limit < 1 then
    return false;
  end if;
  insert into public.route_search_usage as u (user_id, day, place_count)
  values (p_user_id, v_today, 1)
  on conflict (user_id, day) do update set place_count = u.place_count + 1
  where u.place_count < p_daily_limit;
  return found;
end;
$$;

-- Suuntaa-antava käyttäjämäärä kuten Sveitsin rinteet -sovelluksessa: satunnainen laitetunniste
-- ja päivä. Ei IP-osoitteita eikä yhteyttä käyttäjätiliin.
create table private.visits (
  device uuid not null,
  day date not null,
  primary key (day, device)
);
alter table private.visits enable row level security;
revoke all on private.visits from public, anon, authenticated;

-- Kirjaa laitteen käynnin tälle päivälle ja palauttaa 7 päivän eri laitteiden määrän.
-- Security definer, koska kutsuja ei saa lukea eikä kirjoittaa taulua muuten.
create function public.record_visit(device uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Helsinki')::date;
  n integer;
begin
  insert into private.visits (device, day) values (record_visit.device, today)
  on conflict do nothing;
  -- Vanhat rivit pois: taulussa on vain laskemiseen tarvittava viikko.
  delete from private.visits where day < today - 7;
  select count(distinct v.device) into n from private.visits v where v.day > today - 7;
  return n;
end;
$$;

revoke execute on function
  public.get_route_line(uuid),
  public.get_saved_places(),
  public.consume_place_search(uuid, integer),
  public.record_visit(uuid)
from public, anon, authenticated;

grant execute on function public.get_route_line(uuid), public.get_saved_places()
to authenticated, service_role;
grant execute on function public.consume_place_search(uuid, integer) to service_role;
grant execute on function public.record_visit(uuid) to anon, authenticated;
