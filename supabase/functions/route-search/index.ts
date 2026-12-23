import { withSupabase } from "@supabase/server";
import { OpenRouteService, RouteNotFoundError } from "../_shared/ors.ts";
import { createPriceProvider, requireEnv } from "../_shared/providers.ts";
import { parseRouteSearch, type RouteSearchInput } from "../_shared/request.ts";
import { InputError, type Position, UpstreamError } from "../_shared/types.ts";

const point = ([lon, lat]: Position) => `SRID=4326;POINT(${lon} ${lat})`;
const lineString = (line: Position[]) =>
  `SRID=4326;LINESTRING(${line.map(([lon, lat]) => `${lon} ${lat}`).join(",")})`;

const fail = (status: number, error: string) => Response.json({ error }, { status });

// Uusi matka: yksi reitityskutsu, hinnat reitin varrelta ja halvimmat asemat.
// Tallennettu reitti ei tarvitse tätä, vaan kutsuu suoraan get_cheapest_along_route-funktiota.
export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "Käytä POST-kutsua");

    let input: RouteSearchInput;
    try {
      input = parseRouteSearch(await req.json());
    } catch (error) {
      return fail(400, error instanceof InputError ? error.message : "Pyyntö ei ole JSON-muodossa");
    }

    const quota = await ctx.supabaseAdmin.rpc("consume_route_search", {
      p_user_id: ctx.userClaims!.id,
      p_daily_limit: Number(Deno.env.get("ROUTE_SEARCH_DAILY_LIMIT") ?? 20),
    });
    if (quota.error) throw quota.error;
    if (!quota.data) return fail(429, "Päivän hakuraja on täynnä");

    let route;
    try {
      route = await new OpenRouteService(
        requireEnv("ORS_API_KEY"),
        Deno.env.get("ORS_BASE_URL"),
      ).route(input.origin.position, input.destination.position);
    } catch (error) {
      if (error instanceof RouteNotFoundError) return fail(422, error.message);
      if (error instanceof UpstreamError) {
        console.error(error.message);
        return fail(502, "Reitityspalvelu ei vastaa juuri nyt");
      }
      throw error;
    }

    let savedRouteId: string | null = null;
    if (input.save) {
      const saved = await ctx.supabase.from("saved_routes").insert({
        name: input.save.name,
        origin_name: input.origin.name,
        origin: point(input.origin.position),
        destination_name: input.destination.name,
        destination: point(input.destination.position),
        route: lineString(route.line),
        distance_m: route.distance_m,
        duration_s: route.duration_s,
        fuel_type: input.fuelType,
        max_detour_km: input.maxDetourKm,
        is_default: input.save.isDefault,
      }).select("id").single();
      if (saved.error) throw saved.error;
      savedRouteId = saved.data.id;
    }

    // Jos hintalähde ei vastaa, näytetään tietokannassa jo olevat hinnat.
    let pricesUpdated = false;
    try {
      const provider = createPriceProvider();
      const stations = await provider.fetchAlongLine(route.line, input.maxDetourKm * 1000);
      const saved = await ctx.supabaseAdmin.rpc("upsert_station_prices", {
        p_provider: provider.id,
        p_stations: stations,
      });
      if (saved.error) throw saved.error;
      pricesUpdated = true;
    } catch (error) {
      console.error("Hintojen haku epäonnistui", (error as Error).message);
    }

    const line = { type: "LineString", coordinates: route.line };
    const cheapest = await ctx.supabase.rpc("get_cheapest_along_line", {
      p_line: line,
      p_fuel_type: input.fuelType,
      p_max_detour_km: input.maxDetourKm,
    });
    if (cheapest.error) throw cheapest.error;

    return Response.json({
      route: { line, distance_m: route.distance_m, duration_s: route.duration_s },
      saved_route_id: savedRouteId,
      prices_updated: pricesUpdated,
      stations: cheapest.data,
    });
  }),
};
