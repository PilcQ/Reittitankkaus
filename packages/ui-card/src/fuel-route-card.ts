import { css, html, LitElement, nothing, type PropertyValues, svg } from "lit";
import { property, query, state } from "lit/decorators.js";
import { AdapterError, type FuelRouteAdapter } from "./adapter.ts";
import { AGING_DAYS, type CardLocale, Formatter, FRESH_DAYS, freshness } from "./format.ts";
import { type Strings, strings } from "./i18n.ts";
import { clearLastSearch, loadLastSearch, storeLastSearch } from "./last-search.ts";
import { field, theme } from "./styles.ts";
import type { TripForm, TripFormValue } from "./trip-form.ts";
import {
  type CardResults,
  FUEL_TYPES,
  type FuelType,
  hasPrice,
  type PricedStation,
  type SavedRoute,
  type SearchTarget,
  type StationResult,
  type Trip,
} from "./types.ts";

const DETOURS_KM = [0.5, 1, 2, 3, 5, 10];
const VISIBLE_STATIONS = 5;
/** Tätä harvemmasta tuloksesta kerrotaan ja tarjotaan laajempaa hakua. */
const FEW_STATIONS = 3;
const DEFAULT_DETOUR_KM = 2;

type View =
  | { kind: "loading" }
  | { kind: "failed"; error: unknown }
  | { kind: "form" }
  | { kind: "saved"; routeId: string }
  | { kind: "trip" };

const pump = svg`
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 21V4.5A1.5 1.5 0 0 1 5.500 3h7A1.500 1.500 0 0 1 14 4.500V12h1a2 2 0 0 1 2 2v3.250a.75.75 0 0 0 1.500 0V10.500a2.500 2.500 0 0 1-1.500-2.290V6.600L15.300 4.900l1.060-1.060 3.200 3.200c.28.28.44.66.44 1.060v9.150a2.250 2.250 0 0 1-4.500 0V14a.5.5 0 0 0-.5-.5h-1V21h1v1H3v-1zM6 5v5h6V5z"/>
  </svg>`;

const star = svg`
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m12 3.500 2.600 5.400 5.900.800-4.300 4.100 1.050 5.900L12 16.900l-5.250 2.800 1.050-5.900-4.300-4.100 5.900-.800z"/>
  </svg>`;

/**
 * Halvin polttoaine reitin varrelta. Kortti ei tiedä, mistä data tulee: anna sille
 * `adapter`. Kieli ja lukujen muotoilu tulevat `locale`-ominaisuudesta.
 *
 * Kartan voi antaa paikkaan `slot="map"`. Sen tiedot tulevat `results-change`-tapahtumasta
 * (detail CardResults), ja kartalta valittu asema kerrotaan `select`-metodilla.
 */
