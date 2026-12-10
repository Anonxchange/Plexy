// Reads the AliExpress catalog that the ae-sync worker stores in Supabase.
// The storefront never calls AliExpress directly.
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export interface AeOptionValue { name: string; image: string | null }
export interface AeOption { name: string; values: AeOptionValue[] }
export interface AeVideo { url: string; poster: string | null }

export interface AeProduct {
  id: string;
  handle: string;
  category_id: string | null;
  title: string;
  description_html: string | null;
  main_image: string | null;
  images: string[];
  videos: AeVideo[];
  options: AeOption[];
  min_price_usd: number | null;
  max_price_usd: number | null;
  compare_at_usd: number | null;
  rating: number | null;
  review_count: number | null;
  orders_count: number | null;
  store_name?: string | null;
  store_score?: number | null;
  store_positive_rate?: number | null;
  ships_from: string | null;
}

export interface AeSku {
  sku_id: string;
  options: Record<string, string>;
  image: string | null;
  price_usd: number | null;
  compare_at_usd: number | null;
  stock: number;
}

export type AeMediaItem =
  | { type: "image"; url: string; altText?: string }
  | { type: "video"; sources: { url: string; mimeType: string }[]; previewUrl?: string };

/** Listing shape used by product cards (price is USD; convert for display). */
export interface AeCardListing {
  id: string; // handle, used in /shop/product/:id
  title: string;
  description: string;
  price: number;
  currency: string;
  category: string;
  images: string[];
  location: string;
  user_id: string;
  status: string;
  source: "aliexpress";
  originalPrice?: number;
  soldCount?: number;
  rating?: number;
  reviewCount?: number;
}

const BASE_PRODUCT_COLUMNS =
  "id, handle, category_id, title, description_html, main_image, images, videos, options, min_price_usd, max_price_usd, compare_at_usd, rating, review_count, orders_count, ships_from";
const EXTENDED_PRODUCT_COLUMNS = `${BASE_PRODUCT_COLUMNS}, store_name, store_score, store_positive_rate`;
let storeColumnsSupported = true;

/** AliExpress handles end in the numeric product id: "wireless-earbuds-1005006123456789". */
export const isAeHandle = (h: string) => /^\d{8,25}$/.test(h) || /-\d{8,25}$/.test(h);

