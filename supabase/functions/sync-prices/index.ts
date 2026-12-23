import { withSupabase } from "@supabase/server";
import { createPriceProvider, requireEnv } from "../_shared/providers.ts";
import { secretsMatch } from "../_shared/request.ts";
import type { Position } from "../_shared/types.ts";

interface RouteRow {
  route_id: string;
  line: { coordinates: Position[] };
  max_detour_km: number;
}

// Ajastettu työ kutsuu tätä. Oma salaisuus antaa vain luvan synkronointiin,
// toisin kuin Supabasen salainen avain, jolla pääsisi koko tietokantaan.
export default {
  fetch: withSupabase({ auth: "none", cors: "disabled" }, async (req, ctx) => {
    if (req.method !== "POST") return Response.json({ error: "Käytä POST-kutsua" }, { status: 405 });
    if (!await secretsMatch(req.headers.get("x-sync-secret"), requireEnv("SYNC_PRICES_SECRET"))) {
      return Response.json({ error: "Ei oikeutta" }, { status: 401 });
    }

    const provider = createPriceProvider();
    const db = ctx.supabaseAdmin;

    // Vanhentuneet poistetaan ensin, jotta säilytysraja pitää, vaikka haku epäonnistuisi.
    const expired = await db.rpc("delete_expired_stations");
    if (expired.error) throw expired.error;

    const routes = await db.rpc("get_routes_to_sync", {
      p_limit: Number(Deno.env.get("SYNC_MAX_ROUTES") ?? 50),
    });
    if (routes.error) throw routes.error;

    const result = { routes: 0, failed: 0, stations: 0, prices: 0, expired: expired.data };
    for (const route of routes.data as RouteRow[]) {
      try {
        const stations = await provider.fetchAlongLine(
          route.line.coordinates,
          Number(route.max_detour_km) * 1000,
        );
        const saved = await db.rpc("upsert_station_prices", {
          p_provider: provider.id,
          p_stations: stations,
        }).single<{ station_count: number; price_count: number }>();
        if (saved.error) throw saved.error;
        result.routes++;
        result.stations += saved.data.station_count;
        result.prices += saved.data.price_count;
      } catch (error) {
        // Yhden reitin virhe ei estä muita.
        result.failed++;
        console.error("Reitin synkronointi epäonnistui", (error as Error).message);
      }
    }
    return Response.json(result, { status: result.failed > 0 ? 502 : 200 });
  }),
};
