import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdapterError, type CardResults, FuelRouteCard, type FuelRouteAdapter, LITRAHINTA } from "../src/index.ts";
import { MockAdapter } from "../src/mock-adapter.ts";
import type { PlaceField } from "../src/place-field.ts";

const LAST = "reittitankkaus:last-search:v1";

const $ = <T extends Element = HTMLElement>(root: Element, selector: string) =>
  root.shadowRoot!.querySelector<T>(selector)!;
const $$ = (root: Element, selector: string) =>
  [...root.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const button = (root: Element, label: string) =>
  $$(root, "button").find((b) => text(b) === label) as HTMLButtonElement;

async function mount(adapter: FuelRouteAdapter = new MockAdapter(0)): Promise<FuelRouteCard> {
  const card = new FuelRouteCard();
  card.locale = { language: "fi" };
  card.adapter = adapter;
  document.body.append(card);
  await vi.waitFor(() => {
    expect($(card, ".card")).not.toBeNull();
    expect($(card, ".placeholder")).toBeNull();
    expect($(card, ".results[aria-busy=true]")).toBeNull();
  });
  return card;
}

const signName = (card: Element) => text($(card, ".sign h3"));

function selectFuel(card: Element, fuel: string) {
  $<HTMLInputElement>(card, `input[value="${fuel}"]`).click();
}

async function choosePlace(card: Element, id: "origin" | "destination", query: string) {
  const field = $<PlaceField>($(card, "fuel-route-trip-form"), `#${id}`);
  const input = $<HTMLInputElement>(field, "input");
  input.focus();
  input.value = query;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await vi.waitFor(() => expect(text($(field, "li[role=option]"))).toContain(query));
  $(field, "li[role=option]").click();
}

async function openForm(card: Element) {
  button(card, "Uusi matka").click();
  await vi.waitFor(() => {
    const form = $(card, "fuel-route-trip-form");
    expect($($(form, "#destination"), "input")).not.toBeNull();
  });
}

const submit = (card: Element) =>
  $<HTMLButtonElement>($(card, "fuel-route-trip-form"), "button[type=submit]").click();

beforeEach(() => localStorage.clear());
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("aloitusnäkymä", () => {
  it("näyttää oletusreitin ja sen halvimman aseman", async () => {
    const card = await mount();
    expect(text($(card, "h2"))).toBe("Työmatka");
    expect(signName(card)).toBe("Marjamäen Kylmäasema");
  });

  it("näyttää viimeisimmän haun, kun oletusreittiä ei ole", async () => {
    const adapter = new MockAdapter(0);
    await adapter.setDefaultRoute(null);
    localStorage.setItem(LAST, JSON.stringify({ kind: "saved", route_id: "mokki" }));
    expect(text($(await mount(adapter), "h2"))).toBe("Mökki");
  });

  it("pitää oletusreitin viimeisimmän haun edellä", async () => {
    localStorage.setItem(LAST, JSON.stringify({ kind: "saved", route_id: "mokki" }));
    expect(text($(await mount(), "h2"))).toBe("Työmatka");
  });

  it("avaa lomakkeen, kun näytettävää ei ole tai tallenne on rikki", async () => {
    const adapter = new MockAdapter(0);
    await adapter.setDefaultRoute(null);
    localStorage.setItem(LAST, "{rikki");
    expect($(await mount(adapter), "fuel-route-trip-form")).not.toBeNull();
  });

  it("kertoo virheestä ja yrittää uudelleen", async () => {
    const adapter = new MockAdapter(0);
    vi.spyOn(adapter, "getSavedRoutes").mockRejectedValueOnce(new AdapterError("network"));
    const card = await mount(adapter);
    expect(text($(card, "[role=alert]"))).toBe("Yhteys ei toimi. Tarkista verkko.");
    button(card, "Yritä uudelleen").click();
    await vi.waitFor(() => expect(signName(card)).toBe("Marjamäen Kylmäasema"));
  });
});

describe("tallennettu reitti", () => {
  it("hakee uudelleen polttoaineen ja etäisyyden mukaan ilman reitityskutsua", async () => {
    const adapter = new MockAdapter(0);
    const plan = vi.spyOn(adapter, "planTrip");
    const card = await mount(adapter);
    selectFuel(card, "Diesel");
    await vi.waitFor(() => expect(signName(card)).toBe("Parolan Kylmäasema"));

    const detour = $<HTMLSelectElement>(card, "#detour");
    detour.value = "5";
    detour.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(signName(card)).toBe("Viialan Bensa"));
    expect(plan).not.toHaveBeenCalled();
  });

  it("ei anna hitaan vanhan vastauksen korvata uudempaa", async () => {
    const adapter = new MockAdapter(0);
    const card = await mount(adapter);
    const original = adapter.findStations.bind(adapter);
    vi.spyOn(adapter, "findStations").mockImplementation(async (target, options) => {
      if (options.fuel_type === "98E5") await new Promise((r) => setTimeout(r, 80));
      return original(target, options);
    });
    selectFuel(card, "98E5");
    selectFuel(card, "Diesel");
    await new Promise((r) => setTimeout(r, 150));
    expect(signName(card)).toBe("Parolan Kylmäasema");
  });

  it("näyttää valitun aseman tiedot ja hintaeron", async () => {
    const card = await mount();
    $$(card, ".station")[1].click();
    await card.updateComplete;
    expect(signName(card)).toBe("Parolan Kylmäasema");
    // (1,834 − 1,824) × 50 l
    expect(text($(card, ".sign-facts"))).toMatch(/0,50 € kalliimpi 50 litralla/);
  });

  it("ehdottaa suurempaa etäisyyttä, kun asemia ei löydy", async () => {
    const adapter = new MockAdapter(0);
    const card = await mount(adapter);
    vi.spyOn(adapter, "findStations").mockResolvedValueOnce([]);
    await card.refresh();
    await card.updateComplete;
    expect(text($(card, ".empty"))).toContain("Ei asemia 2 km säteellä reitistä.");
    button(card, "Hae 10 km säteeltä").click();
    await vi.waitFor(() => expect(signName(card)).toBe("Viialan Bensa"));
  });

  it("vaihtaa oletusreitin", async () => {
    const adapter = new MockAdapter(0);
    const card = await mount(adapter);
    button(card, "Mökki").click();
    await card.updateComplete;
    expect($(card, ".pin").ariaPressed).toBe("false");
    $(card, ".pin").click();
    await vi.waitFor(() => expect($(card, ".pin").ariaPressed).toBe("true"));
    const defaults = (await adapter.getSavedRoutes()).filter((r) => r.is_default);
    expect(defaults.map((r) => r.id)).toEqual(["mokki"]);
  });
});

