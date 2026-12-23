export const FUEL_TYPES = ["95E10", "98E5", "Diesel"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

/** GeoJSON-järjestys: [lon, lat]. */
export type Position = [number, number];

export interface FuelPrice {
  fuel_type: FuelType;
  price_eur: number;
  /** ISO 8601, milloin hinta oli voimassa lähteen mukaan. */
  reported_at: string;
}

export interface StationPrices {
  /** Aseman tunnus hintalähteessä. */
  id: string;
  name: string;
  brand: string | null;
  address: string | null;
  city: string | null;
  lat: number;
  lon: number;
  prices: FuelPrice[];
}

/** Hintalähde. Uusi lähde lisätään toteuttamalla tämä ja rekisteröimällä se providers.ts:ssä. */
export interface PriceProvider {
  /** Tallentuu stations.provider-sarakkeeseen. */
  readonly id: string;
  /** Kaikki lähteen asemat ja niiden viimeisimmät hinnat. Asemalla ei tarvitse olla hintaa. */
  fetchStations(): Promise<StationPrices[]>;
}

/** Ulkoisen palvelun virhe. Viesti päätyy lokiin, joten siihen ei saa laittaa avaimia. */
export class UpstreamError extends Error {
  constructor(readonly service: string, readonly status: number, message: string) {
    super(message);
    this.name = "UpstreamError";
  }
}

export class InputError extends Error {
  override name = "InputError";
}
