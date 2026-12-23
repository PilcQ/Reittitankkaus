// Ajaa Edge Functionit paikallisessa Supabasessa. Litrahinta ja OpenRouteService korvataan testipalvelimella.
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
  const { pathname, searchParams } = new URL(req.url);
  if (pathname === "/photon/api") {
    return Response.json({ features: [{
      geometry: { type: "Point", coordinates: [25.66, 60.98] },
      properties: { name: searchParams.get("q"), state: "Päijät-Häme" },
    }] });
  }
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
  const time = Math.floor(Date.now() / 1000) - 3600;
  return Response.json({
    fields: ["id", "name", "slug", "city", "lat", "lon", "p95", "p98", "pdiesel", "country", "t95", "t98", "tdiesel"],
    stations: [
      [1, "Kallis", "kallis", "Lahti", 60.701, 24.3, 1900, null, null, "FI", time, null, null],
      [2, "Halpa", "halpa", "Lahti", 60.701, 24.7, 1700, null, null, "FI", time, null, null],
      [3, "Hinnaton", "hinnaton", "Lahti", 60.701, 24.5, null, null, null, "FI", null, null, null],
    ],
  });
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

  await t.step("sync-prices vaatii salaisuuden ja päivittää hinnat", async () => {
    const denied = await call("/functions/v1/sync-prices", { headers: { "x-sync-secret": "wrong" } });
    await denied.body?.cancel();
    assertEquals(denied.status, 401);
    const res = await call("/functions/v1/sync-prices", { headers: { "x-sync-secret": SECRET } });
    const text = await res.text();
    assertEquals(res.status, 200, text);
    const body = JSON.parse(text);
    assertEquals([body.stations, body.prices, body.expired], [3, 2, 0]);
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
    assertEquals(body.stations.map((s: { name: string }) => s.name), ["Halpa", "Kallis", "Hinnaton"]);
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

  await t.step("päiväraja estää liiat haut", async () => {
    const res = await call("/functions/v1/route-search", { headers: user, body: trip });
    await res.body?.cancel();
    assertEquals(res.status, 429);
  });

  await t.step("place-search vaatii kirjautumisen, hakee paikat ja noudattaa omaa rajaansa", async () => {
    const body = { query: "Lahti" };
    const denied = await call("/functions/v1/place-search", { body });
    await denied.body?.cancel();
    assertEquals(denied.status, 401);
    const res = await call("/functions/v1/place-search", { headers: user, body });
    const text = await res.text();
    assertEquals(res.status, 200, text);
    assertEquals(JSON.parse(text).places, [{ name: "Lahti", detail: "Päijät-Häme", position: [25.66, 60.98] }]);
    const over = await call("/functions/v1/place-search", { headers: user, body });
    await over.body?.cancel();
    assertEquals(over.status, 429);
  });

  await t.step("selain saa kutsua funktioita toisesta osoitteesta", async () => {
    for (const name of ["place-search", "route-search"]) {
      const res = await fetch(`${API}/functions/v1/${name}`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://web.example",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization, apikey, content-type, x-client-info",
        },
      });
      await res.body?.cancel();
      assert(res.ok, `${name}: ${res.status}`);
      assert(res.headers.get("access-control-allow-origin"), name);
    }
  });

  await t.step("reitin viiva, omat paikat ja kävijälaskuri", async () => {
    const line = await call("/rest/v1/rpc/get_route_line", { headers: user, body: { p_route_id: routeId } });
    assertEquals(await line.json(), { type: "LineString", coordinates: [[24, 60.7], [25, 60.7]] });
    const places = await call("/rest/v1/rpc/get_saved_places", { headers: user });
    assertEquals((await places.json()).map((p: { name: string }) => p.name), ["Työ", "Koti"]);
    const visit = await call("/rest/v1/rpc/record_visit", { body: { device: crypto.randomUUID() } });
    assertEquals([visit.status, await visit.json()], [200, 1]);
  });

  await upstream.shutdown();
});