describe("reitin poisto", () => {
  it("kysyy vahvistuksen ja siirtyy seuraavaan reittiin", async () => {
    const adapter = new MockAdapter(0);
    const card = await mount(adapter);
    button(card, "Poista reitti").click();
    await card.updateComplete;
    expect((await adapter.getSavedRoutes()).length).toBe(3);
    button(card, "Poista").click();
    await vi.waitFor(() => expect(text($(card, "h2"))).toBe("Mökki"));
    expect((await adapter.getSavedRoutes()).map((r) => r.id)).toEqual(["mokki", "lappi"]);
  });

  it("jättää reitin näkyviin, kun poisto epäonnistuu", async () => {
    const adapter = new MockAdapter(0);
    vi.spyOn(adapter, "deleteRoute").mockRejectedValue(new AdapterError("network"));
    const card = await mount(adapter);
    button(card, "Poista reitti").click();
    await card.updateComplete;
    button(card, "Poista").click();
    await vi.waitFor(() => expect(text($(card, ".delete [role=alert]"))).toContain("Yhteys ei toimi"));
    expect(text($(card, "h2"))).toBe("Työmatka");
  });

  it("ei tarjoa poistoa, jos adapteri ei tue sitä", async () => {
    const adapter = new MockAdapter(0);
    Object.assign(adapter, { deleteRoute: undefined });
    expect($(await mount(adapter), ".delete")).toBeNull();
  });
});

