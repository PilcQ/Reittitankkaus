import { distanceToLineM, simplifyLine } from "./geo.ts";
import {
  FUEL_TYPES,
  type FuelType,
  type Position,
  type PriceProvider,
  type StationPrices,
  UpstreamError,
} from "./types.ts";

/**
 * Litrahinta.net: käyttäjien ilmoittamat hinnat. Avoin rajapinta ilman avainta.
 * Lähde pitää mainita: "Litrahinta.net". Asematiedot © OpenStreetMapin tekijät (ODbL).
 * https://litrahinta.net/tietoa
 */
const COLUMNS: Record<FuelType, { price: string; time: string }> = {
  "95E10": { price: "p95", time: "t95" },
  "98E5": { price: "p98", time: "t98" },
  "Diesel": { price: "pdiesel", time: "tdiesel" },
};
const SIMPLIFY_TOLERANCE_M = 100;

interface Feed {
  fields: string[];
  stations: unknown[][];
}

export function mapLitrahinta(feed: Feed): StationPrices[] {
  const stations: StationPrices[] = [];
  for (const row of feed.stations) {
    const s = Object.fromEntries(feed.fields.map((field, i) => [field, row[i]]));
    if (typeof s.lat !== "number" || typeof s.lon !== "number") continue;
    stations.push({
      id: String(s.id),
      name: typeof s.name === "string" ? s.name : "Huoltoasema",
      brand: null,
      address: null,
      city: typeof s.city === "string" ? s.city : null,
      lat: s.lat,
      lon: s.lon,
      prices: FUEL_TYPES.flatMap((fuel_type) => {
        const price = s[COLUMNS[fuel_type].price];
        const time = s[COLUMNS[fuel_type].time];
        // Hinta on tuhannesosaeuroina ja aika Unix-sekunteina.
        return typeof price === "number" && price > 0 && typeof time === "number"
          ? [{ fuel_type, price_eur: price / 1000, reported_at: new Date(time * 1000).toISOString() }]
          : [];
      }),
    });
  }
  return stations;
}

export class LitrahintaPriceProvider implements PriceProvider {
  readonly id = "litrahinta";
  private stations?: Promise<StationPrices[]>;

  constructor(
    private readonly baseUrl = "https://litrahinta.net",
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async fetchAlongLine(line: Position[], radiusM: number): Promise<StationPrices[]> {
    // Rajapinta antaa kaikki asemat kerralla, joten yksi haku riittää kaikille reiteille.
    const stations = await (this.stations ??= this.fetchAll());
    const simple = simplifyLine(line, SIMPLIFY_TOLERANCE_M);
    const limit = radiusM + SIMPLIFY_TOLERANCE_M;
    return stations.filter((s) => distanceToLineM([s.lon, s.lat], simple) <= limit);
  }

  private async fetchAll(): Promise<StationPrices[]> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/api/kartta.json`, {
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new UpstreamError("Litrahinta", 0, "Litrahinta ei vastannut");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new UpstreamError("Litrahinta", response.status, `Litrahinta vastasi virheellä ${response.status}`);
    }
    return mapLitrahinta(await response.json());
  }
}
