import { useState, useMemo, useEffect } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { MapPin, Truck, Clock, Loader2, Package, AlertCircle, ChevronRight, RotateCcw, ShieldCheck } from "@/lib/icons";
import { formatPrice, getMarketCountry, MARKET_CHANGED_EVENT } from "@/lib/aliexpress-service";
import { getCountryCode } from "@/lib/geo";
import { normalizeShippingMethodName, useAeShippingRates } from "@/hooks/use-ae-shipping-rates";
import type { ShippingInfo } from "./shipping-types";

// ─── Country list ─────────────────────────────────────────────────────────────
const ALL_COUNTRIES: { code: string; name: string }[] = [
  { code: "AF", name: "Afghanistan" }, { code: "AL", name: "Albania" }, { code: "DZ", name: "Algeria" },
  { code: "AR", name: "Argentina" }, { code: "AU", name: "Australia" }, { code: "AT", name: "Austria" },
  { code: "BE", name: "Belgium" }, { code: "BR", name: "Brazil" }, { code: "CA", name: "Canada" },
  { code: "CL", name: "Chile" }, { code: "CN", name: "China" }, { code: "CO", name: "Colombia" },
  { code: "HR", name: "Croatia" }, { code: "CZ", name: "Czech Republic" }, { code: "DK", name: "Denmark" },
  { code: "EG", name: "Egypt" }, { code: "FI", name: "Finland" }, { code: "FR", name: "France" },
  { code: "DE", name: "Germany" }, { code: "GH", name: "Ghana" }, { code: "GR", name: "Greece" },
  { code: "HK", name: "Hong Kong" }, { code: "HU", name: "Hungary" }, { code: "IN", name: "India" },
  { code: "ID", name: "Indonesia" }, { code: "IE", name: "Ireland" }, { code: "IL", name: "Israel" },
  { code: "IT", name: "Italy" }, { code: "JP", name: "Japan" }, { code: "JO", name: "Jordan" },
  { code: "KE", name: "Kenya" }, { code: "KW", name: "Kuwait" }, { code: "MY", name: "Malaysia" },
  { code: "MX", name: "Mexico" }, { code: "MA", name: "Morocco" }, { code: "NL", name: "Netherlands" },
  { code: "NZ", name: "New Zealand" }, { code: "NG", name: "Nigeria" }, { code: "NO", name: "Norway" },
  { code: "PK", name: "Pakistan" }, { code: "PH", name: "Philippines" }, { code: "PL", name: "Poland" },
  { code: "PT", name: "Portugal" }, { code: "QA", name: "Qatar" }, { code: "RO", name: "Romania" },
  { code: "RU", name: "Russia" }, { code: "SA", name: "Saudi Arabia" }, { code: "SG", name: "Singapore" },
  { code: "ZA", name: "South Africa" }, { code: "KR", name: "South Korea" }, { code: "ES", name: "Spain" },
  { code: "SE", name: "Sweden" }, { code: "CH", name: "Switzerland" }, { code: "TW", name: "Taiwan" },
  { code: "TH", name: "Thailand" }, { code: "TR", name: "Turkey" }, { code: "UA", name: "Ukraine" },
  { code: "AE", name: "United Arab Emirates" }, { code: "GB", name: "United Kingdom" },
  { code: "US", name: "United States" }, { code: "VN", name: "Vietnam" },
];

function parseMultiValue(raw: string | undefined): string[] {
  if (!raw) return [];
  raw = raw.trim();
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {}
  }
  return raw.split(/[,|;]+/).map((s) => s.trim()).filter(Boolean);
}

function parseFee(raw: string | undefined): number | null {
  if (!raw) return null;
  if (raw.startsWith("{")) {
    try {
      const obj = JSON.parse(raw);
      const first = Object.values(obj)[0];
      const n = parseFloat(String(first));
      return isNaN(n) ? null : n;
    } catch {}
  }
  const match = raw.match(/[\d.]+/);
  return match ? parseFloat(match[0]) : null;
}

