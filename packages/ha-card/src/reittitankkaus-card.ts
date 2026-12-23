import {
  type CardLocale,
  type CardResults,
  Formatter,
  type FuelRouteCard,
  themeStyles,
} from "@reittitankkaus/ui-card";
import { RouteMap } from "@reittitankkaus/ui-card/map";
import mapCss from "@reittitankkaus/ui-card/map.css?inline";
import leafletCss from "leaflet/dist/leaflet.css?inline";
import { css, html, LitElement, nothing, type PropertyValues, unsafeCSS } from "lit";
import { property, query, state } from "lit/decorators.js";
import { type Hass, numberLocale } from "./hass.ts";
import { HomeAssistantAdapter } from "./home-assistant-adapter.ts";
import { cardStrings } from "./i18n.ts";

export interface CardConfig {
  type: string;
  show_map?: boolean;
  touch_pan?: "one_finger" | "two_fingers";
  litres?: number;
  position_entity?: string;
}

/** Home Assistantin kortti: yhteinen <fuel-route-card>, kartta ja HomeAssistantAdapter. */
export class ReittitankkausCard extends LitElement {
  static override styles = [
    unsafeCSS(`@layer leaflet { ${leafletCss} }`),
    unsafeCSS(mapCss),
    themeStyles,
    css`
      .map {
        margin-top: 16px;
      }
      .map p {
        margin: 0 0 8px;
        font-size: 0.875rem;
        color: var(--muted);
      }
      /* Leafletin linkit ja painikkeet perivät tekstikoon kortilta. */
      .route-map {
        font-size: 0.875rem;
      }
    `,
  ];

  @property({ attribute: false }) hass?: Hass;
  @state() private config?: CardConfig;
  @state() private lineFailed = false;

  @query("fuel-route-card") private card!: FuelRouteCard | null;

  private adapter?: HomeAssistantAdapter;
  private locale?: CardLocale;
  private map?: RouteMap;
  private results?: CardResults;
  private unsubscribe?: Promise<() => void>;

  static getStubConfig(): Partial<CardConfig> {
    return {};
  }

  static getConfigForm() {
    const t = cardStrings(document.documentElement.lang || navigator.language);
    return {
      schema: [
        { name: "show_map", default: true, selector: { boolean: {} } },
        {
          name: "touch_pan",
          default: "one_finger",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "one_finger", label: t.oneFinger },
                { value: "two_fingers", label: t.twoFingers },
              ],
            },
          },
        },
        {
          name: "litres",
          default: 50,
          selector: { number: { min: 5, max: 200, step: 5, mode: "box", unit_of_measurement: "l" } },
        },
        {
          name: "position_entity",
          selector: { entity: { filter: [{ domain: ["person", "device_tracker"] }] } },
        },
      ],
      computeLabel: ({ name }: { name: string }) => t.labels[name],
      computeHelper: ({ name }: { name: string }) => t.helpers[name],
    };
  }

  setConfig(config: CardConfig): void {
    if (config.litres !== undefined && !(config.litres > 0)) {
      throw new Error("litres must be a positive number");
    }
    if (config.touch_pan && !["one_finger", "two_fingers"].includes(config.touch_pan)) {
      throw new Error("touch_pan must be one_finger or two_fingers");
    }
    this.config = config;
  }

  getCardSize(): number {
    return 12;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.subscribe();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    void this.unsubscribe?.then((stop) => stop()).catch(() => {});
    this.unsubscribe = undefined;
  }

  /** Integraatio kertoo, kun hinnat on haettu uudelleen. */
  private subscribe(): void {
    if (!this.hass || this.unsubscribe || !this.isConnected) return;
    this.unsubscribe = this.hass.connection.subscribeMessage(
      () => void this.card?.refresh(),
      { type: "reittitankkaus/subscribe" },
    );
    // Ilman tilausta kortti toimii, mutta hinnat päivittyvät vasta uudesta hausta.
    this.unsubscribe.catch(() => {});
  }

  /** hass vaihtuu jatkuvasti, mutta kortti piirretään vain, kun kieli, muotoilu tai teema muuttuu. */
  protected override shouldUpdate(changed: PropertyValues): boolean {
    const old = changed.get("hass") as Hass | undefined;
    if (changed.size > 1 || !changed.has("hass") || !old || !this.hass) return true;
    return old.locale !== this.hass.locale || old.themes.darkMode !== this.hass.themes.darkMode;
  }

  protected override willUpdate(): void {
    const { hass, config } = this;
    if (!hass || !config) return;
    this.adapter ??= new HomeAssistantAdapter(() => this.hass!, () => this.config?.position_entity);
    this.subscribe();
    const locale = { language: hass.locale.language, numberLocale: numberLocale(hass.locale) };
    if (locale.language !== this.locale?.language || locale.numberLocale !== this.locale.numberLocale) {
      this.locale = locale;
      this.map = undefined;
    }
    if (config.show_map === false) this.map = undefined;
    else {
      if (!this.map) {
        this.map = new RouteMap(locale.language, new Formatter(locale), (id) => this.card?.select(id));
        if (this.results) this.showOnMap(this.results);
      }
      this.map.setTheme(this.theme);
      this.map.setTwoFingerPan(config.touch_pan === "two_fingers");
    }
  }

  private get theme(): "light" | "dark" {
    return this.hass!.themes.darkMode ? "dark" : "light";
  }

  private showOnMap(results: CardResults): void {
    this.results = results;
    this.map?.show(
      results,
      (target) => this.adapter!.getLine(target),
      (failed) => (this.lineFailed = failed),
    );
  }

  protected override render() {
    if (!this.hass || !this.config) return nothing;
    return html`
      <fuel-route-card
        .adapter=${this.adapter}
        .locale=${this.locale!}
        .theme=${this.theme}
        .litres=${this.config.litres ?? 50}
        @results-change=${(e: CustomEvent<CardResults>) => this.showOnMap(e.detail)}
      >
        ${this.map
          ? html`<div class="map" slot="map">
            ${this.lineFailed
              ? html`<p role="status">${cardStrings(this.locale!.language).lineFailed}</p>`
              : nothing}
            ${this.map.element}
          </div>`
          : nothing}
      </fuel-route-card>
    `;
  }
}
