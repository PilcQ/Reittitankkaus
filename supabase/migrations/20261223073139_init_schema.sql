-- Reittitankkaus: perustaulut, käyttöoikeudet ja halvimman aseman haku reitin varrelta.

create extension if not exists postgis with schema extensions;

-- Ei näy Data API:ssa: sisäiset triggerifunktiot.
create schema if not exists private;

create type public.fuel_type as enum ('95E10', '98E5', 'Diesel');

-- ---------------------------------------------------------------------------
-- Taulut
-- ---------------------------------------------------------------------------

create table public.stations (
  id bigint generated always as identity primary key,
  provider text not null,
  provider_station_id text not null,
  name text not null,
  brand text,
  address text,
  city text,
  location extensions.geography(Point, 4326) not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_station_id)
);
comment on table public.stations is 'Huoltoasemat hintalähteittäin.';

create index stations_location_idx on public.stations using gist (location);

-- Vain viimeisin hinta per asema ja polttoaine. Hintahistoriaa ei tallenneta.
create table public.fuel_prices (
  station_id bigint not null references public.stations (id) on delete cascade,
  fuel_type public.fuel_type not null,
  price_eur numeric(5, 3) not null check (price_eur > 0),
  reported_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  primary key (station_id, fuel_type)
);
comment on column public.fuel_prices.reported_at is 'Milloin hinta oli voimassa lähteen mukaan.';
comment on column public.fuel_prices.fetched_at is 'Milloin hinta haettiin lähteestä.';

create table public.saved_routes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  origin_name text,
  origin extensions.geography(Point, 4326) not null,
  destination_name text,
  destination extensions.geography(Point, 4326) not null,
  route extensions.geography(LineString, 4326) not null
    check (extensions.st_npoints(route::extensions.geometry) between 2 and 50000),
  distance_m integer check (distance_m >= 0),
  duration_s integer check (duration_s >= 0),
  fuel_type public.fuel_type not null default '95E10',
  max_detour_km numeric(4, 1) not null default 2 check (max_detour_km between 0 and 50),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.saved_routes.route is 'Tieviiva haetaan reitityspalvelusta kerran, kun reitti tallennetaan.';

create index saved_routes_user_id_idx on public.saved_routes (user_id);
-- Käyttäjällä voi olla vain yksi oletusreitti.
create unique index saved_routes_one_default_idx on public.saved_routes (user_id) where is_default;

-- ---------------------------------------------------------------------------
-- Triggerit
-- ---------------------------------------------------------------------------

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger stations_set_updated_at
  before update on public.stations
  for each row execute function private.set_updated_at();

create trigger saved_routes_set_updated_at
  before update on public.saved_routes
  for each row execute function private.set_updated_at();

-- Kun reitti merkitään oletukseksi, edellinen oletus poistuu samalla.
create function private.clear_previous_default_route()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.saved_routes
  set is_default = false
  where user_id = new.user_id
    and is_default
    and id <> new.id;
  return new;
end;
$$;

create trigger saved_routes_clear_previous_default
  before insert or update of is_default on public.saved_routes
  for each row when (new.is_default)
  execute function private.clear_previous_default_route();

-- ---------------------------------------------------------------------------
-- Käyttöoikeudet ja RLS
-- ---------------------------------------------------------------------------

alter table public.stations enable row level security;
alter table public.fuel_prices enable row level security;
alter table public.saved_routes enable row level security;

revoke all on public.stations, public.fuel_prices, public.saved_routes
  from public, anon, authenticated;

-- Asemat ja hinnat: kirjautunut lukee, vain palvelin kirjoittaa.
grant select on public.stations, public.fuel_prices to authenticated;
grant select, insert, update, delete on public.saved_routes to authenticated;
grant select, insert, update, delete
  on public.stations, public.fuel_prices, public.saved_routes to service_role;

create policy "Kirjautunut lukee asemat" on public.stations
  for select to authenticated using (true);

create policy "Kirjautunut lukee hinnat" on public.fuel_prices
  for select to authenticated using (true);

create policy "Omien reittien luku" on public.saved_routes
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "Omien reittien lisäys" on public.saved_routes
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Omien reittien muokkaus" on public.saved_routes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Omien reittien poisto" on public.saved_routes
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- RPC: halvimmat asemat viivan varrelta
-- ---------------------------------------------------------------------------