interface ParsedShipping {
  methods: string[];
  processingTimes: string[];
  deliveryTimes: string[];
  fees: (number | null)[];
  availableCountryCodes: string[];
  shipsFrom: string;
}

const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

function formatDeliveryDateRange(minDays?: number | null, maxDays?: number | null, rawText?: string): string {
  let min = typeof minDays === "number" && Number.isFinite(minDays) && minDays >= 0 ? Math.round(minDays) : null;
  let max = typeof maxDays === "number" && Number.isFinite(maxDays) && maxDays >= 0 ? Math.round(maxDays) : null;

  if (min === null && max === null && rawText) {
    const rangeMatch = /(\d+)\s*[–\-to]+\s*(\d+)/i.exec(rawText);
    if (rangeMatch) {
      min = Number(rangeMatch[1]);
      max = Number(rangeMatch[2]);
    } else {
      const singleMatch = /(\d+)\s*(?:business\s*)?days?/i.exec(rawText);
      if (singleMatch) {
        min = Number(singleMatch[1]);
        max = min;
      }
    }
  }

  if (min === null && max === null) {
    return rawText || "Varies by carrier";
  }

  const now = Date.now();
  const start = new Date(now + (min ?? max!) * 86400_000);
  const end = new Date(now + (max ?? min!) * 86400_000);
  const startStr = SHORT_DATE_FMT.format(start);
  const endStr = SHORT_DATE_FMT.format(end);

  if (startStr === endStr) return startStr;
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `${startStr} – ${end.getDate()}`;
  }
  return `${startStr} – ${endStr}`;
}

function parseShipping(shipping: ShippingInfo | undefined): ParsedShipping {
  const methods = parseMultiValue(shipping?.method).map((m) => normalizeShippingMethodName(m));
  const processingTimes = parseMultiValue(shipping?.processingTime);
  const deliveryTimes = parseMultiValue(shipping?.deliveryTime);
  const rawFees = parseMultiValue(shipping?.fee);
  const fees = rawFees.length ? rawFees.map((f) => parseFee(f)) : [parseFee(shipping?.fee)];

  const shipToRaw = shipping?.shipTo || "";
  let availableCountryCodes: string[] = [];
  if (
    shipToRaw.toLowerCase() === "worldwide" ||
    shipToRaw.toLowerCase() === "select at checkout" ||
    shipToRaw === ""
  ) {
    availableCountryCodes = ALL_COUNTRIES.map((c) => c.code);
  } else {
    const tokens = parseMultiValue(shipToRaw);
    availableCountryCodes = tokens
      .map((t) => {
        const upper = t.toUpperCase().trim();
        if (ALL_COUNTRIES.some((c) => c.code === upper)) return upper;
        const byName = ALL_COUNTRIES.find(
          (c) => c.name.toLowerCase() === t.toLowerCase(),
        );
        return byName?.code || null;
      })
      .filter((c): c is string => c !== null);
    if (availableCountryCodes.length === 0) {
      availableCountryCodes = ALL_COUNTRIES.map((c) => c.code);
    }
  }

  return {
    methods: methods.length ? methods : ["Pexly Standard Shipping"],
    processingTimes,
    deliveryTimes,
    fees,
    availableCountryCodes,
    shipsFrom: shipping?.shipsFrom || "Supplier warehouse",
  };
}

// ─── Props ────────────────────────────────────────────────────────────────────
interface ShippingEstimatorProps {
  shipping: ShippingInfo | undefined;
  productPrice: number;
  currency: string;
  variantId: string | undefined;
  productTitle: string;
  productImage?: string;
  // AliExpress products: quotes come from the ae-shipping edge function (cached)
  aeProductId?: string;
  aeSkuId?: string;
  quantity?: number;
  /** Formats a USD amount in the visitor's currency */
  formatMoney?: (usd: number) => string;
}

