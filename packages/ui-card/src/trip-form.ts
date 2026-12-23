import { css, html, LitElement, nothing } from "lit";
import { property, query, state } from "lit/decorators.js";
import type { FuelRouteAdapter } from "./adapter.ts";
import type { Strings } from "./i18n.ts";
import type { PlaceChoice, PlaceField } from "./place-field.ts";
import { field, theme } from "./styles.ts";

export interface TripFormValue {
  origin: PlaceChoice;
  destination: PlaceChoice;
  save: { name: string; is_default: boolean } | null;
}

/** Uuden matkan lomake. Tapahtumat: trip-submit (detail TripFormValue) ja trip-cancel. */
export class TripForm extends LitElement {
  static override styles = [
    theme,
    field,
    css`
      form {
        display: grid;
        gap: 14px;
      }
      .places {
        display: grid;
        gap: 14px;
      }
      .check {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 44px;
        cursor: pointer;
      }
      input[type="checkbox"] {
        width: 20px;
        height: 20px;
        margin: 0;
        accent-color: var(--accent);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .primary {
        flex: 1;
      }
      @container card (min-width: 560px) {
        .places {
          grid-template-columns: 1fr 1fr;
          align-items: start;
        }
        .primary {
          flex: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) adapter!: FuelRouteAdapter;
  @property({ attribute: false }) t!: Strings;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) cancellable = false;
  @property({ type: Boolean }) canSave = true;
  @property() error = "";

  @state() private origin: PlaceChoice | null = "current";
  @state() private destination: PlaceChoice | null = null;
  @state() private saving = false;
  @state() private isDefault = false;
  /** Virheet näytetään vasta ensimmäisen lähetyksen jälkeen. */
  @state() private submitted = false;
  @state() private name = "";

  @query("#origin") private originField!: PlaceField;
  @query("#destination") private destinationField!: PlaceField;
  @query("#name") private nameInput!: HTMLInputElement | null;

  focusDestination(): void {
    this.destinationField?.focus();
  }

  private submit(event: Event): void {
    event.preventDefault();
    if (this.busy) return;
    this.submitted = true;
    const name = this.name.trim();
    if (!this.origin) return this.originField.focus();
    if (!this.destination) return this.destinationField.focus();
    if (this.saving && !name) return this.nameInput?.focus();
    const detail: TripFormValue = {
      origin: this.origin,
      destination: this.destination,
      save: this.saving ? { name, is_default: this.isDefault } : null,
    };
    this.dispatchEvent(new CustomEvent("trip-submit", { detail }));
  }

  protected override render() {
    const t = this.t;
    const placeError = (value: PlaceChoice | null) =>
      this.submitted && !value ? t.choosePlace : "";
    const nameError = this.submitted && !this.name.trim() ? t.nameRequired : "";
    return html`
      <form novalidate @submit=${this.submit}>
        <div class="places">
          <fuel-route-place-field
            id="origin"
            .adapter=${this.adapter}
            .t=${t}
            .label=${t.from}
            .allowCurrent=${true}
            .value=${this.origin}
            .error=${placeError(this.origin)}
            @place-change=${(e: CustomEvent<PlaceChoice | null>) => (this.origin = e.detail)}
          ></fuel-route-place-field>
          <fuel-route-place-field
            id="destination"
            .adapter=${this.adapter}
            .t=${t}
            .label=${t.to}
            .value=${this.destination}
            .error=${placeError(this.destination)}
            @place-change=${(e: CustomEvent<PlaceChoice | null>) => (this.destination = e.detail)}
          ></fuel-route-place-field>
        </div>
        ${this.canSave
          ? html`
            <label class="check">
              <input
                id="save"
                type="checkbox"
                .checked=${this.saving}
                @change=${(e: Event) => (this.saving = (e.target as HTMLInputElement).checked)}
              />
              ${t.saveRoute}
            </label>
          `
          : nothing}
        ${this.saving
          ? html`
            <div class="field">
              <label for="name">${t.routeName}</label>
              <input
                id="name"
                type="text"
                maxlength="100"
                autocomplete="off"
                aria-invalid=${nameError ? "true" : nothing}
                aria-describedby=${nameError ? "name-error" : nothing}
                .value=${this.name}
                @input=${(e: Event) => (this.name = (e.target as HTMLInputElement).value)}
              />
              ${nameError ? html`<p class="error" id="name-error">${nameError}</p>` : nothing}
            </div>
            <label class="check">
              <input
                id="default"
                type="checkbox"
                .checked=${this.isDefault}
                @change=${(e: Event) => (this.isDefault = (e.target as HTMLInputElement).checked)}
              />
              ${t.makeDefault}
            </label>
          `
          : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          <button class="primary" type="submit" ?disabled=${this.busy}>
            ${this.busy ? t.searching : t.search}
          </button>
          ${this.cancellable
            ? html`
              <button
                class="plain"
                type="button"
                ?disabled=${this.busy}
                @click=${() => this.dispatchEvent(new CustomEvent("trip-cancel"))}
              >
                ${t.cancel}
              </button>
            `
            : nothing}
        </div>
      </form>
    `;
  }
}
