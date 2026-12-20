import { useState, useEffect, useRef, useMemo, type ReactNode } from "react";
import { useParams, useLocation } from "wouter";
import { useHead } from "@unhead/react";
import { useSchema, createProductSchema } from "@/hooks/use-schema";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import parse, { domToReact } from "html-react-parser";
import {
  ShoppingCart,
  Star,
  Package,
  Store,
  Loader2,
  Share2,
  Heart,
  PlayCircle,
  Flag,
  Minus,
  Plus,
  ChevronRight,
} from "@/lib/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { MARKET_CHANGED_EVENT, aliexpressService, getMarketCountry, type ImportedReview } from "@/lib/aliexpress-service";
import { fetchLiveAeProduct, getAeProductByHandle, getAeProductReviews, getAeRelated, isAeHandle, aeMediaItems, type AeProduct, type AeSku } from "@/lib/aliexpress-catalog";
import { useCurrency } from "@/lib/currency";
import { openCartCheckout, shopCartOrder } from "@/lib/cart-checkout";
import { sanitizeProductHtml, sanitizeImageUrl, sanitizeEmbedUrl } from "@/lib/sanitize";
import { devLog } from "@/lib/dev-logger";
import { useCart } from "@/hooks/use-shop-cart";
import { useAuth } from "@/lib/auth-context";
import { toast } from "sonner";
import { CartSheet } from "@/components/shop/CartSheet";
import { ShippingEstimator } from "@/components/shop/ShippingEstimator";
import { ReviewSection } from "@/components/shop/ReviewSection";
import { ShopItemCard } from "@/components/shop/ShopItemCard";
import type { ShippingInfo } from "@/components/shop/shipping-types";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

/** Strip <img> tags, boilerplate labels, and any fixed-width/nowrap styling that
 *  breaks mobile layout. */
function stripImgTags(html: string): string {
  return html
    .replace(/<img\b[^>]*\/?>/gi, "")
    .replace(/<(p|div|span)[^>]*>\s*(?:<(?:strong|b|em|u)[^>]*>)?\s*Product\s+Image\s*:?\s*(?:<\/(?:strong|b|em|u)>)?\s*<\/\1>/gi, "")
    .replace(/(<br\s*\/?>\s*){3,}/gi, "<br /><br />")
    .replace(/(<p[^>]*>\s*<\/p>\s*){3,}/gi, "<p></p>")
    .replace(/\s(?:width|height)=["']?\d+(?:px)?["']?/gi, "")
    .replace(/\b(?:min-)?(?:width|height)\s*:\s*\d+(?:px|pt)\s*;?/gi, "")
    .replace(/white-space\s*:\s*nowrap\s*;?/gi, "");
}

interface SpecRow {
  label: string;
  value: string;
}

function htmlToText(html: string): string {
  if (typeof DOMParser === "undefined") return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

const SPEC_LINE_RE = /^([^:：]{2,40}?)\s*[:：]\s*(.+)$/;
const SPEC_HEADING_RE = /^(product\s+)?specifications?\s*:?$/i;

function isSpecLine(text: string): SpecRow | null {
  const m = SPEC_LINE_RE.exec(text);
  if (!m) return null;
  const label = m[1].trim();
  const value = m[2].trim();
  if (!label || !value) return null;
  if (/https?|www\./i.test(label)) return null;
  if (label.split(/\s+/).length > 6) return null;
  if (value.length > 300) return null;
  return { label, value };
}

function splitSpecs(html: string): { descriptionHtml: string; specs: SpecRow[] } {
  if (!html || typeof DOMParser === "undefined") return { descriptionHtml: html || "", specs: [] };

  const specs: SpecRow[] = [];

  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.body.querySelectorAll("table").forEach((table) => {
    const rows: SpecRow[] = [];
    table.querySelectorAll("tr").forEach((tr) => {
      const cells = Array.from(tr.children).filter((c) => /^(td|th)$/i.test(c.tagName));
      if (cells.length < 2) return;
      const label = (cells[0].textContent || "").replace(/\s+/g, " ").trim().replace(/[:：]\s*$/, "");
      const value = cells.slice(1).map((c) => (c.textContent || "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
      if (label && value) rows.push({ label, value });
    });
    if (rows.length >= 1) {
      specs.push(...rows);
      table.remove();
    } else if (!(table.textContent || "").trim()) {
      table.remove();
    }
  });
  let working = doc.body.innerHTML;

  const tokens = working.split(/(<br\s*\/?>|<\/?(?:p|li|div|h[1-6]|ul|ol|tr|td|th)\b[^>]*>|\r?\n)/i);
  const segInfo: { idx: number; text: string; spec: SpecRow | null }[] = [];
  for (let i = 0; i < tokens.length; i += 2) {
    const text = htmlToText(tokens[i]);
    segInfo.push({ idx: i, text, spec: text ? isSpecLine(text) : null });
  }

  const removeIdx = new Set<number>();
  let run: typeof segInfo = [];
  const flush = () => {
    if (run.length >= 3) {
      run.forEach((r) => {
        specs.push(r.spec as SpecRow);
        removeIdx.add(r.idx);
      });
    }
    run = [];
  };
  for (const seg of segInfo) {
    if (!seg.text) continue;
    if (seg.spec) run.push(seg);
    else flush();
  }
  flush();

  if (specs.length > 0) {
    segInfo.forEach((seg) => {
      if (SPEC_HEADING_RE.test(seg.text)) removeIdx.add(seg.idx);
    });
  }

  removeIdx.forEach((i) => { tokens[i] = ""; });
  working = tokens.join("");

  for (let pass = 0; pass < 3; pass += 1) {
    working = working.replace(/<(p|div|li|span|strong|b|em|u|ul|ol|h[1-6])\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>/gi, "");
  }
  working = working.replace(/(<br\s*\/?>\s*){2,}/gi, "<br />").trim();

  return { descriptionHtml: working, specs };
}

const descriptionParseOptions = {
  replace: (domNode: any) => {
    if (domNode.type === "tag" && domNode.name === "table") {
      return (
        <div className="not-prose my-3 overflow-x-auto">
          <table className="w-full table-fixed border-collapse [&_td]:whitespace-normal [&_td]:break-words [&_td]:py-2 [&_td]:pr-3 [&_td]:align-top [&_tr]:border-b [&_tr]:border-border/60">
            {domToReact(domNode.children as any, descriptionParseOptions)}
          </table>
        </div>
      );
    }
  },
};

function FadeCollapse({
  children,
  tall = false,
}: {
  children: ReactNode;
  tall?: boolean;
}) {
  const collapsedHeight = tall ? 288 : 224;
  const collapsedClass = tall ? "max-h-72" : "max-h-56";
  const innerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => setOverflowing(el.scrollHeight > collapsedHeight + 24);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsedHeight, children]);

  const collapsed = overflowing && !expanded;

  return (
    <div>
      <div className={`relative overflow-hidden ${collapsed ? collapsedClass : ""}`}>
        <div ref={innerRef}>{children}</div>
        {collapsed && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background via-background/80 to-transparent"
          />
        )}
        {collapsed && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="absolute inset-x-0 bottom-0 py-2 text-center text-sm font-semibold text-blue-600 dark:text-blue-400"
          >
            View All
          </button>
        )}
      </div>
      {overflowing && expanded && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="mt-2 w-full py-2 text-center text-sm font-semibold text-blue-600 dark:text-blue-400"
        >
          View Less
        </button>
      )}
    </div>
  );
}

function InfoSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-border/60">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between py-4 text-left"
      >
        <span className="text-lg font-bold text-foreground">{title}</span>
        <ChevronRight
          className={`h-5 w-5 text-foreground transition-transform ${open ? "-rotate-90" : "rotate-90"}`}
        />
      </button>
      {open && <div className="pb-4">{children}</div>}
    </div>
  );
}

