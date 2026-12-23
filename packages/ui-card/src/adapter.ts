import type {
  Place,
  SavedRoute,
  SearchOptions,
  SearchTarget,
  StationResult,
  TripRequest,
  TripResult,
} from "./types.ts";

export type AdapterErrorCode =
  | "api_key"
  | "auth"
  | "location"
  | "network"
  | "quota"
  | "route_not_found"
  | "unavailable";

/** Odotettu virhe, jolle kortilla on käyttäjälle ymmärrettävä teksti. */
export class AdapterError extends Error {
  constructor(readonly code: AdapterErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = "AdapterError";
  }
}

export interface PriceSource {
  label: string;
  url: string;
  /** Sivu, jolla käyttäjä voi ilmoittaa aseman hinnan. Puuttuu, jos lähde ei ota ilmoituksia. */
  reportUrl?(station: StationResult): string;
}

/**
 * Kortin ainoa yhteys dataan. Toteutukset: MockAdapter, SupabaseAdapter (apps/web)
 * ja HomeAssistantAdapter (packages/ha-card).
 */
export interface FuelRouteAdapter {
  /** Suurin poikkeama, jonka voi valita. */
  readonly maxDetourKm: number;
  /** Mistä hinnat tulevat. Näkyy aina kortilla. */
  readonly priceSource: PriceSource;
  /** Reitti- ja karttatietojen lähdemaininnat, jotka ehdot vaativat. */
  readonly attributions: readonly { label: string; url: string }[];
  /** true = kortti kertoo, etteivät hinnat ole oikeita. */
  readonly isDemo?: boolean;
  /** false = käyttäjä voi hakea, mutta ei tallentaa reittejä eikä vaihtaa oletusta. */
  readonly canManageRoutes?: boolean;

  getSavedRoutes(): Promise<SavedRoute[]>;
  /** null poistaa oletusreitin. */
  setDefaultRoute(routeId: string | null): Promise<void>;
  /** Puuttuu, jos reittejä ei hallita kortilta. */
  deleteRoute?(routeId: string): Promise<void>;
  /**
   * Asemat halvimmasta alkaen ja lopuksi asemat ilman hintaa. Ei saa kutsua reitityspalvelua.
   */
  findStations(target: SearchTarget, options: SearchOptions): Promise<StationResult[]>;
  /** Uusi matka: tekee yhden reitityskutsun ja halutessa tallentaa reitin. */
  planTrip(request: TripRequest): Promise<TripResult>;
  /** Valmiit kohteet, esim. Työ ja Mökki. */
  getSavedPlaces(): Promise<Place[]>;
  searchPlaces(query: string, signal: AbortSignal): Promise<Place[]>;
  getCurrentPosition(): Promise<Place>;
}
