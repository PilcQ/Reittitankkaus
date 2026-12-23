import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Formatter, type StationResult } from "../src/index.ts";
import { RouteMap } from "../src/map/index.ts";
import "leaflet/dist/leaflet.css";
import "../src/map/route-map.css";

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
  map = new RouteMap("fi", new Formatter({ language: "fi" }), onSelect);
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

  it("siirtyy hiirellä ja yhdellä sormella, mutta asetuksella sormi vierittää sivua", () => {
    const canvas = map.element.querySelector<HTMLElement>(".map-canvas")!;
    const pane = map.element.querySelector<HTMLElement>(".leaflet-map-pane")!;
    const drag = (pointerType: string) => {
      const before = pane.style.transform;
      const at = (type: string, clientX: number) => {
        if (pointerType === "mouse") {
          return canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 100 }));
        }
        const touch = new Touch({ identifier: 1, target: canvas, clientX, clientY: 100 });
        const touches = type === "touchend" ? [] : [touch];
        return canvas.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, targetTouches: touches, changedTouches: [touch] }));
      };
      canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType }));
      const [down, move, up] = pointerType === "mouse"
        ? ["mousedown", "mousemove", "mouseup"]
        : ["touchstart", "touchmove", "touchend"];
      at(down, 100);
      at(move, 140);
      at(move, 160);
      at(up, 160);
      return pane.style.transform !== before;
    };
    expect(drag("mouse")).toBe(true);
    expect(drag("touch")).toBe(true);
    map.setTwoFingerPan(true);
    expect(getComputedStyle(canvas).touchAction).toBe("pan-x pan-y");
    expect(drag("touch")).toBe(false);
    expect(drag("mouse")).toBe(true);
  });

  it("hakee viivan vain reitin vaihtuessa ja kertoo virheestä", async () => {
    const load = vi.fn(async () => [[24, 60], [25, 61]] as [number, number][]);
    const failed = vi.fn();
    const results = { target: { kind: "saved", route_id: "a" }, stations: STATIONS, selected_id: 2 } as const;
    map.show(results, load, failed);
    map.show({ ...results, selected_id: 1 }, load, failed);
    expect(load).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls).toEqual([[false]]);
    map.show({ ...results, target: { kind: "saved", route_id: "b" } }, () => Promise.reject(new Error()), failed);
    await vi.waitFor(() => expect(failed).toHaveBeenLastCalledWith(true));
  });
});
