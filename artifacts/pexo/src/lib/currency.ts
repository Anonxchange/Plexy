// Display currency: synced with the shop delivery country (and auto-detected on first visit),
// overridable directly if needed. Prices are stored in USD; rates come from the exchange_rates
// table (updated every 3h by ae-sync).
import { useEffect, useState, useCallback } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { getCountryCode } from "@/lib/geo";
import { getCountryPreferences } from "@/lib/country-preferences";

export const CURRENCY_CHANGED_EVENT = "pexly:currency-changed";
const MARKET_CHANGED_EVENT = "pexly:market-changed";
const STORAGE_KEY = "pexly_currency";

const EURO = ["AT","BE","HR","CY","EE","FI","FR","DE","GR","IE","IT","LV","LT","LU","MT","NL","PT","SK","SI","ES","AD","MC","SM","VA","ME","XK"];
export const COUNTRY_CURRENCY: Record<string, string> = {
  NG: "NGN", GH: "GHS", KE: "KES", ZA: "ZAR", EG: "EGP", MA: "MAD", UG: "UGX", TZ: "TZS", RW: "RWF",
  ET: "ETB", DZ: "DZD", TN: "TND", MU: "MUR", BW: "BWP", ZM: "ZMW", MW: "MWK", AO: "AOA", MZ: "MZN",
  CM: "XAF", GA: "XAF", CG: "XAF", TD: "XAF", CF: "XAF", GQ: "XAF",
  SN: "XOF", CI: "XOF", BJ: "XOF", TG: "XOF", BF: "XOF", ML: "XOF", NE: "XOF", GW: "XOF",
  US: "USD", PR: "USD", VI: "USD", GU: "USD", AS: "USD", MP: "USD", UM: "USD", EC: "USD", PA: "USD", SV: "USD",
  CA: "CAD", MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN", UY: "UYU", PY: "PYG", BO: "BOB",
  CR: "CRC", DO: "DOP", GT: "GTQ", HN: "HNL", NI: "NIO", JM: "JMD", TT: "TTD", BB: "BBD", BS: "BSD", BZ: "BZD", GY: "GYD",
  GB: "GBP", IM: "GBP", JE: "GBP", GG: "GBP", GI: "GIP",
  CH: "CHF", LI: "CHF", SE: "SEK", NO: "NOK", SJ: "NOK", DK: "DKK", FO: "DKK", GL: "DKK", IS: "ISK",
  PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", RS: "RSD", BA: "BAM", AL: "ALL", MK: "MKD", MD: "MDL",
  UA: "UAH", GE: "GEL", AM: "AMD", AZ: "AZN", BY: "BYN", RU: "RUB", TR: "TRY",
  AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", BH: "BHD", OM: "OMR", IL: "ILS", JO: "JOD", LB: "LBP", IQ: "IQD", YE: "YER",
  IN: "INR", PK: "PKR", BD: "BDT", LK: "LKR", NP: "NPR", MV: "MVR",
  ID: "IDR", MY: "MYR", PH: "PHP", TH: "THB", VN: "VND", SG: "SGD", BN: "BND", KH: "KHR", LA: "LAK", MM: "MMK",
  JP: "JPY", KR: "KRW", CN: "CNY", HK: "HKD", MO: "MOP", TW: "TWD", MN: "MNT",
  KZ: "KZT", UZ: "UZS", KG: "KGS", TJ: "TJS", TM: "TMT", AF: "AFN",
  AU: "AUD", CX: "AUD", CC: "AUD", HM: "AUD", NF: "AUD", NR: "AUD", TV: "AUD", KI: "AUD",
  NZ: "NZD", CK: "NZD", NU: "NZD", PN: "NZD", TK: "NZD",
  FJ: "FJD", PG: "PGK", WS: "WST", TO: "TOP", VU: "VUV", SB: "SBD",
  ...Object.fromEntries(EURO.map((c) => [c, "EUR"])),
};

export function countryToCurrency(countryCode?: string | null): string {
  if (!countryCode) return "USD";
  return COUNTRY_CURRENCY[countryCode.trim().toUpperCase()] ?? "USD";
}

// Currencies offered in a switcher (any currency with a rate works).
export const POPULAR_CURRENCIES = ["NGN", "USD", "GBP", "EUR", "GHS", "KES", "ZAR", "CAD"];

