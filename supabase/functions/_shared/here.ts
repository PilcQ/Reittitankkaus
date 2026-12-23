import { simplifyLine, splitLine } from "./geo.ts";
import {
  type FuelPrice,
  type FuelType,
  type Position,
  type PriceProvider,
  type StationPrices,
  UpstreamError,
} from "./types.ts";

/**
 * HEREn polttoainekoodit tärkeysjärjestyksessä: ensimmäinen asemalta löytyvä voittaa.
 * https://docs.here.com/fuel-prices/docs/fuel-types-mapping
 * Suomen aineiston koodeja ei ole vielä varmistettu oikealla datalla (ks. HERE-tarkistus).
 */
export const HERE_FUEL_CODES: Record<FuelType, string[]> = {
  "95E10": ["13", "56"], // E10, Unleaded 95
  "98E5": ["60", "59", "33"], // Unleaded 98, Super Unleaded 98, Unleaded E5
  "Diesel": ["1"],
};

export interface HerePrice {
  fuelType?: string | number;
  unit?: string;
  currency?: string;
  modified?: string;
  price?: number;
  errorMargin?: number;
}

export interface HereStation {
  id: string;
  name?: string;
  brand?: string;
  address?: { street?: string; houseNumber?: string; city?: string; countryCode?: string };
  position: { lat: number; lng: number };
  prices?: HerePrice[];
}

interface HereResponse {
  total?: number;
  stations?: HereStation[];
}

const SIMPLIFY_TOLERANCE_M = 200;
// HERE: leveys 5 000–20 000 m, pinta-ala enintään 5 000 km². Dokumentti ei kerro, onko width koko
// leveys vai säde. Lähetämme koko leveyden ja mitoitamme pinta-alan varmuuden vuoksi kaksinkertaiseksi.
const MIN_WIDTH_M = 5_000;
const MAX_WIDTH_M = 20_000;
const MAX_AREA_M2 = 2_400 * 1e6;
const PAGE_SIZE = 100;
/** Kustannuskatto yhdelle reitille. */
const MAX_REQUESTS = 20;

export const HERE_MAX_RADIUS_M = MAX_WIDTH_M / 2 - SIMPLIFY_TOLERANCE_M;

export function mapHerePrices(prices: HerePrice[] = []): FuelPrice[] {
  // Arviot jätetään pois: errorMargin on mukana vain, kun hinta on arvio.
  const usable = prices.filter((p) =>
    typeof p.price === "number" && p.price > 0 && p.errorMargin === undefined &&
    p.currency === "EUR" && (p.unit === undefined || /^l/i.test(p.unit)) &&
    p.modified !== undefined && !Number.isNaN(Date.parse(p.modified))
  );
  const result: FuelPrice[] = [];
  for (const [fuelType, codes] of Object.entries(HERE_FUEL_CODES) as [FuelType, string[]][]) {
    for (const code of codes) {
      const match = usable.find((p) => String(p.fuelType) === code);
      if (match) {
        result.push({
          fuel_type: fuelType,
          price_eur: match.price!,
          reported_at: new Date(match.modified!).toISOString(),
        });
        break;
      }
    }
  }
  return result;
}

export function mapHereStation(s: HereStation): StationPrices {
  const street = [s.address?.street, s.address?.houseNumber].filter(Boolean).join(" ");
  return {
    id: s.id,
    name: s.name ?? s.brand ?? "Huoltoasema",
    brand: s.brand ?? null,
    address: street || null,
    city: s.address?.city ?? null,
    lat: s.position.lat,
    lon: s.position.lng,
    prices: mapHerePrices(s.prices),
  };
}

export class HerePriceProvider implements PriceProvider {
  readonly id = "here";

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://fuel.hereapi.com",
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async fetchAlongLine(line: Position[], radiusM: number): Promise<StationPrices[]> {
    if (radiusM > HERE_MAX_RADIUS_M) {
      throw new RangeError(`HERE tukee enintään ${HERE_MAX_RADIUS_M} metrin poikkeamaa`);
    }
    const width = Math.max(MIN_WIDTH_M, Math.ceil(2 * (radiusM + SIMPLIFY_TOLERANCE_M)));
    const parts = splitLine(simplifyLine(line, SIMPLIFY_TOLERANCE_M), MAX_AREA_M2 / width);

    const stations = new Map<string, StationPrices>();
    let requests = 0;
    for (const part of parts) {
      for (let offset = 0;; offset += PAGE_SIZE) {
        if (++requests > MAX_REQUESTS) {
          throw new UpstreamError("HERE", 0, `Reitti vaatisi yli ${MAX_REQUESTS} HERE-hakua`);
        }
        const page = await this.fetchPage(part, width, offset);
        const found = page.stations ?? [];
        for (const s of found) stations.set(s.id, mapHereStation(s));
        if (found.length === 0 || offset + found.length >= (page.total ?? 0)) break;
      }
    }
    return [...stations.values()];
  }

  private async fetchPage(line: Position[], width: number, offset: number): Promise<HereResponse> {
    const url = new URL("/v3/stations", this.baseUrl);
    url.searchParams.set("limit", String(PAGE_SIZE));
    url.searchParams.set("offset", String(offset));
    url.searchParams.set("apiKey", this.apiKey);
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ corridor: line.map(([lng, lat]) => ({ lat, lng })), width }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      // Alkuperäinen virhe voi sisältää osoitteen ja siinä avaimen.
      throw new UpstreamError("HERE", 0, "HERE ei vastannut");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new UpstreamError("HERE", response.status, `HERE vastasi virheellä ${response.status}`);
    }
    return await response.json();
  }
}
