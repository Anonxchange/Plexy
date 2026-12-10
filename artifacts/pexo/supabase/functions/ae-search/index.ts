// ae-search: standalone edge function for live AliExpress keyword search.
// Caches results in ae_search_cache (6h) so repeated queries never trigger rate limits.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const GATEWAY = "https://api-sg.aliexpress.com";
const APP_KEY = Deno.env.get("AE_APP_KEY") ?? "";
const APP_SECRET = Deno.env.get("AE_APP_SECRET") ?? "";
function envNum(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (!raw || !raw.trim()) return fallback;
  const n = parseFloat(raw.replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? n : fallback;
}

const MIN_GAP_MS = envNum("AE_MIN_GAP_MS", 800);
const DEFAULT_COUNTRY = Deno.env.get("AE_DEFAULT_COUNTRY") ?? "NG";
const MARKUP_PCT = envNum("PRICE_MARKUP_PERCENT", 30);
const MARKUP_FLAT = envNum("PRICE_MARKUP_FLAT_USD", 0);

const CACHE_MS = 6 * 3600_000;
const EMPTY_CACHE_MS = 3600_000;
const PAGE_SIZE = 20;
const MAX_PAGE = 5;
const MIN_SEARCH_RATING = envNum("AE_MIN_RATING", 3.5);
const MIN_SEARCH_ORDERS = envNum("AE_MIN_SEARCH_ORDERS", 0);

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

  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle();
    let res: Response;
    try {
      res = await fetch(GATEWAY + urlPath, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
        body: new URLSearchParams(all),
      });
    } catch (e) {
      if (attempt === 2) throw new AeError(`Network error: ${(e as Error).message}`);
      await sleep(1200 * 2 ** attempt);
      continue;
    }

    const text = await res.text();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      if (res.status === 429 || res.status >= 500) {
        await sleep(1500 * 2 ** attempt);
        continue;
      }
      throw new AeError(`Non-JSON response (${res.status}): ${text.slice(0, 200)}`);
    }

    const err = body.error_response ?? (body.code && body.code !== "0" && body.code !== 0 ? body : null);
    const errText = err ? `${err.code ?? ""} ${err.sub_code ?? ""} ${err.msg ?? err.message ?? err.sub_msg ?? ""}` : "";

    if (res.status === 429 || (err && RATE_LIMIT_RE.test(errText))) {
      if (attempt === 2) throw new AeError("AliExpress rate limit: try again shortly", "RATE_LIMIT", true);
      await sleep(2500 * 2 ** attempt);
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
const sellPrice = (costUsd: number) => round2(costUsd * (1 + MARKUP_PCT / 100) + MARKUP_FLAT);

function https(u: any): string | null {
  if (!u || typeof u !== "string") return null;
  const s = u.trim();
  if (s.startsWith("//")) return "https:" + s;
  if (s.startsWith("http://")) return "https://" + s.slice(7);
  return s.startsWith("https://") ? s : null;
}

function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 60).replace(/-+$/, "");
}

function posNum(v: any): number | null {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
}

const toUsd = (amount: number | null, currency: string, fx: FxRates) => {
  if (amount === null || amount <= 0) return null;
  const c = (currency || "USD").trim().toUpperCase();
  if (!c || c === "USD" || c === "US$" || c === "$") return amount;
  const r = fx[c] ?? (c === "RMB" ? fx["CNY"] : undefined) ?? fx[currency];
  return r && r > 0 ? round2(amount / r) : null;
};

function parseSearch(res: any, fx: FxRates) {
  return findArray(res, ["itemId", "item_id", "product_id"]).map((p) => {
    const id = String(p.itemId ?? p.item_id ?? p.product_id ?? "").trim();
    const rawSale = posNum(p.targetSalePrice ?? p.salePrice ?? p.target_sale_price);
    const rawOrig = posNum(p.targetOriginalPrice ?? p.originalPrice ?? p.target_original_price);
    const rawPrice = rawSale ?? rawOrig;
    const currency = rawSale !== null
      ? (p.targetSalePriceCurrency ?? p.salePriceCurrency ?? p.currency_code ?? "USD")
      : (p.targetOriginalPriceCurrency ?? p.originalPriceCurrency ?? p.currency_code ?? "USD");
    const origCurrency = p.targetOriginalPriceCurrency ?? p.originalPriceCurrency ?? currency;
    const cost = toUsd(rawPrice, currency, fx);
    const origCost = toUsd(rawOrig, origCurrency, fx);
    const minPriceUsd = cost !== null && cost > 0 ? sellPrice(cost) : null;
    const compareAtUsd =
      origCost !== null && cost !== null && origCost > cost
        ? sellPrice(origCost)
        : null;
    const title = String(p.title ?? p.subject ?? "").trim() || `Product ${id}`;
    const rating = num(p.score ?? p.avg_evaluation_rating ?? p.rating);
    const orders = num(p.orders ?? p.lastest_volume);
    return {
      id,
      handle: `${slugify(title) || "product"}-${id}`,
      title,
      main_image: https(p.itemMainPic ?? p.product_main_image_url),
      min_price_usd: minPriceUsd,
      compare_at_usd: compareAtUsd,
      orders_count: orders,
      rating,
      review_count: num(p.evaluation_count ?? p.review_count),
    };
  }).filter((item) => {
    if (!/^\d{5,25}$/.test(item.id) || item.min_price_usd === null || item.min_price_usd <= 0 || !item.main_image) return false;
    if (item.rating !== null && item.rating > 0 && item.rating < MIN_SEARCH_RATING) return false;
    if (item.orders_count !== null && item.orders_count < MIN_SEARCH_ORDERS) return false;
    return true;
  });
}

