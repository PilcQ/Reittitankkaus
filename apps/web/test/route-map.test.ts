import { Formatter, type StationResult } from "@reittitankkaus/ui-card";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appStrings } from "../src/i18n.ts";
import { RouteMap } from "../src/route-map.ts";
import "../src/style.css";

const station = (id: number, price: number | null, lat: number, lon: number): StationResult => ({
  station_id: id, provider_station_id: String(id), name: `Asema ${id}`, brand: null, address: null,
  city: "Lahti", lat, lon, price_eur: price, distance_from_route_m: 100, route_fraction: 0.5,
  reported_at: price === null ? null : new Date().toISOString(),
});
const DAYS = 24 * 3_600_000;
const STATIONS = [station(1, 1.7, 60.9, 25.4), { ...station(2, 1.8, 60.5, 25.1), reported_at: new Date(Date.now() - 5 * DAYS).toISOString() }, station(3, null, 60.7, 25.2)];

let map: RouteMap;
const onSelect = vi.fn();
const pins = () => [...map.element.querySelectorAll<HTMLElement>(".station-pin")];
const transform = () => map.element.querySelector<HTMLElement>(".leaflet-tile-pane")!.innerHTML;
const zoom = () => Number(/\/(\d+)\/\d+\/\d+\.png/.exec(transform())?.[1]);

beforeEach(async () => {
  onSelect.mockClear();
  map = new RouteMap(appStrings("fi"), new Formatter({ language: "fi" }), onSelect);
  document.body.append(map.element);
  map.setLine([[24.9, 60.2], [25.66, 60.98]]);
  map.setStations(STATIONS, 1);
  await vi.waitFor(() => expect(zoom()).toBeGreaterThan(6));
});
afterEach(() => map.element.remove());

describe("RouteMap", () => {
  it("näyttää hinnat ja erottaa asemat ilman hintaa", () => {
    expect(pins().map((p) => p.textContent)).toEqual(["1,700", "1,800", ""]);
    expect(pins().map((p) => p.getAttribute("aria-label"))).toEqual([
      "Asema 1, 1,700 €/l, 0 min sitten", "Asema 2, 1,800 €/l, 5 pv sitten", "Asema 3, Ei hintaa",
    ]);
    expect(pins().map((p) => /fresh|aging|old|no-price/.exec(p.className)?.[0])).toEqual(["fresh", "aging", "no-price"]);
    expect(pins()[0].classList.contains("selected")).toBe(true);
    expect(map.element.querySelectorAll(".route-line").length).toBe(1);
  });

  it("avaa aseman tiedot ja kertoo valinnan", () => {
    pins()[2].click();
    expect(onSelect).toHaveBeenCalledWith(3);
    const popup = map.element.querySelector(".station-popup")!;
    expect(popup.textContent).toContain("Ei hintaa");
    const links = [...popup.querySelectorAll<HTMLAnchorElement>(".leaflet-popup-content a")].map((a) => a.href);
    expect(links).toEqual([
      "https://www.google.com/maps/dir/?api=1&destination=60.7,25.2",
      "https://litrahinta.net/asema/3",
    ]);
  });

  it("zoomaa kaksoisnapautuksella myös aseman päältä", async () => {
    const before = zoom();
    pins()[1].dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(zoom()).toBe(before + 1));
  });

  it("jättää rullan sivulle, mutta zoomaa Ctrl-näppäimen kanssa", async () => {
    const before = zoom();
    const canvas = map.element.querySelector(".map-canvas")!;
    const wheel = (ctrlKey: boolean) => {
      const event = new WheelEvent("wheel", { deltaY: -200, ctrlKey, bubbles: true, cancelable: true, clientX: 100, clientY: 100 });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(wheel(false)).toBe(false);
    expect(wheel(true)).toBe(true);
    await vi.waitFor(() => expect(zoom()).toBeGreaterThan(before));
  });

  it("avautuu koko näytölle ja sulkeutuu", async () => {
    const button = map.element.querySelector<HTMLButtonElement>(".map-full")!;
    button.click();
    expect(map.element.getBoundingClientRect().width).toBe(document.documentElement.clientWidth || innerWidth);
    expect(map.element.getBoundingClientRect().height).toBe(innerHeight);
    expect(button.ariaLabel).toBe("Sulje koko näyttö");
    button.click();
    await vi.waitFor(() => expect(button.ariaLabel).toBe("Koko näyttö"));
    expect(map.element.isConnected && map.element.checkVisibility()).toBe(true);
  });
});
