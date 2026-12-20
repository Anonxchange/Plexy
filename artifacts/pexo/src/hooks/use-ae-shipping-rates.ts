// Live shipping quotes for AliExpress products via the ae-shipping edge function
// (which serves cached quotes, so this doesn't hit AliExpress on every visit).
import { useCallback, useRef, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export interface AeShippingRate {
  logisticName: string;
  logisticAftName: string;
  minDeliveryTime: number | null;
  maxDeliveryTime: number | null;
  logisticPrice: number | null; // USD
  logisticPriceCur: string;
  free: boolean;
}

export function normalizeShippingMethodName(raw?: string | null): string {
  const cleaned = String(raw ?? "")
    .replace(/aliexpress/gi, "Pexly")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /^standard shipping$/i.test(cleaned)) {
    return "Pexly Standard Shipping";
  }
  return cleaned;
}

export function useAeShippingRates() {
  const [rates, setRates] = useState<AeShippingRate[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const fetchRates = useCallback(async (args: { productId: string; skuId?: string; country: string; quantity?: number }) => {
    const id = ++requestId.current;
    if (!isSupabaseConfigured()) {
      setRates([]);
      setError(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.functions.invoke("ae-shipping", {
        body: { product_id: args.productId, sku_id: args.skuId ?? "", country: args.country, quantity: args.quantity ?? 1 },
      });
      if (id !== requestId.current) return;
      if (error) throw error;
      const options: any[] = Array.isArray(data?.options) ? data.options : [];
      setRates(options.map((o) => {
        const methodName = normalizeShippingMethodName(o.method);
        return {
          logisticName: methodName,
          logisticAftName: methodName,
          minDeliveryTime: o.min_days ?? null,
          maxDeliveryTime: o.max_days ?? null,
          logisticPrice: o.free ? 0 : o.fee_usd ?? null,
          logisticPriceCur: "USD",
          free: !!o.free,
        };
      }));
    } catch (e) {
      if (id !== requestId.current) return;
      setRates([]);
      setError((e as Error)?.message || "Could not load shipping rates");
    } finally {
      if (id === requestId.current) setIsLoading(false);
    }
  }, []);

  const fetchRatesForItems = useCallback(async (
    args: {
      items: Array<{ productId: string; skuId?: string; quantity?: number }>;
      country: string;
    },
  ) => {
    const id = ++requestId.current;
    if (!isSupabaseConfigured()) {
      setRates([]);
      setError(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const supabase = await getSupabase();
      const responses = await Promise.all(args.items.map((item) =>
        supabase.functions.invoke("ae-shipping", {
          body: {
            product_id: item.productId,
            sku_id: item.skuId ?? "",
            country: args.country,
            quantity: item.quantity ?? 1,
          },
        }),
      ));

      if (id !== requestId.current) return;
      const firstError = responses.find(({ error }) => error)?.error;
      if (firstError) throw firstError;

      const merged = new Map<string, AeShippingRate>();
      for (const { data } of responses) {
        const options: any[] = Array.isArray(data?.options) ? data.options : [];
        for (const option of options) {
          const methodName = normalizeShippingMethodName(option.method);
          const key = methodName.toLowerCase();
          const fee = option.free ? 0 : option.fee_usd ?? null;
          const existing = merged.get(key);
          if (!existing) {
            merged.set(key, {
              logisticName: methodName,
              logisticAftName: methodName,
              minDeliveryTime: option.min_days ?? null,
              maxDeliveryTime: option.max_days ?? null,
              logisticPrice: fee,
              logisticPriceCur: "USD",
              free: !!option.free,
            });
            continue;
          }

          const existingFee = existing.logisticPrice;
          const nextFee =
            existingFee === null || fee === null
              ? null
              : existingFee + fee;
          merged.set(key, {
            ...existing,
            minDeliveryTime:
              existing.minDeliveryTime === null
                ? option.min_days ?? null
                : option.min_days === null || option.min_days === undefined
                  ? existing.minDeliveryTime
                  : Math.min(existing.minDeliveryTime, option.min_days),
            maxDeliveryTime:
              existing.maxDeliveryTime === null
                ? option.max_days ?? null
                : option.max_days === null || option.max_days === undefined
                  ? existing.maxDeliveryTime
                  : Math.max(existing.maxDeliveryTime, option.max_days),
            logisticPrice: nextFee,
            free: existing.free && !!option.free,
          });
        }
      }
      setRates([...merged.values()]);
    } catch (e) {
      if (id !== requestId.current) return;
      setRates([]);
      setError((e as Error)?.message || "Could not load shipping rates");
    } finally {
      if (id === requestId.current) setIsLoading(false);
    }
  }, []);

  const reset = useCallback(() => {
    requestId.current++;
    setRates([]);
    setError(null);
    setIsLoading(false);
  }, []);

  return { rates, isLoading, error, fetchRates, fetchRatesForItems, reset };
}
