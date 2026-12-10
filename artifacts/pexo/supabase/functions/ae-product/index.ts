// ae-product: standalone edge function for on-demand AliExpress product loading.
// When a customer opens a product from live search (or pastes an AliExpress product ID/URL),
// fetches full product details + SKUs from AliExpress, saves them to ae_products / ae_product_skus,
// and returns the active catalog row so shipping quotes and checkout work seamlessly.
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

const PRODUCT_FRESH_MS = 12 * 3600_000;
const MIN_PRODUCT_RATING = envNum("AE_MIN_RATING", 3.5);
const MIN_STORE_SCORE = envNum("AE_MIN_STORE_SCORE", 3.8);
const MIN_STORE_POSITIVE = envNum("AE_MIN_STORE_POSITIVE", 80);
const GONE_RE = /not exist|offline|unavailable|invalid.*(item|product)|item.*(removed|closed)/i;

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

function list(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === "object") {
    const vals = Object.values(v);
    if (vals.length === 1 && Array.isArray(vals[0])) return vals[0] as any[];
    return [v];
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
  store_score: number | null;
  store_positive_rate: number | null;
}): string | null {
  if (p.rating !== null && p.rating > 0 && p.rating < MIN_PRODUCT_RATING) return "low_rating";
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

function extractProductId(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{8,25}$/.test(s)) return s;
  const tail = /-(\d{8,25})$/.exec(s);
  if (tail) return tail[1];
  return null;
}

const PUBLIC_PRODUCT_COLS =
  "id, handle, category_id, title, description_html, main_image, images, videos, options, min_price_usd, max_price_usd, compare_at_usd, rating, review_count, orders_count, store_name, store_score, store_positive_rate, ships_from, status, last_synced_at";