async function filterBlockedOrRejected(db: SupabaseClient, items: any[]) {
  if (!items.length) return items;
  const ids = items.map((it) => it.id);
  const [{ data: blocked }, { data: rejected }] = await Promise.all([
    db.from("ae_blocked_products").select("product_id").in("product_id", ids),
    db.from("ae_products").select("id").in("id", ids).eq("status", "unavailable").not("quality_rejected_reason", "is", null),
  ]);
  const exclude = new Set([
    ...(blocked ?? []).map((r: any) => String(r.product_id)),
    ...(rejected ?? []).map((r: any) => String(r.id)),
  ]);
  return exclude.size > 0 ? items.filter((it) => !exclude.has(it.id)) : items;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const rawQuery = String(body.query ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const page = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(body.page ?? 1)) || 1));
  const rawCountry = String(body.country ?? DEFAULT_COUNTRY).trim().toUpperCase();
  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : DEFAULT_COUNTRY;

  if (rawQuery.length < 2 || rawQuery.length > 120) {
    return json({ error: "Query must be between 2 and 120 characters" }, 400);
  }

  const db = admin();
  const queryKey = `${country}:${page}:${rawQuery.toLowerCase()}`;

  const { data: cached } = await db
    .from("ae_search_cache")
    .select("items, fetched_at")
    .eq("query_key", queryKey)
    .maybeSingle();

  if (cached) {
    const age = Date.now() - new Date(cached.fetched_at).getTime();
    const rawItems = Array.isArray(cached.items) ? cached.items : [];
    const items = await filterBlockedOrRejected(db, rawItems);
    const limit = rawItems.length > 0 ? CACHE_MS : EMPTY_CACHE_MS;
    if (age < limit) {
      return json({
        items,
        hasMore: rawItems.length >= PAGE_SIZE && page < MAX_PAGE,
        cached: true,
        fetched_at: cached.fetched_at,
      });
    }
  }

  const { data: fxRows } = await db.from("exchange_rates").select("currency, rate_from_usd");
  const fx: FxRates = Object.fromEntries((fxRows ?? []).map((r: any) => [r.currency, Number(r.rate_from_usd)]));

  try {
    const res = await callApi(db, "aliexpress.ds.text.search", {
      keyWord: rawQuery,
      local: "en_US",
      countryCode: country,
      currency: "USD",
      pageSize: PAGE_SIZE,
      pageIndex: page,
    });
    const rawItems = parseSearch(res, fx);
    const items = await filterBlockedOrRejected(db, rawItems);
    const fetched_at = new Date().toISOString();

    await db.from("ae_search_cache").upsert({
      query_key: queryKey,
      query: rawQuery,
      country,
      page,
      items,
      fetched_at,
    }, { onConflict: "query_key" });

    // Opportunistically prune old search cache rows older than 7 days
    if (Math.random() < 0.05) {
      await db.from("ae_search_cache")
        .delete()
        .lt("fetched_at", new Date(Date.now() - 7 * 86400_000).toISOString());
    }

    return json({
      items,
      hasMore: items.length >= PAGE_SIZE && page < MAX_PAGE,
      cached: false,
      fetched_at,
    });
  } catch (e) {
    if (cached) {
      const items = Array.isArray(cached.items) ? cached.items : [];
      return json({
        items,
        hasMore: items.length >= PAGE_SIZE && page < MAX_PAGE,
        cached: true,
        stale: true,
        fetched_at: cached.fetched_at,
      });
    }
    const rateLimited = e instanceof AeError && e.rateLimited;
    return json(
      { error: rateLimited ? "Live search is busy, please try again shortly" : "Could not search AliExpress", items: [], hasMore: false },
      rateLimited ? 503 : 502,
    );
  }
});
