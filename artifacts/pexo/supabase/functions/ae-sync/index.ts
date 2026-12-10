// ae-sync: standalone background worker that bulk-talks to AliExpress.
// Called by pg_cron every minute. Takes a lock so two runs never overlap,
// works through queued jobs one call at a time, and stops early on rate limiting.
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

const MIN_GAP_MS = envNum("AE_MIN_GAP_MS", 600);
const DEFAULT_COUNTRY = Deno.env.get("AE_DEFAULT_COUNTRY") ?? "NG";
const MARKUP_PCT = envNum("PRICE_MARKUP_PERCENT", 30);
const MARKUP_FLAT = envNum("PRICE_MARKUP_FLAT_USD", 0);

const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const BUDGET_MS = 100_000; // stay well under the edge function time limit
const PAGE_SIZE = 20;
const MAX_PAGES = envNum("AE_IMPORT_PAGES_PER_CATEGORY", 3);
const MIN_PRODUCT_RATING = envNum("AE_MIN_RATING", 3.5);
const MIN_PRODUCT_ORDERS = envNum("AE_MIN_ORDERS", 0);
const MIN_STORE_SCORE = envNum("AE_MIN_STORE_SCORE", 3.8);
const MIN_STORE_POSITIVE = envNum("AE_MIN_STORE_POSITIVE", 80);
const GONE_RE = /not exist|offline|unavailable|invalid.*(item|product)|item.*(removed|closed)/i;

type FxRates = Record<string, number>;
type Handler = (db: SupabaseClient, payload: any, fx: FxRates) => Promise<void>;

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

function list(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === "object") {
    const vals = Object.values(v);
    if (vals.length === 1 && Array.isArray(vals[0])) return vals[0] as any[];
    return [v];
  }
  return [];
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