export class FuelRouteCard extends LitElement {
  static override styles = [
    theme,
    field,
    css`
      :host {
        container: card / inline-size;
      }
      :host([theme="light"]) {
        color-scheme: light;
      }
      :host([theme="dark"]) {
        color-scheme: dark;
      }
      .card {
        padding: 16px;
        border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--line));
        border-radius: var(--ha-card-border-radius, 12px);
        background: var(--surface);
      }
      .card > * + * {
        margin-top: 16px;
      }

      nav {
        display: flex;
        gap: 4px;
        overflow-x: auto;
        margin: -8px -16px 0;
        padding: 4px 12px 0;
        border-bottom: 1px solid var(--line);
        scrollbar-width: none;
      }
      nav button {
        flex: none;
        min-height: 44px;
        padding: 8px 10px;
        border: 0;
        border-bottom: 3px solid transparent;
        background: none;
        color: var(--muted);
        white-space: nowrap;
      }
      nav button[aria-current="true"] {
        border-color: var(--accent);
        color: var(--ink);
        font-weight: 600;
      }
      nav button:focus-visible {
        outline-offset: -3px;
      }

      header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        column-gap: 8px;
      }
      header .error {
        grid-column: 1 / -1;
      }
      h2,
      h3,
      p {
        margin: 0;
      }
      h2 {
        font-size: 1.25rem;
        line-height: 1.25;
        font-weight: 600;
        text-wrap: balance;
      }
      h2:focus {
        outline: none;
      }
      .muted {
        font-size: 0.875rem;
        color: var(--muted);
      }
      .pin {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: -8px -12px 0 0;
        font-size: 0.875rem;
      }
      .pin svg {
        width: 20px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.8;
        stroke-linejoin: round;
      }
      .pin[aria-pressed="true"] svg {
        fill: currentColor;
      }
      .together {
        white-space: nowrap;
      }

      .controls {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 12px;
        align-items: end;
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: 0;
      }
      legend {
        padding: 0;
        margin-bottom: 4px;
      }
      .fuels {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        border: 1px solid var(--line);
        border-radius: 6px;
      }
      .fuels label {
        position: relative;
        display: grid;
        place-items: center;
        height: 42px;
        cursor: pointer;
      }
      .fuels input {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        padding: 0;
        border: 0;
        opacity: 0;
        cursor: pointer;
      }
      .fuels label:has(:checked) {
        margin: -1px;
        height: 44px;
        border-radius: 6px;
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 600;
      }
      .fuels label:has(:focus-visible) {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      select {
        width: auto;
      }

      .results > * + * {
        margin-top: 16px;
      }
      .results[aria-busy="true"] {
        opacity: 0.55;
      }

      /* Palveluopaste: sininen kyltti, valkoinen reunaviiva ja tunnus valkoisella pohjalla. */
      .sign {
        padding: 4px;
        border-radius: 12px;
        background: var(--sign);
        color: #fff;
      }
      .sign-inner {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 12px 16px;
        padding: 16px;
        border: 2px solid #fff;
        border-radius: 9px;
      }
      .symbol {
        display: grid;
        place-items: center;
        width: 64px;
        height: 76px;
        border-radius: 4px;
        background: #fff;
        color: #111;
      }
      .symbol svg {
        width: 48px;
        fill: currentColor;
      }
      .sign h3 {
        font-size: 1.25rem;
        line-height: 1.2;
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      .sign .kind {
        font-size: 0.875rem;
      }
      .price {
        display: flex;
        align-items: baseline;
        gap: 8px;
        font-variant-numeric: tabular-nums;
      }
      .price .digits {
        font-size: 3rem;
        line-height: 1;
        font-weight: 700;
        letter-spacing: -0.02em;
      }
      .last {
        font-size: 0.6em;
        vertical-align: 0.55em;
        line-height: 0;
      }
      .sign-facts {
        grid-column: 1 / -1;
        display: grid;
        gap: 2px;
      }
      .go {
        grid-column: 1 / -1;
        display: grid;
        place-items: center;
        min-height: 44px;
        padding: 8px 20px;
        border-radius: 6px;
        background: #fff;
        color: #0a3a78;
        font-weight: 600;
        text-decoration: none;
      }
      .go:focus-visible {
        outline-color: #fff;
      }

      /* Reitti tienä: lähtö vasemmalla, määränpää oikealla. */
      .road {
        padding: 26px 8px 0;
      }
      .track {
        position: relative;
        height: 14px;
        border-radius: 7px;
        background: light-dark(#4a4f57, #59606a);
      }
      .track::before {
        content: "";
        position: absolute;
        inset: 6px 10px;
        background: repeating-linear-gradient(90deg, #fff 0 10px, transparent 10px 20px);
      }
      .stop {
        position: absolute;
        top: 50%;
        width: 14px;
        height: 14px;
        border: 2px solid light-dark(#4a4f57, #59606a);
        border-radius: 50%;
        background: #fff;
        translate: -50% -50%;
      }
      .stop.selected {
        z-index: 1;
        width: 24px;
        height: 24px;
        border: 3px solid #fff;
        background: var(--sign);
        box-shadow: 0 0 0 1px var(--sign);
      }
      .tag {
        position: absolute;
        bottom: 21px;
        font-size: 0.875rem;
        font-weight: 600;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .ends {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        margin-top: 8px;
      }

      .road.bare {
        padding-top: 0;
      }
      .stop.no-price {
        background: light-dark(#4a4f57, #59606a);
        border-color: #fff;
      }

      ol,
      ul {
        margin: 4px 0 0;
        padding: 0;
        list-style: none;
      }
      li + li {
        border-top: 1px solid var(--line);
      }
      .station {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        column-gap: 12px;
        align-items: center;
        width: 100%;
        min-height: 60px;
        padding: 8px;
        border: 0;
        border-radius: 6px;
        background: none;
        text-align: start;
      }
      .station[aria-pressed="true"] {
        background: color-mix(in srgb, var(--accent) 12%, transparent);
      }
      @media (hover: hover) {
        .station:hover {
          background: color-mix(in srgb, var(--accent) 7%, transparent);
        }
      }
      .unpriced {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        column-gap: 12px;
        align-items: center;
        min-height: 60px;
        padding: 8px 0 8px 8px;
      }
      .report {
        display: grid;
        place-items: center;
        min-height: 44px;
        padding: 8px;
        color: var(--accent);
        font-weight: 600;
      }
      .sign .report {
        grid-column: 1 / -1;
        margin-block: -8px;
        color: #fff;
      }
      .sign .report:focus-visible {
        outline-color: #fff;
      }
      .unpriced strong,
      .station strong {
        display: block;
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      .station .amount {
        font-size: 1.375rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      /* Tuoreus näkyy värinä, ja ikä on aina myös tekstinä. */
      .age {
        white-space: nowrap;
      }
      .age::before {
        content: "";
        display: inline-block;
        width: 0.7em;
        height: 0.7em;
        margin-inline-end: 0.4em;
        border-radius: 50%;
        background: var(--freshness);
      }
      .fresh {
        --freshness: light-dark(#1a7f37, #4ac26b);
      }
      .aging {
        --freshness: light-dark(#e07b00, #f5a742);
      }
      .old {
        --freshness: light-dark(#c8281e, #ff6b61);
      }
      /* Kyltti on aina sininen, joten merkki tarvitsee valkoisen pohjan. */
      .sign .age {
        color-scheme: light;
        justify-self: start;
        margin-bottom: 4px;
        padding: 2px 10px;
        border-radius: 6px;
        background: #fff;
        color: #17191c;
        font-weight: 600;
        white-space: normal;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 0 12px;
      }

      .note {
        padding: 10px 12px;
        border-radius: 6px;
        background: color-mix(in srgb, var(--ink) 7%, transparent);
        font-size: 0.875rem;
      }
      .empty {
        display: grid;
        gap: 8px;
        justify-items: start;
        padding: 16px 0;
      }
      footer {
        display: grid;
        gap: 4px;
        font-size: 0.8125rem;
        color: var(--muted);
      }
      footer a,
      .note a {
        color: inherit;
      }
      .delete {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
      }
      .delete > button.plain:only-child {
        margin-inline-start: -12px;
      }
      .few {
        display: grid;
        gap: 4px;
        justify-items: start;
      }
      .few .plain {
        margin-inline-start: -12px;
      }

      .placeholder {
        height: 196px;
        border-radius: 12px;
        background: color-mix(in srgb, var(--ink) 9%, transparent);
      }

      @container card (max-width: 339px) {
        .controls {
          grid-template-columns: minmax(0, 1fr);
        }
        select {
          width: 100%;
        }
        .sign-inner {
          padding: 12px;
          column-gap: 12px;
        }
        .symbol {
          width: 48px;
          height: 58px;
        }
        .symbol svg {
          width: 36px;
        }
        .sign h3 {
          font-size: 1.125rem;
        }
        .price .digits {
          font-size: 2.5rem;
        }
      }
      @container card (min-width: 560px) {
        .card {
          padding: 20px;
        }
        nav {
          margin-inline: -20px;
          padding-inline: 16px;
        }
        .sign-inner {
          grid-template-columns: auto minmax(0, 1fr) auto;
          align-items: center;
        }
        .sign-facts {
          grid-column: 1 / 3;
        }
        .go {
          grid-column: 3;
          grid-row: 1;
        }
        .sign .report {
          grid-column: 3;
          grid-row: 2;
        }
        .station {
          padding-inline: 12px;
        }
      }
    `,
  ];