describe("kartan rajapinta", () => {
  it("kertoo reitin, asemat ja valinnan, ja ottaa valinnan kartalta", async () => {
    const card = new FuelRouteCard();
    const events: CardResults[] = [];
    card.addEventListener("results-change", (e) => events.push((e as CustomEvent<CardResults>).detail));
    card.locale = { language: "fi" };
    card.adapter = new MockAdapter(0);
    document.body.append(card);
    await vi.waitFor(() => expect(events.at(-1)?.stations?.length).toBeGreaterThan(0));
    expect(events.at(-1)).toMatchObject({ target: { kind: "saved", route_id: "tyo" }, selected_id: 2 });
    expect($(card, "slot[name=map]")).not.toBeNull();

    card.select(7);
    await vi.waitFor(() => expect(signName(card)).toBe("Parolan Kylmäasema"));
    expect(events.at(-1)!.selected_id).toBe(7);
    card.select(999);
    await card.updateComplete;
    expect(signName(card)).toBe("Parolan Kylmäasema");

    await openForm(card);
    expect(events.at(-1)).toMatchObject({ target: null, stations: null });
  });
});

describe("harvat hinnat", () => {
  async function openSparse(adapter: FuelRouteAdapter = new MockAdapter(0)) {
    const card = await mount(adapter);
    button(card, "Lapin reissu").click();
    await vi.waitFor(() => expect($(card, ".empty")).not.toBeNull());
    return card;
  }

  it("näyttää asemat ilman hintaa ja linkin hinnan ilmoittamiseen", async () => {
    const adapter = new MockAdapter(0);
    adapter.priceSource.reportUrl = LITRAHINTA.reportUrl;
    const card = await openSparse(adapter);
    expect(text($(card, ".empty"))).toContain("4 asemaa, mutta yhdelläkään ei ole 95E10-hintaa");
    const links = $$(card, ".unpriced a") as HTMLAnchorElement[];
    expect(links.map((a) => a.href)).toEqual(
      [45, 41, 43, 44].map((id) => `https://litrahinta.net/asema/${id}`),
    );
    expect(links[0].ariaLabel).toBe("Ilmoita hinta: Tolppa Muurola");
  });

  it("jättää ilmoituslinkit pois, kun lähde ei ota ilmoituksia", async () => {
    const adapter = new MockAdapter(0);
    Object.assign(adapter.priceSource, { reportUrl: undefined });
    const card = await openSparse(adapter);
    expect($$(card, ".unpriced").length).toBe(4);
    expect($$(card, ".report")).toEqual([]);
  });

  it("löytää hinnan suurimmalta etäisyydeltä", async () => {
    const card = await openSparse();
    button(card, "Hae 10 km säteeltä").click();
    await vi.waitFor(() => expect(signName(card)).toBe("Tervolan Huolto"));
    expect(text($(card, ".sign .age.old"))).toBe("Hinta ilmoitettu 10 pv sitten");
  });

  it("ei väitä ainoaa hintaa halvimmaksi", async () => {
    const card = await openSparse();
    selectFuel(card, "Diesel");
    await vi.waitFor(() => expect(signName(card)).toBe("Simon Tankki"));
    expect(text($(card, ".sign .kind"))).toBe("Ainoa hinta reitin varrella");
    expect(text($(card, ".few"))).toContain("Vain yhdellä asemalla on hinta.");
    expect($$(card, ".unpriced").length).toBe(3);
  });

  it("näyttää hintojen lähteen", async () => {
    expect(text($(await mount(), "footer"))).toContain("Hinnat: Litrahinta.net");
  });
});