function ProductInfoSections({ html }: { html?: string }) {
  const { descriptionHtml, specs } = useMemo(
    () => splitSpecs(sanitizeProductHtml(stripImgTags(html || ""))),
    [html],
  );
  const hasDescription = useMemo(() => htmlToText(descriptionHtml).length > 0, [descriptionHtml]);
  const hasSpecs = specs.length > 0;

  const [descOpen, setDescOpen] = useState(true);
  const [specsOpen, setSpecsOpen] = useState(true);

  if (!hasDescription && !hasSpecs) {
    return <p className="text-sm text-muted-foreground">No description provided for this item.</p>;
  }

  return (
    <div>
      {hasDescription && (
        <InfoSection title="Description" open={descOpen} onToggle={() => setDescOpen((v) => !v)}>
          <div className="text-sm text-muted-foreground leading-relaxed prose prose-sm max-w-none prose-headings:text-foreground prose-strong:text-foreground overflow-x-auto [&_*]:!max-w-full [&_*]:!box-border [&_p]:!whitespace-normal [&_div]:!whitespace-normal [&_p]:!my-3">
            <FadeCollapse>{parse(descriptionHtml, descriptionParseOptions)}</FadeCollapse>
          </div>
        </InfoSection>
      )}
      {hasSpecs && (
        <InfoSection title="Specifications" open={specsOpen} onToggle={() => setSpecsOpen((v) => !v)}>
          <FadeCollapse tall>
            <dl>
              {specs.map((row, i) => (
                <div key={`${row.label}-${i}`} className="py-3 border-b border-border/60 last:border-b-0">
                  <dt className="text-sm text-muted-foreground">{row.label}</dt>
                  <dd className="mt-0.5 text-base text-foreground break-words">{row.value}</dd>
                </div>
              ))}
            </dl>
          </FadeCollapse>
        </InfoSection>
      )}
    </div>
  );
}

function shuffleArray<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

type MediaItem =
  | { type: "image"; url: string; altText?: string }
  | { type: "video"; sources: { url: string; mimeType: string }[]; previewUrl?: string }
  | { type: "external"; embedUrl: string; previewUrl?: string };

interface Listing {
  id: string;
  title: string;
  description: string;
  descriptionHtml?: string;
  price: number;
  currency: string;
  category: string;
  images: string[];
  media?: MediaItem[];
  location: string;
  user_id: string;
  status: string;
  tags?: string[];
  variantId?: string;
  availableForSale?: boolean;
  inventoryQuantity?: number;
  shipping?: ShippingInfo;
  importedReviews?: ImportedReview[];
  source?: "aliexpress";
  compareAtPrice?: number;
  originalPrice?: number;
  soldCount?: number;
  rating?: number;
  reviewCount?: number;
  aeProductId?: string;
  aeRating?: number | null;
  aeReviewCount?: number | null;
  storeName?: string | null;
  storeScore?: number | null;
  storePositiveRate?: number | null;
}

function parseMedia(p: any): MediaItem[] | undefined {
  const edges = p?.media?.edges;
  if (!Array.isArray(edges) || edges.length === 0) return undefined;
  const items: MediaItem[] = [];
  for (const edge of edges) {
    const node = edge?.node;
    if (!node) continue;
    const contentType: string = node.mediaContentType || "";
    if (contentType === "IMAGE" && node.image?.url) {
      items.push({ type: "image", url: node.image.url, altText: node.image.altText ?? undefined });
    } else if (contentType === "VIDEO") {
      const rawSources = node.sources ?? node.video?.sources ?? node.file?.sources;
      const sources = Array.isArray(rawSources)
        ? rawSources
        : rawSources
          ? [rawSources]
          : [];
      if (sources.length > 0) {
        items.push({ type: "video", sources, previewUrl: node.previewImage?.url });
      } else {
        devLog?.warn?.("[parseMedia] VIDEO media node has no sources.", node);
      }
    } else if (contentType === "EXTERNAL_VIDEO" && node.embeddedUrl) {
      const safeEmbedUrl = sanitizeEmbedUrl(node.embeddedUrl);
      if (safeEmbedUrl) {
        items.push({ type: "external", embedUrl: safeEmbedUrl, previewUrl: sanitizeImageUrl(node.previewImage?.url) || undefined });
      }
    }
  }
  return items.length > 0 ? items : undefined;
}

const mediaRank = (m: MediaItem) => (m.type === "video" ? 0 : m.type === "external" ? 1 : 2);
const sourceRank = (s: { mimeType: string }) =>
  s.mimeType === "video/mp4" ? 0 : /mpegurl/i.test(s.mimeType) ? 1 : 2;

const STAR_FILL_WIDTH = [
  "w-0", "w-[2.5%]", "w-[5%]", "w-[7.5%]", "w-[10%]", "w-[12.5%]", "w-[15%]", "w-[17.5%]",
  "w-[20%]", "w-[22.5%]", "w-[25%]", "w-[27.5%]", "w-[30%]", "w-[32.5%]", "w-[35%]", "w-[37.5%]",
  "w-[40%]", "w-[42.5%]", "w-[45%]", "w-[47.5%]", "w-[50%]", "w-[52.5%]", "w-[55%]", "w-[57.5%]",
  "w-[60%]", "w-[62.5%]", "w-[65%]", "w-[67.5%]", "w-[70%]", "w-[72.5%]", "w-[75%]", "w-[77.5%]",
  "w-[80%]", "w-[82.5%]", "w-[85%]", "w-[87.5%]", "w-[90%]", "w-[92.5%]", "w-[95%]", "w-[97.5%]",
  "w-full",
];
const starFillWidth = (rating: number) => {
  const r = Number.isFinite(rating) ? Math.min(5, Math.max(0, rating)) : 0;
  return STAR_FILL_WIDTH[Math.round((r / 5) * 40)];
};

const DEFAULT_SHIPPING_INFO: ShippingInfo = {
  shipTo: "Worldwide",
  shipsFrom: "China",
  method: "Pexly Standard Shipping",
  processingTime: "1–3 business days",
  deliveryTime: "7–20 business days",
  fee: "Calculated at checkout",
};

function buildShippingInfo(productData: any, fallback?: Partial<ShippingInfo>): ShippingInfo {
  const s = productData?.shipping || fallback;
  return {
    shipTo: s?.shipTo || DEFAULT_SHIPPING_INFO.shipTo,
    shipsFrom: s?.shipsFrom || DEFAULT_SHIPPING_INFO.shipsFrom,
    method: s?.method || DEFAULT_SHIPPING_INFO.method,
    processingTime: s?.processingTime || DEFAULT_SHIPPING_INFO.processingTime,
    deliveryTime: s?.deliveryTime || DEFAULT_SHIPPING_INFO.deliveryTime,
    fee: s?.fee || DEFAULT_SHIPPING_INFO.fee,
  };
}

