import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const API = "https://db.test";

export interface Call {
  path: string;
  method: string;
  query: URLSearchParams;
  body: any;
}

/** Oikea supabase-js, mutta palvelimen vastaukset tulevat testistä. */
export function fakeBackend(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const client: SupabaseClient = createClient(API, "sb_publishable_test", {
    auth: { storageKey: crypto.randomUUID(), autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input instanceof Request ? input.url : input));
        const call: Call = {
          path: url.pathname,
          method: init?.method ?? "GET",
          query: url.searchParams,
          body: init?.body ? JSON.parse(String(init.body)) : null,
        };
        calls.push(call);
        return respond(call);
      },
    },
  });
  return { client, calls };
}

export const USER = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", email: "a@test.example" };

export function session() {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: USER.id, exp })}.c2ln`;
  return Response.json({
    access_token: token, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user: USER,
  });
}
