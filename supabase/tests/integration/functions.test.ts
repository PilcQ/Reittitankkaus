// Ajaa Edge Functionit paikallisessa Supabasessa. HERE ja OpenRouteService korvataan testipalvelimella.
import { assert, assertEquals } from "jsr:@std/assert@1";

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} puuttuu`);
  return value;
};
const API = env("API_URL");
const KEY = env("PUBLISHABLE_KEY");
const SECRET = env("SYNC_PRICES_SECRET");

let routings = 0;
const upstream = Deno.serve({ port: 9099, hostname: "0.0.0.0", onListen() {} }, async (req) => {
  const { pathname } = new URL(req.url);
  if (pathname.startsWith("/ors/")) {
    routings++;
    const { coordinates } = await req.json();
    return Response.json({
      features: [{
        geometry: { type: "LineString", coordinates },
        properties: { summary: { distance: 55000, duration: 2400 } },
      }],
    });
  }
  const modified = new Date(Date.now() - 3600_000).toISOString();
  const station = (id: string, lng: number, price: number) => ({
    id, name: id, position: { lat: 60.701, lng },
    prices: [{ fuelType: "13", unit: "Liter", currency: "EUR", modified, price }],
  });
  return Response.json({ total: 2, stations: [station("Kallis", 24.3, 1.9), station("Halpa", 24.7, 1.7)] });
});

const call = (path: string, init: { body?: unknown; headers?: Record<string, string> } = {}) =>
  fetch(`${API}${path}`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json", ...init.headers },
    body: JSON.stringify(init.body ?? {}),
  });

const trip = {
  origin: { name: "Koti", lat: 60.7, lon: 24 },
  destination: { name: "Työ", lat: 60.7, lon: 25 },
};

Deno.test("Edge Functions", async (t) => {
  const signup = await (await call("/auth/v1/signup", {
    body: { email: `${crypto.randomUUID()}@test.example`, password: crypto.randomUUID() },
  })).json();
  const user = { Authorization: `Bearer ${signup.access_token}` };
  let routeId = "";

  await t.step("hereilläpito toimii julkaistavalla avaimella", async () => {
    const res = await call("/rest/v1/rpc/keepalive");
    assertEquals(res.status, 200, await res.text());
  });

  await t.step("route-search vaatii kirjautumisen", async () => {
    const res = await call("/functions/v1/route-search", { body: trip });
    await res.body?.cancel();
    assertEquals(res.status, 401);
  });

  await t.step("route-search hylkää virheellisen pyynnön", async () => {
    const res = await call("/functions/v1/route-search", { headers: user, body: {} });
    await res.body?.cancel();
    assertEquals(res.status, 400);
  });

  await t.step("route-search tallentaa reitin ja palauttaa halvimman ensin", async () => {
    const res = await call("/functions/v1/route-search", {
      headers: user, body: { ...trip, save: { name: "Työ", is_default: true } },
    });
    const text = await res.text();
    assertEquals(res.status, 200, text);
    const body = JSON.parse(text);
    assertEquals(body.stations.map((s: { name: string }) => s.name), ["Halpa", "Kallis"]);
    assert(body.prices_updated);
    assertEquals(routings, 1);
    routeId = body.saved_route_id;
    assert(routeId);
  });

  await t.step("tallennettu reitti ei kutsu reititystä", async () => {
    const res = await call("/rest/v1/rpc/get_cheapest_along_route", { headers: user, body: { p_route_id: routeId } });
    const text = await res.text();
    assertEquals(res.status, 200, text);
    assertEquals(JSON.parse(text)[0].name, "Halpa");
    assertEquals(routings, 1);
  });

  await t.step("sync-prices vaatii salaisuuden ja päivittää hinnat", async () => {
    const denied = await call("/functions/v1/sync-prices", { headers: { "x-sync-secret": "wrong" } });
    await denied.body?.cancel();
    assertEquals(denied.status, 401);
    const res = await call("/functions/v1/sync-prices", { headers: { "x-sync-secret": SECRET } });
    const text = await res.text();
    assertEquals(res.status, 200, text);
    const body = JSON.parse(text);
    assertEquals([body.routes, body.failed, body.stations], [1, 0, 2]);
  });

  await t.step("päiväraja estää liiat haut", async () => {
    const res = await call("/functions/v1/route-search", { headers: user, body: trip });
    await res.body?.cancel();
    assertEquals(res.status, 429);
  });

  await upstream.shutdown();
});
