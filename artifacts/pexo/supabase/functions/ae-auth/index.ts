// ae-auth: standalone one-time connection of your AliExpress account.
// 1) Open  https://<project>.supabase.co/functions/v1/ae-auth?key=<CRON_SECRET>
// 2) Log in and approve on AliExpress; it redirects back here with ?code=...
// 3) The token is saved in ae_tokens and refreshed automatically after that.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const GATEWAY = "https://api-sg.aliexpress.com";
const APP_KEY = Deno.env.get("AE_APP_KEY") ?? "";
const APP_SECRET = Deno.env.get("AE_APP_SECRET") ?? "";
const MIN_GAP_MS = Number(Deno.env.get("AE_MIN_GAP_MS") ?? 600);
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const CALLBACK = Deno.env.get("AE_CALLBACK_URL") ?? ""; // must match the callback URL in your AliExpress app

function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

class AeError extends Error {
  constructor(message: string, public code = "", public rateLimited = false) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function sign(params: Record<string, string>, apiPath = ""): Promise<string> {
  let base = apiPath;
  for (const k of Object.keys(params).sort()) base += k + params[k];
  return hmacSha256Hex(APP_SECRET, base);
}

let lastCallAt = 0;
async function throttle() {
  const wait = lastCallAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

const RATE_LIMIT_RE = /limit|frequen|throttl|flow|too many|busy/i;

async function rawCall(urlPath: string, params: Record<string, string>, signPath: string): Promise<any> {
  if (!APP_KEY || !APP_SECRET) throw new AeError("AE_APP_KEY / AE_APP_SECRET secrets are not set");

  const all: Record<string, string> = {
    app_key: APP_KEY,
    timestamp: String(Date.now()),
    sign_method: "sha256",
    ...params,
  };
  all.sign = await sign(all, signPath);

  for (let attempt = 0; attempt < 4; attempt++) {
    await throttle();
    let res: Response;
    try {
      res = await fetch(GATEWAY + urlPath, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
        body: new URLSearchParams(all),
      });
    } catch (e) {
      if (attempt === 3) throw new AeError(`Network error: ${(e as Error).message}`);
      await sleep(1500 * 2 ** attempt);
      continue;
    }

    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      if (res.status === 429 || res.status >= 500) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      throw new AeError(`Non-JSON response (${res.status}): ${text.slice(0, 200)}`);
    }

    const err = json.error_response ?? (json.code && json.code !== "0" && json.code !== 0 ? json : null);
    const errText = err ? `${err.code ?? ""} ${err.sub_code ?? ""} ${err.msg ?? err.message ?? err.sub_msg ?? ""}` : "";

    if (res.status === 429 || (err && RATE_LIMIT_RE.test(errText))) {
      await sleep(3000 * 2 ** attempt);
      continue;
    }
    if (err) throw new AeError(errText.trim() || text.slice(0, 200), String(err.code ?? ""));
    return json;
  }
  throw new AeError("AliExpress rate limit: gave up after retries", "RATE_LIMIT", true);
}

async function saveToken(db: SupabaseClient, t: any) {
  if (!t?.access_token) throw new AeError(`Token response had no access_token: ${JSON.stringify(t).slice(0, 300)}`);
  const toDate = (v: any, fallbackSec: number) => {
    const n = Number(v);
    if (!n) return new Date(Date.now() + fallbackSec * 1000).toISOString();
    return new Date(n > 1e12 ? n : Date.now() + n * 1000).toISOString();
  };
  const row = {
    id: 1,
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? null,
    expires_at: toDate(t.expire_time ?? t.expires_in, 86400),
    refresh_expires_at: toDate(t.refresh_token_valid_time ?? t.refresh_expires_in, 86400 * 30),
    updated_at: new Date().toISOString(),
  };
  const { error } = await db.from("ae_tokens").upsert(row);
  if (error) throw new AeError(`Saving token failed: ${error.message}`);
  return row;
}

async function createToken(db: SupabaseClient, code: string) {
  const json = await rawCall("/rest/auth/token/create", { code }, "/auth/token/create");
  return saveToken(db, json);
}

async function stateToken(): Promise<string> {
  const data = new TextEncoder().encode("ae-auth:" + CRON_SECRET);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const page = (msg: string, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:40px"><h2>${msg}</h2></body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (!CRON_SECRET || !CALLBACK || !APP_KEY) return page("Missing CRON_SECRET, AE_CALLBACK_URL or AE_APP_KEY secret.", 500);

  if (!code) {
    if (url.searchParams.get("key") !== CRON_SECRET) return page("Not allowed.", 401);
    const auth = new URL("https://api-sg.aliexpress.com/oauth/authorize");
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set("force_auth", "true");
    auth.searchParams.set("client_id", APP_KEY);
    auth.searchParams.set("redirect_uri", CALLBACK);
    auth.searchParams.set("state", await stateToken());
    return Response.redirect(auth.toString(), 302);
  }

  if (state !== (await stateToken())) return page("Invalid state. Start again from the ae-auth link.", 400);

  try {
    const t = await createToken(admin(), code);
    return page(`AliExpress connected. Token valid until ${new Date(t.expires_at).toUTCString()}. You can close this tab.`);
  } catch (e) {
    return page(`Connection failed: ${(e as Error).message.replace(/</g, "&lt;")}`, 500);
  }
});