describe("uusi matka", () => {
  it("tekee yhden reitityskutsun, ja polttoaineen vaihto käyttää samaa viivaa", async () => {
    const adapter = new MockAdapter(0);
    const plan = vi.spyOn(adapter, "planTrip");
    const find = vi.spyOn(adapter, "findStations");
    const card = await mount(adapter);
    await openForm(card);
    await choosePlace(card, "destination", "Oulu");
    submit(card);
    await vi.waitFor(() => expect(text($(card, "h2"))).toBe("Tampere – Oulu"));

    selectFuel(card, "Diesel");
    await vi.waitFor(() => expect(find.mock.lastCall![0].kind).toBe("line"));
    expect(plan).toHaveBeenCalledTimes(1);
    const last = JSON.parse(localStorage.getItem(LAST)!);
    expect(last).toMatchObject({
      kind: "trip",
      trip: { destination: { name: "Oulu" }, fuel_type: "Diesel" },
    });
  });

  it("tallentaa reitin oletukseksi", async () => {
    const adapter = new MockAdapter(0);
    const card = await mount(adapter);
    await openForm(card);
    const form = $(card, "fuel-route-trip-form") as FuelRouteCard;
    await choosePlace(card, "origin", "Turku");
    await choosePlace(card, "destination", "Pori");
    $(form, "#save").click();
    await form.updateComplete;
    const name = $<HTMLInputElement>(form, "#name");
    name.value = "Mummola";
    name.dispatchEvent(new Event("input"));
    $(form, "#default").click();
    await form.updateComplete;
    submit(card);
    await vi.waitFor(() => expect(text($(card, "h2"))).toBe("Mummola"));
    expect((await adapter.getSavedRoutes()).filter((r) => r.is_default)).toMatchObject([
      { name: "Mummola", origin_name: "Turku", destination_name: "Pori" },
    ]);
  });

  it("vaatii paikan valinnan listasta", async () => {
    const adapter = new MockAdapter(0);
    const plan = vi.spyOn(adapter, "planTrip");
    const card = await mount(adapter);
    await openForm(card);
    submit(card);
    const field = $<PlaceField>($(card, "fuel-route-trip-form"), "#destination");
    await vi.waitFor(() => expect(text($(field, ".error"))).toBe("Valitse paikka listasta"));
    expect(plan).not.toHaveBeenCalled();
  });

  it("näyttää sijaintivirheen lomakkeella", async () => {
    const adapter = new MockAdapter(0);
    vi.spyOn(adapter, "getCurrentPosition").mockRejectedValue(new AdapterError("location"));
    const card = await mount(adapter);
    await openForm(card);
    await choosePlace(card, "destination", "Oulu");
    submit(card);
    const form = $(card, "fuel-route-trip-form");
    await vi.waitFor(() => expect(text($(form, "[role=alert]"))).toContain("Sijaintia ei saatu"));
  });

  it("palauttaa polttoaineen, kun lomake perutaan", async () => {
    const card = await mount();
    await openForm(card);
    selectFuel(card, "Diesel");
    button($(card, "fuel-route-trip-form"), "Peruuta").click();
    await card.updateComplete;
    expect($<HTMLInputElement>(card, "input[value='95E10']").checked).toBe(true);
    expect(signName(card)).toBe("Marjamäen Kylmäasema");
  });

  it("paikan voi valita näppäimistöllä", async () => {
    const card = await mount();
    await openForm(card);
    const field = $<PlaceField>($(card, "fuel-route-trip-form"), "#destination");
    const input = $<HTMLInputElement>(field, "input");
    await vi.waitFor(() => expect($$(field, "[role=option]").length).toBe(2));
    input.focus();
    for (const key of ["ArrowDown", "ArrowDown", "Enter"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await field.updateComplete;
    }
    expect(input.value).toBe("Mökki");
  });
});

it("näyttää englanninkieliset tekstit muulla kuin suomen kielellä", async () => {
  const card = await mount();
  card.locale = { language: "en-GB" };
  await card.updateComplete;
  expect(text($(card, ".sign .kind"))).toBe("Cheapest along the route");
  expect(text($(card, ".digits"))).toContain("1.824");
});

describe("käyttöoikeudet ja päivitys", () => {
  it("piilottaa tallennuksen, oletuksen ja poiston, kun reittejä ei saa muuttaa", async () => {
    const card = await mount(Object.assign(new MockAdapter(0), { canManageRoutes: false }));
    expect(signName(card)).toBe("Marjamäen Kylmäasema");
    expect($(card, ".pin")).toBeNull();
    expect(button(card, "Poista reitti")).toBeUndefined();
    await openForm(card);
    expect($($(card, "fuel-route-trip-form"), "#save")).toBeNull();
  });

  it("pitää itse valitun aseman päivityksessä", async () => {
    const card = await mount();
    card.select(1);
    await card.refresh();
    await card.updateComplete;
    expect(signName(card)).toBe("Tolppa Hatanpää");
  });
});
