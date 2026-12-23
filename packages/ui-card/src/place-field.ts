import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { property, query, state } from "lit/decorators.js";
import type { FuelRouteAdapter } from "./adapter.ts";
import type { Strings } from "./i18n.ts";
import { field, theme } from "./styles.ts";
import type { Place } from "./types.ts";

/** "current" = nykyinen sijainti, joka haetaan vasta kun matka lähetetään. */
export type PlaceChoice = Place | "current";

const SEARCH_DELAY_MS = 300;
const MIN_QUERY = 2;

/** Paikkahaku ehdotuslistalla. Lähettää place-change-tapahtuman, jonka detail on PlaceChoice tai null. */
export class PlaceField extends LitElement {
  static override styles = [
    theme,
    field,
    css`
      .field {
        position: relative;
      }
      ul {
        position: absolute;
        z-index: 2;
        inset: 100% 0 auto;
        margin: 4px 0 0;
        padding: 4px;
        max-height: 260px;
        overflow-y: auto;
        list-style: none;
        border: 1px solid var(--line);
        border-radius: 6px;
        background: var(--surface);
        box-shadow: 0 6px 20px rgb(0 0 0 / 0.18);
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        column-gap: 8px;
        min-height: 44px;
        padding: 10px;
        border-radius: 4px;
      }
      li[role="option"] {
        cursor: pointer;
      }
      li[aria-selected="true"] {
        background: color-mix(in srgb, var(--accent) 14%, transparent);
      }
      small {
        font-size: 0.875rem;
        color: var(--muted);
      }
    `,
  ];

  @property({ attribute: false }) adapter!: FuelRouteAdapter;
  @property({ attribute: false }) t!: Strings;
  @property() label = "";
  @property({ type: Boolean }) allowCurrent = false;
  @property({ attribute: false }) value: PlaceChoice | null = null;
  @property() error = "";

  @state() private text = "";
  @state() private open = false;
  @state() private active = -1;
  @state() private saved: Place[] = [];
  /** null = hakua ei ole tehty nykyisellä tekstillä. */
  @state() private found: Place[] | null = null;
  @state() private searchFailed = false;

  @query("input") private input!: HTMLInputElement;
  private timer?: ReturnType<typeof setTimeout>;
  private request?: AbortController;

  override focus(): void {
    this.input?.focus();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopSearch();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("adapter")) {
      const adapter = this.adapter;
      adapter.getSavedPlaces().then(
        (places) => {
          if (adapter === this.adapter) this.saved = places;
        },
        // Valmiit kohteet ovat vain oikotie: haku toimii ilman niitäkin.
        () => {},
      );
    }
    if (changed.has("value") && this.value) {
      this.text = this.value === "current" ? this.t.currentLocation : this.value.name;
    }
  }

  private get options(): PlaceChoice[] {
    if (this.found) return this.found;
    return [...(this.allowCurrent ? ["current" as const] : []), ...this.saved];
  }

  private stopSearch(): void {
    clearTimeout(this.timer);
    this.request?.abort();
  }

  private change(value: PlaceChoice | null): void {
    this.value = value;
    this.dispatchEvent(new CustomEvent("place-change", { detail: value }));
  }

  private onInput(): void {
    this.text = this.input.value;
    this.stopSearch();
    this.found = null;
    this.searchFailed = false;
    this.active = -1;
    this.open = true;
    if (this.value) this.change(null);
    const text = this.text.trim();
    if (text.length >= MIN_QUERY) {
      this.timer = setTimeout(() => void this.search(text), SEARCH_DELAY_MS);
    }
  }

  private async search(text: string): Promise<void> {
    const request = (this.request = new AbortController());
    try {
      const places = await this.adapter.searchPlaces(text, request.signal);
      if (!request.signal.aborted) this.found = places;
    } catch {
      if (!request.signal.aborted) this.searchFailed = true;
    }
  }

  private choose(choice: PlaceChoice): void {
    this.stopSearch();
    this.found = null;
    this.open = false;
    this.active = -1;
    this.change(choice);
  }

  private onKeyDown(event: KeyboardEvent): void {
    const options = this.options;
    if (event.key === "Escape" && this.open) {
      event.stopPropagation();
      this.open = false;
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.open = true;
      if (!options.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      this.active = this.active < 0
        ? (step > 0 ? 0 : options.length - 1)
        : (this.active + step + options.length) % options.length;
    } else if (event.key === "Enter" && this.open && options[this.active]) {
      event.preventDefault();
      this.choose(options[this.active]);
    }
  }

  private message(): string {
    if (this.searchFailed) return this.t.errors.unavailable;
    return this.found?.length === 0 ? this.t.noPlaces : "";
  }

  protected override render() {
    const options = this.options;
    const message = this.message();
    const expanded = this.open && (options.length > 0 || message !== "");
    return html`
      <div class="field">
        <label for="input">${this.label}</label>
        <input
          id="input"
          type="text"
          role="combobox"
          autocomplete="off"
          enterkeyhint="search"
          aria-autocomplete="list"
          aria-controls="list"
          aria-expanded=${expanded}
          aria-activedescendant=${expanded && this.active >= 0 ? `option-${this.active}` : nothing}
          aria-invalid=${this.error ? "true" : nothing}
          aria-describedby=${this.error ? "error" : nothing}
          placeholder=${this.t.placePlaceholder}
          .value=${this.text}
          @input=${this.onInput}
          @keydown=${this.onKeyDown}
          @focus=${() => {
            this.open = true;
            this.input.select();
          }}
          @blur=${() => (this.open = false)}
        />
        <ul id="list" role="listbox" aria-label=${this.label} ?hidden=${!expanded}>
          ${options.map((option, i) =>
            html`
              <li
                id="option-${i}"
                role="option"
                aria-selected=${i === this.active}
                @pointerdown=${(e: Event) => e.preventDefault()}
                @click=${() => this.choose(option)}
              >
                ${option === "current" ? this.t.currentLocation : html`
                  <span>${option.name}</span>
                  ${option.detail ? html`<small>${option.detail}</small>` : nothing}
                `}
              </li>
            `
          )}
          ${message ? html`<li role="presentation">${message}</li>` : nothing}
        </ul>
        ${this.error ? html`<p class="error" id="error">${this.error}</p>` : nothing}
      </div>
    `;
  }
}
