import { getCountryPreferences, setCountryPreference, initializeCountryPreferences } from "./country-preferences";
import { countryToCurrency, setCurrencyForCountry } from "./currency";
import { getSupabase, isSupabaseConfigured } from "./supabase";

export interface AliExpressProduct {
  node: {
    id: string;
    title: string;
    description: string;
    descriptionHtml: string;
    handle: string;
    productType: string;
    tags: string[];
    createdAt?: string;
    rating?: number | null;
    reviewCount?: number | null;
    ordersCount?: number | null;
    storeName?: string | null;
    storeScore?: number | null;
    storePositiveRate?: number | null;
    priceRange: {
      minVariantPrice: {
        amount: string;
        currencyCode: string;
      };
    };
    compareAtPrice?: {
      amount: string;
      currencyCode: string;
    } | null;
    images: {
      edges: Array<{
        node: {
          url: string;
          altText: string | null;
          width?: number;
          height?: number;
        };
      }>;
    };
    variants: {
      edges: Array<{
        node: {
          id: string;
          title: string;
          price: {
            amount: string;
            currencyCode: string;
          };
          availableForSale: boolean;
          selectedOptions: Array<{
            name: string;
            value: string;
          }>;
        };
      }>;
    };
    options: Array<{
      name: string;
      values: string[];
    }>;
    media?: {
      edges: Array<{
        node: {
          mediaContentType?: string;
          image?: { url: string; altText?: string | null };
          sources?: Array<{ url: string; mimeType: string }>;
          previewImage?: { url: string };
          embeddedUrl?: string;
        };
      }>;
    };
    shipping?: {
      shipTo?: string;
      shipsFrom?: string;
      method?: string;
      processingTime?: string;
      deliveryTime?: string;
      fee?: string;
    };
    importedReviews?: ImportedReview[];
  };
}

export interface ProductIndexItem {
  id: string;
  createdAt: number;
  price: number;
}

export interface AeSubcategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  fullPath: string;
  level: number | null;
  imageUrl: string | null;
}

export interface ImportedReview {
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

export type MarketEntry = { code: string; region: string; currency: string };

export const MARKET_CHANGED_EVENT = "pexly:market-changed";

const DEFAULT_COUNTRY_CODES = `
  AD AE AF AG AI AL AM AO AQ AS AT AU AW AX AZ
  BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
  CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ
  DE DJ DK DM DO DZ
  EC EE EG EH ER ES ET
  FI FJ FK FM FO FR
  GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY
  HK HM HN HR HT HU
  ID IE IL IM IN IO IQ IR IS IT
  JE JM JO JP
  KE KG KH KI KM KN KP KR KW KY KZ
  LA LB LC LI LK LR LS LT LU LV LY
  MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
  NA NC NE NF NG NI NL NO NP NR NU NZ
  OM
  PA PE PF PG PH PK PL PM PN PR PS PT PW PY
  QA
  RE RO RS RU RW
  SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
  TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
  UA UG UM US UY UZ
  VA VC VE VG VI VN VU
  WF WS
  YE YT
  ZA ZM ZW
`.trim().split(/\s+/);

function countryCodeToName(code: string): string {
  try {
    const DisplayNames = (Intl as any).DisplayNames;
    if (DisplayNames) {
      return new DisplayNames(["en"], { type: "region" }).of(code) || code;
    }
  } catch {
    // Fallback to code
  }
  return code;
}

const DEFAULT_MARKETS: MarketEntry[] = DEFAULT_COUNTRY_CODES.map((code) => ({
  code,
  region: countryCodeToName(code),
  currency: countryToCurrency(code),
}));

export function getMarketCountry(): string | undefined {
  return getCountryPreferences().delivery?.country;
}

export function setMarketCountry(countryCode: string) {
  setCountryPreference("delivery", countryCode);
}

export function formatPrice(amount: string | number, currencyCode: string) {
  const num = Number(amount);
  const safeAmount = Number.isFinite(num) ? num : 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode || "USD",
    }).format(safeAmount);
  } catch {
    return `${currencyCode || "USD"} ${safeAmount.toFixed(2)}`;
  }
}

const ALLOWED_CHECKOUT_HOST_SUFFIXES = [
  ".aliexpress.com",
  ".pexly.com",
  ".pexly.app",
];
const ALLOWED_CHECKOUT_EXACT_HOSTS = new Set([
  "aliexpress.com",
  "www.aliexpress.com",
  "pexly.com",
  "www.pexly.com",
  "pexly.app",
  "www.pexly.app",
]);