-- Kertaluonteinen matka: viiva annetaan GeoJSON LineString -muodossa.
create function public.get_cheapest_along_line(
  p_line jsonb,
  p_fuel_type public.fuel_type,
  p_max_detour_km numeric default 2,
  p_max_price_age_hours integer default 720,
  p_limit integer default 20
)
returns table (
  station_id bigint,
  provider_station_id text,
  name text,
  brand text,
  address text,
  city text,
  lat double precision,
  lon double precision,
  price_eur numeric,
  reported_at timestamptz,
  distance_from_route_m integer,
  route_fraction double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_line extensions.geometry;
  v_geog extensions.geography;
  v_line_m extensions.geometry;
begin
  if p_line is null or p_line ->> 'type' is distinct from 'LineString' then
    raise exception 'p_line must be a GeoJSON LineString' using errcode = '22023';
  end if;
  if p_max_detour_km is null or p_max_detour_km < 0 or p_max_detour_km > 50 then
    raise exception 'p_max_detour_km must be between 0 and 50' using errcode = '22023';
  end if;

  v_line := extensions.st_force2d(extensions.st_setsrid(extensions.st_geomfromgeojson(p_line::text), 4326));
  if extensions.st_npoints(v_line) not between 2 and 50000 then
    raise exception 'p_line must have between 2 and 50000 points' using errcode = '22023';
  end if;

  v_geog := v_line::extensions.geography;
  -- ETRS-TM35FIN: metrinen taso Suomessa. Asteissa lähin kohta vääristyisi pohjoisessa.
  v_line_m := extensions.st_transform(v_line, 3067);

  return query
  select
    s.id,
    s.provider_station_id,
    s.name,
    s.brand,
    s.address,
    s.city,
    extensions.st_y(s.location::extensions.geometry),
    extensions.st_x(s.location::extensions.geometry),
    fp.price_eur,
    fp.reported_at,
    round(extensions.st_distance(s.location, v_geog))::integer as distance_m,
    extensions.st_linelocatepoint(
      v_line_m, extensions.st_transform(s.location::extensions.geometry, 3067)
    )
  from public.stations s
  left join public.fuel_prices fp
    on fp.station_id = s.id
    and fp.fuel_type = p_fuel_type
    and fp.reported_at >= now() - make_interval(hours => coalesce(p_max_price_age_hours, 720))
  where s.is_active
    and extensions.st_dwithin(s.location, v_geog, (p_max_detour_km * 1000)::double precision)
  order by fp.price_eur nulls last, distance_m, s.id
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
end;
$$;
comment on function public.get_cheapest_along_line is
  'Halvimmat asemat viivan varrelta. Lopussa ovat asemat, joilla ei ole tuoretta hintaa (price_eur on null). Etäisyys on linnuntietä yhteen suuntaan, ei todellinen lisäajomatka.';

-- Tallennettu reitti: viiva luetaan taulusta, reitityspalvelua ei kutsuta. RLS rajaa omiin reitteihin.
create function public.get_cheapest_along_route(
  p_route_id uuid,
  p_fuel_type public.fuel_type default null,
  p_max_detour_km numeric default null,
  p_max_price_age_hours integer default 720,
  p_limit integer default 20
)
returns table (
  station_id bigint,
  provider_station_id text,
  name text,
  brand text,
  address text,
  city text,
  lat double precision,
  lon double precision,
  price_eur numeric,
  reported_at timestamptz,
  distance_from_route_m integer,
  route_fraction double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_route public.saved_routes%rowtype;
begin
  select * into v_route from public.saved_routes r where r.id = p_route_id;
  if not found then
    raise exception 'Route not found' using errcode = 'P0002';
  end if;

  return query
  select * from public.get_cheapest_along_line(
    extensions.st_asgeojson(v_route.route)::jsonb,
    coalesce(p_fuel_type, v_route.fuel_type),
    coalesce(p_max_detour_km, v_route.max_detour_km),
    p_max_price_age_hours,
    p_limit
  );
end;
$$;

-- Hereilläpito: kevyt kysely, jota GitHub Actions kutsuu julkaistavalla avaimella.
create function public.keepalive()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$ select now() $$;

revoke execute on function
  public.get_cheapest_along_line(jsonb, public.fuel_type, numeric, integer, integer),
  public.get_cheapest_along_route(uuid, public.fuel_type, numeric, integer, integer),
  public.keepalive()
from public, anon, authenticated;

grant execute on function
  public.get_cheapest_along_line(jsonb, public.fuel_type, numeric, integer, integer),
  public.get_cheapest_along_route(uuid, public.fuel_type, numeric, integer, integer)
to authenticated, service_role;

grant execute on function public.keepalive() to anon, authenticated, service_role;
