import type { AuthError, SupabaseClient } from "@supabase/supabase-js";
import { html, LitElement, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import type { AppStrings } from "./i18n.ts";

export type SignInMode = "signin" | "signup" | "forgot" | "recovery";

/** Kirjautuminen, tunnuksen luonti ja salasanan vaihto. Onnistuminen näkyy Supabasen tapahtumana. */
export class SignIn extends LitElement {
  @property({ attribute: false }) client!: SupabaseClient;
  @property({ attribute: false }) t!: AppStrings;
  @property() mode: SignInMode = "signin";
  /** Sähköpostilinkin virhekoodi, esim. otp_expired. */
  @property() linkError = "";

  @state() private busy = false;
  @state() private error = "";
  @state() private notice = "";

  protected override createRenderRoot() {
    return this;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("linkError") && this.linkError) this.error = this.errorText(this.linkError);
  }

  private errorText(code: string | undefined): string {
    return this.t.authErrors[code ?? ""] ?? this.t.authError;
  }

  private show(mode: SignInMode): void {
    this.mode = mode;
    this.error = "";
    this.notice = "";
  }

  private async submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (this.busy) return;
    const form = new FormData(event.target as HTMLFormElement);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const redirectTo = new URL("./", location.href).href;
    const { auth } = this.client;
    this.busy = true;
    this.error = "";
    this.notice = "";
    let error: AuthError | null = null;
    if (this.mode === "signin") {
      ({ error } = await auth.signInWithPassword({ email, password }));
    } else if (this.mode === "signup") {
      const result = await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
      error = result.error;
      if (!error && !result.data.session) this.notice = this.t.confirmSent(email);
    } else if (this.mode === "forgot") {
      ({ error } = await auth.resetPasswordForEmail(email, { redirectTo }));
      if (!error) this.notice = this.t.resetSent(email);
    } else {
      ({ error } = await auth.updateUser({ password }));
      if (!error) this.dispatchEvent(new CustomEvent("password-saved"));
    }
    if (error) {
      this.error = error.name === "AuthRetryableFetchError"
        ? this.t.networkError
        : this.errorText(error.code);
    }
    this.busy = false;
  }

  protected override render() {
    const { t, mode } = this;
    const label = "text-sm text-muted";
    const input = "mt-1 block h-11 w-full rounded-md border border-line bg-surface px-3 text-base text-ink";
    const link = "min-h-11 cursor-pointer px-1 font-semibold text-accent";
    const isNew = mode !== "signin";
    const submit = {
      signin: t.signIn,
      signup: t.signUp,
      forgot: t.sendLink,
      recovery: t.savePassword,
    }[mode];
    return html`
      <form class="grid gap-4 rounded-xl border border-line bg-surface p-5" @submit=${this.submit}>
        <h2 class="text-xl font-semibold">${mode === "forgot" ? t.forgot : submit}</h2>
        ${mode === "signin" ? html`<p class="text-muted">${t.intro}</p>` : nothing}
        ${mode === "recovery" ? nothing : html`
          <label class=${label}>${t.email}
            <input class=${input} name="email" type="email" autocomplete="username" required>
          </label>`}
        ${mode === "forgot" ? nothing : html`
          <label class=${label}>${mode === "recovery" ? t.newPassword : t.password}
            <input
              class=${input}
              name="password"
              type="password"
              required
              autocomplete=${isNew ? "new-password" : "current-password"}
              minlength=${isNew ? 8 : nothing}
              aria-describedby=${isNew ? "password-hint" : nothing}
            >
          </label>
          ${isNew ? html`<p id="password-hint" class="-mt-2 text-sm text-muted">${t.passwordHint}</p>` : nothing}`}
        ${this.error ? html`<p role="alert" class="text-error">${this.error}</p>` : nothing}
        ${this.notice ? html`<p role="status">${this.notice}</p>` : nothing}
        <button
          class="min-h-11 cursor-pointer rounded-md bg-accent px-5 font-semibold text-on-accent disabled:opacity-60"
          type="submit"
          ?disabled=${this.busy}
        >${this.busy ? t.wait : submit}</button>
        ${mode === "recovery" ? nothing : html`
          <div class="-mb-2 flex flex-wrap justify-between gap-x-4">
            ${mode === "signin"
              ? html`
                <button class=${link} type="button" @click=${() => this.show("signup")}>${t.noAccount}</button>
                <button class=${link} type="button" @click=${() => this.show("forgot")}>${t.forgot}</button>`
              : html`
                <button class=${link} type="button" @click=${() => this.show("signin")}>
                  ${mode === "signup" ? t.haveAccount : t.backToSignIn}
                </button>`}
          </div>`}
      </form>
    `;
  }
}
customElements.define("fuel-route-sign-in", SignIn);
