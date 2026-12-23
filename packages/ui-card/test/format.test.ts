import { describe, expect, it } from "vitest";
import { Formatter, freshness } from "../src/format.ts";

const fi = new Formatter({ language: "fi" });

describe("Formatter", () => {
  it("erottaa hinnan kolmannen desimaalin", () => {
    expect(fi.price(1.8)).toEqual({ main: "1,80", last: "0", full: "1,800" });
  });

  it("noudattaa erillistä lukumuotoa", () => {
    expect(new Formatter({ language: "fi", numberLocale: "en" }).price(1.849).full).toBe("1.849");
  });

  it("näyttää etäisyydet tarkkuudella, joka sopii pituuteen", () => {
    expect([384, 1750, 78_400].map((m) => fi.distance(m))).toEqual(["380 m", "1,8 km", "78 km"]);
  });

  it("näyttää keston tunteina ja minuutteina", () => {
    expect([1500, 3600, 6480].map((s) => fi.duration(s))).toEqual(["25 min", "1 h", "1 h 48 min"]);
  });

  it("näyttää hinnan iän sopivassa yksikössä", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const age = (iso: string) => new Formatter({ language: "en" }).age(iso, now);
    expect(age("2026-12-23T11:30:00Z")).toBe("30 min. ago");
    expect(age("2026-12-23T07:00:00Z")).toBe("5 hr. ago");
    expect(age("2026-12-20T12:00:00Z")).toBe("3 days ago");
    // Palvelimen kello voi olla hieman edellä.
    expect(age("2026-12-23T12:05:00Z")).toBe("0 min. ago");
  });
});

it("jakaa hinnat tuoreuden mukaan", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  const at = (iso: string) => freshness(iso, now);
  expect(at("2026-12-23T12:05:00Z")).toBe("fresh");
  expect(at("2026-12-20T12:01:00Z")).toBe("fresh");
  expect(at("2026-12-20T12:00:00Z")).toBe("aging");
  expect(at("2026-12-16T12:00:00Z")).toBe("aging");
  expect(at("2026-12-16T11:59:00Z")).toBe("old");
});