export function formatCheckoutUrl(checkoutUrl: string): string {
  if (typeof checkoutUrl !== "string" || !checkoutUrl.trim()) return "";
  try {
    const parsed = new URL(checkoutUrl.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return "";
    const host = parsed.hostname.toLowerCase();
    const allowed =
      ALLOWED_CHECKOUT_EXACT_HOSTS.has(host) ||
      ALLOWED_CHECKOUT_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
    return allowed ? parsed.href : "";
  } catch {
    return "";
  }
}

/* ───────── Supabase catalog mapping helpers ───────── */

const BASE_PRODUCT_CARD_COLUMNS =
  "id, handle, category_id, title, description_html, main_image, images, videos, options, min_price_usd, max_price_usd, compare_at_usd, rating, review_count, orders_count, ships_from, created_at";
const EXTENDED_PRODUCT_CARD_COLUMNS = `${BASE_PRODUCT_CARD_COLUMNS}, store_name, store_score, store_positive_rate`;
let storeColumnsSupported = true;
let regionalPricesSupported = true;
const isMissingColError = (err: unknown) => Boolean(err && (err as any).code === "42703");
const isMissingRegionalTable = (err: unknown) =>
  Boolean(err && ((err as any).code === "42P01" || String((err as any).message ?? "").includes("ae_product_regional_prices")));

async function loadRegionalPriceMap(productIds: string[], countryOverride?: string): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  const unique = Array.from(new Set(productIds.filter(Boolean)));
  const country = (countryOverride ?? getMarketCountry() ?? "").trim().toUpperCase();
  if (!regionalPricesSupported || unique.length === 0 || !/^[A-Z]{2}$/.test(country) || !isSupabaseConfigured()) {
    return map;
  }
  const supabase = await getSupabase();
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const { data, error } = await supabase
      .from("ae_product_regional_prices")
      .select("product_id, min_price_usd, max_price_usd, compare_at_usd, skus")
      .in("product_id", batch)
      .eq("country", country);
    if (isMissingRegionalTable(error)) {
      regionalPricesSupported = false;
      return map;
    }
    if (!error && data) {
      for (const row of data) {
        map.set(String(row.product_id), row);
      }
    }
  }
  return map;
}

function posNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function minPosFromSkus(skus: any): { min: number | null; max: number | null; compare: number | null } {
  if (!Array.isArray(skus) || skus.length === 0) return { min: null, max: null, compare: null };
  let min: number | null = null;
  let max: number | null = null;
  let compare: number | null = null;
  for (const s of skus) {
    const p = posNum(s?.price_usd);
    if (p !== null) {
      if (min === null || p < min) min = p;
      if (max === null || p > max) max = p;
    }
    const c = posNum(s?.compare_at_usd);
    if (c !== null && (compare === null || c > compare)) compare = c;
  }
  return { min, max, compare };
}

function withRegionalPrices(row: any, regional: any): any {
  const regSkuStats = minPosFromSkus(regional?.skus);
  const nextMin = posNum(regional?.min_price_usd) ?? posNum(row.min_price_usd) ?? regSkuStats.min;
  const nextMax = posNum(regional?.max_price_usd) ?? posNum(row.max_price_usd) ?? regSkuStats.max;
  const nextCompare = posNum(regional?.compare_at_usd) ?? posNum(row.compare_at_usd) ?? regSkuStats.compare;
  return {
    ...row,
    min_price_usd: nextMin ?? row.min_price_usd,
    max_price_usd: nextMax ?? row.max_price_usd,
    compare_at_usd: nextCompare ?? row.compare_at_usd,
  };
}

async function loadMissingSkuMap(rows: any[], regionalMap: Map<string, any>): Promise<Map<string, AeSkuRow[]>> {
  const skuMap = new Map<string, AeSkuRow[]>();
  const unpricedIds = rows
    .filter((r) => {
      const merged = withRegionalPrices(r, regionalMap.get(String(r.id)));
      return posNum(merged.min_price_usd) === null;
    })
    .map((r) => String(r.id))
    .filter(Boolean);
  if (unpricedIds.length === 0 || !isSupabaseConfigured()) return skuMap;

  const supabase = await getSupabase();
  for (let i = 0; i < unpricedIds.length; i += 100) {
    const batch = unpricedIds.slice(i, i + 100);
    const { data, error } = await supabase
      .from("ae_product_skus")
      .select("product_id, sku_id, options, image, price_usd, stock")
      .in("product_id", batch)
      .gt("price_usd", 0);
    if (!error && data) {
      for (const s of data as AeSkuRow[]) {
        const pid = String(s.product_id);
        const list = skuMap.get(pid);
        if (list) list.push(s);
        else skuMap.set(pid, [s]);
      }
    }
  }
  return skuMap;
}

