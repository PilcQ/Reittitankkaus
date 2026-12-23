const DISMISSED = "reittitankkaus:install-dismissed";

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

export type InstallHint = { kind: "prompt"; install(): Promise<void> } | { kind: "ios" };

const read = () => {
  try {
    return localStorage.getItem(DISMISSED);
  } catch {
    return "1";
  }
};

export function dismissInstall(): void {
  try {
    localStorage.setItem(DISMISSED, "1");
  } catch {
    // Vihje näkyy seuraavalla kerralla uudelleen.
  }
}

/** Kertoo, milloin sovelluksen voi asentaa. Ei tarjoa sitä asennetussa sovelluksessa. */
export function watchInstall(onHint: (hint: InstallHint | null) => void): void {
  if (matchMedia("(display-mode: standalone)").matches || read()) return;
  // Safari iPhonessa ei tarjoa asennusta itse.
  if (/iPhone|iPad/.test(navigator.userAgent)) onHint({ kind: "ios" });
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    onHint({
      kind: "prompt",
      install: async () => {
        await (event as InstallPromptEvent).prompt();
        onHint(null);
      },
    });
  });
  addEventListener("appinstalled", () => onHint(null));
}