function mergeRegionalPricing(product: any, skus: any[], regional: any) {
  const skuMap = new Map<string, any>();
  if (regional && Array.isArray(regional.skus)) {
    for (const s of regional.skus) {
      if (s?.sku_id) skuMap.set(String(s.sku_id), s);
    }
  }
  const mergedSkus = (skus ?? []).map((s: any) => {
    const r = skuMap.get(String(s.sku_id));
    if (!r) return s;
    return {
      ...s,
      price_usd: posNum(r.price_usd) ?? s.price_usd,
      compare_at_usd: posNum(r.compare_at_usd) ?? s.compare_at_usd,
      stock: typeof r.stock === "number" ? r.stock : s.stock,
    };
  });
  let minSkuPrice: number | null = null;
  for (const s of mergedSkus) {
    const p = posNum(s.price_usd);
    if (p !== null && (minSkuPrice === null || p < minSkuPrice)) minSkuPrice = p;
  }
  const mergedProduct = {
    ...product,
    min_price_usd: posNum(regional?.min_price_usd) ?? posNum(product.min_price_usd) ?? minSkuPrice,
    max_price_usd: posNum(regional?.max_price_usd) ?? posNum(product.max_price_usd) ?? minSkuPrice,
    compare_at_usd: posNum(regional?.compare_at_usd) ?? posNum(product.compare_at_usd) ?? product.compare_at_usd,
  };
  return { product: mergedProduct, skus: mergedSkus };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const productId = extractProductId(String(body.product_id ?? body.handle ?? ""));
  if (!productId) return json({ error: "Invalid product_id" }, 400);

  const rawCountry = String(body.country ?? DEFAULT_COUNTRY).trim().toUpperCase();
  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : DEFAULT_COUNTRY.toUpperCase();

  const db = admin();

  const { data: blockedProduct } = await db
    .from("ae_blocked_products")
    .select("product_id")
    .eq("product_id", productId)
    .maybeSingle();
  if (blockedProduct) {
    return json({ error: "This product is unavailable" }, 404);
  }

  const [{ data: existing }, { data: regional }] = await Promise.all([
    db.from("ae_products").select(PUBLIC_PRODUCT_COLS).eq("id", productId).maybeSingle(),
    db.from("ae_product_regional_prices")
      .select("min_price_usd, max_price_usd, compare_at_usd, skus, fetched_at")
      .eq("product_id", productId)
      .eq("country", country)
      .maybeSingle(),
  ]);

  if (existing && existing.status === "active" && regional?.fetched_at && posNum(regional.min_price_usd) !== null) {
    const age = Date.now() - new Date(regional.fetched_at).getTime();
    if (age < PRODUCT_FRESH_MS) {
      const { data: skus } = await db
        .from("ae_product_skus")
        .select("sku_id, options, image, price_usd, compare_at_usd, stock")
        .eq("product_id", productId);
      const merged = mergeRegionalPricing(existing, skus ?? [], regional);
      return json({ product: merged.product, skus: merged.skus, cached: true, country });
    }
  }

  const { data: fxRows } = await db.from("exchange_rates").select("currency, rate_from_usd");
  const fx: FxRates = Object.fromEntries((fxRows ?? []).map((r: any) => [r.currency, Number(r.rate_from_usd)]));

  try {
    const res = await callApi(db, "aliexpress.ds.product.get", {
      product_id: productId,
      ship_to_country: country,
      target_currency: "USD",
      target_language: "EN",
      remove_personal_benefit: "false",
    });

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

    const publicSkus = skus.map(({ sku_id, options, image, price_usd, compare_at_usd, stock }) => ({
      sku_id, options, image, price_usd, compare_at_usd, stock,
    }));
    const hasValidPrice = posNum(product.min_price_usd) !== null;

    const regionalPayload = {
      product_id: product.id,
      country,
      min_price_usd: product.min_price_usd,
      max_price_usd: product.max_price_usd,
      compare_at_usd: product.compare_at_usd,
      skus: publicSkus.map(({ sku_id, price_usd, compare_at_usd, stock }) => ({
        sku_id,
        price_usd,
        compare_at_usd,
        stock,
      })),
      fetched_at: product.last_synced_at,
    };

    if (product.status !== "active") {
      if (product.quality_rejected_reason || !existing || country === DEFAULT_COUNTRY.toUpperCase()) {
        await db.from("ae_products").upsert(product, { onConflict: "id" });
        return json({ error: "Product did not meet quality checks or is out of stock" }, 404);
      }
      // Out of stock only in this specific buyer country: cache 0-stock snapshot without mutating global product or wiping prices
      if (hasValidPrice) {
        await db.from("ae_product_regional_prices").upsert(regionalPayload, { onConflict: "product_id,country" });
        const { raw: _raw, store_id: _storeId, quality_rejected_reason: _qr, ...publicProduct } = product;
        return json({ product: publicProduct, skus: publicSkus, cached: false, country });
      }
      const { data: existingSkus } = await db
        .from("ae_product_skus")
        .select("sku_id, options, image, price_usd, compare_at_usd, stock")
        .eq("product_id", productId);
      const stockMap = new Map(publicSkus.map((s) => [s.sku_id, s.stock]));
      const preservedSkus = (existingSkus ?? []).map((s: any) => ({
        ...s,
        stock: stockMap.get(String(s.sku_id)) ?? 0,
      }));
      return json({ product: existing, skus: preservedSkus, cached: true, stale: true, country });
    }

    if ((!existing || existing.status !== "active" || country === DEFAULT_COUNTRY.toUpperCase() || posNum(existing.min_price_usd) === null) && hasValidPrice) {
      await db.from("ae_products").upsert(product, { onConflict: "id" });
      await db.from("ae_product_skus").delete().eq("product_id", product.id);
      if (skus.length) {
        await db.from("ae_product_skus").insert(skus.map((s) => ({ ...s, product_id: product.id })));
      }
    }

    if (hasValidPrice) {
      await db.from("ae_product_regional_prices").upsert(regionalPayload, { onConflict: "product_id,country" });
    }

    const { raw: _raw, store_id: _storeId, quality_rejected_reason: _qr, ...publicProduct } = product;
    return json({ product: publicProduct, skus: publicSkus, cached: false, country });
  } catch (e) {
    if (existing && existing.status === "active") {
      const { data: skus } = await db
        .from("ae_product_skus")
        .select("sku_id, options, image, price_usd, compare_at_usd, stock")
        .eq("product_id", productId);
      const merged = mergeRegionalPricing(existing, skus ?? [], regional);
      return json({ product: merged.product, skus: merged.skus, cached: true, stale: true, country });
    }
    if (e instanceof AeError && !e.rateLimited && GONE_RE.test(e.message)) {
      return json({ error: "Product not found on AliExpress" }, 404);
    }
    const rateLimited = e instanceof AeError && e.rateLimited;
    return json(
      { error: rateLimited ? "AliExpress is busy, please try again shortly" : "Could not load AliExpress product" },
      rateLimited ? 503 : 502,
    );
  }
});
