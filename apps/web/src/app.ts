import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type CardResults,
  clearLastSearch,
  Formatter,
  type FuelRouteCard,
} from "@reittitankkaus/ui-card";
import { RouteMap } from "@reittitankkaus/ui-card/map";
import { html, LitElement, nothing } from "lit";
import { property, query, state } from "lit/decorators.js";
import { renderExample } from "./example.ts";
import { type AppStrings, appStrings } from "./i18n.ts";
import { dismissInstall, type InstallHint, watchInstall } from "./install.ts";
import type { SignInMode } from "./sign-in.ts";
import "./sign-in.ts";
import { SupabaseAdapter } from "./supabase-adapter.ts";
import { weeklyUsers } from "./users.ts";

/** Hinnat päivittyvät tunnin välein, joten taustalta palaava sovellus hakee ne uudelleen. */
const REFRESH_AFTER_MS = 15 * 60_000;
const WIDE = matchMedia("(min-width: 1024px)");

export class FuelRouteApp extends LitElement {
  @property({ attribute: false }) client!: SupabaseClient;
  @property() linkError = "";
  @property() language = navigator.language;

  @state() private view: "loading" | "signed-out" | "recovery" | "signed-in" = "loading";
  @state() private adapter: SupabaseAdapter | null = null;
  @state() private wide = WIDE.matches;
  @state() private users: number | null = null;
  @state() private hint: InstallHint | null = null;
  @state() private notice = "";
  @state() private lineFailed = false;
  /** Kirjautuneena null. Uloskirjautuneelle näkyy ensin esimerkki, ja tunnus kysytään vasta omaan reittiin. */
  @state() private signIn: SignInMode | null = null;

  @query("fuel-route-card") private card!: FuelRouteCard | null;

  private t!: AppStrings;
  private format!: Formatter;
  private map: RouteMap | null = null;
  private userId: string | null = null;
  private hiddenAt = 0;

  protected override createRenderRoot() {
    return this;
  }

