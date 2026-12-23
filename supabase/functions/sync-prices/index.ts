import { withSupabase } from "@supabase/server";
import { createPriceProvider, requireEnv } from "../_shared/providers.ts";
import { secretsMatch } from "../_shared/request.ts";

// Ajastettu työ kutsuu tätä. Oma salaisuus antaa vain luvan synkronointiin,
// toisin kuin Supabasen salainen avain, jolla pääsisi koko tietokantaan.
export default {
  fetch: withSupabase({ auth: "none", cors: "disabled" }, async (req, ctx) => {
    if (req.method !== "POST") return Response.json({ error: "Käytä POST-kutsua" }, { status: 405 });
    const secret = req.headers.get("x-sync-secret");
    let allowed = await secretsMatch(secret, requireEnv("SYNC_PRICES_SECRET"));
    if (!allowed && secret) {
      // Tietokannan ajastuksella on oma salaisuutensa Vaultissa.
      const cron = await ctx.supabaseAdmin.rpc("is_cron_secret", { p_secret: secret });
      if (cron.error) throw cron.error;
      allowed = cron.data === true;
    }
    if (!allowed) {
      return Response.json({ error: "Ei oikeutta" }, { status: 401 });
    }

    const provider = createPriceProvider();
    let stations;
    try {
      stations = await provider.fetchStations();
    } catch (error) {
      console.error("Hintojen haku epäonnistui", (error as Error).message);
      return Response.json({ error: "Hintalähde ei vastannut oikein" }, { status: 502 });
    }

    const saved = await ctx.supabaseAdmin.rpc("upsert_station_prices", {
      p_provider: provider.id,
      p_stations: stations,
    }).single<{ station_count: number; price_count: number }>();
    if (saved.error) throw saved.error;

    // Lähteestä poistuneet asemat siivotaan vasta onnistuneen haun jälkeen.
    const expired = await ctx.supabaseAdmin.rpc("delete_expired_stations");
    if (expired.error) throw expired.error;

    return Response.json({
      stations: saved.data.station_count,
      prices: saved.data.price_count,
      expired: expired.data,
    });
  }),
};
