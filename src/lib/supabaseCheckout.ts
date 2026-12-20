import type { OrderPayload, PaymentMethodId } from '../data/checkoutData';

const SUPABASE_URL =
  ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '')
    .trim()
    .replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? ''
).trim();

export function isSupabaseConfigured(): boolean {
  return (
    Boolean(SUPABASE_URL) &&
    Boolean(SUPABASE_ANON_KEY) &&
    !SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
    !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
  );
}

async function invokeFunction<TResponse>(
  name: string,
  body: Record<string, unknown>
): Promise<TResponse> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase environment variables are not configured.');
  }

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(message);
  }

  return data as TResponse;
}

export interface CreateOrderResponse {
  orderNumber: string;
  invoiceId: string;
  paymentMethod: PaymentMethodId;
  redirectUrl?: string;
  crypto?: {
    payCurrency: string;
    payAddress: string;
    payAmount: string;
    expiresAt: string;
  };
}

export interface PromoCheckResponse {
  valid: boolean;
  code?: string;
  discountPercent?: number;
  message?: string;
}

export interface InvoiceStatusResponse {
  invoiceId: string;
  status: 'pending' | 'confirming' | 'partially_paid' | 'paid' | 'expired' | 'failed';
  confirmations?: number;
  receivedAmount?: string;
  remainingAmount?: string;
}

export function createSupabaseCheckoutOrder(
  order: OrderPayload,
  paymentMethod: PaymentMethodId,
  payCurrency?: string
): Promise<CreateOrderResponse> {
  return invokeFunction<CreateOrderResponse>('checkout-create', {
    order,
    paymentMethod,
    payCurrency,
  });
}

export function checkSupabasePromoCode(
  code: string,
  subtotalNgn: number
): Promise<PromoCheckResponse> {
  return invokeFunction<PromoCheckResponse>('checkout-promo', {
    code,
    subtotalNgn,
  });
}

export function checkSupabaseInvoiceStatus(
  invoiceId: string
): Promise<InvoiceStatusResponse> {
  return invokeFunction<InvoiceStatusResponse>('checkout-status', {
    invoiceId,
  });
}
