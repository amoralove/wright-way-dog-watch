// Alerts for the site's owner. The app signs in with a passcode, saves the alert list and
// registers devices; the GitHub "Watch for new dogs" workflow reads the list and sends.
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";
import { b64, newKeys, push, validDevice } from "./push.js";

const SITE = "https://amoralove.github.io";
const APP = SITE + "/wright-way-dog-watch/";
const REPOSITORY_ID = "1412222344"; // stays the same if the repository is renamed
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const github = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));

class Refused extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const must = <T>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };
const digest = async (s: string) => b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

const clean = (list: unknown): string[] => {
  if (!Array.isArray(list)) throw new Refused(400, "Bad list");
  const lines = list.map((x) => String(x).toLowerCase().replace(/[^a-z0-9: -]/g, " ").split(/\s+/).filter(Boolean).join(" ").slice(0, 120));
  return [...new Set(lines.filter(Boolean))].slice(0, 60);
};

async function keys() {
  const row = must(await db.from("config").select("vapid").eq("id", 1).single()) as { vapid: any };
  if (row.vapid) return row.vapid;
  must(await db.from("config").update({ vapid: await newKeys() }).eq("id", 1).is("vapid", null));
  return (must(await db.from("config").select("vapid").eq("id", 1).single()) as { vapid: any }).vapid;
}

async function login(passcode: unknown, req: Request) {
  const real = Deno.env.get("OWNER_PASSCODE") ?? "";
  if (real.length < 8) throw new Refused(503, "The passcode hasn't been set up yet, or is shorter than 8 characters.");
  const who = await digest((req.headers.get("x-forwarded-for") ?? "").split(",")[0]);
  const since = new Date(Date.now() - 15 * 60e3).toISOString();
  await db.from("attempts").delete().lt("at", new Date(Date.now() - 864e5).toISOString());
  const recent = must(await db.from("attempts").select("who").gte("at", since)) as { who: string }[];
  if (recent.length >= 60 || recent.filter((a) => a.who === who).length >= 6) throw new Refused(429, "Too many tries. Wait 15 minutes, then try again.");
  if (await digest(String(passcode ?? "")) !== await digest(real)) {
    must(await db.from("attempts").insert({ who }));
    throw new Refused(401, "That passcode isn't right.");
  }
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  // The passcode is part of the hash, so changing it signs every device out.
  must(await db.from("sessions").insert({ token_hash: await digest(token + real) }));
  return { token };
}

async function owner(token: unknown) {
  const hash = await digest(String(token ?? "") + (Deno.env.get("OWNER_PASSCODE") ?? ""));
  const rows = must(await db.from("sessions").select("token_hash").eq("token_hash", hash)) as unknown[];
  if (!token || !rows.length) throw new Refused(401, "Please sign in again.");
}

async function workflow(req: Request) {
  try {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const { payload } = await jwtVerify(token, github, { issuer: "https://token.actions.githubusercontent.com", audience: "dog-watch" });
    if (payload.repository_id !== REPOSITORY_ID || !["workflow_dispatch", "schedule"].includes(String(payload.event_name))) throw 0;
  } catch { throw new Refused(401, "Not allowed"); }
}

async function send(message: { title: string; body: string; url: string }, only?: string) {
  const vapid = await keys();
  let q = db.from("devices").select("*");
  if (only) q = q.eq("endpoint", only);
  const devices = must(await q) as any[];
  const results = await Promise.all(devices.map(async (d) => {
    try {
      const r = await push(d, message, vapid, APP);
      await r.body?.cancel();
      if (r.status === 404 || r.status === 410) await db.from("devices").delete().eq("endpoint", d.endpoint);
      else if (r.ok) await db.from("devices").update({ last_ok: new Date().toISOString() }).eq("endpoint", d.endpoint);
      else console.error("push refused", new URL(d.endpoint).hostname, r.status);
      return r.ok;
    } catch (e) { console.error("push failed", String(e)); return false; }
  }));
  return { devices: devices.length, sent: results.filter(Boolean).length };
}

async function handle(req: Request) {
  const text = await req.text();
  if (text.length > 20000) throw new Refused(413, "Too big");
  let b: any;
  try { b = JSON.parse(text); } catch { throw new Refused(400, "Bad request"); }
  switch (b?.do) {
    case "key": return { key: (await keys()).public };
    case "login": return await login(b.passcode, req);
    case "state": {
      await owner(b.token);
      const { wanted } = must(await db.from("config").select("wanted").eq("id", 1).single()) as { wanted: string[] };
      const devices = must(await db.from("devices").select("endpoint")) as { endpoint: string }[];
      return { wanted, devices: devices.length, here: devices.some((d) => d.endpoint === b.endpoint) };
    }
    case "save": {
      await owner(b.token);
      const wanted = clean(b.wanted);
      must(await db.from("config").update({ wanted, updated_at: new Date().toISOString() }).eq("id", 1));
      return { wanted };
    }
    case "subscribe": {
      await owner(b.token);
      if (!validDevice(b.sub)) throw new Refused(400, "This browser's notification service isn't supported.");
      must(await db.from("devices").upsert({ endpoint: b.sub.endpoint, p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth }));
      return await send({ title: "Notifications are on", body: "You'll hear about dogs that match your alerts here.", url: APP + "#alert" }, b.sub.endpoint);
    }
    case "unsubscribe":
      await owner(b.token);
      must(await db.from("devices").delete().eq("endpoint", String(b.endpoint)));
      return { ok: true };
    case "test":
      await owner(b.token);
      return await send({ title: "Test alert", body: "Tap to see the dogs that match your alerts.", url: APP + "#alert" });
    case "wanted":
      await workflow(req);
      return must(await db.from("config").select("wanted").eq("id", 1).single());
    case "send": {
      await workflow(req);
      const url = String(b.url ?? "").startsWith(APP) ? String(b.url) : APP;
      return await send({ title: String(b.title).slice(0, 120), body: String(b.body).slice(0, 1200), url: url.length > 1800 ? APP + "#alert" : url });
    }
  }
  throw new Refused(400, "Unknown request");
}

Deno.serve(async (req: Request) => {
  const headers = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST", "Vary": "Origin", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return new Response("{}", { status: 405, headers });
  try {
    return new Response(JSON.stringify(await handle(req)), { headers });
  } catch (e) {
    if (e instanceof Refused) return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers });
    console.error(e);
    return new Response(JSON.stringify({ error: "Something went wrong. Try again in a minute." }), { status: 500, headers });
  }
});