/** Extracts a numeric AliExpress product ID from a raw ID, handle, or AliExpress product URL. */
export function extractAeProductId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (/^\d{8,25}$/.test(s)) return s;
  const handleMatch = /-(\d{8,25})$/.exec(s);
  if (handleMatch) return handleMatch[1];

  try {
    const withProto = /^https?:\/\//i.test(s) ? s : /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(s) ? `https://${s}` : "";
    if (withProto) {
      const u = new URL(withProto);
      const host = u.hostname.toLowerCase();
      if (host === "aliexpress.com" || host.endsWith(".aliexpress.com") || host.endsWith(".aliexpress.us") || host === "aliexpress.us") {
        const pathMatch = /\/(?:item|i)\/(\d{8,25})(?:\.html)?/i.exec(u.pathname);
        if (pathMatch) return pathMatch[1];
        const qp = u.searchParams.get("productId") ?? u.searchParams.get("itemId");
        if (qp && /^\d{8,25}$/.test(qp)) return qp;
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

function normalizeProduct(product: any): AeProduct {
  return {
    ...product,
    images: Array.isArray(product.images) ? product.images : [],
    videos: Array.isArray(product.videos) ? product.videos : [],
    options: Array.isArray(product.options) ? product.options : [],
    min_price_usd: toNum(product.min_price_usd),
    max_price_usd: toNum(product.max_price_usd),
    compare_at_usd: toNum(product.compare_at_usd),
    rating: toNum(product.rating),
    review_count: toNum(product.review_count),
    orders_count: toNum(product.orders_count),
    store_name: typeof product.store_name === "string" && product.store_name.trim() ? product.store_name.trim() : null,
    store_score: toNum(product.store_score),
    store_positive_rate: toNum(product.store_positive_rate),
  } as AeProduct;
}

function normalizeSkus(skus: any[]): AeSku[] {
  return (skus ?? []).map((s: any) => ({
    sku_id: String(s.sku_id),
    options: s.options ?? {},
    image: s.image ?? null,
    price_usd: toNum(s.price_usd),
    compare_at_usd: toNum(s.compare_at_usd),
    stock: Number(s.stock ?? 0),
  }));
}

let regionalTableSupported = true;
const REGIONAL_FRESH_MS = 12 * 3600_000;
const isMissingTableError = (err: unknown) =>
  Boolean(err && ((err as any).code === "42P01" || String((err as any).message ?? "").includes("ae_product_regional_prices")));

function applyRegionalOverlay(product: AeProduct, skus: AeSku[], regional: any): { product: AeProduct; skus: AeSku[] } {
  if (!regional) return { product, skus };
  const skuMap = new Map<string, any>();
  if (Array.isArray(regional.skus)) {
    for (const s of regional.skus) {
      if (s?.sku_id) skuMap.set(String(s.sku_id), s);
    }
  }
  const mergedSkus = skus.map((s) => {
    const r = skuMap.get(s.sku_id);
    if (!r) return s;
    return {
      ...s,
      price_usd: posNum(r.price_usd) ?? s.price_usd,
      compare_at_usd: posNum(r.compare_at_usd) ?? s.compare_at_usd,
      stock: typeof r.stock === "number" ? r.stock : s.stock,
    };
  });
  const skuMin = minPositiveSkuPrice(mergedSkus);
  const mergedProduct: AeProduct = {
    ...product,
    min_price_usd: posNum(regional.min_price_usd) ?? posNum(product.min_price_usd) ?? skuMin,
    max_price_usd: posNum(regional.max_price_usd) ?? posNum(product.max_price_usd) ?? product.max_price_usd,
    compare_at_usd: posNum(regional.compare_at_usd) ?? posNum(product.compare_at_usd) ?? product.compare_at_usd,
  };
  return { product: mergedProduct, skus: mergedSkus };
}

function minPositiveSkuPrice(skus: AeSku[]): number | null {
  let min: number | null = null;
  for (const s of skus) {
    const p = posNum(s.price_usd);
    if (p !== null && (min === null || p < min)) min = p;
  }
  return min;
}

function withDerivedProductPrice(product: AeProduct, skus: AeSku[]): AeProduct {
  if (posNum(product.min_price_usd) !== null) return product;
  const skuMin = minPositiveSkuPrice(skus);
  if (skuMin === null) return product;
  return { ...product, min_price_usd: skuMin };
}

export async function getAeProductByHandle(
  handle: string,
  country?: string,
): Promise<{ product: AeProduct; skus: AeSku[]; hasRegionalPrice: boolean } | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await getSupabase();
  const byId = /^\d{8,25}$/.test(handle);
  const queryProduct = async (cols: string): Promise<{ data: any; error: any }> =>
    supabase
      .from("ae_products")
      .select(cols)
      .eq(byId ? "id" : "handle", handle)
      .eq("status", "active")
      .maybeSingle();

  let { data: product, error } = await queryProduct(
    storeColumnsSupported ? EXTENDED_PRODUCT_COLUMNS : BASE_PRODUCT_COLUMNS,
  );
  if (error && (error as any).code === "42703" && storeColumnsSupported) {
    storeColumnsSupported = false;
    ({ data: product, error } = await queryProduct(BASE_PRODUCT_COLUMNS));
  }
  if (error) throw error;
  if (!product) return null;

  const normalizedCountry = country?.trim().toUpperCase() ?? "";
  const wantRegional = regionalTableSupported && /^[A-Z]{2}$/.test(normalizedCountry);

  const [skuRes, regionalRes] = await Promise.all([
    supabase
      .from("ae_product_skus")
      .select("sku_id, options, image, price_usd, compare_at_usd, stock")
      .eq("product_id", product.id),
    wantRegional
      ? supabase
          .from("ae_product_regional_prices")
          .select("min_price_usd, max_price_usd, compare_at_usd, skus, fetched_at")
          .eq("product_id", product.id)
          .eq("country", normalizedCountry)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (skuRes.error) throw skuRes.error;
  if (isMissingTableError(regionalRes.error)) {
    regionalTableSupported = false;
  }

  const baseSkus = normalizeSkus(skuRes.data ?? []);
  const baseProduct = withDerivedProductPrice(normalizeProduct(product), baseSkus);
  const regionalRow = regionalRes.data;
  const regSkuMin = Array.isArray(regionalRow?.skus)
    ? regionalRow.skus.reduce<number | null>((m: number | null, s: any) => {
        const p = posNum(s?.price_usd);
        return p !== null && (m === null || p < m) ? p : m;
      }, null)
    : null;
  const isFreshRegional = Boolean(
    regionalRow?.fetched_at &&
    Date.now() - Date.parse(regionalRow.fetched_at) < REGIONAL_FRESH_MS &&
    (posNum(regionalRow.min_price_usd) !== null || regSkuMin !== null),
  );

  if (isFreshRegional) {
    const merged = applyRegionalOverlay(baseProduct, baseSkus, regionalRow);
    return { ...merged, hasRegionalPrice: true };
  }

  return { product: baseProduct, skus: baseSkus, hasRegionalPrice: false };
}

export async function fetchLiveAeProduct(
  idOrHandle: string,
  country?: string,
  signal?: AbortSignal,
): Promise<{ product: AeProduct; skus: AeSku[] } | null> {
  if (!isSupabaseConfigured()) return null;
  const productId = extractAeProductId(idOrHandle);
  if (!productId) return null;

  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/$/, "") ?? "";
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";
  if (!supabaseUrl || !anonKey) return null;

  const supabase = await getSupabase();
  const { data: { session } } = await supabase.auth.getSession();

  const res = await fetch(`${supabaseUrl}/functions/v1/ae-product`, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: `Bearer ${session?.access_token ?? anonKey}`,
    },
    body: JSON.stringify({
      product_id: productId,
      ...(country && /^[A-Z]{2}$/i.test(country) ? { country: country.toUpperCase() } : {}),
    }),
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new Error(errBody?.error || "Could not load AliExpress product");
  }

  const data = await res.json();
  if (!data?.product?.id) return null;
  const skus = normalizeSkus(data.skus ?? []);
  return {
    product: withDerivedProductPrice(normalizeProduct(data.product), skus),
    skus,
  };
}

export async function getAeRelated(
  categoryId: string | null,
  excludeId: string,
  limit = 16,
  country?: string,
): Promise<AeCardListing[]> {
  if (!categoryId || !isSupabaseConfigured()) return [];
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from("ae_products")
    .select("id, handle, title, main_image, images, min_price_usd, compare_at_usd, rating, review_count, orders_count, category_id")
    .eq("category_id", categoryId)
    .eq("status", "active")
    .neq("id", excludeId)
    .order("orders_count", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw error;

  const rows = data ?? [];
  const regionalMap = new Map<string, any>();
  const normalizedCountry = country?.trim().toUpperCase() ?? "";
  if (rows.length > 0 && regionalTableSupported && /^[A-Z]{2}$/.test(normalizedCountry)) {
    const { data: regRows, error: regErr } = await supabase
      .from("ae_product_regional_prices")
      .select("product_id, min_price_usd, compare_at_usd, skus")
      .in("product_id", rows.map((r: any) => String(r.id)))
      .eq("country", normalizedCountry);
    if (isMissingTableError(regErr)) {
      regionalTableSupported = false;
    } else {
      for (const rr of regRows ?? []) {
        regionalMap.set(String(rr.product_id), rr);
      }
    }
  }

  const unpricedIds = rows
    .filter((p: any) => {
      const reg = regionalMap.get(String(p.id));
      return posNum(reg?.min_price_usd) === null && posNum(p.min_price_usd) === null;
    })
    .map((p: any) => String(p.id));
  const skuMinMap = new Map<string, number>();
  if (unpricedIds.length > 0) {
    const { data: skuRows } = await supabase
      .from("ae_product_skus")
      .select("product_id, price_usd")
      .in("product_id", unpricedIds)
      .gt("price_usd", 0);
    for (const sr of skuRows ?? []) {
      const pid = String(sr.product_id);
      const val = posNum(sr.price_usd);
      if (val !== null) {
        const cur = skuMinMap.get(pid);
        if (cur === undefined || val < cur) skuMinMap.set(pid, val);
      }
    }
  }

  return rows
    .map((p: any): AeCardListing | null => {
      const reg = regionalMap.get(String(p.id));
      const regSkuMin = Array.isArray(reg?.skus)
        ? (reg.skus as any[]).reduce<number | null>((m: number | null, s: any) => {
            const sp = posNum(s?.price_usd);
            return sp !== null && (m === null || sp < m) ? sp : m;
          }, null)
        : null;
      const ratingVal = toNum(p.rating);
      const reviewVal = toNum(p.review_count);
      const ordersVal = toNum(p.orders_count);
      const compareVal = posNum(reg?.compare_at_usd) ?? posNum(p.compare_at_usd);
      const minPriceVal =
        posNum(reg?.min_price_usd) ??
        posNum(p.min_price_usd) ??
        regSkuMin ??
        skuMinMap.get(String(p.id)) ??
        null;
      if (minPriceVal === null || minPriceVal <= 0) return null;
      return {
        id: p.handle ?? p.id,
        title: p.title,
        description: "",
        price: minPriceVal,
        currency: "USD",
        category: p.category_id ?? "",
        images: p.images?.length ? p.images : p.main_image ? [p.main_image] : [],
        location: "Online",
        user_id: "aliexpress",
        status: "active",
        source: "aliexpress" as const,
        originalPrice: compareVal && compareVal > 0 ? compareVal : undefined,
        soldCount: ordersVal && ordersVal > 0 ? ordersVal : undefined,
        rating: ratingVal && ratingVal > 0 ? ratingVal : undefined,
        reviewCount: reviewVal && reviewVal > 0 ? reviewVal : undefined,
      };
    })
    .filter((item): item is AeCardListing => item !== null);
}

export interface AeImportedReview {
  id: string;
  rating: number;
  comment: string;
  displayName: string;
  createdAt: string;
  countryCode?: string;
  images: string[];
  videos: string[];
  verifiedBuyer: boolean;
  verified: boolean;
  source: "imported";
}

export async function getAeProductReviews(productId: string): Promise<AeImportedReview[]> {
  if (!productId || !isSupabaseConfigured()) return [];
  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from("ae_product_reviews")
      .select("id, rating, comment, display_name, country_code, images, videos, verified, created_at")
      .eq("product_id", productId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error || !data) return [];
    return data.map((r: any) => ({
      id: String(r.id),
      rating: Number(r.rating) || 5,
      comment: String(r.comment ?? ""),
      displayName: String(r.display_name || "Verified Buyer"),
      createdAt: String(r.created_at || new Date().toISOString()),
      countryCode: typeof r.country_code === "string" ? r.country_code : undefined,
      images: Array.isArray(r.images)
        ? r.images.filter((u: unknown): u is string => typeof u === "string" && /^https?:\/\//i.test(u))
        : [],
      videos: Array.isArray(r.videos)
        ? r.videos.filter((u: unknown): u is string => typeof u === "string" && /^https?:\/\//i.test(u))
        : [],
      verifiedBuyer: Boolean(r.verified ?? true),
      verified: Boolean(r.verified ?? true),
      source: "imported" as const,
    }));
  } catch {
    return [];
  }
}

/** Gallery items: videos first, then images. */
export function aeMediaItems(p: AeProduct): AeMediaItem[] {
  const videos: AeMediaItem[] = p.videos
    .filter((v) => v?.url)
    .map((v) => ({
      type: "video",
      sources: [{ url: v.url, mimeType: /\.m3u8(\?|$)/i.test(v.url) ? "application/x-mpegURL" : "video/mp4" }],
      previewUrl: v.poster ?? undefined,
    }));
  const images: AeMediaItem[] = p.images.map((url) => ({ type: "image", url, altText: p.title }));
  return [...videos, ...images];
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function posNum(v: unknown): number | null {
  const n = toNum(v);
  return n !== null && n > 0 ? n : null;
}
