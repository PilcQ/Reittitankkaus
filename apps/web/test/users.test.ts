import { expect, it, vi } from "vitest";
import { weeklyUsers } from "../src/users.ts";

function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}
const answer = (n: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(n), { status }));
const now = new Date("2026-12-21T08:00:00Z");

it("kirjaa käynnin kerran päivässä pelkällä satunnaisella tunnisteella", async () => {
  const store = memory();
  const send = answer(42);
  expect(await weeklyUsers(store, send, now)).toBe(42);
  expect(await weeklyUsers(store, send, now)).toBe(42);
  expect(send).toHaveBeenCalledTimes(1);
  const init = send.mock.calls[0][1]!;
  expect(JSON.parse(init.body as string)).toEqual({ device: store.m.get("reittitankkaus:device") });
  expect(new Headers(init.headers).has("authorization")).toBe(false);
  expect(await weeklyUsers(store, answer(43), new Date("2026-12-22T08:00:00Z"))).toBe(43);
});

it("näyttää virheessä edellisen luvun tai ei mitään", async () => {
  expect(await weeklyUsers(memory(), answer("", 500), now)).toBeNull();
  expect(await weeklyUsers(memory(), answer("x"), now)).toBeNull();
  const store = memory({ "reittitankkaus:users": JSON.stringify({ day: "2026-12-20", n: 7 }) });
  expect(await weeklyUsers(store, answer("", 500), now)).toBe(7);
});

it("ei kirjaa mitään ilman tallennustilaa", async () => {
  const send = answer(1);
  const broken = { getItem: () => { throw new Error("estetty"); }, setItem: () => {} };
  expect(await weeklyUsers(broken, send, now)).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
