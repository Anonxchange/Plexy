// ae-shipping: standalone edge function called from the product page.
// Returns a cached quote when one exists (48h), so AliExpress is hit at most
// once per product + SKU + country + quantity.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const GATEWAY = "https://api-sg.aliexpress.com";
const APP_KEY = Deno.env.get("AE_APP_KEY") ?? "";
const APP_SECRET = Deno.env.get("AE_APP_SECRET") ?? "";
const MIN_GAP_MS = Number(Deno.env.get("AE_MIN_GAP_MS") ?? 600);

const FRESH_MS = 48 * 3600_000;
const EMPTY_FRESH_MS = 6 * 3600_000; // "no shipping to this country" is re-checked sooner

type FxRates = Record<string, number>;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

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
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      if (res.status === 429 || res.status >= 500) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      throw new AeError(`Non-JSON response (${res.status}): ${text.slice(0, 200)}`);
    }

    const err = body.error_response ?? (body.code && body.code !== "0" && body.code !== 0 ? body : null);
    const errText = err ? `${err.code ?? ""} ${err.sub_code ?? ""} ${err.msg ?? err.message ?? err.sub_msg ?? ""}` : "";

    if (res.status === 429 || (err && RATE_LIMIT_RE.test(errText))) {
      await sleep(3000 * 2 ** attempt);
      continue;
    }
    if (err) throw new AeError(errText.trim() || text.slice(0, 200), String(err.code ?? ""));
    return body;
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

async function refreshToken(db: SupabaseClient, refresh: string) {
  const res = await rawCall("/rest/auth/token/refresh", { refresh_token: refresh }, "/auth/token/refresh");
  return saveToken(db, res);
}

async function getAccessToken(db: SupabaseClient): Promise<string> {
  const { data } = await db.from("ae_tokens").select("*").eq("id", 1).maybeSingle();
  if (!data?.access_token) throw new AeError("No AliExpress token yet. Open the ae-auth link to connect your account.");
  const msLeft = new Date(data.expires_at).getTime() - Date.now();
  if (msLeft < 2 * 86400_000 && data.refresh_token) {
    return (await refreshToken(db, data.refresh_token)).access_token;
  }
  return data.access_token;
}

async function callApi(db: SupabaseClient, method: string, params: Record<string, string | number> = {}) {
  const access_token = await getAccessToken(db);
  const p: Record<string, string> = { method, access_token };
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p[k] = String(v);
  return rawCall("/sync", p, "");
}

function findArray(obj: any, keys: string[], depth = 0): any[] {
  if (!obj || typeof obj !== "object" || depth > 8) return [];
  if (Array.isArray(obj)) {
    if (obj.length && obj[0] && typeof obj[0] === "object" && keys.some((k) => k in obj[0])) return obj;
    for (const it of obj) {
      const r = findArray(it, keys, depth + 1);
      if (r.length) return r;
    }
    return [];
  }
  for (const v of Object.values(obj)) {
    const r = findArray(v, keys, depth + 1);
    if (r.length) return r;
  }
  return [];
}

function num(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const toUsd = (amount: number | null, currency: string, fx: FxRates) => {
  if (amount === null) return null;
  if (!currency || currency === "USD") return amount;
  const r = fx[currency];
  return r ? round2(amount / r) : null;
};

function parseFreight(res: any, fx: FxRates) {
  const opts = findArray(res, ["company", "shipping_fee_cent", "delivery_date_desc", "shipping_fee_format"]);
  return opts.map((o) => {
    const free = o.free_shipping === true || o.free_shipping === "true";
    const currency = o.shipping_fee_currency ?? "USD";
    let fee = num(o.shipping_fee ?? o.shipping_fee_format);
    if (fee === null && o.shipping_fee_cent !== undefined) {
      const cents = num(o.shipping_fee_cent);
      fee = cents === null ? null : cents / 100;
    }
    return {
      code: o.code ?? null,
      method: o.company ?? o.service_name ?? o.code ?? "Standard Shipping",
      fee_usd: free ? 0 : toUsd(fee, currency, fx),
      min_days: num(o.min_delivery_days),
      max_days: num(o.max_delivery_days),
      delivery_text: o.delivery_date_desc ?? null,
      ships_from: o.ship_from_country ?? null,
      free,
    };
  }).sort((a, b) => (a.fee_usd ?? 1e9) - (b.fee_usd ?? 1e9));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const productId = String(body.product_id ?? "").trim();
  const skuId = String(body.sku_id ?? "").trim();
  const country = String(body.country ?? "").trim().toUpperCase();
  const quantity = Math.min(10, Math.max(1, Math.trunc(Number(body.quantity ?? 1)) || 1));

  if (!/^\d{5,25}$/.test(productId)) return json({ error: "Invalid product_id" }, 400);
  if (skuId && !/^[\w:;,\-]{1,80}$/.test(skuId)) return json({ error: "Invalid sku_id" }, 400);
  if (!/^[A-Z]{2}$/.test(country)) return json({ error: "Invalid country" }, 400);

  const db = admin();

  const { data: product } = await db.from("ae_products").select("id").eq("id", productId).eq("status", "active").maybeSingle();
  if (!product) return json({ error: "Product not found" }, 404);

  const key = { product_id: productId, sku_id: skuId, country, quantity };
  const { data: cached } = await db.from("ae_shipping_quotes")
    .select("options, fetched_at").match(key).maybeSingle();

  if (cached) {
    const age = Date.now() - new Date(cached.fetched_at).getTime();
    const limit = (cached.options as unknown[]).length ? FRESH_MS : EMPTY_FRESH_MS;
    if (age < limit) return json({ options: cached.options, cached: true, fetched_at: cached.fetched_at });
  }

  const { data: fxRows } = await db.from("exchange_rates").select("currency, rate_from_usd");
  const fx = Object.fromEntries((fxRows ?? []).map((r: any) => [r.currency, Number(r.rate_from_usd)]));

  try {
    const res = await callApi(db, "aliexpress.ds.freight.query", {
      queryDeliveryReq: JSON.stringify({
        productId,
        selectedSkuId: skuId || undefined,
        quantity,
        shipToCountry: country,
        currency: "USD",
        language: "en_US",
        locale: "en_US",
      }),
    });
    const options = parseFreight(res, fx);
    const fetched_at = new Date().toISOString();
    await db.from("ae_shipping_quotes").upsert({ ...key, options, raw: res, fetched_at });
    return json({ options, cached: false, fetched_at });
  } catch (e) {
    if (cached) return json({ options: cached.options, cached: true, stale: true, fetched_at: cached.fetched_at });
    const rateLimited = e instanceof AeError && e.rateLimited;
    return json(
      { error: rateLimited ? "Shipping quotes are busy, try again shortly" : "Could not get shipping quote", options: [] },
      rateLimited ? 503 : 502,
    );
  }
});