let ratesPromise: Promise<Record<string, number>> | null = null;
export function loadRates(): Promise<Record<string, number>> {
  if (!isSupabaseConfigured()) {
    return Promise.resolve({});
  }
  if (!ratesPromise) {
    ratesPromise = (async () => {
      const supabase = await getSupabase();
      const { data, error } = await supabase.from("exchange_rates").select("currency, rate_from_usd");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((r: any) => [r.currency, Number(r.rate_from_usd)]));
    })().catch((e) => {
      ratesPromise = null; // retry on next mount
      throw e;
    });
  }
  return ratesPromise;
}

let detectedPromise: Promise<string> | null = null;
function detectCurrency(): Promise<string> {
  const deliveryCountry = getCountryPreferences().delivery?.country;
  if (deliveryCountry) {
    return Promise.resolve(countryToCurrency(deliveryCountry));
  }
  if (!detectedPromise) {
    detectedPromise = getCountryCode()
      .then((code) => countryToCurrency(code))
      .catch(() => "USD");
  }
  return detectedPromise;
}

function readStored(): string | null {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

function writeStored(code: string) {
  try { localStorage.setItem(STORAGE_KEY, code); } catch { /* private mode */ }
}

export function setCurrencyForCountry(countryCode: string): string {
  const cur = countryToCurrency(countryCode);
  writeStored(cur);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CURRENCY_CHANGED_EVENT, { detail: cur }));
  }
  return cur;
}

/** Large-unit currencies (NGN, KES, JPY…) show whole numbers rounded up to the next 10. */
export function displayAmount(usd: number, rate: number): number {
  const v = usd * rate;
  if (rate >= 50) return Math.ceil(v / 10) * 10;
  return Math.ceil(v * 100) / 100;
}

export function formatCurrencyAmount(usd: number, currencyCode: string, rate = 1): string {
  const safeUsd = Number.isFinite(usd) ? usd : 0;
  const amount = displayAmount(safeUsd, rate);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode || "USD",
      maximumFractionDigits: rate >= 50 ? 0 : 2,
      minimumFractionDigits: rate >= 50 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currencyCode || "USD"} ${amount.toLocaleString()}`;
  }
}

export function useCurrency() {
  const initialCountry = typeof window !== "undefined" ? getCountryPreferences().delivery?.country : undefined;
  const [currency, setCurrencyState] = useState<string>(
    () => (initialCountry ? countryToCurrency(initialCountry) : null) ?? readStored() ?? "USD",
  );
  const [rates, setRates] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const savedDelivery = getCountryPreferences().delivery?.country;
    const initialPromise = savedDelivery
      ? Promise.resolve(countryToCurrency(savedDelivery))
      : readStored()
        ? Promise.resolve(readStored()!)
        : detectCurrency();

    Promise.all([loadRates().catch(() => ({} as Record<string, number>)), initialPromise])
      .then(([r, cur]) => {
        if (cancelled) return;
        setRates(r);
        setCurrencyState(r[cur] ? cur : "USD");
        setReady(true);
      });

    const onCurrencyChange = (e: Event) => {
      const nextCur = (e as CustomEvent<string>).detail;
      if (nextCur) setCurrencyState(nextCur);
    };
    const onMarketChange = (e: Event) => {
      const countryCode = (e as CustomEvent<{ countryCode?: string }>).detail?.countryCode;
      if (countryCode) {
        const nextCur = countryToCurrency(countryCode);
        writeStored(nextCur);
        setCurrencyState(nextCur);
      }
    };
    window.addEventListener(CURRENCY_CHANGED_EVENT, onCurrencyChange);
    window.addEventListener(MARKET_CHANGED_EVENT, onMarketChange);
    return () => {
      cancelled = true;
      window.removeEventListener(CURRENCY_CHANGED_EVENT, onCurrencyChange);
      window.removeEventListener(MARKET_CHANGED_EVENT, onMarketChange);
    };
  }, []);

  const rate = currency === "USD" ? 1 : rates[currency] ?? 1;
  const effective = currency !== "USD" && !rates[currency] ? "USD" : currency;

  const convert = useCallback((usd: number) => displayAmount(usd, rate), [rate]);
  const format = useCallback((usd: number) => formatCurrencyAmount(usd, effective, rate), [rate, effective]);

  const setCurrency = useCallback((code: string) => {
    writeStored(code);
    window.dispatchEvent(new CustomEvent(CURRENCY_CHANGED_EVENT, { detail: code }));
  }, []);

  return { currency: effective, rate, ready, convert, format, setCurrency };
}