function mergeRegionalSkus(skus: AeSkuRow[], regional: any): AeSkuRow[] {
  if (!regional || !Array.isArray(regional.skus)) return skus;
  const skuMap = new Map<string, any>();
  for (const s of regional.skus) {
    if (s?.sku_id) skuMap.set(String(s.sku_id), s);
  }
  return skus.map((s) => {
    const r = skuMap.get(String(s.sku_id));
    if (!r) return s;
    return {
      ...s,
      price_usd: posNum(r.price_usd) ?? s.price_usd,
      stock: typeof r.stock === "number" ? r.stock : s.stock,
    };
  });
}

interface AeCategoryRow {
  id: string;
  parent_id: string | null;
  name: string;
  full_path: string | null;
  level: number | null;
  image_url: string | null;
  description: string | null;
}

interface AeSkuRow {
  product_id: string;
  sku_id: string;
  options: Record<string, string> | null;
  image: string | null;
  price_usd: number | string | null;
  stock: number | null;
}

function slugifyHandle(text: string, id: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug ? `${slug}-${id}` : id;
}

function extractCategoryId(handle: string): string {
  const m = /-([0-9]+)$/.exec(handle.trim());
  return m ? m[1] : handle.trim();
}

function sanitizeFilterToken(raw: string): string {
  return raw.replace(/[,()%_*\\"']/g, " ").replace(/\s+/g, " ").trim();
}

function categoryMetaForProduct(
  fullPath: string | null | undefined,
  collectionPath?: string | null,
): { productType: string; tags: string[] } {
  if (!fullPath) return { productType: "", tags: [] };
  const parts = fullPath.split(" > ").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return { productType: "", tags: [] };

  if (collectionPath) {
    const colParts = collectionPath.split(" > ").map((s) => s.trim()).filter(Boolean);
    const subParts = parts.slice(colParts.length);
    if (subParts.length >= 2) {
      return { productType: subParts[0], tags: [subParts[subParts.length - 1]] };
    }
    if (subParts.length === 1) {
      return { productType: subParts[0], tags: [] };
    }
    return { productType: colParts[colParts.length - 1] || parts[0], tags: [] };
  }

  const productType = parts[1] ?? parts[0] ?? "";
  const tags = parts.length >= 3 ? [parts[parts.length - 1]] : parts.length === 2 ? [parts[1]] : [];
  return { productType, tags };
}

function mapAeRowToProduct(
  row: any,
  categoryPaths: Map<string, string>,
  skus: AeSkuRow[] = [],
  collectionPath?: string | null,
): AliExpressProduct {
  const fullPath = row.category_id ? categoryPaths.get(String(row.category_id)) : undefined;
  const { productType, tags } = categoryMetaForProduct(fullPath, collectionPath);

  const imageList: string[] = Array.isArray(row.images) && row.images.length > 0
    ? row.images.filter((u: unknown): u is string => typeof u === "string" && u.length > 0)
    : typeof row.main_image === "string" && row.main_image.length > 0
      ? [row.main_image]
      : [];

  const videos: Array<{ url: string; poster?: string | null }> = Array.isArray(row.videos) ? row.videos : [];
  const options: Array<{ name: string; values: string[] }> = Array.isArray(row.options)
    ? row.options
        .map((o: any) => ({
          name: String(o?.name || ""),
          values: Array.isArray(o?.values)
            ? o.values.map((v: any) => String(v?.name ?? v ?? "")).filter(Boolean)
            : [],
        }))
        .filter((o: any) => o.name && o.values.length > 0)
    : [];

  const minSkuPrice = skus.reduce<number | null>((min, sku) => {
    const p = posNum(sku.price_usd);
    return p !== null && (min === null || p < min) ? p : min;
  }, null);
  const basePrice = posNum(row.min_price_usd) ?? minSkuPrice ?? 0;
  const priceStr = basePrice.toFixed(2);
  const compareVal = posNum(row.compare_at_usd) ?? 0;
  const compareAtPrice =
    compareVal > 0 && compareVal > basePrice
      ? { amount: compareVal.toFixed(2), currencyCode: "USD" }
      : null;

  const variants = skus.length > 0
    ? skus.map((sku) => ({
        node: {
          id: String(sku.sku_id),
          title: Object.values(sku.options ?? {}).join(" / ") || "Default Title",
          price: {
            amount: String((posNum(sku.price_usd) ?? basePrice).toFixed(2)),
            currencyCode: "USD",
          },
          availableForSale: Number(sku.stock ?? 0) > 0,
          selectedOptions: Object.entries(sku.options ?? {}).map(([name, value]) => ({
            name,
            value: String(value),
          })),
        },
      }))
    : [
        {
          node: {
            id: String(row.id),
            title: "Default Title",
            price: { amount: priceStr, currencyCode: "USD" },
            availableForSale: true,
            selectedOptions: [],
          },
        },
      ];

  const mediaEdges = [
    ...videos
      .filter((v) => v?.url)
      .map((v) => ({
        node: {
          mediaContentType: "VIDEO",
          sources: [{
            url: v.url,
            mimeType: /\.m3u8(\?|$)/i.test(v.url) ? "application/x-mpegURL" : "video/mp4",
          }],
          previewImage: v.poster ? { url: v.poster } : undefined,
        },
      })),
    ...imageList.map((url) => ({
      node: {
        mediaContentType: "IMAGE",
        image: { url, altText: row.title ?? null },
      },
    })),
  ];

  const handle = typeof row.handle === "string" && row.handle.trim()
    ? row.handle.trim()
    : String(row.id);

  return {
    node: {
      id: String(row.id),
      title: String(row.title ?? ""),
      description: String(row.description_html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      descriptionHtml: String(row.description_html ?? ""),
      handle,
      productType,
      tags,
      createdAt: row.created_at ?? undefined,
      rating:
        row.rating !== null && row.rating !== undefined && Number.isFinite(Number(row.rating)) && Number(row.rating) > 0
          ? Number(row.rating)
          : null,
      reviewCount:
        row.review_count !== null && row.review_count !== undefined && Number.isFinite(Number(row.review_count)) && Number(row.review_count) > 0
          ? Number(row.review_count)
          : null,
      ordersCount:
        row.orders_count !== null && row.orders_count !== undefined && Number.isFinite(Number(row.orders_count)) && Number(row.orders_count) > 0
          ? Number(row.orders_count)
          : null,
      storeName: typeof row.store_name === "string" && row.store_name.trim() ? row.store_name.trim() : null,
      storeScore:
        row.store_score !== null && row.store_score !== undefined && Number.isFinite(Number(row.store_score)) && Number(row.store_score) > 0
          ? Number(row.store_score)
          : null,
      storePositiveRate:
        row.store_positive_rate !== null && row.store_positive_rate !== undefined && Number.isFinite(Number(row.store_positive_rate)) && Number(row.store_positive_rate) > 0
          ? Number(row.store_positive_rate)
          : null,
      priceRange: {
        minVariantPrice: {
          amount: priceStr,
          currencyCode: "USD",
        },
      },
      compareAtPrice,
      images: {
        edges: imageList.map((url) => ({
          node: { url, altText: row.title ?? null },
        })),
      },
      variants: { edges: variants },
      options,
      media: mediaEdges.length > 0 ? { edges: mediaEdges } : undefined,
      shipping: {
        shipTo: "Worldwide",
        shipsFrom: row.ships_from || "China",
        method: "Pexly Standard Shipping",
        processingTime: "1–3 business days",
        deliveryTime: "7–20 business days",
        fee: "Calculated at checkout",
      },
    },
  };
}

async function loadCategoryPathMap(categoryIds: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(categoryIds.filter(Boolean)));
  const map = new Map<string, string>();
  if (unique.length === 0 || !isSupabaseConfigured()) return map;
  const supabase = await getSupabase();
  const { data } = await supabase
    .from("ae_categories")
    .select("id, full_path, name")
    .in("id", unique);
  for (const row of data ?? []) {
    map.set(String(row.id), String(row.full_path || row.name || ""));
  }
  return map;
}

async function findMatchingCategoryIds(token: string): Promise<string[]> {
  if (!token || !isSupabaseConfigured()) return [];
  const supabase = await getSupabase();
  const { data } = await supabase
    .from("ae_categories")
    .select("id")
    .eq("visible", true)
    .ilike("full_path", `%${token}%`)
    .limit(120);
  return (data ?? []).map((r: any) => String(r.id));
}

export const aliexpressService = {
  async getAvailableCountries(): Promise<MarketEntry[]> {
    return DEFAULT_MARKETS;
  },

  async changeDeliveryCountry(country: string) {
    const normalized = country.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(normalized)) {
      throw new Error("Invalid delivery country code.");
    }
    window.dispatchEvent(new CustomEvent("pexly:cart-localizing", { detail: { busy: true } }));
    try {
      setCurrencyForCountry(normalized);
      setMarketCountry(normalized);
    } finally {
      window.dispatchEvent(new CustomEvent("pexly:cart-localizing", { detail: { busy: false } }));
    }
  },

  async getProducts(first: number = 250, after?: string, query?: string): Promise<{
    products: AliExpressProduct[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  }> {
    await initializeCountryPreferences();
    if (!isSupabaseConfigured()) {
      return { products: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }

    const offset = after ? Math.max(0, Number.parseInt(after, 10) || 0) : 0;
    const limit = Math.min(250, Math.max(1, first));
    const supabase = await getSupabase();

    const safeQuery = query ? sanitizeFilterToken(query) : "";
    const catIds = safeQuery ? await findMatchingCategoryIds(safeQuery) : [];
    const buildReq = async (cols: string): Promise<{ data: any[] | null; error: any }> => {
      let req = supabase
        .from("ae_products")
        .select(cols)
        .eq("status", "active")
        .order("orders_count", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .range(offset, offset + limit);
      if (safeQuery) {
        const clauses = [`title.ilike.%${safeQuery}%`];
        if (catIds.length > 0) {
          clauses.push(`category_id.in.(${catIds.join(",")})`);
        }
        req = req.or(clauses.join(","));
      }
      return req;
    };

    let { data, error } = await buildReq(
      storeColumnsSupported ? EXTENDED_PRODUCT_CARD_COLUMNS : BASE_PRODUCT_CARD_COLUMNS,
    );
    if (isMissingColError(error) && storeColumnsSupported) {
      storeColumnsSupported = false;
      ({ data, error } = await buildReq(BASE_PRODUCT_CARD_COLUMNS));
    }
    if (error) throw error;

    const rows = data ?? [];
    const hasNextPage = rows.length > limit;
    const sliced = hasNextPage ? rows.slice(0, limit) : rows;
    const [categoryMap, regionalMap] = await Promise.all([
      loadCategoryPathMap(sliced.map((r: any) => String(r.category_id || ""))),
      loadRegionalPriceMap(sliced.map((r: any) => String(r.id || ""))),
    ]);
    const fallbackSkuMap = await loadMissingSkuMap(sliced, regionalMap);

    return {
      products: sliced.map((r: any) => {
        const reg = regionalMap.get(String(r.id));
        const skus = mergeRegionalSkus(fallbackSkuMap.get(String(r.id)) ?? [], reg);
        return mapAeRowToProduct(withRegionalPrices(r, reg), categoryMap, skus);
      }),
      pageInfo: {
        hasNextPage,
        endCursor: hasNextPage ? String(offset + limit) : null,
      },
    };
  },

  async getProductIndex(first: number = 250, after?: string, query?: string): Promise<{
    items: ProductIndexItem[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  }> {
    await initializeCountryPreferences();
    if (!isSupabaseConfigured()) {
      return { items: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }

    const offset = after ? Math.max(0, Number.parseInt(after, 10) || 0) : 0;
    const limit = Math.min(250, Math.max(1, first));
    const supabase = await getSupabase();

    let req = supabase
      .from("ae_products")
      .select("id, min_price_usd, created_at")
      .eq("status", "active")
      .order("orders_count", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit);

    const safeQuery = query ? sanitizeFilterToken(query) : "";
    if (safeQuery) {
      const catIds = await findMatchingCategoryIds(safeQuery);
      const clauses = [`title.ilike.%${safeQuery}%`];
      if (catIds.length > 0) {
        clauses.push(`category_id.in.(${catIds.join(",")})`);
      }
      req = req.or(clauses.join(","));
    }

    const { data, error } = await req;
    if (error) throw error;

    const rows = data ?? [];
    const hasNextPage = rows.length > limit;
    const sliced = hasNextPage ? rows.slice(0, limit) : rows;
    const regionalMap = await loadRegionalPriceMap(sliced.map((r: any) => String(r.id || "")));
    const fallbackSkuMap = await loadMissingSkuMap(sliced, regionalMap);

    return {
      items: sliced.map((r: any) => {
        const reg = regionalMap.get(String(r.id));
        const regSkuStats = minPosFromSkus(reg?.skus);
        const skuStats = minPosFromSkus(fallbackSkuMap.get(String(r.id)));
        return {
          id: String(r.id),
          createdAt: r.created_at ? Date.parse(r.created_at) || 0 : 0,
          price: posNum(reg?.min_price_usd) ?? posNum(r.min_price_usd) ?? regSkuStats.min ?? skuStats.min ?? 0,
        };
      }),
      pageInfo: {
        hasNextPage,
        endCursor: hasNextPage ? String(offset + limit) : null,
      },
    };
  },

  async getProductCards(ids: string[]): Promise<AliExpressProduct[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0 || !isSupabaseConfigured()) return [];
    const supabase = await getSupabase();
    const allRows: any[] = [];

    for (let i = 0; i < unique.length; i += 100) {
      const batch = unique.slice(i, i + 100);
      const runBatch = async (cols: string): Promise<{ data: any[] | null; error: any }> =>
        supabase
          .from("ae_products")
          .select(cols)
          .in("id", batch)
          .eq("status", "active");
      let { data, error } = await runBatch(
        storeColumnsSupported ? EXTENDED_PRODUCT_CARD_COLUMNS : BASE_PRODUCT_CARD_COLUMNS,
      );
      if (isMissingColError(error) && storeColumnsSupported) {
        storeColumnsSupported = false;
        ({ data, error } = await runBatch(BASE_PRODUCT_CARD_COLUMNS));
      }
      if (error) throw error;
      if (data) allRows.push(...data);
    }

    const [categoryMap, regionalMap] = await Promise.all([
      loadCategoryPathMap(allRows.map((r) => String(r.category_id || ""))),
      loadRegionalPriceMap(allRows.map((r) => String(r.id || ""))),
    ]);
    const fallbackSkuMap = await loadMissingSkuMap(allRows, regionalMap);
    return allRows.map((r) => {
      const reg = regionalMap.get(String(r.id));
      const skus = mergeRegionalSkus(fallbackSkuMap.get(String(r.id)) ?? [], reg);
      return mapAeRowToProduct(withRegionalPrices(r, reg), categoryMap, skus);
    });
  },

  async getProductTypes(first: number = 250): Promise<string[]> {
    if (!isSupabaseConfigured()) return [];
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from("ae_categories")
      .select("name, level")
      .eq("visible", true)
      .in("level", [1, 2])
      .order("name")
      .limit(first);
    if (error) return [];
    return Array.from(new Set((data ?? []).map((r: any) => String(r.name)).filter(Boolean)));
  },

  async getCollections(first: number = 50, after?: string): Promise<{
    collections: Array<{ node: any }>;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  }> {
    if (!isSupabaseConfigured()) {
      return { collections: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }
    const offset = after ? Math.max(0, Number.parseInt(after, 10) || 0) : 0;
    const limit = Math.min(100, Math.max(1, first));
    const supabase = await getSupabase();

    const { data: countsData } = await supabase
      .from("ae_category_product_counts")
      .select("id, product_count");
    const countMap = new Map<string, number>();
    for (const row of countsData ?? []) {
      countMap.set(String(row.id), Number(row.product_count ?? 0));
    }

    const { data, error } = await supabase
      .from("ae_categories")
      .select("id, parent_id, name, full_path, level, image_url, description")
      .eq("visible", true)
      .or("level.eq.1,and(level.is.null,parent_id.is.null)")
      .order("name")
      .range(offset, offset + limit);

    if (error) throw error;
    const rows = (data ?? []) as AeCategoryRow[];
    const hasNextPage = rows.length > limit;
    const sliced = (hasNextPage ? rows.slice(0, limit) : rows).slice().sort((a, b) => {
      const ca = countMap.get(String(a.id)) ?? 0;
      const cb = countMap.get(String(b.id)) ?? 0;
      if ((cb > 0) !== (ca > 0)) return cb > 0 ? 1 : -1;
      if (cb !== ca) return cb - ca;
      return a.name.localeCompare(b.name);
    });

    return {
      collections: sliced.map((c) => ({
        node: {
          id: String(c.id),
          title: c.name,
          handle: slugifyHandle(c.name, String(c.id)),
          description: c.description ?? undefined,
          image: c.image_url ? { url: c.image_url, altText: c.name } : null,
        },
      })),
      pageInfo: {
        hasNextPage,
        endCursor: hasNextPage ? String(offset + limit) : null,
      },
    };
  },

  async getCollectionProductTypes(handle: string, first: number = 250): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>();
    const res = await this.getCollectionProducts(handle, first);
    for (const edge of res.products) {
      const pt = edge.node.productType || "Products";
      if (!out.has(pt)) out.set(pt, new Set());
      for (const tag of edge.node.tags) out.get(pt)!.add(tag);
    }
    return out;
  },

  async getCollectionProducts(
    handle: string,
    first: number = 250,
    after?: string,
    productType?: string,
    tag?: string,
  ): Promise<{
    collection: { id: string; title: string; handle: string; description?: string; image?: any } | null;
    subcategories: AeSubcategoryNode[];
    products: AliExpressProduct[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  }> {
    if (!isSupabaseConfigured()) {
      return { collection: null, subcategories: [], products: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }

    const supabase = await getSupabase();
    const catId = extractCategoryId(handle);

    let { data: catRow } = await supabase
      .from("ae_categories")
      .select("id, parent_id, name, full_path, level, image_url, description")
      .eq("id", catId)
      .eq("visible", true)
      .maybeSingle();

    if (!catRow) {
      const cleanName = sanitizeFilterToken(handle.replace(/-/g, " "));
      if (cleanName) {
        const { data: fallbackRow } = await supabase
          .from("ae_categories")
          .select("id, parent_id, name, full_path, level, image_url, description")
          .eq("visible", true)
          .ilike("name", cleanName)
          .limit(1)
          .maybeSingle();
        catRow = fallbackRow;
      }
    }

    if (!catRow) {
      return { collection: null, subcategories: [], products: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }

    const collectionPath = catRow.full_path || catRow.name;
    const quotedPath = collectionPath.replace(/"/g, '\\"');
    const quotedCatId = String(catRow.id).replace(/"/g, '\\"');
    const { data: descendants } = await supabase
      .from("ae_categories")
      .select("id, parent_id, full_path, name, level, image_url")
      .eq("visible", true)
      .or(`id.eq."${quotedCatId}",full_path.eq."${quotedPath}",full_path.like."${quotedPath} > %"`);

    const categoryMap = new Map<string, string>();
    categoryMap.set(String(catRow.id), collectionPath);
    const subcategories: AeSubcategoryNode[] = [];
    for (const d of descendants ?? []) {
      const idStr = String(d.id);
      const pathStr = String(d.full_path || d.name || "");
      categoryMap.set(idStr, pathStr);
      if (idStr !== String(catRow.id)) {
        subcategories.push({
          id: idStr,
          parentId: d.parent_id ? String(d.parent_id) : null,
          name: String(d.name || ""),
          fullPath: pathStr,
          level: d.level !== null && d.level !== undefined ? Number(d.level) : null,
          imageUrl: d.image_url ? String(d.image_url) : null,
        });
      }
    }

    const catIds = Array.from(categoryMap.keys());
    const offset = after ? Math.max(0, Number.parseInt(after, 10) || 0) : 0;
    const limit = Math.min(250, Math.max(1, first));

    const runColQuery = async (cols: string): Promise<{ data: any[] | null; error: any }> =>
      supabase
        .from("ae_products")
        .select(cols)
        .eq("status", "active")
        .in("category_id", catIds)
        .order("orders_count", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .range(offset, offset + limit);

    let { data: prodRows, error } = await runColQuery(
      storeColumnsSupported ? EXTENDED_PRODUCT_CARD_COLUMNS : BASE_PRODUCT_CARD_COLUMNS,
    );
    if (isMissingColError(error) && storeColumnsSupported) {
      storeColumnsSupported = false;
      ({ data: prodRows, error } = await runColQuery(BASE_PRODUCT_CARD_COLUMNS));
    }

    if (error) throw error;
    const rows = prodRows ?? [];
    const hasNextPage = rows.length > limit;
    const sliced = hasNextPage ? rows.slice(0, limit) : rows;
    const regionalMap = await loadRegionalPriceMap(sliced.map((r: any) => String(r.id || "")));
    const fallbackSkuMap = await loadMissingSkuMap(sliced, regionalMap);

    let mapped = sliced.map((r: any) => {
      const reg = regionalMap.get(String(r.id));
      const skus = mergeRegionalSkus(fallbackSkuMap.get(String(r.id)) ?? [], reg);
      return mapAeRowToProduct(
        withRegionalPrices(r, reg),
        categoryMap,
        skus,
        collectionPath,
      );
    });
    if (productType) {
      const targetType = productType.trim().toLocaleLowerCase();
      mapped = mapped.filter((p) => (p.node.productType || "").toLocaleLowerCase() === targetType);
    }
    if (tag) {
      const targetTag = tag.trim().toLocaleLowerCase();
      mapped = mapped.filter((p) => p.node.tags.some((t) => t.toLocaleLowerCase() === targetTag));
    }

    return {
      collection: {
        id: String(catRow.id),
        title: catRow.name,
        handle: slugifyHandle(catRow.name, String(catRow.id)),
        description: catRow.description ?? undefined,
        image: catRow.image_url ? { url: catRow.image_url, altText: catRow.name } : null,
      },
      subcategories,
      products: mapped,
      pageInfo: {
        hasNextPage,
        endCursor: hasNextPage ? String(offset + limit) : null,
      },
    };
  },

  async getProductByHandle(handle: string): Promise<AliExpressProduct["node"] | null> {
    if (!isSupabaseConfigured() || !handle.trim()) return null;
    const supabase = await getSupabase();
    const trimmed = handle.trim();
    const byId = /^\d{8,25}$/.test(trimmed);

    const runSingle = async (cols: string): Promise<{ data: any; error: any }> =>
      supabase
        .from("ae_products")
        .select(cols)
        .eq(byId ? "id" : "handle", trimmed)
        .eq("status", "active")
        .maybeSingle();

    let { data: product, error } = await runSingle(
      storeColumnsSupported ? EXTENDED_PRODUCT_CARD_COLUMNS : BASE_PRODUCT_CARD_COLUMNS,
    );
    if (isMissingColError(error) && storeColumnsSupported) {
      storeColumnsSupported = false;
      ({ data: product, error } = await runSingle(BASE_PRODUCT_CARD_COLUMNS));
    }
    if (error) throw error;
    if (!product) return null;

    const [{ data: skus }, categoryMap, regionalMap] = await Promise.all([
      supabase
        .from("ae_product_skus")
        .select("product_id, sku_id, options, image, price_usd, stock")
        .eq("product_id", product.id),
      loadCategoryPathMap(product.category_id ? [String(product.category_id)] : []),
      loadRegionalPriceMap([String(product.id)]),
    ]);

    const reg = regionalMap.get(String(product.id));
    return mapAeRowToProduct(
      withRegionalPrices(product, reg),
      categoryMap,
      mergeRegionalSkus((skus ?? []) as AeSkuRow[], reg),
    ).node;
  },

  async searchLiveProducts(
    query: string,
    page: number = 1,
    signal?: AbortSignal,
  ): Promise<{ products: AliExpressProduct[]; hasMore: boolean }> {
    const trimmed = query.trim().slice(0, 120);
    if (trimmed.length < 2 || !isSupabaseConfigured()) {
      return { products: [], hasMore: false };
    }

    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/$/, "") ?? "";
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";
    if (!supabaseUrl || !anonKey) {
      return { products: [], hasMore: false };
    }

    const supabase = await getSupabase();
    const { data: { session } } = await supabase.auth.getSession();
    const country = getMarketCountry() || "NG";

    const res = await fetch(`${supabaseUrl}/functions/v1/ae-search`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${session?.access_token ?? anonKey}`,
      },
      body: JSON.stringify({ query: trimmed, page, country }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.error || "Live AliExpress search is temporarily unavailable.");
    }

    const data = await res.json();
    const items: any[] = Array.isArray(data?.items) ? data.items : [];
    const emptyMap = new Map<string, string>();
    const products = items
      .filter((it) => it?.id && it?.main_image && it?.min_price_usd !== null)
      .map((it) =>
        mapAeRowToProduct(
          {
            id: String(it.id),
            handle: String(it.handle || it.id),
            title: String(it.title || `Product ${it.id}`),
            description_html: "",
            main_image: String(it.main_image),
            images: [String(it.main_image)],
            videos: [],
            options: [],
            min_price_usd: Number(it.min_price_usd),
            compare_at_usd: it.compare_at_usd ?? null,
            orders_count: it.orders_count ?? null,
            rating: it.rating ?? null,
            review_count: it.review_count ?? null,
            ships_from: "China",
          },
          emptyMap,
        ),
      );

    return {
      products,
      hasMore: Boolean(data?.hasMore),
    };
  },
};