  @property({ attribute: false }) adapter?: FuelRouteAdapter;
  @property({ attribute: false }) locale: CardLocale = { language: navigator.language };
  /** Pakottaa värit. Ilman tätä noudatetaan sivun color-scheme-asetusta. */
  @property({ reflect: true }) theme?: "light" | "dark";
  /** Tankkauksen koko, jolla hintaero näytetään euroina. */
  @property({ type: Number }) litres = 50;

  @state() private view: View = { kind: "loading" };
  @state() private routes: SavedRoute[] = [];
  @state() private trip: Trip | null = null;
  @state() private fuel: FuelType = "95E10";
  @state() private detourKm = DEFAULT_DETOUR_KM;
  @state() private stations: StationResult[] | null = null;
  @state() private selectedId: StationResult["station_id"] | null = null;
  @state() private searchError: unknown = null;
  @state() private searching = false;
  @state() private showAll = false;
  @state() private showAllUnpriced = false;
  @state() private planning = false;
  @state() private planError: unknown = null;
  @state() private pinning = false;
  @state() private pinError: unknown = null;
  @state() private deleting: "no" | "confirm" | "busy" = "no";
  @state() private deleteError: unknown = null;

  @query("fuel-route-trip-form") private form!: TripForm | null;
  @query("h2") private heading!: HTMLElement | null;

