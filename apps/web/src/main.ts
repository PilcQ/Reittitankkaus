import { createClient } from "@supabase/supabase-js";
import type { FuelRouteApp } from "./app.ts";
import "./style.css";

// Vanhentunut sähköpostilinkki palaa virheen kanssa. Luetaan ennen kuin Supabase siivoaa osoitteen.
const linkError = new URLSearchParams(location.hash.slice(1)).get("error_code") ?? "";
if (linkError) history.replaceState(null, "", location.pathname);

const client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, {
  global: {
    // Huonolla yhteydellä kutsu ei saa jäädä roikkumaan loputtomiin.
    fetch: (input, init) => {
      const timeout = AbortSignal.timeout(30_000);
      const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
      return fetch(input, { ...init, signal });
    },
  },
});

const app = document.querySelector("fuel-route-app") as FuelRouteApp;
app.client = client;
app.linkError = linkError;
await import("./app.ts");
