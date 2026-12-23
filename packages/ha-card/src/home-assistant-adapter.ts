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
import type { Hass, HassEntity } from "./hass.ts";

/** Virheet, jotka integraatio (websocket.py) lähettää samalla nimellä. */
const CODES: readonly string[] = ["api_key", "quota", "route_not_found"] satisfies AdapterErrorCode[];

function toError(cause: unknown): AdapterError {
  const code = (cause as { code?: unknown } | null)?.code;
  // Home Assistantin yhteysvirheillä on numero, komentojen virheillä teksti.
  if (typeof code === "number") return new AdapterError("network", { cause });
  return new AdapterError(
    CODES.includes(String(code)) ? code as AdapterErrorCode : "unavailable",
    { cause },
  );
}

function positionOf(entity: HassEntity | undefined): Position | null {
  const { latitude, longitude } = entity?.attributes ?? {};
  return typeof latitude === "number" && typeof longitude === "number" ? [longitude, latitude] : null;
}

/** Kaikki tiedot tulevat käyttäjän omasta Home Assistantista. */
export class HomeAssistantAdapter implements FuelRouteAdapter {
  readonly maxDetourKm = 20;
  readonly priceSource = LITRAHINTA;
  readonly attributions = [
    { label: "© openrouteservice.org by HeiGIT", url: "https://openrouteservice.org" },
    { label: "Asemat, paikat ja kartta © OpenStreetMapin tekijät (ODbL)", url: "https://www.openstreetmap.org/copyright" },
  ];

  /** hass vaihtuu jokaisesta tilan muutoksesta, joten uusin haetaan aina kutsuhetkellä. */
  constructor(
    private readonly hass: () => Hass,
    private readonly positionEntity: () => string | undefined = () => undefined,
  ) {}

  /** Integraation asetuksia saa muuttaa vain ylläpitäjä. */
  get canManageRoutes(): boolean {
    return this.hass().user?.is_admin ?? false;
  }

  private async call<T>(command: string, data: object = {}): Promise<T> {
    try {
      return await this.hass().callWS<T>({ type: `reittitankkaus/${command}`, ...data });
    } catch (cause) {
      throw toError(cause);
    }
  }

  getSavedRoutes(): Promise<SavedRoute[]> {
    return this.call("routes");
  }

  setDefaultRoute(routeId: string | null): Promise<void> {
    return this.call("set_default", { route_id: routeId });
  }

  deleteRoute(routeId: string): Promise<void> {
    return this.call("delete_route", { route_id: routeId });
  }

  findStations(target: SearchTarget, options: SearchOptions): Promise<StationResult[]> {
    return this.call("stations", {
      ...(target.kind === "saved" ? { route_id: target.route_id } : { line: target.line }),
      ...options,
    });
  }

  planTrip({ origin, destination, save, fuel_type, max_detour_km }: TripRequest): Promise<TripResult> {
    // Sijaintia ei nimetä, koska tallennetun reitin lähtöpaikka ei seuraa laitetta.
    const point = ({ name, position, is_current }: Place) => ({ name: is_current ? null : name, position });
    return this.call("plan", {
      origin: point(origin),
      destination: point(destination),
      save,
      fuel_type,
      max_detour_km,
    });
  }

  /** Tieviiva kartalle. */
  getLine(target: SearchTarget): Promise<Position[]> {
    return target.kind === "line"
      ? Promise.resolve(target.line)
      : this.call("route_line", { route_id: target.route_id });
  }

  /** Home Assistantin alueet, esim. Koti ja Työ. */
  async getSavedPlaces(): Promise<Place[]> {
    return Object.values(this.hass().states).flatMap((entity) => {
      const position = entity.entity_id.startsWith("zone.") ? positionOf(entity) : null;
      return position
        ? [{ name: String(entity.attributes.friendly_name ?? entity.entity_id), position }]
        : [];
    });
  }

  /** Ensin nimeen sopivat alueet, sitten osoitehaun paikat. */
  async searchPlaces(query: string): Promise<Place[]> {
    const text = query.trim().toLowerCase();
    const [zones, found] = await Promise.all([
      this.getSavedPlaces(),
      this.call<Place[]>("places", { query }),
    ]);
    return [...zones.filter(({ name }) => name.toLowerCase().includes(text)), ...found];
  }

  /**
   * Kortin asetuksissa valittu entiteetti, sitten kirjautuneen käyttäjän henkilö ja viimeisenä
   * selain. Puhelimen sijainti on tarkempi kuin pöytäkoneen, ja selain antaa sijainnin vain
   * https-osoitteessa.
   */
  async getCurrentPosition(): Promise<Place> {
    const { states, user } = this.hass();
    const chosen = this.positionEntity();
    const entity = chosen
      ? states[chosen]
      : Object.values(states).find((s) =>
        s.entity_id.startsWith("person.") && user && s.attributes.user_id === user.id
      );
    // Verkosta tunnistettu laite on kotona ilman koordinaatteja.
    const position = positionOf(entity) ??
      (entity?.state === "home" ? positionOf(states["zone.home"]) : null);
    if (position) return this.here(position);
    if (chosen || !navigator.geolocation) throw new AdapterError("location");
    const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 60_000, timeout: 15_000 })
    ).catch((cause) => {
      throw new AdapterError("location", { cause });
    });
    return this.here([coords.longitude, coords.latitude]);
  }

  private here(position: Position): Place {
    const fi = this.hass().locale.language.startsWith("fi");
    return { name: fi ? "Nykyinen sijainti" : "Current location", position, is_current: true };
  }
}
