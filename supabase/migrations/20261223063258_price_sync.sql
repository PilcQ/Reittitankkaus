-- Hintojen synkronointi: eräpäivitys, vanhentuneiden poisto ja hakujen päiväraja.
-- Kaikki funktiot ovat vain palvelimen (service_role) käytössä.

-- Milloin aseman tiedot viimeksi haettiin lähteestä. HEREn ehdot rajaavat säilytyksen 30 päivään.
alter table public.stations add column fetched_at timestamptz not null default now();

create index stations_fetched_at_idx on public.stations (fetched_at);

-- Tallentaa asemat ja hinnat yhdellä kutsulla. Vanhempi hinta ei korvaa uudempaa.
-- p_stations: [{id, name, brand, address, city, lat, lon, prices: [{fuel_type, price_eur, reported_at}]}]
create function public.upsert_station_prices(p_provider text, p_stations jsonb)
returns table (station_count integer, price_count integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stations integer;
  v_prices integer;
begin
  insert into public.stations as s
    (provider, provider_station_id, name, brand, address, city, location)
  select distinct on (x.id)
    p_provider, x.id, x.name, x.brand, x.address, x.city,
    extensions.st_setsrid(extensions.st_makepoint(x.lon, x.lat), 4326)::extensions.geography
  from jsonb_to_recordset(p_stations) as x (
    id text, name text, brand text, address text, city text,
    lat double precision, lon double precision
  )
  order by x.id
  on conflict (provider, provider_station_id) do update set
    name = excluded.name,
    brand = excluded.brand,
    address = excluded.address,
    city = excluded.city,
    location = excluded.location,
    is_active = true,
    fetched_at = now();
  get diagnostics v_stations = row_count;

  insert into public.fuel_prices as fp (station_id, fuel_type, price_eur, reported_at)
  select distinct on (s.id, p.fuel_type)
    s.id, p.fuel_type, p.price_eur, p.reported_at
  from jsonb_array_elements(p_stations) as x (station)
  cross join lateral jsonb_to_recordset(x.station -> 'prices') as p (
    fuel_type public.fuel_type, price_eur numeric, reported_at timestamptz
  )
  join public.stations s
    on s.provider = p_provider and s.provider_station_id = x.station ->> 'id'
  order by s.id, p.fuel_type, p.reported_at desc
  on conflict (station_id, fuel_type) do update set
    price_eur = excluded.price_eur,
    reported_at = excluded.reported_at,
    fetched_at = now()
  where excluded.reported_at >= fp.reported_at;
  get diagnostics v_prices = row_count;

  return query select v_stations, v_prices;
end;
$$;

-- Poistaa asemat (ja niiden hinnat), joita ei ole haettu lähteestä määräaikaan.
create function public.delete_expired_stations(p_max_age_days integer default 30)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_max_age_days is null or p_max_age_days < 1 then
    raise exception 'p_max_age_days must be at least 1' using errcode = '22023';
  end if;
  delete from public.fuel_prices
  where fetched_at < now() - make_interval(days => p_max_age_days);
  delete from public.stations
  where fetched_at < now() - make_interval(days => p_max_age_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- Tallennetut reitit, joiden varrelta hinnat haetaan. Oletusreitit ensin.
create function public.get_routes_to_sync(p_limit integer default 50)
returns table (route_id uuid, line jsonb, max_detour_km numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, extensions.st_asgeojson(r.route)::jsonb, r.max_detour_km
  from public.saved_routes r
  order by r.is_default desc, r.updated_at desc, r.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

-- Käyttäjän uusien matkojen määrä päivässä. Jokainen haku voi maksaa hintalähteessä.
create table public.route_search_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  search_count integer not null default 0,
  primary key (user_id, day)
);
alter table public.route_search_usage enable row level security;
revoke all on public.route_search_usage from public, anon, authenticated;
grant select, insert, update, delete on public.route_search_usage to service_role;

-- Palauttaa true, jos haku mahtuu päivärajaan.
create function public.consume_route_search(p_user_id uuid, p_daily_limit integer)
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
  delete from public.route_search_usage where user_id = p_user_id and day < v_today;
  insert into public.route_search_usage as u (user_id, day, search_count)
  values (p_user_id, v_today, 1)
  on conflict (user_id, day) do update set search_count = u.search_count + 1
  where u.search_count < p_daily_limit;
  return found;
end;
$$;

revoke execute on function
  public.upsert_station_prices(text, jsonb),
  public.delete_expired_stations(integer),
  public.get_routes_to_sync(integer),
  public.consume_route_search(uuid, integer)
from public, anon, authenticated;

grant execute on function
  public.upsert_station_prices(text, jsonb),
  public.delete_expired_stations(integer),
  public.get_routes_to_sync(integer),
  public.consume_route_search(uuid, integer)
to service_role;
