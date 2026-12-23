import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AdapterError,
  type AdapterErrorCode,
  type FuelRouteAdapter,
  LITRAHINTA,
  type Place,
  type Position,
  type SavedRoute,
  type SearchOptions,
  type SearchTarget,
  type StationResult,
  type TripRequest,
  type TripResult,
} from "@reittitankkaus/ui-card";

interface LineString {
  type: "LineString";
  coordinates: Position[];
}

const ROUTE_COLUMNS =
  "id, name, origin_name, destination_name, distance_m, duration_s, fuel_type, max_detour_km, is_default";
/** Tietokannan yläraja yhdelle haulle. */
const MAX_STATIONS = 100;

function toError(status: number, cause: unknown): AdapterError {
  const codes: Record<number, AdapterErrorCode> = {
    0: "network",
    401: "auth",
    403: "auth",
    422: "route_not_found",
    429: "quota",
  };
  return new AdapterError(codes[status] ?? "unavailable", { cause });
}

/** Hakee tiedot projektin omasta tietokannasta. Käyttäjän pitää olla kirjautunut. */
export class SupabaseAdapter implements FuelRouteAdapter {
  readonly maxDetourKm = 20;
  readonly priceSource = LITRAHINTA;
  readonly attributions = [
    { label: "© openrouteservice.org by HeiGIT", url: "https://openrouteservice.org" },
    { label: "Asemat, paikat ja kartta © OpenStreetMapin tekijät (ODbL)", url: "https://www.openstreetmap.org/copyright" },
  ];

  private readonly lines = new Map<string, Promise<Position[]>>();

  constructor(
    private readonly client: SupabaseClient,
    private readonly currentLocationName: string,
  ) {}

  /** PostgREST-kutsu, jonka virhe muuttuu kortin ymmärtämäksi. */
  private async query<T>(
    request: PromiseLike<{ data: unknown; error: unknown; status: number }>,
  ): Promise<T> {
    const { data, error, status } = await request;
    if (error) throw toError(status, error);
    return data as T;
  }

  private async invoke<T>(name: string, body: object, signal?: AbortSignal): Promise<T> {
    const { data, error } = await this.client.functions.invoke(name, { body: { ...body }, signal });
    if (error) {
      const { context } = error as { context?: unknown };
      throw toError(context instanceof Response ? context.status : 0, error);
    }
    return data as T;
  }

  getSavedRoutes(): Promise<SavedRoute[]> {
    return this.query(this.client.from("saved_routes").select(ROUTE_COLUMNS).order("created_at"));
  }

  async setDefaultRoute(routeId: string | null): Promise<void> {
    const routes = this.client.from("saved_routes");
    // Tietokanta poistaa edellisen oletuksen, kun uusi asetetaan.
    await this.query(
      routeId
        ? routes.update({ is_default: true }).eq("id", routeId)
        : routes.update({ is_default: false }).eq("is_default", true),
    );
  }

  async deleteRoute(routeId: string): Promise<void> {
    await this.query(this.client.from("saved_routes").delete().eq("id", routeId));
    this.lines.delete(routeId);
  }

  findStations(target: SearchTarget, options: SearchOptions): Promise<StationResult[]> {
    const params = {
      p_fuel_type: options.fuel_type,
      p_max_detour_km: options.max_detour_km,
      p_limit: MAX_STATIONS,
    };
    return this.query(
      target.kind === "saved"
        ? this.client.rpc("get_cheapest_along_route", { p_route_id: target.route_id, ...params })
        : this.client.rpc("get_cheapest_along_line", {
          p_line: { type: "LineString", coordinates: target.line },
          ...params,
        }),
    );
  }

  async planTrip({ origin, destination, save, ...options }: TripRequest): Promise<TripResult> {
    // Sijaintia ei nimetä, jotta sitä ei tarjota myöhemmin valmiina paikkana.
    const point = ({ name, position: [lon, lat], is_current }: Place) => ({
      name: is_current ? null : name,
      lat,
      lon,
    });
    const result = await this.invoke<
      Omit<TripResult, "route"> & { route: { line: LineString; distance_m: number; duration_s: number } }
    >("route-search", { origin: point(origin), destination: point(destination), ...options, save });
    const line = result.route.line.coordinates;
    if (result.saved_route_id) this.lines.set(result.saved_route_id, Promise.resolve(line));
    return { ...result, route: { ...result.route, line } };
  }

  /** Tieviiva kartalle. Tallennetun reitin viiva haetaan kerran käyntikertaa kohti. */
  getLine(target: SearchTarget): Promise<Position[]> {
    if (target.kind === "line") return Promise.resolve(target.line);
    const id = target.route_id;
    let line = this.lines.get(id);
    if (!line) {
      line = this.query<LineString | null>(this.client.rpc("get_route_line", { p_route_id: id }))
        .then((geometry) => geometry?.coordinates ?? []);
      this.lines.set(id, line);
      line.catch(() => this.lines.delete(id));
    }
    return line;
  }

  async getSavedPlaces(): Promise<Place[]> {
    const rows = await this.query<{ name: string; detail: string | null; lat: number; lon: number }[]>(
      this.client.rpc("get_saved_places"),
    );
    return rows.map(({ name, detail, lat, lon }) => ({
      name,
      ...(detail && { detail }),
      position: [lon, lat],
    }));
  }

  async searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
    return (await this.invoke<{ places: Place[] }>("place-search", { query }, signal)).places;
  }

  async getCurrentPosition(): Promise<Place> {
    const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        maximumAge: 60_000,
        timeout: 15_000,
      })
    ).catch((cause) => {
      throw new AdapterError("location", { cause });
    });
    return {
      name: this.currentLocationName,
      position: [coords.longitude, coords.latitude],
      is_current: true,
    };
  }
}