  protected override firstUpdated(): void {
    WIDE.addEventListener("change", () => (this.wide = WIDE.matches));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.hiddenAt = Date.now();
      else if (Date.now() - this.hiddenAt > REFRESH_AFTER_MS) void this.card?.refresh();
    });
    watchInstall((hint) => (this.hint = hint));
    // localStorage voi heittää virheen jo luettaessa, kun selain estää tallennustilan.
    void Promise.resolve().then(() => weeklyUsers(localStorage)).then(
      (n) => (this.users = n),
      () => {},
    );
    this.client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        this.userId = session?.user.id ?? null;
        this.view = "recovery";
      } else if (!session) {
        // Vain oikea uloskirjautuminen, ei ensimmäinen avaus ilman istuntoa.
        if (event === "SIGNED_OUT") clearLastSearch();
        this.userId = null;
        this.adapter = null;
        this.signIn = null;
        this.view = "signed-out";
      } else if (this.view !== "recovery" && this.userId !== session.user.id) {
        this.userId = session.user.id;
        this.open();
      }
    });
  }

  protected override willUpdate(): void {
    if (this.t) return;
    this.t = appStrings(this.language);
    this.format = new Formatter({ language: this.language });
    document.documentElement.lang = this.language.toLowerCase().startsWith("fi") ? "fi" : "en";
  }

  private open(): void {
    this.map ??= new RouteMap(this.language, this.format, (id) => this.card?.select(id));
    this.map.clear();
    this.adapter = new SupabaseAdapter(this.client, this.t.currentLocation);
    this.view = "signed-in";
  }

  private showSignIn(mode: SignInMode | null): void {
    // Vanhentuneen linkin virhe on jo nähty, kun käyttäjä palaa esimerkkiin.
    if (mode === null) this.linkError = "";
    this.signIn = mode;
    window.scrollTo(0, 0);
  }

  private onResults(results: CardResults): void {
    const adapter = this.adapter;
    if (!adapter) return;
    this.map!.show(results, (target) => adapter.getLine(target), (failed) => (this.lineFailed = failed));
  }

  private async signOut(): Promise<void> {
    this.notice = "";
    // Vain tämä laite. Paikallinen istunto poistuu, vaikka verkko ei toimisi.
    await this.client.auth.signOut({ scope: "local" });
  }

  protected override render() {
    const { t, view } = this;
    const signedIn = view === "signed-in";
    const signIn = view === "recovery" ? "recovery" : this.signIn ?? (this.linkError ? "signin" : null);
    const example = view === "signed-out" && signIn === null;
    return html`
      <header class="bg-sign text-white">
        <div class="mx-auto flex min-h-14 max-w-7xl items-center gap-3 px-4 pt-[env(safe-area-inset-top)]">
          <img src="./icon.svg" alt="" width="32" height="32">
          <h1 class="text-lg font-semibold">Reittitankkaus</h1>
          ${signedIn
            ? html`<button
              class="on-sign ml-auto min-h-11 cursor-pointer px-2 text-sm font-semibold"
              type="button"
              @click=${this.signOut}
            >${t.signOut}</button>`
            : example
            ? html`<button
              class="on-sign ml-auto min-h-11 cursor-pointer px-2 text-sm font-semibold"
              type="button"
              @click=${() => this.showSignIn("signin")}
            >${t.signIn}</button>`
            : nothing}
        </div>
      </header>
      <main class="mx-auto grid gap-4 p-4 ${signedIn
        ? "max-w-[480px] lg:max-w-7xl lg:grid-cols-[440px_minmax(0,1fr)] lg:items-start"
        : "max-w-md grid-cols-[minmax(0,1fr)]"}">
        ${example ? renderExample(t, this.format, () => this.showSignIn("signup")) : nothing}
        ${(view === "signed-out" || view === "recovery") && signIn !== null
          ? html`
            ${view === "signed-out"
              ? html`
                <div class="pt-2">
                  <h2 class="text-2xl leading-tight font-semibold text-balance">${t.ownRoute}</h2>
                  <p class="mt-2 text-muted">${t.intro}</p>
                </div>`
              : nothing}
            <fuel-route-sign-in
              .client=${this.client}
              .t=${t}
              .mode=${signIn}
              .linkError=${this.linkError}
              @password-saved=${() => {
                this.notice = t.passwordSaved;
                this.open();
              }}
            ></fuel-route-sign-in>
            ${view === "signed-out"
              ? html`<button
                class="min-h-11 cursor-pointer font-semibold text-accent"
                type="button"
                @click=${() => this.showSignIn(null)}
              >${t.back}</button>`
              : nothing}`
          : nothing}
        ${signedIn ? this.renderSignedIn() : nothing}
      </main>
      ${view === "loading" ? nothing : this.renderFooter()}
    `;
  }

  private renderSignedIn() {
    const { t } = this;
    const map = html`
      ${this.lineFailed ? html`<p role="status" class="mb-2 text-sm text-muted">${t.lineFailed}</p>` : nothing}
      ${this.map!.element}`;
    return html`
      <div class="grid min-w-0 gap-4">
        ${this.notice ? html`<p role="status">${this.notice}</p>` : nothing}
        <fuel-route-card
          .adapter=${this.adapter!}
          .locale=${{ language: this.language }}
          @results-change=${(e: CustomEvent<CardResults>) => this.onResults(e.detail)}
        >${this.wide ? nothing : html`<div slot="map" class="mt-4">${map}</div>`}</fuel-route-card>
      </div>
      ${this.wide ? html`<div class="sticky top-4">${map}</div>` : nothing}
    `;
  }

  private renderFooter() {
    const { t, hint, users } = this;
    const round = "grid size-11 place-items-center rounded-full bg-white shadow";
    return html`
      <footer class="mx-auto grid max-w-md gap-3 px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-muted">
        ${hint
          ? html`
            <section class="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-ink">
              <p class="grow"><strong class="block font-semibold">${t.installTitle}</strong>
                ${hint.kind === "ios" ? t.installIos : nothing}</p>
              ${hint.kind === "prompt"
                ? html`<button
                  class="min-h-11 cursor-pointer rounded-md bg-accent px-4 font-semibold text-on-accent"
                  type="button"
                  @click=${() => void hint.install()}
                >${t.install}</button>`
                : nothing}
              <button
                class="size-11 cursor-pointer text-xl"
                type="button"
                aria-label=${t.dismiss}
                @click=${() => {
                  dismissInstall();
                  this.hint = null;
                }}
              >×</button>
            </section>`
          : nothing}
        <p>${t.about}
          <a class="underline" href="https://github.com/PilcQ/Reittitankkaus" target="_blank" rel="noopener">${t.source}</a></p>
        ${users === null ? nothing : html`<p>${t.users(this.format.integer(users), users === 1)}</p>`}
        <div class="flex items-center justify-between">
          <a class=${round} href="https://www.kulppalabs.fi/" target="_blank" rel="noopener">
            <img src="./kulppa-labs.svg" alt="Kulppa Labs" width="34" height="34"></a>
          <a class="flex min-h-11 items-center" href="https://www.kulppalabs.fi/info/" target="_blank" rel="noopener">
            <picture>
              <source srcset="./made-by-pilcq-dark.svg" media="(prefers-color-scheme: dark)">
              <img class="h-[30px] w-auto" src="./made-by-pilcq.svg" alt="made by PilcQ">
            </picture></a>
          <a class=${round} href="https://buymeacoffee.com/pilcq" target="_blank" rel="noopener">
            <img src="./buy-me-a-coffee.png" alt="Buy me a coffee" width="28" height="28"></a>
        </div>
      </footer>
    `;
  }
}
customElements.define("fuel-route-app", FuelRouteApp);
