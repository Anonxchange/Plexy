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

  const reset = useCallback(() => {
    requestId.current++;
    setRates([]);
    setError(null);
    setIsLoading(false);
  }, []);

  return { rates, isLoading, error, fetchRates, reset };
}
