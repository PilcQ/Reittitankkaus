import { type Position, UpstreamError } from "./types.ts";

export interface Route {
  line: Position[];
  distance_m: number;
  duration_s: number;
}

/** OpenRouteService antaa koodin 2009 tai 2010, kun reittiä tai tietä pisteen lähellä ei ole. */
export class RouteNotFoundError extends Error {
  override name = "RouteNotFoundError";
}

export class OpenRouteService {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.heigit.org/openrouteservice",
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** Yksi reitityskutsu. */
  async route(from: Position, to: Position): Promise<Route> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/v2/directions/driving-car/geojson`, {
        method: "POST",
        headers: { "Authorization": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ coordinates: [from, to], instructions: false }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new UpstreamError("OpenRouteService", 0, "OpenRouteService ei vastannut");
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const code = body?.error?.code;
      if (code === 2009 || code === 2010) throw new RouteNotFoundError("Reittiä ei löytynyt");
      throw new UpstreamError(
        "OpenRouteService",
        response.status,
        `OpenRouteService vastasi virheellä ${response.status}`,
      );
    }
    const feature = body?.features?.[0];
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      throw new RouteNotFoundError("Reittiä ei löytynyt");
    }
    return {
      line: coordinates.map((c: number[]) => [c[0], c[1]] as Position),
      distance_m: Math.round(feature.properties?.summary?.distance ?? 0),
      duration_s: Math.round(feature.properties?.summary?.duration ?? 0),
    };
  }
}