  private t: Strings = strings("fi");
  private f = new Formatter({ language: "fi" });
  /** Vain uusimman haun vastaus näytetään. */
  private searchNumber = 0;
  /** Näkymä ja valinnat, joihin lomakkeen Peruuta palaa. */
  private previous: { view: View; fuel: FuelType; detourKm: number } | null = null;

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("locale")) {
      this.t = strings(this.locale.language);
      this.f = new Formatter(this.locale);
    }
    if (changed.has("adapter") && this.adapter) void this.start();
  }

  protected override updated(changed: PropertyValues): void {
    if (["view", "trip", "stations", "selectedId"].some((key) => changed.has(key))) {
      const detail: CardResults = {
        target: this.target,
        stations: this.target && this.stations,
        selected_id: this.selectedId,
      };
      this.dispatchEvent(new CustomEvent("results-change", { detail }));
    }
  }

  /** Korostaa aseman. Asemaa ilman hintaa ei voi korostaa. */
  select(stationId: StationResult["station_id"]): void {
    if (this.stations?.some((s) => s.station_id === stationId && hasPrice(s))) {
      this.selectedId = stationId;
    }
  }

  /** Hakee hinnat uudelleen nykyiselle reitille. Itse valittu asema pysyy valittuna. */
  async refresh(): Promise<void> {
    if (this.view.kind !== "saved" && this.view.kind !== "trip") return;
    const chosen = this.selectedId === this.stations?.[0]?.station_id ? null : this.selectedId;
    await this.search();
    if (chosen !== null) this.select(chosen);
  }

  // Oletusreitti, sitten viimeisin haku, muuten uuden matkan lomake.
  private async start(): Promise<void> {
    const adapter = this.adapter!;
    this.searchNumber++;
    this.view = { kind: "loading" };
    this.trip = null;
    this.previous = null;
    try {
      const routes = await adapter.getSavedRoutes();
      if (adapter !== this.adapter) return;
      this.routes = routes;
    } catch (error) {
      if (adapter === this.adapter) this.view = { kind: "failed", error };
      return;
    }
    const last = loadLastSearch();
    if (last?.kind === "trip") this.trip = last.trip;
    const route = this.routes.find((r) => r.is_default) ??
      this.routes.find((r) => last?.kind === "saved" && r.id === last.route_id);
    if (route) this.showSaved(route);
    else if (this.trip) this.showTrip(this.trip);
    else this.view = { kind: "form" };
  }

  private showSaved(route: SavedRoute): void {
    this.view = { kind: "saved", routeId: route.id };
    this.useOptions(route);
    void this.search();
  }

  private showTrip(trip: Trip): void {
    this.trip = trip;
    this.view = { kind: "trip" };
    this.useOptions(trip);
    void this.search();
  }

  private useOptions(options: { fuel_type: FuelType; max_detour_km: number }): void {
    this.fuel = options.fuel_type;
    this.detourKm = options.max_detour_km;
    this.stations = null;
    this.pinError = null;
    this.deleting = "no";
    this.deleteError = null;
  }

  private showForm(): void {
    if (this.view.kind !== "form") {
      this.previous = { view: this.view, fuel: this.fuel, detourKm: this.detourKm };
    }
    this.planError = null;
    this.view = { kind: "form" };
    void this.updateComplete.then(() => this.form?.updateComplete).then(() =>
      this.form?.focusDestination()
    );
  }

  private closeForm(): void {
    if (!this.previous) return;
    this.view = this.previous.view;
    this.fuel = this.previous.fuel;
    this.detourKm = this.previous.detourKm;
  }

  private get target(): SearchTarget | null {
    if (this.view.kind === "saved") return { kind: "saved", route_id: this.view.routeId };
    if (this.view.kind === "trip" && this.trip) {
      return { kind: "line", line: this.trip.route.line };
    }
    return null;
  }

  private async search(): Promise<void> {
    const target = this.target;
    if (!this.adapter || !target) return;
    const number = ++this.searchNumber;
    this.searching = true;
    this.searchError = null;
    try {
      const stations = await this.adapter.findStations(target, {
        fuel_type: this.fuel,
        max_detour_km: this.detourKm,
      });
      if (number !== this.searchNumber) return;
      this.setStations(stations);
    } catch (error) {
      if (number !== this.searchNumber) return;
      this.stations = null;
      this.searchError = error;
    }
    this.searching = false;
  }

  private setStations(stations: StationResult[]): void {
    this.stations = stations;
    this.selectedId = stations[0]?.station_id ?? null;
    this.showAll = false;
    this.showAllUnpriced = false;
  }

  private async plan(value: TripFormValue): Promise<void> {
    const adapter = this.adapter!;
    this.planning = true;
    this.planError = null;
    try {
      const needsPosition = value.origin === "current" || value.destination === "current";
      const here = needsPosition ? await adapter.getCurrentPosition() : null;
      const origin = value.origin === "current" ? here! : value.origin;
      const destination = value.destination === "current" ? here! : value.destination;
      const options = { fuel_type: this.fuel, max_detour_km: this.detourKm };
      const result = await adapter.planTrip({ origin, destination, ...options, save: value.save });
      if (adapter !== this.adapter) return;

      // Aiempi, vielä kesken oleva haku ei saa korvata tämän matkan asemia.
      this.searchNumber++;
      this.searching = false;
      this.searchError = null;
      this.pinError = null;
      this.setStations(result.stations);

      const { save } = value;
      if (result.saved_route_id && save) {
        const route: SavedRoute = {
          id: result.saved_route_id,
          name: save.name,
          origin_name: origin.name,
          destination_name: destination.name,
          distance_m: result.route.distance_m,
          duration_s: result.route.duration_s,
          is_default: save.is_default,
          ...options,
        };
        this.routes = [
          ...this.routes.map((r) => (save.is_default ? { ...r, is_default: false } : r)),
          route,
        ];
        this.view = { kind: "saved", routeId: route.id };
        storeLastSearch({ kind: "saved", route_id: route.id });
      } else {
        this.trip = { origin, destination, route: result.route, ...options };
        this.view = { kind: "trip" };
        storeLastSearch({ kind: "trip", trip: this.trip });
      }
      await this.updateComplete;
      this.heading?.focus();
    } catch (error) {
      if (adapter === this.adapter) this.planError = error;
    } finally {
      this.planning = false;
    }
  }

  private async togglePin(route: SavedRoute): Promise<void> {
    const adapter = this.adapter!;
    const id = route.is_default ? null : route.id;
    this.pinning = true;
    this.pinError = null;
    try {
      await adapter.setDefaultRoute(id);
      if (adapter === this.adapter) {
        this.routes = this.routes.map((r) => ({ ...r, is_default: r.id === id }));
      }
    } catch (error) {
      this.pinError = error;
    } finally {
      this.pinning = false;
    }
  }

  private async deleteRoute(route: SavedRoute): Promise<void> {
    const adapter = this.adapter!;
    this.deleting = "busy";
    this.deleteError = null;
    try {
      await adapter.deleteRoute!(route.id);
      if (adapter !== this.adapter) return;
      const last = loadLastSearch();
      if (last?.kind === "saved" && last.route_id === route.id) clearLastSearch();
      this.routes = this.routes.filter((r) => r.id !== route.id);
      if (this.view.kind === "saved" && this.view.routeId === route.id) {
        this.searchNumber++;
        this.searching = false;
        this.previous = null;
        if (this.routes[0]) this.showSaved(this.routes[0]);
        else if (this.trip) this.showTrip(this.trip);
        else this.view = { kind: "form" };
      }
    } catch (error) {
      if (adapter === this.adapter) this.deleteError = error;
    }
    this.deleting = "no";
  }

  private errorText(error: unknown): string {
    if (!error) return "";
    return error instanceof AdapterError ? this.t.errors[error.code] : this.t.unknownError;
  }

  // -------------------------------------------------------------------------

  protected override render() {
    if (!this.adapter) return nothing;
    const { view, t } = this;
    return html`
      <div class="card">
        ${view.kind === "loading" || view.kind === "failed" ? nothing : this.renderTabs()}
        ${view.kind === "loading" ? this.renderLoading() : nothing}
        ${view.kind === "failed"
          ? this.renderError(view.error, () => void this.start())
          : nothing}
        ${view.kind === "form"
          ? html`
            <h2>${t.welcome}</h2>
            ${this.renderControls(false)}
            <fuel-route-trip-form
              .adapter=${this.adapter}
              .t=${t}
              .busy=${this.planning}
              .canSave=${this.canManage}
              .cancellable=${this.previous !== null}
              .error=${this.errorText(this.planError)}
              @trip-submit=${(e: CustomEvent<TripFormValue>) => void this.plan(e.detail)}
              @trip-cancel=${this.closeForm}
            ></fuel-route-trip-form>
          `
          : nothing}
        ${view.kind === "saved" || view.kind === "trip"
          ? html`${this.renderHeader()} ${this.renderControls(true)} ${this.renderResults()}
            ${this.renderDelete()}`
          : nothing}
        ${this.renderFooter()}
      </div>
    `;
  }

  private renderTabs() {
    const { view, t } = this;
    if (!this.routes.length && !this.trip) return nothing;
    const tab = (label: string, current: boolean, onClick: () => void) =>
      html`<button
        type="button"
        aria-current=${current}
        ?disabled=${this.planning}
        @click=${current ? nothing : onClick}
      >${label}</button>`;
    return html`
      <nav aria-label=${t.routes}>
        ${this.routes.map((route) =>
          tab(route.name, view.kind === "saved" && view.routeId === route.id, () => {
            this.showSaved(route);
            storeLastSearch({ kind: "saved", route_id: route.id });
          })
        )}
        ${this.trip
          ? tab(t.latestTrip, view.kind === "trip", () => {
            this.showTrip(this.trip!);
            storeLastSearch({ kind: "trip", trip: this.trip! });
          })
          : nothing}
        ${tab(t.newTrip, view.kind === "form", () => this.showForm())}
      </nav>
    `;
  }

  private get canManage(): boolean {
    return this.adapter!.canManageRoutes !== false;
  }

  private get savedRoute(): SavedRoute | undefined {
    const { view } = this;
    return view.kind === "saved" ? this.routes.find((r) => r.id === view.routeId) : undefined;
  }

  /** Nykyisen matkan päät ja pituus, tuli se tallennetusta reitistä tai kertahausta. */
  private get summary() {
    const saved = this.savedRoute;
    if (saved) return saved;
    const { origin, destination, route } = this.trip!;
    return {
      origin_name: origin.name,
      destination_name: destination.name,
      distance_m: route.distance_m,
      duration_s: route.duration_s,
    };
  }

  private renderHeader() {
    const { t, f } = this;
    const saved = this.savedRoute;
    const { origin_name, destination_name, distance_m, duration_s } = this.summary;
    const ends = [origin_name, destination_name].filter(Boolean).join(" – ");
    const facts = [
      saved && ends,
      distance_m !== null && f.distance(distance_m),
      duration_s !== null && f.duration(duration_s),
    ].filter(Boolean).join(", ");
    return html`
      <header>
        <div>
          <h2 tabindex="-1">${saved?.name ?? ends}</h2>
          <p class="muted">${facts}</p>
        </div>
        ${saved && this.canManage
          ? html`<button
            class="plain pin"
            type="button"
            title=${t.defaultHint}
            aria-pressed=${saved.is_default}
            ?disabled=${this.pinning}
            @click=${() => void this.togglePin(saved)}
          >${star}${t.defaultRoute}</button>`
          : nothing}
        ${this.pinError
          ? html`<p class="error" role="alert">${this.errorText(this.pinError)}</p>`
          : nothing}
      </header>
    `;
  }

  private renderDelete() {
    const { t } = this;
    const route = this.savedRoute;
    if (!route || !this.canManage || !this.adapter!.deleteRoute) return nothing;
    if (this.deleting === "no") {
      return html`
        <div class="delete">
          <button class="plain" type="button" @click=${() => (this.deleting = "confirm")}
          >${t.deleteRoute}</button>
          ${this.deleteError
            ? html`<p class="error" role="alert">${this.errorText(this.deleteError)}</p>`
            : nothing}
        </div>
      `;
    }
    const busy = this.deleting === "busy";
    return html`
      <div class="delete" role="group" aria-label=${t.deleteRoute}>
        <span role="status">${t.confirmDelete(route.name)}</span>
        <button class="primary" type="button" ?disabled=${busy}
          @click=${() => void this.deleteRoute(route)}>${t.confirm}</button>
        <button class="plain" type="button" ?disabled=${busy}
          @click=${() => (this.deleting = "no")}>${t.cancel}</button>
      </div>
    `;
  }

  private get detourOptions(): number[] {
    const max = this.adapter!.maxDetourKm;
    const options = new Set([...DETOURS_KM.filter((km) => km < max), max, this.detourKm]);
    return [...options].sort((a, b) => a - b);
  }

  /** Kertamatkan valinnat säilyvät, tallennetun reitin omat asetukset eivät muutu. */
  private optionsChanged(): void {
    if (this.view.kind === "trip" && this.trip) {
      this.trip = { ...this.trip, fuel_type: this.fuel, max_detour_km: this.detourKm };
      storeLastSearch({ kind: "trip", trip: this.trip });
    }
    void this.search();
  }

  /** searchOnChange = false lomakkeella, jossa valinnat koskevat vasta lähetettävää matkaa. */
  private renderControls(searchOnChange: boolean) {
    const { t, f } = this;
    const changed = () => {
      if (searchOnChange) this.optionsChanged();
    };
    return html`
      <div class="controls">
        <fieldset>
          <legend class="label">${t.fuel}</legend>
          <div class="fuels">
            ${FUEL_TYPES.map((fuel) =>
              html`<label>
                <input
                  type="radio"
                  name="fuel"
                  value=${fuel}
                  .checked=${fuel === this.fuel}
                  @change=${() => {
                    this.fuel = fuel;
                    changed();
                  }}
                />${fuel}</label>`
            )}
          </div>
        </fieldset>
        <div class="field">
          <label for="detour">${t.detour}</label>
          <select
            id="detour"
            @change=${(e: Event) => {
              this.detourKm = Number((e.target as HTMLSelectElement).value);
              changed();
            }}
          >
            ${this.detourOptions.map((km) =>
              html`<option value=${km} .selected=${km === this.detourKm}>${f.km(km)}</option>`
            )}
          </select>
        </div>
      </div>
    `;
  }

  private renderLoading() {
    return html`
      <div class="placeholder" role="status">
        <span class="visually-hidden">${this.t.loading}</span>
      </div>
    `;
  }

  private renderError(error: unknown, retry: () => void) {
    return html`
      <div class="empty">
        <p class="error" role="alert">${this.errorText(error)}</p>
        <button class="primary" type="button" @click=${retry}>${this.t.retry}</button>
      </div>
    `;
  }

  private get priced(): PricedStation[] {
    return this.stations!.filter(hasPrice);
  }

  private get unpriced(): StationResult[] {
    return this.stations!.filter((s) => !hasPrice(s));
  }

  private renderResults() {
    if (this.searchError) return this.renderError(this.searchError, () => void this.search());
    if (!this.stations) return this.renderLoading();
    const { t, f } = this;
    const stations = this.priced;
    const [cheapest] = stations;
    const selected = stations.find((s) => s.station_id === this.selectedId) ?? cheapest;
    return html`
      <div class="results" aria-busy=${this.searching}>
        <p class="visually-hidden" role="status">
          ${this.searching
            ? t.loading
            : cheapest
            ? t.result(stations.length, cheapest.name, f.price(cheapest.price_eur).full)
            : ""}
        </p>
        ${selected
          ? html`${this.renderSign(selected, cheapest)} ${this.renderRoad(selected)}
            <slot name="map"></slot>
            ${this.renderList(selected)} ${this.renderFew()}`
          : this.renderEmpty()}
        ${this.renderUnpriced()}
      </div>
    `;
  }

  private renderEmpty() {
    const { t, f } = this;
    const count = this.stations!.length;
    return html`
      <div class="empty">
        <p>${count ? t.noPrices(count, this.fuel) : t.noStations(f.km(this.detourKm))}</p>
        ${count ? this.renderUserReported() : nothing} ${this.renderWiden("primary")}
      </div>
      ${count ? this.renderRoad(null) : nothing}
      <slot name="map"></slot>
    `;
  }

  private renderFew() {
    const count = this.priced.length;
    if (count >= FEW_STATIONS) return nothing;
    return html`
      <div class="note few">
        <p>${this.t.fewPrices(count)}</p>
        ${this.renderUserReported()} ${this.renderWiden("plain")}
      </div>
    `;
  }

  /** Harvassa olevat hinnat löytyvät varmimmin suoraan suurimmalta etäisyydeltä. */
  private renderWiden(style: "primary" | "plain") {
    const max = this.adapter!.maxDetourKm;
    if (this.detourKm >= max) return nothing;
    return html`<button
      class=${style}
      type="button"
      @click=${() => {
        this.detourKm = max;
        this.optionsChanged();
      }}
    >${this.t.widen(this.f.km(max))}</button>`;
  }

  private renderUserReported() {
    return this.adapter!.priceSource.reportUrl
      ? html`<p>${this.t.userReported}</p>`
      : nothing;
  }

  private renderReport(station: StationResult, label: string) {
    const url = this.adapter!.priceSource.reportUrl?.(station);
    return url
      ? html`<a
        class="report"
        href=${url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label=${this.t.reportFor(station.name)}
      >${label}</a>`
      : nothing;
  }

  private renderUnpriced() {
    const { t } = this;
    const stations = this.unpriced;
    if (!stations.length) return nothing;
    const visible = this.showAllUnpriced ? stations : stations.slice(0, VISIBLE_STATIONS);
    return html`
      <div>
        <h3 class="label">${t.unpriced(stations.length)}</h3>
        <ul>
          ${visible.map((s) =>
            html`<li class="unpriced">
              <span>
                <strong>${s.name}</strong>
                <span class="muted">${s.city ? `${s.city}, ` : ""}${this.fromRoute(s)}</span>
              </span>
              ${this.renderReport(s, t.report)}
            </li>`
          )}
        </ul>
        ${this.renderMore(stations.length, this.showAllUnpriced, () => {
          this.showAllUnpriced = !this.showAllUnpriced;
        })}
      </div>
    `;
  }

  private renderMore(count: number, open: boolean, toggle: () => void) {
    const { t } = this;
    if (count <= VISIBLE_STATIONS) return nothing;
    return html`<button class="plain" type="button" aria-expanded=${open} @click=${toggle}>
      ${open ? t.showFewer : t.showAll(count)}
    </button>`;
  }

  private renderSource() {
    const { label, url } = this.adapter!.priceSource;
    return html`<a class="together" href=${url} target="_blank" rel="noopener noreferrer">${label}</a>`;
  }

  private renderPrice(eur: number) {
    const { main, last, full } = this.f.price(eur);
    return html`<span aria-hidden="true">${main}<span class="last">${last}</span></span
      ><span class="visually-hidden">${full}</span>`;
  }

  /** Hintaero euroina yhdellä tankkauksella. Alle sentin eroa ei näytetä. */
  private comparison(station: PricedStation, cheapest: PricedStation): string {
    const { t, f, litres } = this;
    if (station !== cheapest) {
      const extra = (station.price_eur - cheapest.price_eur) * litres;
      return extra < 0.01 ? t.sameAsCheapest : t.dearer(f.euros(extra), f.integer(litres));
    }
    const prices = this.priced.map((s) => s.price_eur);
    const average = prices.reduce((sum, p) => sum + p, 0) / prices.length;
    const saving = (average - station.price_eur) * litres;
    return saving < 0.01 ? "" : t.saving(f.euros(saving), f.integer(litres));
  }

  private fromRoute(station: StationResult): string {
    return station.distance_from_route_m < 50
      ? this.t.onRoute
      : this.t.fromRoute(this.f.distance(station.distance_from_route_m));
  }

  private renderSign(station: PricedStation, cheapest: PricedStation) {
    const { t, f } = this;
    const { distance_m } = this.summary;
    const where = [
      station.address,
      station.city,
      this.fromRoute(station),
      distance_m !== null && t.fromStart(f.distance(distance_m * station.route_fraction)),
    ].filter(Boolean).join(", ");
    const comparison = this.comparison(station, cheapest);
    const kind = this.priced.length === 1
      ? t.onlyPrice
      : station === cheapest
      ? t.cheapest
      : t.selected;
    return html`
      <section class="sign" aria-label=${kind}>
        <div class="sign-inner">
          <div class="symbol">${pump}</div>
          <div>
            <p class="kind">${kind}</p>
            <h3>${station.name}</h3>
            <p class="price">
              <span class="digits">${this.renderPrice(station.price_eur)}</span>
              <span>${t.perLitre}</span>
            </p>
          </div>
          <div class="sign-facts">
            <p class="age ${freshness(station.reported_at)}">${t.reported(f.age(station.reported_at))}</p>
            <p>${where}</p>
            ${comparison ? html`<p>${comparison}</p>` : nothing}
          </div>
          <a
            class="go"
            target="_blank"
            rel="noopener noreferrer"
            href="https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}"
          >${t.navigate}</a>
          ${this.renderReport(station, t.reportNew)}
        </div>
      </section>
    `;
  }

  private renderRoad(selected: PricedStation | null) {
    const { origin_name, destination_name } = this.summary;
    const percent = (s: StationResult) => Math.min(1, Math.max(0, s.route_fraction)) * 100;
    const at = selected ? percent(selected) : 0;
    // Hintalappu on aseman kohdalla, mutta päissä se siirtyy sivuun pysyäkseen kortilla.
    const shift = at < 8 ? 0 : at > 92 ? 100 : 50;
    return html`
      <div class="road ${selected ? "" : "bare"}" aria-hidden="true">
        <div class="track">
          ${this.stations!.map((s) =>
            html`<span
              class="stop ${s === selected ? "selected" : hasPrice(s) ? "" : "no-price"}"
              style="left:${percent(s)}%"
            ></span>`
          )}
          ${selected
            ? html`<span class="tag" style="left:${at}%;translate:-${shift}% 0"
              >${this.f.price(selected.price_eur).full}</span>`
            : nothing}
        </div>
        <div class="ends muted"><span>${origin_name}</span><span>${destination_name}</span></div>
      </div>
    `;
  }

  private renderList(selected: PricedStation) {
    const { t, f } = this;
    const stations = this.priced;
    const visible = this.showAll ? stations : stations.slice(0, VISIBLE_STATIONS);
    return html`
      <div>
        <h3 class="label">${t.stations}</h3>
        <ol>
          ${visible.map((s) =>
            html`<li>
              <button
                class="station"
                type="button"
                aria-pressed=${s === selected}
                @click=${() => (this.selectedId = s.station_id)}
              >
                <span>
                  <strong>${s.name}</strong>
                  <span class="muted">${s.city ? `${s.city}, ` : ""}${this.fromRoute(s)},
                    <span class="age ${freshness(s.reported_at)}">${f.age(s.reported_at)}</span></span>
                </span>
                <span class="amount">${this.renderPrice(s.price_eur)}</span>
              </button>
            </li>`
          )}
        </ol>
        ${this.renderMore(stations.length, this.showAll, () => (this.showAll = !this.showAll))}
      </div>
    `;
  }

  private renderFooter() {
    const { t } = this;
    const { attributions, isDemo } = this.adapter!;
    return html`
      <footer>
        ${isDemo ? html`<p>${t.demo}</p>` : nothing}
        <p>${t.prices} ${this.renderSource()}</p>
        <p class="legend">${t.ageLegend(FRESH_DAYS, AGING_DAYS).map(([kind, label]) =>
          html`<span class="age ${kind}">${label}</span>`
        )}</p>
        <p>${t.distanceNote}</p>
        ${attributions.length
          ? html`<p>${attributions.map(({ label, url }, i) =>
            html`${i ? ", " : ""}<a href=${url} target="_blank" rel="noopener noreferrer">${label}</a>`
          )}</p>`
          : nothing}
      </footer>
    `;
  }
}