// ─── Component ────────────────────────────────────────────────────────────────
export function ShippingEstimator({
  shipping,
  currency,
  aeProductId,
  aeSkuId,
  quantity = 1,
  formatMoney,
}: ShippingEstimatorProps) {
  const isAe = !!aeProductId;
  const parsed = useMemo(() => parseShipping(shipping), [shipping]);
  const availableCountries = useMemo(
    () => ALL_COUNTRIES.filter((c) => parsed.availableCountryCodes.includes(c.code)),
    [parsed.availableCountryCodes],
  );

  const [selectedCountry, setSelectedCountry] = useState<string>(() => {
    const saved = getMarketCountry();
    if (saved && ALL_COUNTRIES.some((c) => c.code === saved)) return saved;
    return "";
  });
  const [selectedMethodIdx, setSelectedMethodIdx] = useState(0);
  const [shippingExpanded, setShippingExpanded] = useState(false);
  const [securityExpanded, setSecurityExpanded] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);

  const aeRates = useAeShippingRates();
  const { rates, isLoading: isLoadingRates, error: ratesError, fetchRates, reset } = aeRates;

  // AliExpress: re-quote when country, variant or quantity changes
  useEffect(() => {
    if (!isAe) return;
    if (!selectedCountry) { reset(); return; }
    fetchRates({ productId: aeProductId!, skuId: aeSkuId, country: selectedCountry, quantity });
  }, [isAe, aeProductId, aeSkuId, selectedCountry, quantity, fetchRates, reset]);

  // Keep synced with the header shop country changer
  useEffect(() => {
    const onMarketChange = (e: Event) => {
      const code = (e as CustomEvent<{ countryCode?: string }>).detail?.countryCode;
      if (code && availableCountries.some((c) => c.code === code)) {
        setSelectedCountry(code);
      }
    };
    window.addEventListener(MARKET_CHANGED_EVENT, onMarketChange);
    return () => window.removeEventListener(MARKET_CHANGED_EVENT, onMarketChange);
  }, [availableCountries]);

  // Auto-detect user's country via preference or IP on mount, fall back to US then first available
  useEffect(() => {
    const saved = getMarketCountry();
    if (saved && availableCountries.some((c) => c.code === saved)) {
      setSelectedCountry(saved);
      return;
    }
    let cancelled = false;
    async function detectCountry() {
      const code = await getCountryCode().catch(() => "");
      if (cancelled) return;
      const match = availableCountries.find((c) => c.code === code);
      const fallback =
        availableCountries.find((c) => c.code === "US") ??
        availableCountries[0];
      setSelectedCountry(match?.code ?? fallback?.code ?? "");
    }
    detectCountry();
    return () => { cancelled = true; };
  }, [availableCountries]);

  // Reset method selection when live rates change
  useEffect(() => {
    setSelectedMethodIdx(0);
  }, [rates]);

  const handleCountryChange = (code: string) => {
    setSelectedCountry(code);
  };

  // ─── Resolve display values from live rates or static data ───────────────
  const useLiveRates = rates.length > 0;

  const displayMethods = useLiveRates
    ? rates.map((r) => normalizeShippingMethodName(r.logisticAftName || r.logisticName))
    : parsed.methods;

  const selectedRate = useLiveRates ? rates[selectedMethodIdx] ?? rates[0] : null;
  const activeMethodName = displayMethods[selectedMethodIdx] ?? displayMethods[0] ?? "Pexly Standard Shipping";

  const deliveryTime = useLiveRates && selectedRate
    ? formatDeliveryDateRange(selectedRate.minDeliveryTime, selectedRate.maxDeliveryTime)
    : formatDeliveryDateRange(null, null, parsed.deliveryTimes[selectedMethodIdx] ?? parsed.deliveryTimes[0] ?? "7–20 days");

  const processingTime = parsed.processingTimes[selectedMethodIdx] ?? parsed.processingTimes[0] ?? "Calculated at checkout";

  const fee = useLiveRates && selectedRate
    ? selectedRate.logisticPrice
    : parsed.fees[selectedMethodIdx] ?? parsed.fees[0];

  const feeCurrency = useLiveRates && selectedRate
    ? (selectedRate.logisticPriceCur || currency)
    : currency;

  const isFreeShipping = Boolean((useLiveRates && selectedRate?.free) || fee === 0);

  const shippingCostDisplay =
    fee === null || fee === undefined
      ? "Calculated at checkout"
      : isFreeShipping
      ? "Free shipping"
      : isAe && formatMoney
      ? formatMoney(fee as number)
      : formatPrice(fee as number, feeCurrency);

  return (
    <div className="-mx-4 sm:mx-0 border-b sm:border sm:rounded-2xl border-border/70 bg-card overflow-hidden space-y-0 sm:shadow-sm">
      {/* Pexly commitment header */}
      <div className="px-4 pt-3.5 pb-1 flex items-center gap-2">
        <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-extrabold leading-none bg-[#bef264] text-[#091e1c]">
          Pexly
        </span>
        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
          Pexly commitment
        </p>
      </div>

      {/* Shipping — comes first; tap to expand destination & method */}
      <button
        type="button"
        onClick={() => setShippingExpanded((v) => !v)}
        className="w-full flex items-start justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
      >
        <div className="flex items-start gap-3 min-w-0">
          <Truck className="h-4 w-4 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div className="min-w-0">
            {isLoadingRates ? (
              <div className="h-4 w-40 bg-muted animate-pulse rounded" />
            ) : isFreeShipping ? (
              <p className="text-sm font-semibold text-foreground truncate">
                Free shipping
              </p>
            ) : (
              <p className="text-sm font-semibold text-foreground truncate">
                Shipping: {shippingCostDisplay}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              {isLoadingRates
                ? "Calculating…"
                : `Delivery: ${deliveryTime} · ${activeMethodName}`}
            </p>
          </div>
        </div>
        <ChevronRight
          className={`h-4 w-4 mt-0.5 text-muted-foreground shrink-0 transition-transform ${
            shippingExpanded ? "rotate-90" : ""
          }`}
        />
      </button>

      {shippingExpanded && (
        <div className="px-4 pb-4 space-y-3 border-t border-border/60 bg-muted/20">
          {/* Country */}
          <div className="flex items-center justify-between gap-3 pt-3">
            <label className="text-sm font-semibold flex items-center gap-2">
              <MapPin className="h-4 w-4 text-primary" />
              Ship to
            </label>
            <Select value={selectedCountry} onValueChange={handleCountryChange}>
              <SelectTrigger className="w-[min(13rem,60%)] h-10 text-sm">
                <SelectValue placeholder="Select country" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {availableCountries.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Shipping Method */}
          {isLoadingRates ? (
            <div className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Fetching shipping rates…
            </div>
          ) : ratesError && isAe ? (
            <div className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
              <AlertCircle className="h-3.5 w-3.5 text-destructive flex-shrink-0" />
              <span>Could not load live rates. Showing estimated data.</span>
            </div>
          ) : !isAe && parsed.methods.length === 1 && parsed.methods[0] === "Pexly Standard Shipping" && !parsed.fees[0] ? (
            <div className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
              <AlertCircle className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
              <span>Shipping estimate not available for this product.</span>
            </div>
          ) : displayMethods.length > 1 ? (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5" />
                Shipping method
              </label>
              <div className="flex flex-wrap gap-2">
                {displayMethods.map((m, i) => {
                  const rate = useLiveRates ? rates[i] : null;
                  const rateLabel = rate
                    ? rate.free || rate.logisticPrice === 0
                      ? "Free shipping"
                      : rate.logisticPrice !== null && rate.logisticPrice !== undefined
                      ? isAe && formatMoney
                        ? formatMoney(rate.logisticPrice)
                        : formatPrice(rate.logisticPrice, rate.logisticPriceCur || currency)
                      : null
                    : null;
                  return (
                    <button
                      key={`${m}-${i}`}
                      onClick={() => setSelectedMethodIdx(i)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border-2 transition-all ${
                        selectedMethodIdx === i
                          ? "bg-foreground text-background border-foreground"
                          : "bg-background text-foreground border-border/40 hover:border-primary/50"
                      }`}
                    >
                      {m}{rateLabel ? ` · ${rateLabel}` : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5" />
                Shipping method
              </p>
              <p className="text-sm font-semibold">
                {displayMethods[0]}{isFreeShipping ? " · Free shipping" : ""}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Delivery: {deliveryTime}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Processing: {processingTime}
            </span>
            <span className="flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5" />
              Ships from {parsed.shipsFrom}
            </span>
            {useLiveRates && (
              <span className="text-primary bg-primary/10 px-2 py-0.5 rounded-full font-medium">
                Live rates
              </span>
            )}
          </div>
        </div>
      )}

      <Separator />

      {/* Refund policy */}
      <button
        type="button"
        onClick={() => setRefundOpen(true)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <RotateCcw className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-sm font-semibold text-foreground">
            Refund policy
          </span>
        </div>
        <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
      </button>

      <Separator />

      {/* Security & Privacy */}
      <div>
        <button
          type="button"
          onClick={() => setSecurityExpanded((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <p className="text-sm min-w-0 truncate">
              <span className="font-semibold text-foreground">Security &amp; Privacy</span>{" "}
              <span className="text-xs text-muted-foreground">
                Safe payments · Secure personal details
              </span>
            </p>
          </div>
          <ChevronRight
            className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${
              securityExpanded ? "rotate-90" : ""
            }`}
          />
        </button>
        {securityExpanded && (
          <div className="px-4 pb-3 pl-11 space-y-1 text-xs text-muted-foreground">
            <p>Safe payments: We do not share your personal details with third parties.</p>
            <p>Secure personal details: We protect your privacy and keep your data safe.</p>
          </div>
        )}
      </div>

      {/* Refund policy — bottom sheet on mobile, centered popup from sm breakpoint up */}
      {refundOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
          onClick={() => setRefundOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="refund-sheet-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-background rounded-t-2xl sm:rounded-2xl p-5 max-h-[80vh] overflow-y-auto sm:shadow-xl"
          >
            <div className="flex items-center justify-between mb-3">
              <h2 id="refund-sheet-title" className="text-sm font-bold flex items-center gap-2">
                <RotateCcw className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Refund policy
              </h2>
              <button
                type="button"
                onClick={() => setRefundOpen(false)}
                aria-label="Close"
                className="text-muted-foreground hover:text-foreground text-lg leading-none px-1"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-sm text-muted-foreground">
              <div>
                <p className="text-xs font-semibold text-foreground mb-1">You're covered if:</p>
                <ul className="space-y-1 list-disc pl-4">
                  <li>Your order isn't delivered within the stated delivery window</li>
                  <li>You receive the wrong item or one that doesn't match the listing</li>
                  <li>The item arrives damaged or defective — report it within 7 days of delivery</li>
                </ul>
              </div>

              <div>
                <p className="text-xs font-semibold text-foreground mb-1">Not covered:</p>
                <ul className="space-y-1 list-disc pl-4">
                  <li>Change of mind after an order has shipped</li>
                  <li>Custom, personalised, or made-to-order items (unless defective)</li>
                </ul>
              </div>

              <p>
                To request a refund, open the order in your dashboard and submit a request with photos of the issue. Most decisions are made within 10 business days (up to 21 for complex or cross-border cases), and approved refunds are processed within 3 business days of that decision.
              </p>
              <p>
                If a return is required, ship the item back within 14 days of approval; a restocking fee of up to 15% may apply to non-defective returns.
              </p>

              <a
                href="https://www.pexly.app/en/refund-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-primary font-medium hover:underline underline-offset-2 pt-1"
              >
                View full refund policy →
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
