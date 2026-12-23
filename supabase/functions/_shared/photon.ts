import { type Position, UpstreamError } from "./types.ts";

export interface FoundPlace {
  name: string;
  detail?: string;
  position: Position;
}

const LIMIT = 6;

interface Feature {
  geometry?: { coordinates?: unknown };
  properties?: Record<string, string | undefined>;
}

function toPlace({ geometry, properties: p = {} }: Feature): FoundPlace | null {
  const [lon, lat] = Array.isArray(geometry?.coordinates) ? geometry.coordinates : [];
  if (typeof lon !== "number" || typeof lat !== "number") return null;
  const address = [p.street, p.housenumber].filter(Boolean).join(" ");
  const name = p.name ?? address;
  if (!name) return null;
  const town = p.city ?? p.county ?? p.state;
  const detail = [...new Set([p.name && address, p.district, town])]
    .filter((part) => part && part !== name).join(", ");
  return { name, ...(detail && { detail }), position: [lon, lat] };
}

/** HeiGITin Photon: paikkahaku OpenStreetMapista samalla avaimella kuin OpenRouteService. */
export class Photon {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.heigit.org/photon/v1",
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async search(query: string): Promise<FoundPlace[]> {
    const params = new URLSearchParams({
      q: query,
      countrycode: "FI",
      limit: String(LIMIT),
      lang: "default",
    });
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/api?${params}`, {
        headers: { "Authorization": this.apiKey },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new UpstreamError("Photon", 0, "Photon ei vastannut");
    }
    const body = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(body?.features)) {
      throw new UpstreamError("Photon", response.status, `Photon vastasi virheellä ${response.status}`);
    }
    // Sama tie tai paikka voi olla OpenStreetMapissa monena osana.
    const places = new Map<string, FoundPlace>();
    for (const feature of body.features as Feature[]) {
      const place = toPlace(feature);
      const key = `${place?.name}|${place?.detail}`;
      if (place && !places.has(key)) places.set(key, place);
    }
    return [...places.values()];
  }
}