function cleanDescription(html: string): string {
  return (html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, "$1")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/src="\/\//gi, 'src="https://');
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

function parseCategories(res: any) {
  return findArray(res, ["category_id"]).map((c) => ({
    id: String(c.category_id),
    parent_id: c.parent_category_id ? String(c.parent_category_id) : null,
    name: String(c.category_name ?? "").trim() || `Category ${c.category_id}`,
    synced_at: new Date().toISOString(),
  }));
}

function parseSearch(res: any, fx: FxRates) {
  return findArray(res, ["itemId", "item_id", "product_id"]).map((p) => {
    const id = String(p.itemId ?? p.item_id ?? p.product_id);
    const rawSale = posNum(p.targetSalePrice ?? p.salePrice ?? p.target_sale_price);
    const rawOrig = posNum(p.targetOriginalPrice ?? p.originalPrice ?? p.target_original_price);
    const currency = rawSale !== null
      ? (p.targetSalePriceCurrency ?? p.salePriceCurrency ?? p.currency_code ?? "USD")
      : (p.targetOriginalPriceCurrency ?? p.originalPriceCurrency ?? p.currency_code ?? "USD");
    const cost = toUsd(rawSale ?? rawOrig, currency, fx);
    const title = String(p.title ?? p.subject ?? "").trim();
    const rating = num(p.score ?? p.avg_evaluation_rating ?? p.rating);
    const orders = num(p.orders ?? p.lastest_volume);
    return {
      id,
      title: title || `Product ${id}`,
      main_image: https(p.itemMainPic ?? p.product_main_image_url),
      min_price_usd: cost !== null && cost > 0 ? sellPrice(cost) : null,
      orders_count: orders,
      rating,
    };
  }).filter((p) => {
    if (p.rating !== null && p.rating > 0 && p.rating < MIN_PRODUCT_RATING) return false;
    if (p.orders_count !== null && p.orders_count < MIN_PRODUCT_ORDERS) return false;
    return true;
  });
}

function parseStoreInfo(r: any) {
  const s = r.ae_store_info ?? {};
  const storeId = s.store_id ? String(s.store_id).trim() : null;
  const rawName = s.store_name ? String(s.store_name).trim() : null;
  const storeName = rawName ? rawName.replace(/aliexpress/gi, "Verified").trim() : null;
  const subScores = [
    num(s.item_as_described_rating),
    num(s.communication_rating),
    num(s.shipping_speed_rating),
  ].filter((v): v is number => v !== null && v > 0 && v <= 5);
  const directScore = num(s.store_rating);
  const storeScore = subScores.length
    ? round2(subScores.reduce((a, b) => a + b, 0) / subScores.length)
    : directScore !== null && directScore > 0 && directScore <= 5
      ? round2(directScore)
      : null;
  const posRate = num(s.store_positive_rate ?? s.positive_rate);
  const storePositiveRate = posRate !== null && posRate > 0 && posRate <= 100 ? round2(posRate) : null;
  return { storeId, storeName, storeScore, storePositiveRate };
}

function getQualityRejectionReason(p: {
  rating: number | null;
  orders_count: number | null;
  store_score: number | null;
  store_positive_rate: number | null;
}): string | null {
  if (p.rating !== null && p.rating > 0 && p.rating < MIN_PRODUCT_RATING) return "low_rating";
  if (p.orders_count !== null && p.orders_count < MIN_PRODUCT_ORDERS) return "low_orders";
  if (p.store_score !== null && p.store_score > 0 && p.store_score < MIN_STORE_SCORE) return "low_store_score";
  if (p.store_positive_rate !== null && p.store_positive_rate > 0 && p.store_positive_rate < MIN_STORE_POSITIVE) {
    return "low_store_positive_rate";
  }
  return null;
}

function parseProduct(res: any, fx: FxRates) {
  const r = res?.aliexpress_ds_product_get_response?.result ?? res?.result;
  if (!r) throw new AeError("Empty product result", "EMPTY");
  const base = r.ae_item_base_info_dto ?? {};
  const media = r.ae_multimedia_info_dto ?? {};
  const store = parseStoreInfo(r);

  const images = String(media.image_urls ?? "")
    .split(";").map(https).filter((u): u is string => !!u);

  const videos = list(media.ae_video_dtos)
    .map((v) => ({ url: https(v.media_url), poster: https(v.poster_url) }))
    .filter((v) => v.url);

  const optionMap = new Map<string, Map<string, string | null>>();
  const skus = list(r.ae_item_sku_info_dtos).map((s) => {
    const options: Record<string, string> = {};
    let image: string | null = null;
    for (const p of list(s.ae_sku_property_dtos)) {
      const name = String(p.sku_property_name ?? "Option");
      const value = String(p.property_value_definition_name || p.sku_property_value || "");
      const img = https(p.sku_image);
      options[name] = value;
      if (img) image = img;
      if (!optionMap.has(name)) optionMap.set(name, new Map());
      const vals = optionMap.get(name)!;
      if (!vals.has(value) || (!vals.get(value) && img)) vals.set(value, img);
    }
    const currency = String(s.currency_code ?? base.currency_code ?? "USD");
    const listPrice = toUsd(posNum(s.sku_price) ?? posNum(s.sku_bulk_order_price), currency, fx);
    const salePrice = toUsd(posNum(s.offer_sale_price) ?? posNum(s.offer_bulk_sale_price), currency, fx);
    const cost = salePrice ?? listPrice;
    const price = cost !== null && cost > 0 ? sellPrice(cost) : null;
    const compare = listPrice !== null && cost !== null && listPrice > cost ? sellPrice(listPrice) : null;
    return {
      sku_id: String(s.sku_id ?? s.id ?? ""),
      sku_attr: s.sku_attr ?? s.id ?? null,
      options,
      image,
      cost_usd: cost,
      price_usd: price,
      compare_at_usd: compare,
      stock: Math.max(0, Math.trunc(num(s.sku_available_stock ?? s.ipm_sku_stock) ?? 0)),
    };
  }).filter((s) => s.sku_id);

  const id = String(base.product_id ?? "");
  if (!id) throw new AeError("Product result had no product_id", "EMPTY");
  const title = String(base.subject ?? "").trim() || `Product ${id}`;
  const baseCurrency = String(base.currency_code ?? "USD");
  const baseFallbackCost = toUsd(
    posNum(base.offer_sale_price) ??
      posNum(base.target_sale_price) ??
      posNum(base.sale_price) ??
      posNum(base.product_price) ??
      posNum(base.sku_price) ??
      posNum(base.target_original_price),
    baseCurrency,
    fx,
  );
  if (baseFallbackCost !== null && baseFallbackCost > 0) {
    const fallbackSell = sellPrice(baseFallbackCost);
    for (const s of skus) {
      if (s.price_usd === null || s.price_usd <= 0) {
        s.cost_usd = s.cost_usd ?? baseFallbackCost;
        s.price_usd = fallbackSell;
      }
    }
  }
  const prices = skus.map((s) => s.price_usd).filter((n): n is number => n !== null && n > 0);
  if (prices.length === 0 && baseFallbackCost !== null && baseFallbackCost > 0) {
    prices.push(sellPrice(baseFallbackCost));
  }
  const compares = skus.map((s) => s.compare_at_usd).filter((n): n is number => n !== null && n > 0);
  const inStock = skus.some((s) => s.stock > 0 && s.price_usd !== null && s.price_usd > 0);
  const rating = num(base.avg_evaluation_rating);
  const reviewCount = num(base.evaluation_count);
  const ordersCount = num(base.sales_count);
  const rejectedReason = getQualityRejectionReason({
    rating,
    orders_count: ordersCount,
    store_score: store.storeScore,
    store_positive_rate: store.storePositiveRate,
  });

  return {
    product: {
      id,
      handle: `${slugify(title) || "product"}-${id}`,
      category_id: base.category_id ? String(base.category_id) : null,
      title,
      description_html: cleanDescription(base.detail ?? base.mobile_detail ?? ""),
      main_image: images[0] ?? null,
      images,
      videos,
      options: [...optionMap].map(([name, vals]) => ({
        name,
        values: [...vals].map(([value, image]) => ({ name: value, image })),
      })),
      min_price_usd: prices.length ? Math.min(...prices) : null,
      max_price_usd: prices.length ? Math.max(...prices) : null,
      compare_at_usd: compares.length ? Math.max(...compares) : null,
      rating,
      review_count: reviewCount,
      orders_count: ordersCount,
      store_id: store.storeId,
      store_name: store.storeName,
      store_score: store.storeScore,
      store_positive_rate: store.storePositiveRate,
      quality_rejected_reason: rejectedReason,
      ships_from: r.logistics_info_dto?.ship_from_country ?? null,
      status: !rejectedReason && images.length && prices.length && inStock ? "active" : "unavailable",
      raw: r,
      last_synced_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    skus,
  };
}

async function loadFx(db: SupabaseClient): Promise<FxRates> {
  const { data } = await db.from("exchange_rates").select("currency, rate_from_usd");
  return Object.fromEntries((data ?? []).map((r: any) => [r.currency, Number(r.rate_from_usd)]));
}

async function must<T>(p: PromiseLike<{ data: T; error: any }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

const handlers: Record<string, Handler> = {
  async sync_rates(db) {
    const res = await fetch("https://open.er-api.com/v6/latest/USD");
    const body = await res.json();
    if (body?.result !== "success" || !body.rates) throw new Error("Exchange rate API failed");
    const now = new Date().toISOString();
    const rows = Object.entries(body.rates).map(([currency, rate]) => ({
      currency, rate_from_usd: Number(rate), updated_at: now,
    }));
    await must(db.from("exchange_rates").upsert(rows), "save rates");
  },

  async sync_categories(db) {
    const res = await callApi(db, "aliexpress.ds.category.get", { language: "en" });
    const rows = parseCategories(res);
    if (!rows.length) throw new Error(`No categories in response: ${JSON.stringify(res).slice(0, 300)}`);
    for (let i = 0; i < rows.length; i += 500) {
      await must(db.from("ae_categories").upsert(rows.slice(i, i + 500), { onConflict: "id" }), "save categories");
    }
    await must(db.rpc("ae_rebuild_category_paths"), "rebuild paths");
  },

  async import_category(db, payload, fx) {
    const categoryId = String(payload.category_id);
    const page = Number(payload.page ?? 1);
    const cat: any = await must(
      db.from("ae_categories").select("name").eq("id", categoryId).maybeSingle(),
      "load category",
    );
    if (!cat) return;

    const res = await callApi(db, "aliexpress.ds.text.search", {
      keyWord: cat.name,
      categoryId,
      local: "en_US",
      countryCode: DEFAULT_COUNTRY,
      currency: "USD",
      pageSize: PAGE_SIZE,
      pageIndex: page,
    });
    const parsed = parseSearch(res, fx);
    if (!parsed.length) return;

    const candidateIds = parsed.map((p) => p.id);
    const { data: blockedRows } = await db
      .from("ae_blocked_products")
      .select("product_id")
      .in("product_id", candidateIds);
    const blockedSet = new Set((blockedRows ?? []).map((b: any) => String(b.product_id)));
    const items = parsed.filter((p) => !blockedSet.has(p.id));
    if (!items.length) return;

    const stubs = items.map(({ rating: _rating, ...p }) => ({ ...p, category_id: categoryId, status: "stub" }));
    await must(db.from("ae_products").upsert(stubs, { onConflict: "id", ignoreDuplicates: true }), "save stubs");
    await must(db.rpc("ae_enqueue_products", {
      p_ids: items.map((p) => p.id), p_category_id: categoryId, p_priority: 5,
    }), "enqueue products");

    if (parsed.length >= PAGE_SIZE && page < MAX_PAGES) {
      await must(db.rpc("ae_enqueue", {
        p_kind: "import_category",
        p_payload: { category_id: categoryId, page: page + 1 },
        p_dedupe: `import_category:${categoryId}:${page + 1}`,
        p_priority: 6,
      }), "enqueue next page");
    }
  },

  async sync_product(db, payload, fx) {
    const productId = String(payload.product_id);
    const { data: blockedProduct } = await db
      .from("ae_blocked_products")
      .select("product_id")
      .eq("product_id", productId)
      .maybeSingle();
    if (blockedProduct) {
      await db.from("ae_products")
        .update({ status: "unavailable", quality_rejected_reason: "blocked_product", last_synced_at: new Date().toISOString() })
        .eq("id", productId);
      return;
    }

    let res: any;
    try {
      res = await callApi(db, "aliexpress.ds.product.get", {
        product_id: productId,
        ship_to_country: DEFAULT_COUNTRY,
        target_currency: "USD",
        target_language: "EN",
        remove_personal_benefit: "false",
      });
    } catch (e) {
      if (e instanceof AeError && !e.rateLimited && GONE_RE.test(e.message)) {
        await db.from("ae_products").update({ status: "unavailable", last_synced_at: new Date().toISOString() }).eq("id", productId);
        return;
      }
      throw e;
    }

    const { product, skus } = parseProduct(res, fx);
    if (product.store_id) {
      const { data: blockedSeller } = await db
        .from("ae_blocked_sellers")
        .select("store_id")
        .eq("store_id", product.store_id)
        .maybeSingle();
      if (blockedSeller) {
        product.status = "unavailable";
        product.quality_rejected_reason = "blocked_seller";
      }
    }

    if (payload.category_id) {
      const known = product.category_id
        ? await must(db.from("ae_categories").select("id").eq("id", product.category_id).maybeSingle(), "check category")
        : null;
      if (!known) product.category_id = String(payload.category_id);
    }

    await must(db.from("ae_products").upsert(product, { onConflict: "id" }), "save product");
    await must(db.from("ae_product_skus").delete().eq("product_id", product.id), "clear skus");
    if (skus.length) {
      await must(db.from("ae_product_skus").insert(skus.map((s) => ({ ...s, product_id: product.id }))), "save skus");
    }

    if (product.status === "active" && posNum(product.min_price_usd) !== null) {
      try {
        await db.from("ae_product_regional_prices").upsert({
          product_id: product.id,
          country: DEFAULT_COUNTRY.toUpperCase(),
          min_price_usd: product.min_price_usd,
          max_price_usd: product.max_price_usd,
          compare_at_usd: product.compare_at_usd,
          skus: skus.map(({ sku_id, price_usd, compare_at_usd, stock }) => ({
            sku_id,
            price_usd,
            compare_at_usd,
            stock,
          })),
          fetched_at: product.last_synced_at,
        }, { onConflict: "product_id,country" });
      } catch {
        // Ignore if ae_product_regional_prices migration has not been applied yet
      }
    }

    if (product.status === "active" && product.category_id && product.main_image) {
      await db.from("ae_categories").update({ image_url: product.main_image })
        .eq("id", product.category_id).is("image_url", null);
    }
  },

  async fill_category_images(db) {
    await must(db.rpc("ae_fill_category_images"), "fill images");
  },
};

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("Authorization") !== `Bearer ${CRON_SECRET}`) {
    return json({ error: "unauthorized" }, 401);
  }
  const db = admin();

  const { data: gotLock } = await db.rpc("ae_acquire_lock", { lease_seconds: 130 });
  if (!gotLock) return json({ skipped: "another run is in progress" });

  const started = Date.now();
  let done = 0, failed = 0, stoppedForRateLimit = false;
  const fx = await loadFx(db);

  try {
    outer: while (Date.now() - started < BUDGET_MS) {
      const { data: jobs, error } = await db.rpc("ae_claim_jobs", { n: 5 });
      if (error) throw error;
      if (!jobs?.length) break;

      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        const handler = handlers[job.kind];
        try {
          if (!handler) throw new Error(`Unknown job kind ${job.kind}`);
          await handler(db, job.payload ?? {}, fx);
          await db.from("ae_jobs").update({ status: "done", last_error: null, updated_at: new Date().toISOString() }).eq("id", job.id);
          done++;
        } catch (e) {
          failed++;
          const rateLimited = e instanceof AeError && e.rateLimited;
          const giveUp = !rateLimited && job.attempts >= 4;
          const delayMin = rateLimited ? 10 : 2 ** job.attempts;
          await db.from("ae_jobs").update({
            status: giveUp ? "failed" : "pending",
            attempts: rateLimited ? Math.max(0, job.attempts - 1) : job.attempts,
            run_after: new Date(Date.now() + delayMin * 60_000).toISOString(),
            last_error: String((e as Error).message ?? e).slice(0, 1000),
            updated_at: new Date().toISOString(),
          }).eq("id", job.id);

          if (rateLimited) {
            const rest = jobs.slice(i + 1).map((j: any) => j.id);
            if (rest.length) {
              await db.from("ae_jobs").update({ status: "pending", run_after: new Date(Date.now() + 10 * 60_000).toISOString() }).in("id", rest);
            }
            stoppedForRateLimit = true;
            break outer;
          }
        }

        if (Date.now() - started > BUDGET_MS) {
          const rest = jobs.slice(i + 1).map((j: any) => j.id);
          if (rest.length) await db.from("ae_jobs").update({ status: "pending" }).in("id", rest);
          break outer;
        }
      }
    }
  } finally {
    await db.rpc("ae_release_lock");
  }

  return json({ done, failed, stoppedForRateLimit, ms: Date.now() - started });
});
