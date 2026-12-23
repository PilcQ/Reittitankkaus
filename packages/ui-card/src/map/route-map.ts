import * as L from "leaflet";
import { Formatter, freshness } from "../format.ts";
import { LITRAHINTA } from "../litrahinta.ts";
import {
  type CardResults,
  hasPrice,
  type Position,
  type SearchTarget,
  type StationResult,
} from "../types.ts";
import { html, nothing, render } from "lit";
import { type MapStrings, mapStrings } from "./i18n.ts";

const FINLAND: L.LatLngBoundsLiteral = [[59.7, 20.5], [70.1, 31.6]];
/** Oikealla tilaa koko näytön painikkeelle, joka muuten peittäisi ikkunan sulkemisen. */
const POPUP_PADDING = {
  autoPanPaddingTopLeft: [16, 16],
  autoPanPaddingBottomRight: [64, 16],
} satisfies L.PopupOptions;
type StationId = StationResult["station_id"];

/**
 * Reitti ja asemat kartalla. Yksi sormi siirtää ja kaksi zoomaa, hiirellä raahataan,
 * ja Ctrl + rulla zoomaa, jotta pelkkä rulla vierittää sivua. Kaksoisnapautus zoomaa
 * myös aseman päältä. Koko näytön tilassa aseman tiedot avautuvat kartan päälle.
 */
export class RouteMap {
  readonly element = document.createElement("section");
  private readonly map: L.Map;
  private readonly route = L.layerGroup();
  private readonly markers = L.layerGroup();
  private readonly button = document.createElement("button");
  private line: L.LatLngBounds | null = null;
  private readonly t: MapStrings;
  private shownLine = "";
  private twoFingers = false;
  /** Rajaus odottaa, kunnes kartta on näkyvissä ja sillä on koko. */
  private fitPending = true;

