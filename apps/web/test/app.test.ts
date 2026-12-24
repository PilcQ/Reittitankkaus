import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FuelRouteApp } from "../src/app.ts";
import { exampleSaving } from "../src/example.ts";
import "../src/style.css";
import { type Call, fakeBackend, session } from "./backend.ts";

const LAST = "reittitankkaus:last-search:v1";
const ROUTE = {
  id: "r1", name: "Työ", origin_name: "Lahti", destination_name: "Helsinki", distance_m: 100_000,
  duration_s: 4000, fuel_type: "95E10", max_detour_km: 2, is_default: true,
};
const STATION = {
  station_id: 1, provider_station_id: "9", name: "Halpa", brand: null, address: null, city: "Lahti",
  lat: 60.5, lon: 25.1, price_eur: 1.7, reported_at: new Date().toISOString(),
  distance_from_route_m: 100, route_fraction: 0.5,
};

function respond({ path }: Call): Response {
  if (path === "/auth/v1/token") return session();
  if (path === "/auth/v1/logout") return new Response(null, { status: 204 });
  if (path.endsWith("/saved_routes")) return Response.json([ROUTE]);
  if (path.endsWith("/get_cheapest_along_route")) return Response.json([STATION]);
  if (path.endsWith("/get_route_line")) {
    return Response.json({ type: "LineString", coordinates: [[24.9, 60.2], [25.66, 60.98]] });
  }
  return Response.json([]);
}

let app: FuelRouteApp;
function mount(answer = respond) {
  const backend = fakeBackend(answer);
  app = new FuelRouteApp();
  app.language = "fi";
  app.client = backend.client;
  document.body.append(app);
  return backend;
}
const button = (label: string) =>
  [...app.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
const input = (name: string) => app.querySelector<HTMLInputElement>(`input[name=${name}]`)!;

async function openSignIn(label = "Kirjaudu") {
  await vi.waitFor(() => expect(button(label)).toBeDefined());
  button(label).click();
}

async function submit(password = "salasana1") {
  await vi.waitFor(() => expect(input("password")).not.toBeNull());
  input("email").value = "a@test.example";
  input("password").value = password;
  app.querySelector("form")!.requestSubmit();
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(window, "fetch").mockImplementation(async () => Response.json(12));
});
afterEach(() => {
  app.remove();
  vi.restoreAllMocks();
});

describe("sovellus", () => {
  it("kirjautuu, näyttää reitin kartalla ja kirjautuu ulos", async () => {
    mount();
    await openSignIn();
    await submit();
    await vi.waitFor(() => {
      expect(app.querySelector("fuel-route-card")!.shadowRoot!.querySelector(".sign h3")?.textContent).toBe("Halpa");
      expect(app.querySelector(".station-pin")?.textContent).toBe("1,700");
      expect(app.querySelector(".route-line")).not.toBeNull();
    });
    expect(app.textContent).toContain("≈ 12 käyttäjää viimeisen 7 päivän aikana");

    localStorage.setItem(LAST, JSON.stringify({ kind: "saved", route_id: "r1" }));
    button("Kirjaudu ulos").click();
    await vi.waitFor(() => expect(button("Hae oma reitti")).toBeDefined());
    expect(input("email")).toBeNull();
    expect(localStorage.getItem(LAST)).toBeNull();
    expect(app.querySelector("fuel-route-card")).toBeNull();
  });

  it("näyttää ensin esimerkin ja kysyy tunnuksen vasta omaan reittiin", async () => {
    const { calls } = mount();
    await vi.waitFor(() => expect(app.textContent).toContain("Esimerkin asemat ja hinnat ovat keksittyjä."));
    expect(input("email")).toBeNull();
    expect(exampleSaving()).toBeCloseTo(1.61, 2);
    expect(calls.some((c) => c.path.startsWith("/rest/v1/saved_routes"))).toBe(false);
    button("Hae oma reitti").click();
    await vi.waitFor(() => expect(input("password")).not.toBeNull());
    button("Takaisin esimerkkiin").click();
    await vi.waitFor(() => expect(button("Hae oma reitti")).toBeDefined());
  });

  it("kertoo väärästä salasanasta", async () => {
    mount(() => Response.json({ code: "invalid_credentials", message: "x" }, { status: 400, headers: { "x-supabase-api-version": "2024-01-01" } }));
    await openSignIn();
    await submit();
    await vi.waitFor(() =>
      expect(app.querySelector("[role=alert]")?.textContent).toBe("Sähköposti tai salasana on väärin.")
    );
  });

  it("lähettää vahvistuslinkin uudelle käyttäjälle", async () => {
    const { calls } = mount(() => Response.json({ id: "u", email: "a@test.example", identities: [] }));
    await openSignIn("Hae oma reitti");
    await vi.waitFor(() => expect(input("password").minLength).toBe(8));
    await submit();
    await vi.waitFor(() => expect(app.querySelector("[role=status]")?.textContent).toContain("Lähetimme vahvistuslinkin"));
    const call = calls.find((c) => c.path === "/auth/v1/signup")!;
    expect(call.query.get("redirect_to")).toBe(new URL("./", location.href).href);
  });

  it("kertoo vanhentuneesta linkistä", async () => {
    mount();
    app.linkError = "otp_expired";
    await vi.waitFor(() => expect(app.querySelector("[role=alert]")?.textContent).toContain("Linkki on vanhentunut"));
  });
});
