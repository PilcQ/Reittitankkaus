import { describe, expect, it, vi } from "vitest";
import { SupabaseAdapter } from "../src/supabase-adapter.ts";
import { type Call, fakeBackend } from "./backend.ts";

const LINE = { type: "LineString", coordinates: [[24, 60], [25, 61]] };
const options = { fuel_type: "95E10", max_detour_km: 2 } as const;

function setup(respond: (call: Call) => Response) {
  const { client, calls } = fakeBackend(respond);
  return { adapter: new SupabaseAdapter(client, "Nykyinen sijainti"), calls };
}
const fail = (status: number) => () => Response.json({ message: "x", error: "x" }, { status });

describe("SupabaseAdapter", () => {
  it("hakee asemat tallennetulle reitille ja viivalle", async () => {
    const { adapter, calls } = setup(() => Response.json([]));
    await adapter.findStations({ kind: "saved", route_id: "r1" }, options);
    await adapter.findStations({ kind: "line", line: [[24, 60], [25, 61]] }, options);
    const params = { p_fuel_type: "95E10", p_max_detour_km: 2, p_limit: 100 };
    expect(calls.map((c) => [c.path, c.body])).toEqual([
      ["/rest/v1/rpc/get_cheapest_along_route", { p_route_id: "r1", ...params }],
      ["/rest/v1/rpc/get_cheapest_along_line", { p_line: LINE, ...params }],
    ]);
  });

  it("ei anna nykyiselle sijainnille nimeä ja muistaa uuden reitin viivan", async () => {
    const { adapter, calls } = setup(() =>
      Response.json({
        route: { line: LINE, distance_m: 100, duration_s: 10 },
        saved_route_id: "r2",
        stations: [],
      })
    );
    const result = await adapter.planTrip({
      origin: { name: "Nykyinen sijainti", position: [24, 60], is_current: true },
      destination: { name: "Lahti", position: [25, 61] },
      save: { name: "Työ", is_default: true },
      ...options,
    });
    expect(result.route).toEqual({ line: LINE.coordinates, distance_m: 100, duration_s: 10 });
    expect(calls[0]).toMatchObject({
      path: "/functions/v1/route-search",
      body: {
        origin: { name: null, lat: 60, lon: 24 },
        destination: { name: "Lahti", lat: 61, lon: 25 },
        fuel_type: "95E10",
        max_detour_km: 2,
        save: { name: "Työ", is_default: true },
      },
    });
    expect(await adapter.getLine({ kind: "saved", route_id: "r2" })).toEqual(LINE.coordinates);
    expect(calls.length).toBe(1);
  });

  it("hakee viivan kerran ja yrittää virheen jälkeen uudelleen", async () => {
    let ok = false;
    const { adapter, calls } = setup(() => (ok ? Response.json(LINE) : fail(400)()));
    const target = { kind: "saved", route_id: "r1" } as const;
    await expect(adapter.getLine(target)).rejects.toMatchObject({ code: "unavailable" });
    ok = true;
    await adapter.getLine(target);
    expect(await adapter.getLine(target)).toEqual(LINE.coordinates);
    expect(calls.length).toBe(2);
  });

  it("vaihtaa ja poistaa oletuksen sekä poistaa vain valitun reitin", async () => {
    const { adapter, calls } = setup(() => new Response(null, { status: 204 }));
    await adapter.setDefaultRoute("r1");
    await adapter.setDefaultRoute(null);
    await adapter.deleteRoute("r1");
    expect(calls.map((c) => [c.method, c.query.toString(), c.body])).toEqual([
      ["PATCH", "id=eq.r1", { is_default: true }],
      ["PATCH", "is_default=eq.true", { is_default: false }],
      ["DELETE", "id=eq.r1", null],
    ]);
  });

  it("muuttaa paikat kortin muotoon", async () => {
    const { adapter } = setup(({ path }) =>
      path.endsWith("place-search")
        ? Response.json({ places: [{ name: "Lahti", position: [25.66, 60.98] }] })
        : Response.json([{ name: "Työ", detail: null, lat: 60, lon: 24 }])
    );
    expect(await adapter.getSavedPlaces()).toEqual([{ name: "Työ", position: [24, 60] }]);
    expect(await adapter.searchPlaces("lah", new AbortController().signal)).toEqual([
      { name: "Lahti", position: [25.66, 60.98] },
    ]);
  });

  it.each([[401, "auth"], [422, "route_not_found"], [429, "quota"], [502, "unavailable"]])(
    "kertoo palvelimen virheen %i koodilla %s",
    async (status, code) => {
      const place = { name: "x", position: [24, 60] as [number, number] };
      await expect(
        setup(fail(status)).adapter.planTrip({ origin: place, destination: place, save: null, ...options }),
      ).rejects.toMatchObject({ name: "AdapterError", code });
    },
  );

  it("tunnistaa puuttuvan yhteyden", async () => {
    const { adapter } = setup(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(adapter.searchPlaces("lahti", new AbortController().signal)).rejects.toMatchObject({ code: "network" });
    await expect(adapter.findStations({ kind: "saved", route_id: "r" }, options)).rejects.toMatchObject({ code: "network" });
  });

  it("kertoo, kun sijaintia ei saa", async () => {
    vi.spyOn(navigator.geolocation, "getCurrentPosition").mockImplementation((_ok, error) =>
      error!({ code: 1 } as GeolocationPositionError)
    );
    await expect(setup(fail(500)).adapter.getCurrentPosition()).rejects.toMatchObject({ code: "location" });
  });
});
