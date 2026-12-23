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

/**
 * Kortin ainoa yhteys dataan. Toteutukset: MockAdapter, SupabaseAdapter (vaihe 4)
 * ja HomeAssistantAdapter (vaihe 5).
 */
export interface FuelRouteAdapter {
  /** Suurin poikkeama, jota hintalähde tukee. */
  readonly maxDetourKm: number;
  /** Lähdemaininnat, jotka reitti- ja hintalähteen ehdot vaativat. */
  readonly attributions: readonly { label: string; url: string }[];
  /** true = kortti kertoo, etteivät hinnat ole oikeita. */
  readonly isDemo?: boolean;

  getSavedRoutes(): Promise<SavedRoute[]>;
  /** null poistaa oletusreitin. */
  setDefaultRoute(routeId: string | null): Promise<void>;
  /** Halvimmat asemat halvimmasta alkaen. Ei saa kutsua reitityspalvelua. */
  findStations(target: SearchTarget, options: SearchOptions): Promise<StationResult[]>;
  /** Uusi matka: tekee yhden reitityskutsun ja halutessa tallentaa reitin. */
  planTrip(request: TripRequest): Promise<TripResult>;
  /** Valmiit kohteet, esim. Työ ja Mökki. */
  getSavedPlaces(): Promise<Place[]>;
  searchPlaces(query: string, signal: AbortSignal): Promise<Place[]>;
  getCurrentPosition(): Promise<Place>;
}
