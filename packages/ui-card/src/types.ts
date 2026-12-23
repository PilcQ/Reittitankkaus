export const FUEL_TYPES = ["95E10", "98E5", "Diesel"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

/** GeoJSON-järjestys: [lon, lat]. */
export type Position = [number, number];

export interface Place {
  name: string;
  /** Tarkenne samannimisten erottamiseen, esim. kunta. */
  detail?: string;
  position: Position;
  /** Laitteen sijainti haun hetkellä, ei nimetty paikka. */
  is_current?: boolean;
}

export interface RouteLine {
  line: Position[];
  distance_m: number;
  duration_s: number;
}

export interface SavedRoute {
  id: string;
  name: string;
  origin_name: string | null;
  destination_name: string | null;
  distance_m: number | null;
  duration_s: number | null;
  fuel_type: FuelType;
  max_detour_km: number;
  is_default: boolean;
}

/** Sama muoto kuin get_cheapest_along_route-funktion rivillä. */
export interface StationResult {
  station_id: number | string;
  /** Aseman tunnus hintalähteessä. */
  provider_station_id: string;
  name: string;
  brand: string | null;
  address: string | null;
  city: string | null;
  lat: number;
  lon: number;
  /** null = asemalla ei ole tuoretta hintaa valitulle polttoaineelle. */
  price_eur: number | null;
  /** ISO 8601. null, kun hintaa ei ole. */
  reported_at: string | null;
  /** Linnuntietä yhteen suuntaan. */
  distance_from_route_m: number;
  /** Kohta reitillä: 0 = lähtö, 1 = perillä. */
  route_fraction: number;
}

export type PricedStation = StationResult & { price_eur: number; reported_at: string };

export const hasPrice = (station: StationResult): station is PricedStation =>
  station.price_eur !== null && station.reported_at !== null;

export interface SearchOptions {
  fuel_type: FuelType;
  max_detour_km: number;
}

export interface TripRequest extends SearchOptions {
  origin: Place;
  destination: Place;
  save: { name: string; is_default: boolean } | null;
}

/** Sama muoto kuin route-search-funktion vastauksella. */
export interface TripResult {
  route: RouteLine;
  saved_route_id: string | null;
  stations: StationResult[];
}

/** Kertaluonteinen matka. Tieviiva säilyy mukana, jotta uutta reitityskutsua ei tarvita. */
export interface Trip extends SearchOptions {
  origin: Place;
  destination: Place;
  route: RouteLine;
}

/** results-change-tapahtuman tiedot. target on null, kun kortilla ei ole reittiä. */
export interface CardResults {
  target: SearchTarget | null;
  /** null, kun tuloksia haetaan ensimmäistä kertaa tai haku epäonnistui. */
  stations: StationResult[] | null;
  /** Korostettu hinnallinen asema. */
  selected_id: StationResult["station_id"] | null;
}

export type SearchTarget =
  | { kind: "saved"; route_id: string }
  | { kind: "line"; line: Position[] };