  constructor(
    language: string,
    private readonly format: Formatter,
    private readonly onSelect: (id: StationId) => void,
  ) {
    const t = (this.t = mapStrings(language));
    const canvas = document.createElement("div");
    canvas.className = "map-canvas";
    this.element.className = "route-map";
    this.element.setAttribute("aria-label", t.map);
    this.element.append(canvas, this.button);

    this.button.type = "button";
    this.button.className = "map-full";
    this.button.addEventListener("click", () => this.setFull(!this.full));
    this.labelButton();

    // Ennen Leafletin omaa käsittelijää: rulla ilman Ctrl-näppäintä vierittää sivua.
    canvas.addEventListener("wheel", (event) => {
      if (!event.ctrlKey && !event.metaKey && !this.full) event.stopImmediatePropagation();
    }, { capture: true });

    // Tapahtuma tulee ennen kosketusta, joten Leaflet ehtii saada tiedon ajoissa.
    canvas.addEventListener("pointerdown", (event) => {
      const pageScrolls = this.twoFingers && !this.full && event.pointerType === "touch";
      if (pageScrolls) this.map.dragging.disable();
      else this.map.dragging.enable();
    }, { capture: true });

    this.map = L.map(canvas, { zoomControl: false, attributionControl: false });
    L.control.zoom({ zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }).addTo(this.map);
    L.control.attribution({ prefix: false }).addTo(this.map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      // OpenStreetMap vaatii viittaajan, mutta Home Assistant kieltää sen oletuksena.
      referrerPolicy: "strict-origin-when-cross-origin",
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(this.map);
    this.map.fitBounds(FINLAND);
    this.route.addTo(this.map);
    this.markers.addTo(this.map);

    new ResizeObserver(() => {
      if (!canvas.clientWidth) return;
      this.map.invalidateSize({ animate: false });
      this.fit();
    }).observe(canvas);
    // Selaimen ylin kerros peittää sivun, vaikka kartta on kortin sisällä. Esc ja puhelimen
    // takaisin-painike sulkevat sen.
    this.element.addEventListener("toggle", (event) => {
      if ((event as ToggleEvent).newState !== "closed") return;
      this.element.removeAttribute("popover");
      this.labelButton();
    });
  }

  /** true: puhelimella yksi sormi vierittää sivua ja kaksi siirtää karttaa. Koko näytöllä aina yksi. */
  setTwoFingerPan(on: boolean): void {
    this.twoFingers = on;
    this.element.classList.toggle("two-fingers", on);
  }

  /** Pakottaa värit. Ilman teemaa noudatetaan selaimen asetusta. */
  setTheme(theme: "light" | "dark" | undefined): void {
    if (theme) this.element.dataset.theme = theme;
    else delete this.element.dataset.theme;
  }

  /**
   * Näyttää kortin results-change-tapahtuman tiedot. Viiva haetaan vain, kun reitti vaihtuu.
   * onLineError(true) kertoo, ettei viivaa saatu.
   */
  show(
    { target, stations, selected_id }: CardResults,
    loadLine: (target: SearchTarget) => Promise<Position[]>,
    onLineError: (failed: boolean) => void = () => {},
  ): void {
    const key = !target ? "" : target.kind === "saved" ? target.route_id : JSON.stringify(target.line);
    if (key !== this.shownLine) {
      this.shownLine = key;
      onLineError(false);
      this.setLine([]);
      if (target) {
        loadLine(target).then(
          (line) => key === this.shownLine && this.setLine(line),
          () => key === this.shownLine && onLineError(true),
        );
      }
    }
    this.setStations(stations ?? [], selected_id);
  }

  clear(): void {
    this.shownLine = "";
    this.setLine([]);
    this.setStations([], null);
  }

  private get full(): boolean {
    return this.element.hasAttribute("popover");
  }

  private setFull(full: boolean): void {
    if (full) {
      this.element.setAttribute("popover", "auto");
      this.element.showPopover();
      this.labelButton();
    } else this.element.hidePopover();
  }

  private labelButton(): void {
    const label = this.full ? this.t.closeFullscreen : this.t.fullscreen;
    this.button.title = label;
    this.button.setAttribute("aria-label", label);
    const path = this.full ? "M5 5l14 14M19 5L5 19" : "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";
    render(
      html`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d=${path}></path></svg>`,
      this.button,
    );
  }

  private fit(): void {
    const { x, y } = this.map.getSize();
    if (!this.fitPending || !x || !y) return;
    this.map.fitBounds(this.line ?? L.latLngBounds(FINLAND), {
      padding: this.line ? [28, 28] : [0, 0],
      animate: false,
    });
    this.fitPending = false;
  }

  /** Vaihtaa reitin ja rajaa kartan siihen. Tyhjä viiva näyttää koko Suomen. */
  setLine(line: Position[]): void {
    this.route.clearLayers();
    this.map.closePopup();
    this.line = null;
    this.fitPending = true;
    if (line.length) {
      const points = line.map(([lon, lat]) => L.latLng(lat, lon));
      this.line = L.latLngBounds(points);
      const style = { interactive: false, lineJoin: "round" } as const;
      L.polyline(points, { ...style, className: "route-edge", weight: 9 }).addTo(this.route);
      L.polyline(points, { ...style, className: "route-line", weight: 5 }).addTo(this.route);
    }
    this.fit();
  }

  setStations(stations: StationResult[], selectedId: StationId | null): void {
    // Kartalta valittaessa asemat piirretään uudelleen, mutta auki oleva ikkuna säilyy.
    this.markers.clearLayers();
    stations.forEach((station, rank) => {
      const at = L.latLng(station.lat, station.lon);
      const selected = station.station_id === selectedId;
      const price = hasPrice(station) ? this.format.price(station.price_eur).full : "";
      const label = hasPrice(station)
        ? `${station.name}, ${price} ${this.t.perLitre}, ${this.format.age(station.reported_at)}`
        : `${station.name}, ${this.t.noPrice}`;
      const age = hasPrice(station) ? freshness(station.reported_at) : "";
      const icon = L.divIcon({
        className: `station-pin ${age || "no-price"} ${selected ? "selected" : ""}`,
        html: price ? `<span>${price}</span>` : "<span></span>",
        iconSize: price ? [66, 28] : [28, 28],
      });
      // Halvin jää päällimmäiseksi, kun asemat ovat lähekkäin.
      const zIndexOffset = selected ? 10_000 : price ? 1000 - rank : -1000;
      const marker = L.marker(at, { icon, zIndexOffset, title: label, alt: label })
        .on("click", () => {
          this.showDetails(station);
          this.onSelect(station.station_id);
        })
        .on("dblclick", () => this.map.setZoomAround(at, this.map.getZoom() + 1))
        .addTo(this.markers);
      marker.getElement()?.setAttribute("aria-label", label);
      if (selected && this.line && !this.fitPending && !this.map.getBounds().contains(at)) {
        this.map.panTo(at);
      }
    });
  }

  private showDetails(station: StationResult): void {
    const { t, format } = this;
    const content = document.createElement("div");
    const directions =
      `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lon}`;
    render(
      html`
        <strong>${station.name}</strong>
        ${station.city ? html`<span>${station.city}</span>` : nothing}
        ${hasPrice(station)
          ? html`
            <span class="popup-price">${format.price(station.price_eur).full} ${t.perLitre}</span>
            <span class="popup-age ${freshness(station.reported_at)}">${format.age(station.reported_at)}</span>`
          : html`<span>${t.noPrice}</span>`}
        <a href=${directions} target="_blank" rel="noopener noreferrer">${t.navigate}</a>
        <a href=${LITRAHINTA.reportUrl!(station)} target="_blank" rel="noopener noreferrer">${t.report}</a>
      `,
      content,
    );
    L.popup({ className: "station-popup", offset: [0, -8], ...POPUP_PADDING })
      .setLatLng([station.lat, station.lon])
      .setContent(content)
      .openOn(this.map);
  }
}