export function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const [product, setProduct] = useState<Listing | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPriceLoading, setIsPriceLoading] = useState(false);
  const [marketRevision, setMarketRevision] = useState(0);
  const [selectedImage, setSelectedImage] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("counterfeit");
  const [reportDetails, setReportDetails] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [productOptions, setProductOptions] = useState<{ name: string; values: string[] }[]>([]);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [relatedProducts, setRelatedProducts] = useState<Listing[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [mobileInfoTab, setMobileInfoTab] = useState<"description" | "reviews">("description");
  const [isDesktopLayout, setIsDesktopLayout] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 768px)");
    const handler = () => setIsDesktopLayout(mql.matches);
    handler();
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  const loadedRouteIdRef = useRef<string | undefined>(undefined);
  const loadedMarketRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const handleMarketChange = (e: Event) => {
      const nextCountry =
        (e as CustomEvent<{ countryCode?: string }>).detail?.countryCode ?? getMarketCountry();
      if (
        loadedRouteIdRef.current === id &&
        nextCountry &&
        loadedMarketRef.current === nextCountry
      ) {
        return;
      }
      setMarketRevision((revision) => revision + 1);
    };
    window.addEventListener(MARKET_CHANGED_EVENT, handleMarketChange);
    return () => window.removeEventListener(MARKET_CHANGED_EVENT, handleMarketChange);
  }, [id]);

  const productDataRef = useRef<any>(null);
  const [aeSkus, setAeSkus] = useState<AeSku[] | null>(null);
  const money = useCurrency();
  const mobileDescRef = useRef<HTMLDivElement>(null);
  const mobileReviewsRef = useRef<HTMLDivElement>(null);

  const { addToCart, isLoading: isAddingToCart } = useCart();
  const { user } = useAuth();

  const productUrl = `https://www.pexly.app/shop/product/${encodeURIComponent(id || "")}`;
  const productTitle = product ? `${product.title} | Pexly Shop` : "Product | Pexly Shop";
  const productDescription = product?.description
    ? product.description.replace(/<[^>]+>/g, "").trim().slice(0, 155)
    : "View this product in the Pexly shop and complete your purchase directly from your crypto wallet with global delivery.";
  const productImage = product?.images?.[0] || "";

  useHead({
    title: productTitle,
    meta: [
      { name: "description", content: productDescription },
      { property: "og:type", content: "product" },
      { property: "og:title", content: productTitle },
      { property: "og:description", content: productDescription },
      { property: "og:image", content: productImage },
      { property: "og:url", content: productUrl },
      { name: "twitter:title", content: productTitle },
      { name: "twitter:description", content: productDescription },
      ...(productImage ? [{ name: "twitter:image", content: productImage }] : []),
    ],
    link: [{ rel: "canonical", key: "canonical", href: productUrl }],
  });

  const productSchema = useMemo(
    () => (product ? createProductSchema(product, id || "") : {}),
    [product, id],
  );
  useSchema(productSchema, "product-schema");

  const ratingSummary = useMemo(() => {
    if (product?.source === "aliexpress") {
      const avg = Number(product.aeRating);
      if (!Number.isFinite(avg) || avg <= 0) return null;
      return { avg: Math.min(5, avg), count: Number(product.aeReviewCount ?? 0) };
    }
    const reviews = product?.importedReviews;
    if (!Array.isArray(reviews) || reviews.length === 0) return null;
    const values = reviews
      .map((r: any) => Number(r?.rating))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (values.length === 0) return null;
    const avg = values.reduce((sum, n) => sum + n, 0) / values.length;
    return { avg: Math.min(5, Math.max(0, avg)), count: values.length };
  }, [product?.importedReviews, product?.source, product?.aeRating, product?.aeReviewCount]);
  const displayRating = ratingSummary?.avg ?? 5;
  const soldLabel = useMemo(() => {
    const count = Number(product?.soldCount);
    if (!Number.isFinite(count) || count <= 0) return null;
    if (count >= 1000) {
      const decimals = count >= 10000 || count % 1000 === 0 ? 0 : 1;
      return `${(count / 1000).toFixed(decimals)}K+ sold`;
    }
    return `${Math.trunc(count).toLocaleString()}+ sold`;
  }, [product?.soldCount]);

  const productShowcase = useMemo(() => {
    if (!product) return null;
    const seen = new Set<string>();
    const descImages: string[] = [];

    const normSrc = (raw: string): string | null => {
      if (!raw || raw.startsWith("data:") || raw.length < 8) return null;
      const upgraded = raw.startsWith("http://") ? `https://${raw.slice("http://".length)}` : raw;
      const safe = sanitizeImageUrl(upgraded);
      return safe || null;
    };

    if (product.descriptionHtml) {
      const tagRe = /<img[^>]+>/gi;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = tagRe.exec(product.descriptionHtml)) !== null) {
        const tag = tagMatch[0];
        const dataSrcMatch = /data-src=["']([^"']+)["']/i.exec(tag);
        const srcMatch = /\bsrc=["']([^"']+)["']/i.exec(tag);
        const raw = dataSrcMatch?.[1] || srcMatch?.[1] || "";
        const src = normSrc(raw);
        if (src && !seen.has(src)) {
          seen.add(src);
          descImages.push(src);
        }
      }
    }

    const carouselImages: string[] = [];
    const candidates = product.media && product.media.length > 0
      ? product.media.filter((m) => m.type === "image").map((m) => (m as any).url as string)
      : product.images;
    for (const url of candidates) {
      const src = normSrc(url);
      if (src && !seen.has(src)) {
        seen.add(src);
        carouselImages.push(src);
      }
    }

    const hasDescImages = descImages.length > 0;
    const showcaseImages = hasDescImages ? descImages : carouselImages;
    if (showcaseImages.length === 0) return null;
    const sectionLabel = hasDescImages ? "Product Details" : "Product Images";
    return { showcaseImages, sectionLabel };
  }, [product]);

  const renderProductShowcase = (topMarginClass: string) => {
    if (!productShowcase) return null;
    const { showcaseImages, sectionLabel } = productShowcase;
    return (
      <div className={topMarginClass}>
        <div className="flex items-center gap-4 mb-0">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-transparent" />
          <div className="flex items-center gap-2 px-4">
            <div className="w-1.5 h-1.5 rounded-full bg-primary" />
            <span className="text-xs font-semibold tracking-[0.18em] uppercase text-muted-foreground">
              {sectionLabel}
            </span>
            <div className="w-1.5 h-1.5 rounded-full bg-primary" />
          </div>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent via-border to-transparent" />
        </div>

        <div className="-mx-4 sm:mx-0 overflow-hidden rounded-none sm:rounded-2xl mt-5">
          {showcaseImages.map((url, idx) => (
            <div key={idx} className="w-full block leading-[0]">
              <img
                src={url}
                alt={`${product?.title} – detail ${idx + 1}`}
                className="w-full h-auto block select-none"
                loading={idx === 0 ? "eager" : "lazy"}
                draggable={false}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const wrapper = (e.currentTarget as HTMLImageElement).parentElement;
                  if (wrapper) wrapper.style.display = "none";
                }}
              />
            </div>
          ))}
        </div>

        <div className="flex items-center justify-center gap-2 mt-5">
          <div className="w-8 h-px bg-border/60" />
          <div className="w-1 h-1 rounded-full bg-primary/50" />
          <div className="w-1.5 h-1.5 rounded-full bg-primary" />
          <div className="w-1 h-1 rounded-full bg-primary/50" />
          <div className="w-8 h-px bg-border/60" />
        </div>
      </div>
    );
  };

  useEffect(() => {
    if (id) {
      fetchProduct();
    }
  }, [id, marketRevision]);

  useEffect(() => {
    return () => {
      productDataRef.current = null;
      loadedRouteIdRef.current = undefined;
    };
  }, [id]);

  useEffect(() => {
    setSelectedImage(0);
  }, [product?.id]);

  useEffect(() => {
    if (!user || !product || !isSupabaseConfigured()) return;
    const record = async () => {
      try {
        const supabase = await getSupabase();
        await supabase.from("shop_history").insert({
          user_id: user.id,
          product_id: product.id,
          product_title: product.title,
          product_image: product.images[0] || null,
          price: product.price,
          currency: product.currency,
        });
      } catch {
        // non-critical
      }
    };
    record();
  }, [user?.id, product?.id]);

  const selectedVariant = useMemo(() => {
    if (aeSkus) {
      const match =
        aeSkus.find((s) =>
          productOptions.every((o) => !selectedOptions[o.name] || s.options?.[o.name] === selectedOptions[o.name]),
        ) ??
        (productOptions.length === 0
          ? aeSkus[0]
          : aeSkus.find((s) => s.stock > 0 && typeof s.price_usd === "number" && s.price_usd > 0) ?? aeSkus[0]);
      if (!match) return null;
      const skuPrice =
        typeof match.price_usd === "number" && Number.isFinite(match.price_usd) && match.price_usd > 0
          ? match.price_usd
          : typeof product?.price === "number" && Number.isFinite(product.price) && product.price > 0
            ? product.price
            : 0;
      return {
        id: match.sku_id,
        price: { amount: String(skuPrice), currencyCode: "USD" },
        availableForSale: match.stock > 0,
        compareAtUsd: match.compare_at_usd,
        image: match.image,
      };
    }

    const rawProduct = productDataRef.current;
    if (!rawProduct) return null;
    const variants = rawProduct.variants?.edges || [];
    if (productOptions.length === 0) return variants[0]?.node || null;

    const match = variants.find((edge: any) => {
      const opts: { name: string; value: string }[] = edge.node.selectedOptions || [];
      return opts.every((opt) => {
        const chosen = selectedOptions[opt.name];
        return !chosen || chosen === opt.value;
      });
    });
    return match?.node || variants[0]?.node || null;
  }, [selectedOptions, productOptions, aeSkus, product?.price]);

  const rawCompareAt = product?.source === "aliexpress"
    ? ((selectedVariant as any)?.compareAtUsd ?? product.compareAtPrice ?? null)
    : null;
  const aeCompareAt: number | null =
    typeof rawCompareAt === "number" && Number.isFinite(rawCompareAt) && rawCompareAt > 0
      ? rawCompareAt
      : null;

  const relatedForDisplay = useMemo(
    () =>
      relatedProducts.map((r) =>
        r.source === "aliexpress"
          ? {
              ...r,
              price: money.convert(r.price),
              originalPrice:
                typeof r.originalPrice === "number" && r.originalPrice > 0
                  ? money.convert(r.originalPrice)
                  : r.originalPrice,
              currency: money.currency,
            }
          : r,
      ),
    [relatedProducts, money.convert, money.currency],
  );

  const parsedVariantPrice = selectedVariant ? parseFloat(selectedVariant.price.amount) : NaN;
  const currentPrice =
    Number.isFinite(parsedVariantPrice) && parsedVariantPrice > 0
      ? parsedVariantPrice
      : typeof product?.price === "number" && Number.isFinite(product.price) && product.price > 0
        ? product.price
        : 0;
  const currentCurrency = selectedVariant
    ? selectedVariant.price.currencyCode
    : product?.currency ?? "USD";
  const isAvailable = selectedVariant
    ? selectedVariant.availableForSale
    : product?.availableForSale ?? true;

  const applyAliExpressServiceProduct = (p: any) => {
    productDataRef.current = p;

    const options: { name: string; values: string[] }[] = (p.options || []).filter(
      (opt: any) =>
        Array.isArray(opt.values) &&
        opt.values.length > 0 &&
        !(opt.values.length === 1 && opt.values[0] === "Default Title"),
    );

    setProductOptions(options);
    const defaults: Record<string, string> = {};
    options.forEach((opt) => {
      defaults[opt.name] = opt.values[0];
    });
    setSelectedOptions(defaults);

    setProduct({
      id: p.id,
      title: p.title,
      description: p.descriptionHtml || p.description,
      descriptionHtml: p.descriptionHtml,
      price: parseFloat(p.priceRange.minVariantPrice.amount),
      currency: p.priceRange.minVariantPrice.currencyCode || "USD",
      category: p.productType || "Shop",
      tags: Array.isArray(p.tags) ? p.tags.filter((t: string) => t.trim().length > 0) : [],
      images: p.images.edges.map((e: any) => e.node.url),
      media: parseMedia(p),
      location: "Online",
      user_id: "aliexpress",
      status: "active",
      variantId: p.variants.edges[0]?.node?.id,
      availableForSale: p.variants.edges[0]?.node?.availableForSale ?? true,
      shipping: buildShippingInfo(p, p.shipping),
      importedReviews: Array.isArray(p.importedReviews) ? p.importedReviews : [],
      source: "aliexpress",
      aeProductId: p.id,
      soldCount: typeof p.ordersCount === "number" && Number.isFinite(p.ordersCount) && p.ordersCount > 0 ? p.ordersCount : undefined,
      aeRating: p.rating ?? null,
      aeReviewCount: p.reviewCount ?? null,
      storeName: p.storeName ?? null,
      storeScore: p.storeScore ?? null,
      storePositiveRate: p.storePositiveRate ?? null,
    });
  };

  const hasValidAePrice = (p: AeProduct, skus: AeSku[]): boolean =>
    (typeof p.min_price_usd === "number" && Number.isFinite(p.min_price_usd) && p.min_price_usd > 0) ||
    skus.some((s) => typeof s.price_usd === "number" && Number.isFinite(s.price_usd) && s.price_usd > 0);

  const applyAeProduct = (p: AeProduct, skus: AeSku[], opts?: { preserveSelection?: boolean }) => {
    setAeSkus(skus);

    const options = (p.options || [])
      .map((o) => ({ name: o.name, values: o.values.map((v) => v.name).filter(Boolean) }))
      .filter((o) => o.values.length > 0);
    setProductOptions(options);

    const firstInStock =
      skus.find((s) => s.stock > 0 && typeof s.price_usd === "number" && s.price_usd > 0) ??
      skus.find((s) => s.stock > 0) ??
      skus[0];

    setSelectedOptions((prev) => {
      const defaults: Record<string, string> = {};
      options.forEach((o) => {
        const prevVal = opts?.preserveSelection ? prev[o.name] : undefined;
        defaults[o.name] =
          prevVal && o.values.includes(prevVal)
            ? prevVal
            : firstInStock?.options?.[o.name] ?? o.values[0];
      });
      if (
        opts?.preserveSelection &&
        skus.length > 0 &&
        !skus.some((s) => options.every((o) => !defaults[o.name] || s.options?.[o.name] === defaults[o.name]))
      ) {
        const fallback: Record<string, string> = {};
        options.forEach((o) => {
          fallback[o.name] = firstInStock?.options?.[o.name] ?? o.values[0];
        });
        return fallback;
      }
      return defaults;
    });

    const skuMin = skus.reduce<number | null>((min, s) => {
      const sp = typeof s.price_usd === "number" && Number.isFinite(s.price_usd) && s.price_usd > 0 ? s.price_usd : null;
      return sp !== null && (min === null || sp < min) ? sp : min;
    }, null);
    const validMinPrice =
      typeof p.min_price_usd === "number" && Number.isFinite(p.min_price_usd) && p.min_price_usd > 0
        ? p.min_price_usd
        : skuMin;

    setProduct((prev) => ({
      id: p.id,
      title: p.title,
      description: p.description_html ?? "",
      descriptionHtml: p.description_html ?? undefined,
      price: validMinPrice ?? (opts?.preserveSelection && prev?.price && prev.price > 0 ? prev.price : 0),
      currency: "USD",
      compareAtPrice:
        typeof p.compare_at_usd === "number" && Number.isFinite(p.compare_at_usd) && p.compare_at_usd > 0
          ? p.compare_at_usd
          : opts?.preserveSelection
            ? prev?.compareAtPrice
            : undefined,
      category: p.category_id ?? "Shop",
      tags: [],
      images: p.images,
      media: aeMediaItems(p),
      location: "Online",
      user_id: "aliexpress",
      status: "active",
      variantId: firstInStock?.sku_id ?? p.id,
      availableForSale: skus.length === 0 ? true : skus.some((s) => s.stock > 0),
      shipping: { ...DEFAULT_SHIPPING_INFO, shipsFrom: p.ships_from || DEFAULT_SHIPPING_INFO.shipsFrom },
      importedReviews: opts?.preserveSelection ? (prev?.importedReviews ?? []) : [],
      source: "aliexpress",
      aeProductId: p.id,
      soldCount:
        typeof p.orders_count === "number" && Number.isFinite(p.orders_count) && p.orders_count > 0
          ? p.orders_count
          : opts?.preserveSelection
            ? prev?.soldCount
            : undefined,
      aeRating: p.rating,
      aeReviewCount: p.review_count,
      storeName: p.store_name ?? null,
      storeScore: p.store_score ?? null,
      storePositiveRate: p.store_positive_rate ?? null,
    }));
  };

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const fetchProduct = async () => {
    const fetchId = id;
    const isSameProductRefresh =
      loadedRouteIdRef.current === fetchId &&
      product !== null &&
      product.id !== undefined;

    if (!isSameProductRefresh) {
      setIsLoading(true);
      setIsPriceLoading(false);
      productDataRef.current = null;
      setAeSkus(null);
    }

    const decodedId = decodeURIComponent(fetchId || "");
    const marketCountry = getMarketCountry();

    try {
      // --- Path 0: AliExpress catalog (DB + regional cache first, live ae-product refresh/fallback) ---
      if (isAeHandle(decodedId)) {
        const dbResult = await getAeProductByHandle(decodedId, marketCountry);
        if (fetchId !== id) return;
        const found = dbResult ?? (await fetchLiveAeProduct(decodedId, marketCountry));
        if (fetchId !== id) return;
        if (found) {
          loadedRouteIdRef.current = fetchId;
          loadedMarketRef.current = marketCountry;
          applyAeProduct(found.product, found.skus, { preserveSelection: isSameProductRefresh });
          const missingPrice = !hasValidAePrice(found.product, found.skus);
          setIsLoading(false);
          if (dbResult && (!dbResult.hasRegionalPrice || missingPrice)) {
            if (missingPrice) setIsPriceLoading(true);
            fetchLiveAeProduct(dbResult.product.id, marketCountry)
              .then((live) => {
                if (fetchId !== id || !live) return;
                if (!hasValidAePrice(live.product, live.skus) && hasValidAePrice(found.product, found.skus)) {
                  return;
                }
                applyAeProduct(live.product, live.skus, { preserveSelection: true });
              })
              .catch(() => { /* keep DB price if regional refresh fails */ })
              .finally(() => {
                if (fetchId === id) setIsPriceLoading(false);
              });
          }
          getAeProductReviews(found.product.id)
            .then((reviews) => {
              if (fetchId !== id || reviews.length === 0) return;
              setProduct((prev) => (prev && prev.id === found.product.id ? { ...prev, importedReviews: reviews } : prev));
            })
            .catch(() => { /* non-critical */ });
          getAeRelated(found.product.category_id, found.product.id, 16, marketCountry)
            .then((list) => {
              if (fetchId !== id) return;
              setRelatedProducts(shuffleArray(list).slice(0, 12));
            })
            .catch(() => { /* non-critical */ });
          return;
        }
      }

      // --- Path 1: AliExpress handle fallback ---
      if (!UUID_RE.test(decodedId)) {
        const p = await aliexpressService.getProductByHandle(decodedId);
        if (fetchId !== id) return;

        if (p) {
          loadedRouteIdRef.current = fetchId;
          loadedMarketRef.current = marketCountry;
          applyAliExpressServiceProduct(p);
          setIsLoading(false);
          const initialAmt = parseFloat(p.priceRange?.minVariantPrice?.amount ?? "0");
          if (!Number.isFinite(initialAmt) || initialAmt <= 0) {
            setIsPriceLoading(true);
            fetchLiveAeProduct(p.id, marketCountry)
              .then((live) => {
                if (fetchId !== id || !live || !hasValidAePrice(live.product, live.skus)) return;
                applyAeProduct(live.product, live.skus, { preserveSelection: true });
              })
              .catch(() => { /* non-critical */ })
              .finally(() => {
                if (fetchId === id) setIsPriceLoading(false);
              });
          }
          getAeProductReviews(p.id)
            .then((reviews) => {
              if (fetchId !== id || reviews.length === 0) return;
              setProduct((prev) => (prev && prev.id === p.id ? { ...prev, importedReviews: reviews } : prev));
            })
            .catch(() => { /* non-critical */ });

          aliexpressService
            .getProducts(16, undefined, p.productType || undefined)
            .then(({ products }) => {
              if (fetchId !== id) return;
              const related = shuffleArray(
                products.filter((edge: any) => edge.node.handle !== decodedId),
              )
                .slice(0, 12)
                .map((edge: any) => {
                  const rp = edge.node;
                  const orig = rp.compareAtPrice ? parseFloat(rp.compareAtPrice.amount) : NaN;
                  return {
                    id: rp.handle ?? rp.id,
                    title: rp.title,
                    description: rp.description,
                    price: parseFloat(rp.priceRange.minVariantPrice.amount),
                    originalPrice: Number.isFinite(orig) && orig > 0 ? orig : undefined,
                    currency: rp.priceRange.minVariantPrice.currencyCode || "USD",
                    category: rp.productType || "Shop",
                    images: rp.images.edges.map((e: any) => e.node.url),
                    location: "Online",
                    user_id: "aliexpress",
                    status: "active",
                    source: "aliexpress" as const,
                    variantId: rp.variants.edges[0]?.node?.id,
                    rating: rp.rating ?? undefined,
                    reviewCount: rp.reviewCount ?? undefined,
                  };
                });
              setRelatedProducts(related);
            })
            .catch(() => { /* non-critical */ });
          return;
        }

        toast.error("Product not found");
        navigate("/shop");
        return;
      }

      // --- Path 2: Supabase marketplace listing (UUID) ---
      if (!isSupabaseConfigured()) {
        toast.error("Product not found");
        navigate("/shop");
        return;
      }

      const supabase = await getSupabase();
      const { data, error } = await supabase
        .from("shop_listings")
        .select("*")
        .eq("id", fetchId)
        .maybeSingle();

      if (fetchId !== id) return;
      if (error) throw error;

      if (data) {
        let imageUrls: string[] = [];
        if (Array.isArray(data.images)) {
          imageUrls = data.images.filter((img: any) => typeof img === "string" && img.startsWith("http"));
        } else if (typeof data.images === "string") {
          try {
            const parsed = JSON.parse(data.images);
            imageUrls = Array.isArray(parsed) ? parsed : [data.images];
          } catch {
            imageUrls = [data.images];
          }
        }
        setProduct({ ...data, images: imageUrls, shipping: buildShippingInfo(data, data.shipping) });
      } else {
        toast.error("Product not found");
        navigate("/shop");
      }
    } catch (error) {
      devLog.error("Error fetching product:", error);
      if (fetchId === id && !isSameProductRefresh) {
        toast.error("Error loading product");
        navigate("/shop");
      }
    } finally {
      if (fetchId === id) {
        setIsLoading(false);
      }
    }
  };

  const handleShare = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const title = product?.title ? `${product.title} on Pexly` : "Pexly product";
    const text = product?.title ? `Check out ${product.title} on Pexly` : "Check out this product on Pexly";
    try {
      if (typeof navigator !== "undefined" && (navigator as any).share) {
        await (navigator as any).share({ title, text, url });
        return;
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Product link copied to clipboard");
    } catch {
      toast.error("Could not copy link");
    }
  };

  const handleSubmitReport = async () => {
    if (!product) return;
    if (!user) {
      toast.error("Please sign in to report a listing");
      return;
    }
    setIsSubmittingReport(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from("product_reports").insert({
        product_id: product.id,
        reporter_user_id: user.id,
        reason: reportReason,
        details: reportDetails.trim() || null,
      });
      if (error) {
        if ((error as any).code === "23505") {
          toast.info("You have already reported this listing.");
          setReportOpen(false);
          return;
        }
        throw error;
      }
      toast.success("Report submitted. Our team will review this listing.");
      setReportOpen(false);
      setReportDetails("");
      setReportReason("counterfeit");
    } catch {
      toast.error("Could not submit report. Please try again.");
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const isAliExpressProduct = product?.source === "aliexpress" || product?.user_id === "aliexpress";

  const handleAddToCart = async () => {
    if (!product) return;
    if (!isAliExpressProduct) {
      toast.info("Marketplace checkout coming soon.");
      return;
    }

    const targetVariantId = selectedVariant?.id || product.variantId || product.id;
    if (!targetVariantId) {
      toast.error("Please select all required options");
      return;
    }
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      toast.error("Price is currently unavailable for this item");
      return;
    }
    if (selectedVariant && !selectedVariant.availableForSale) {
      toast.error("This item is currently out of stock");
      return;
    }

    const optionLabel = Object.values(selectedOptions).filter(Boolean).join(" / ");
    const itemImage = (selectedVariant as any)?.image || product.images[0];

    await addToCart(
      targetVariantId,
      {
        variantId: targetVariantId,
        title: product.title + (optionLabel ? ` - ${optionLabel}` : ""),
        price: currentPrice,
        currency: currentCurrency,
        image: itemImage,
        aliexpressProductId: product.id,
        aliexpressSkuAttr: targetVariantId,
      },
      quantity,
    );
  };

  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const handleCheckout = async () => {
    if (!product) return;
    if (!isAliExpressProduct) {
      toast.info("Marketplace checkout coming soon.");
      return;
    }

    const targetVariantId = selectedVariant?.id || product.variantId || product.id;
    if (!targetVariantId) {
      toast.error("Please select all required options");
      return;
    }
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      toast.error("Price is currently unavailable for this item");
      return;
    }
    if (selectedVariant && !selectedVariant.availableForSale) {
      toast.error("This item is currently out of stock");
      return;
    }

    setIsCheckingOut(true);
    try {
      const optionLabel = Object.values(selectedOptions).filter(Boolean).join(" / ");
      const itemImage = (selectedVariant as any)?.image || product.images[0];
      const order = shopCartOrder(
        [
          {
            id: `direct_${targetVariantId}`,
            variantId: targetVariantId,
            title: product.title + (optionLabel ? ` - ${optionLabel}` : ""),
            price: currentPrice,
            currency: currentCurrency,
            quantity,
            image: itemImage,
            aliexpressProductId: product.id,
            aliexpressSkuAttr: targetVariantId,
          },
        ],
        false,
        money.currency,
      );
      openCartCheckout(order);
    } catch (err: any) {
      toast.error(err?.message || "Could not initiate checkout. Please try again.");
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <div>
      <div className="container mx-auto pt-0 sm:pt-3 pb-8 md:py-8 max-w-6xl px-4">
        {isLoading && (
          <div className="flex items-center justify-center min-h-[50vh]">
            <LoadingSpinner size={40} color="hsl(var(--primary))" />
          </div>
        )}

        {!isLoading && product && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-8 lg:gap-12">
            {/* Left: Media (images + video) */}
            {(() => {
              const mediaItems: MediaItem[] = (
                product.media && product.media.length > 0
                  ? [...product.media]
                  : product.images.map((url) => ({ type: "image" as const, url }))
              ).sort((a, b) => mediaRank(a) - mediaRank(b));
              const selected = mediaItems[selectedImage] ?? mediaItems[0];

              const coverImage =
                mediaItems.find((m): m is Extract<MediaItem, { type: "image" }> => m.type === "image")?.url ??
                product.images[0];

              return (
                <div className="space-y-4">
                  <div className="relative -mx-4 sm:mx-0 aspect-square rounded-none sm:rounded-xl overflow-hidden bg-muted">
                    {mediaItems.length === 0 ? (
                      <div className="w-full h-full flex items-center justify-center">
                        <Package className="h-16 w-16 text-muted-foreground" />
                      </div>
                    ) : selected?.type === "video" ? (
                      <video
                        key={selectedImage}
                        className="w-full h-full object-contain bg-white"
                        controls
                        controlsList="nodownload noplaybackrate"
                        disablePictureInPicture
                        disableRemotePlayback
                        onContextMenu={(e) => e.preventDefault()}
                        playsInline
                        preload="metadata"
                        poster={coverImage ?? selected.previewUrl}
                      >
                        {[...selected.sources]
                          .sort((a, b) => sourceRank(a) - sourceRank(b))
                          .map((s, i) => (
                            <source
                              key={i}
                              src={s.url}
                              type={s.mimeType}
                              onError={() => console.error("Video source failed", s.url, s.mimeType)}
                            />
                          ))}
                        Your browser doesn&apos;t support embedded videos.
                      </video>
                    ) : selected?.type === "external" ? (
                      <iframe
                        key={selectedImage}
                        src={selected.embedUrl}
                        className="w-full h-full"
                        sandbox="allow-scripts allow-same-origin allow-presentation"
                        referrerPolicy="strict-origin-when-cross-origin"
                        allow="autoplay; encrypted-media"
                        allowFullScreen
                      />
                    ) : (
                      <img
                        src={(selected as any).url ?? product.images[selectedImage]}
                        alt={product.title}
                        className="w-full h-full object-cover"
                      />
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={handleShare}
                      aria-label="Share product"
                      className="absolute top-3 right-3 bg-background/80 backdrop-blur-sm"
                    >
                      <Share2 className="h-4 w-4" />
                    </Button>
                  </div>

                  {mediaItems.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-2">
                      {mediaItems.map((item, idx) => {
                        const thumbSrc =
                          item.type === "image"
                            ? item.url
                            : item.type === "video"
                              ? coverImage ?? item.previewUrl
                              : item.type === "external"
                                ? item.previewUrl
                                : undefined;
                        return (
                          <button
                            key={idx}
                            onClick={() => setSelectedImage(idx)}
                            className={`relative w-20 aspect-square rounded-lg overflow-hidden border-2 transition-all flex-shrink-0 ${
                              selectedImage === idx ? "border-primary" : "border-transparent opacity-70 hover:opacity-100"
                            }`}
                          >
                            {thumbSrc ? (
                              <img src={thumbSrc} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full bg-muted flex items-center justify-center">
                                <Package className="h-6 w-6 text-muted-foreground" />
                              </div>
                            )}
                            {(item.type === "video" || item.type === "external") && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                <PlayCircle className="h-6 w-6 text-white" />
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Description + store — desktop only */}
                  <div className="hidden md:block space-y-4 pt-2">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-border/60 pb-3">
                        <p className="text-base font-bold">Item description</p>
                        <button
                          onClick={() => setReportOpen(true)}
                          className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2"
                        >
                          report
                        </button>
                      </div>
                      <ProductInfoSections key={product.id} html={product.description} />
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div className="flex items-center gap-2">
                        <Store className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="font-medium">Store</p>
                          <p className="text-muted-foreground">
                            {isAliExpressProduct
                              ? [
                                  product.storeName || "Verified Seller",
                                  product.storeScore ? `${product.storeScore.toFixed(1)}★` : null,
                                  !product.storeScore && product.storePositiveRate
                                    ? `${Math.round(product.storePositiveRate)}% positive`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")
                              : "Marketplace"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Package className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="font-medium">Shipping</p>
                          <p className="text-muted-foreground">Fast Delivery</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {isDesktopLayout && renderProductShowcase("mt-10")}
                </div>
              );
            })()}

            {/* Right: Info */}
            <div>
              <div className="md:sticky md:top-20 space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Badge variant="secondary">{product.category}</Badge>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon">
                        <Heart className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={handleShare}
                        aria-label="Share product"
                        title="Share product"
                      >
                        <Share2 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setReportOpen(true)}
                        aria-label="Report product"
                        title="Report product"
                      >
                        <Flag className="h-4 w-4" />
                      </Button>
                      <CartSheet />
                    </div>
                  </div>
                  {product.tags && product.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {product.tags.map((tag) => (
                        <Badge key={tag} variant="outline" className="text-xs font-normal text-muted-foreground">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <h1 className="text-2xl md:text-3xl font-bold">{product.title}</h1>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative inline-flex leading-[0]">
                      <div className="flex items-center gap-0.5">
                        {[0, 1, 2, 3, 4].map((i) => (
                          <Star key={`track-${i}`} className="h-4 w-4 text-muted-foreground/25" strokeWidth={1.5} />
                        ))}
                      </div>
                      <div
                        className={`absolute inset-0 flex items-center gap-0.5 overflow-hidden ${starFillWidth(displayRating)}`}
                      >
                        {[0, 1, 2, 3, 4].map((i) => (
                          <Star
                            key={`fill-${i}`}
                            className="h-4 w-4 flex-shrink-0 fill-[url(#pexly-star-gradient)] text-amber-500 drop-shadow-[0_1px_1.5px_rgba(180,83,9,0.35)]"
                            strokeWidth={1.5}
                          />
                        ))}
                      </div>
                      <svg width="0" height="0" className="absolute" aria-hidden="true">
                        <defs>
                          <linearGradient id="pexly-star-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor="#fde68a" />
                            <stop offset="55%" stopColor="#f5b942" />
                            <stop offset="100%" stopColor="#d97706" />
                          </linearGradient>
                        </defs>
                      </svg>
                    </div>
                    {ratingSummary && (
                      <span className="flex items-baseline gap-1 text-sm">
                        <span className="font-bold text-foreground">{ratingSummary.avg.toFixed(1)}</span>
                        <span className="text-muted-foreground">({ratingSummary.count})</span>
                      </span>
                    )}
                    {soldLabel && (
                      <>
                        <span className="text-muted-foreground/40 text-sm" aria-hidden="true">|</span>
                        <span className="text-sm text-muted-foreground font-medium">{soldLabel}</span>
                      </>
                    )}
                  </div>

                  <div className="flex items-baseline gap-3">
                    {currentPrice > 0 ? (
                      <>
                        <span className="text-3xl font-bold">
                          {isAliExpressProduct && currentCurrency.toUpperCase() === "USD"
                            ? money.format(currentPrice)
                            : `${currentCurrency} ${currentPrice.toLocaleString()}`}
                        </span>
                        {isAliExpressProduct && aeCompareAt !== null && aeCompareAt > currentPrice && (
                          <span className="text-lg text-muted-foreground line-through">
                            {money.format(aeCompareAt)}
                          </span>
                        )}
                      </>
                    ) : isPriceLoading ? (
                      <span className="inline-block h-9 w-28 rounded-md bg-muted animate-pulse" aria-label="Loading price" />
                    ) : (
                      <span className="text-base font-medium text-muted-foreground">Price unavailable</span>
                    )}
                  </div>
                </div>

                <Separator />

                <div className="space-y-5">
                  {productOptions.length > 0 && (
                    <div className="space-y-4">
                      {productOptions.map((opt) => {
                        const isSizeOption =
                          opt.name.toLowerCase().includes("size") || opt.name.toLowerCase() === "taille";
                        return (
                          <div key={opt.name} className="space-y-2">
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-semibold">{opt.name}</p>
                              {isSizeOption && (
                                <span className="text-xs text-muted-foreground cursor-pointer hover:underline">
                                  Size Guide
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {opt.values.map((val) => (
                                <button
                                  key={val}
                                  onClick={() => setSelectedOptions((prev) => ({ ...prev, [opt.name]: val }))}
                                  className={`h-10 min-w-[3rem] px-3 rounded-lg text-sm font-bold border-2 transition-all ${
                                    selectedOptions[opt.name] === val
                                      ? "bg-foreground text-background border-foreground shadow-md"
                                      : "bg-background text-foreground border-border/40 hover:border-primary/50"
                                  }`}
                                >
                                  {val}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex gap-3 items-stretch">
                      <div className="flex items-center border border-border rounded-lg overflow-hidden h-12 shrink-0">
                        <button
                          className="px-3 h-full flex items-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-40"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          disabled={quantity <= 1}
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-10 text-center text-sm font-semibold tabular-nums select-none">
                          {quantity}
                        </span>
                        <button
                          className="px-3 h-full flex items-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                          onClick={() => setQuantity((q) => q + 1)}
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <Button
                        className="flex-1 h-12 text-base"
                        size="lg"
                        onClick={handleAddToCart}
                        disabled={isAddingToCart || !isAvailable || currentPrice <= 0}
                      >
                        {isAddingToCart ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : !isAvailable ? (
                          "Out of Stock"
                        ) : currentPrice <= 0 && isPriceLoading ? (
                          "Loading price..."
                        ) : (
                          <>
                            <ShoppingCart className="h-5 w-5 mr-2" />
                            Add to Cart
                          </>
                        )}
                      </Button>
                    </div>

                    {isAliExpressProduct && isAvailable && currentPrice > 0 && (
                      <div className="space-y-2">
                        <button
                          onClick={handleCheckout}
                          disabled={isCheckingOut || !isAvailable}
                          className="w-full h-12 rounded-lg bg-[#FFC439] hover:bg-[#f0b429] active:bg-[#e0a420] transition-colors flex items-center justify-center gap-2 font-semibold text-[#003087] disabled:opacity-60 disabled:cursor-not-allowed"
                          aria-label="Checkout"
                        >
                          {isCheckingOut ? (
                            <Loader2 className="h-5 w-5 animate-spin text-[#003087]" />
                          ) : (
                            <>
                              <span>Checkout</span>
                              <div className="flex items-center gap-1">
                                <svg viewBox="0 0 48 32" className="h-5 w-8" aria-label="Visa" role="img">
                                  <rect width="48" height="32" rx="4" fill="#fff" />
                                  <path
                                    d="M20.5 21.5h-2.9l1.8-11h2.9l-1.8 11Zm-6.9-11-2.8 7.6-.3-1.6-1-5.1s-.1-.9-1.2-.9H4l-.1.3s1.5.3 3.2 1.3l2.5 9.4h3l4.6-11H14.1Zm23.1 11H40l-2.4-11h-2.6c-1.1 0-1.4.9-1.4.9l-4.3 10.1h3l.6-1.7h3.7l.4 1.7Zm-4.2-4 1.5-4.2.9 4.2h-2.4Zm-8.6-3.7c0-1 .8-1.3 2.1-1.3.9 0 1.9.2 1.9.2l.5-2.3s-1.1-.4-2.3-.4c-2.7 0-4.6 1.4-4.6 3.5 0 1.9 1.7 2.4 2.8 3 1.1.6 1.5.9 1.5 1.4 0 .8-1 1.1-1.8 1.1-1.3 0-2.6-.5-2.6-.5l-.5 2.3s1.3.5 3 .5c2.7 0 4.7-1.3 4.7-3.6 0-2.7-3.7-2.8-3.7-4Z"
                                    fill="#1434CB"
                                  />
                                </svg>
                                <svg viewBox="0 0 48 32" className="h-5 w-8" aria-label="Mastercard" role="img">
                                  <rect width="48" height="32" rx="4" fill="#fff" />
                                  <circle cx="20" cy="16" r="9" fill="#EB001B" />
                                  <circle cx="28" cy="16" r="9" fill="#F79E1B" />
                                  <path d="M24 9.5a9 9 0 0 1 0 13 9 9 0 0 1 0-13Z" fill="#FF5F00" />
                                </svg>
                                <svg viewBox="0 0 48 32" className="h-5 w-8" aria-label="American Express" role="img">
                                  <rect width="48" height="32" rx="4" fill="#016FD0" />
                                  <text x="24" y="20" textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="Arial, sans-serif" fill="#fff">
                                    AMEX
                                  </text>
                                </svg>
                                <svg viewBox="0 0 48 32" className="h-5 w-8" aria-label="Discover" role="img">
                                  <rect width="48" height="32" rx="4" fill="#1a1a1a" />
                                  <text x="21" y="20" textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="Arial, sans-serif" fill="#fff">
                                    DISC
                                  </text>
                                  <circle cx="40" cy="16" r="6" fill="#FF6600" />
                                </svg>
                              </div>
                            </>
                          )}
                        </button>
                        <button
                          onClick={handleCheckout}
                          disabled={isCheckingOut}
                          className="w-full text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
                        >
                          More payment options
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2 text-sm">
                      <Package className="h-4 w-4 text-muted-foreground" />
                      <span className={isAvailable ? "text-green-600" : "text-destructive"}>
                        {isAvailable ? "In Stock & Ready to Deliver" : "Out of Stock"}
                      </span>
                    </div>
                  </div>

                  <div className="-mx-4 sm:mx-0 sm:hidden h-2 bg-muted/60" />
                  <Separator className="hidden sm:block" />

                  {isAliExpressProduct ? (
                    <ShippingEstimator
                      shipping={product.shipping}
                      productPrice={currentPrice}
                      currency={currentCurrency}
                      variantId={selectedVariant?.id || product.variantId}
                      productTitle={product.title}
                      productImage={product.images[0]}
                      aeProductId={product.aeProductId ?? product.id}
                      aeSkuId={selectedVariant?.id}
                      quantity={quantity}
                      formatMoney={money.format}
                    />
                  ) : (
                    <div className="rounded-2xl border border-border/70 bg-card/60 overflow-hidden">
                      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/60">
                        <div className="p-4 space-y-1">
                          <p className="text-xs font-semibold text-muted-foreground">Processing</p>
                          <p className="text-sm font-semibold">
                            {product.shipping?.processingTime || DEFAULT_SHIPPING_INFO.processingTime}
                          </p>
                        </div>
                        <div className="p-4 space-y-1">
                          <p className="text-xs font-semibold text-muted-foreground">Delivery</p>
                          <p className="text-sm font-semibold">
                            {product.shipping?.deliveryTime || DEFAULT_SHIPPING_INFO.deliveryTime}
                          </p>
                        </div>
                        <div className="p-4 space-y-1">
                          <p className="text-xs font-semibold text-muted-foreground">Shipping fee</p>
                          <p className="text-sm font-semibold">
                            {product.shipping?.fee || DEFAULT_SHIPPING_INFO.fee}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {isDesktopLayout && relatedProducts.length > 0 && (
          <div className="mt-16 space-y-6">
            <h2 className="text-xl font-bold">You may also like</h2>
            <div className="md:grid md:grid-cols-4 md:gap-4">
              <div className="md:contents">
                {relatedForDisplay.map((related) => (
                  <div key={related.id} className="md:contents">
                    <ShopItemCard
                      product={related}
                      onViewDetails={() => navigate(`/shop/product/${encodeURIComponent(related.id)}`)}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {isDesktopLayout && !isLoading && product && (
          <ReviewSection
            productId={product.id}
            importedReviews={product.importedReviews}
            supplierRating={product.aeRating}
            supplierReviewCount={product.aeReviewCount}
          />
        )}

        {!isDesktopLayout && !isLoading && product && (
          <div className="mt-10 space-y-8">
            {relatedProducts.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-xl font-bold">You may also like</h2>
                <div className="-mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-pl-4 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                  {relatedForDisplay.map((related) => (
                    <div key={related.id} className="w-[42%] min-w-[150px] max-w-[190px] flex-shrink-0 snap-start">
                      <ShopItemCard
                        product={related}
                        onViewDetails={() => navigate(`/shop/product/${encodeURIComponent(related.id)}`)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-0">
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <h2 className="text-base font-bold">{product.title}</h2>
                <div className="flex items-center gap-1 rounded-full border border-border/60 bg-transparent p-1">
                  <button
                    onClick={() => {
                      setMobileInfoTab("description");
                      mobileDescRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={`rounded-full px-3 py-1 text-xs transition-colors ${
                      mobileInfoTab === "description"
                        ? "font-bold text-foreground bg-muted"
                        : "font-medium text-muted-foreground"
                    }`}
                  >
                    Description
                  </button>
                  <button
                    onClick={() => {
                      setMobileInfoTab("reviews");
                      mobileReviewsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={`rounded-full px-3 py-1 text-xs transition-colors ${
                      mobileInfoTab === "reviews"
                        ? "font-bold text-foreground bg-muted"
                        : "font-medium text-muted-foreground"
                    }`}
                  >
                    Reviews
                  </button>
                </div>
              </div>

              <div ref={mobileDescRef} className="space-y-3 scroll-mt-4">
                <ProductInfoSections key={product.id} html={product.description} />

                {renderProductShowcase("mt-4")}

                <div className="grid grid-cols-2 gap-4 text-sm pt-2">
                  <div className="flex items-center gap-2">
                    <Store className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-medium">Store</p>
                      <p className="text-muted-foreground">
                        {isAliExpressProduct
                          ? [
                              product.storeName || "Verified Seller",
                              product.storeScore ? `${product.storeScore.toFixed(1)}★` : null,
                              !product.storeScore && product.storePositiveRate
                                ? `${Math.round(product.storePositiveRate)}% positive`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : "Marketplace"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-medium">Shipping</p>
                      <p className="text-muted-foreground">Fast Delivery</p>
                    </div>
                  </div>
                </div>
              </div>

              <div ref={mobileReviewsRef} className="mt-4 scroll-mt-4">
                <ReviewSection
                  productId={product.id}
                  importedReviews={product.importedReviews}
                  supplierRating={product.aeRating}
                  supplierReviewCount={product.aeReviewCount}
                  compact
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Report listing dialog */}
      <AlertDialog open={reportOpen} onOpenChange={setReportOpen}>
        <AlertDialogContent
          className="
            inset-x-0 bottom-0 top-auto left-0 right-0 translate-x-0 translate-y-0
            w-full max-w-full rounded-t-2xl rounded-b-none border-b-0
            max-h-[88vh] overflow-y-auto
            pb-[max(1.5rem,env(safe-area-inset-bottom))]
            data-[state=open]:slide-in-from-bottom data-[state=open]:slide-in-from-left-0 data-[state=open]:slide-in-from-top-0
            data-[state=closed]:slide-out-to-bottom data-[state=closed]:slide-out-to-left-0 data-[state=closed]:slide-out-to-top-0
            sm:inset-auto sm:left-[50%] sm:right-auto sm:top-[50%] sm:bottom-auto
            sm:translate-x-[-50%] sm:translate-y-[-50%]
            sm:w-full sm:max-w-lg sm:rounded-lg sm:border sm:max-h-none sm:overflow-visible sm:pb-6
            sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=open]:slide-in-from-top-[48%] sm:data-[state=open]:slide-in-from-bottom-0
            sm:data-[state=closed]:slide-out-to-left-1/2 sm:data-[state=closed]:slide-out-to-top-[48%] sm:data-[state=closed]:slide-out-to-bottom-0
          "
        >
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted sm:hidden" />

          <AlertDialogHeader>
            <AlertDialogTitle>Report this listing</AlertDialogTitle>
            <AlertDialogDescription>
              Help us keep Pexly safe. Tell us what&apos;s wrong with this product and our trust &amp; safety team will review it.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-4">
            <RadioGroup value={reportReason} onValueChange={setReportReason} className="space-y-2">
              <div className="flex items-center gap-2">
                <RadioGroupItem value="counterfeit" id="report-counterfeit" />
                <Label htmlFor="report-counterfeit" className="font-normal cursor-pointer">
                  Counterfeit or fake item
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="prohibited" id="report-prohibited" />
                <Label htmlFor="report-prohibited" className="font-normal cursor-pointer">
                  Prohibited or illegal item
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="misleading" id="report-misleading" />
                <Label htmlFor="report-misleading" className="font-normal cursor-pointer">
                  Misleading description or images
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="scam" id="report-scam" />
                <Label htmlFor="report-scam" className="font-normal cursor-pointer">
                  Scam or fraudulent seller
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="ip" id="report-ip" />
                <Label htmlFor="report-ip" className="font-normal cursor-pointer">
                  Intellectual property infringement
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="other" id="report-other" />
                <Label htmlFor="report-other" className="font-normal cursor-pointer">
                  Other
                </Label>
              </div>
            </RadioGroup>

            <div className="space-y-1.5">
              <Label htmlFor="report-details" className="text-sm">
                Additional details (optional)
              </Label>
              <Textarea
                id="report-details"
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Add any context that will help us review this listing…"
                rows={4}
                maxLength={1000}
              />
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmittingReport}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSubmitReport} disabled={isSubmittingReport}>
              {isSubmittingReport ? "Submitting…" : "Submit report"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
