import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const VAT_RATE = 0.075;

const CATALOG_PRICES_NGN: Record<string, number> = {
  'mushroom-gummies-60': 72249.3,
  'lions-mane-drops-30': 38500,
  'reishi-sleep-drops-15': 21500,
};

type ShippingZone = 'ng' | 'africa' | 'eu_uk' | 'na' | 'global';

const SHIPPING_BY_ZONE_NGN: Record<ShippingZone, Record<string, number>> = {
  ng: { standard: 0, priority: 6200 },
  africa: { standard: 14500, priority: 28000 },
  eu_uk: { standard: 32000, priority: 54000 },
  na: { standard: 32000, priority: 54000 },
  global: { standard: 36000, priority: 62000 },
};

const COUNTRY_META: Record<string, { iso: string; zone: ShippingZone; currency: string }> = {
  Nigeria: { iso: 'NG', zone: 'ng', currency: 'NGN' },
  Ghana: { iso: 'GH', zone: 'africa', currency: 'GHS' },
  Kenya: { iso: 'KE', zone: 'africa', currency: 'KES' },
  'South Africa': { iso: 'ZA', zone: 'africa', currency: 'ZAR' },
  Egypt: { iso: 'EG', zone: 'africa', currency: 'EGP' },
  Morocco: { iso: 'MA', zone: 'africa', currency: 'MAD' },
  Uganda: { iso: 'UG', zone: 'africa', currency: 'UGX' },
  Tanzania: { iso: 'TZ', zone: 'africa', currency: 'TZS' },
  Rwanda: { iso: 'RW', zone: 'africa', currency: 'RWF' },
  Ethiopia: { iso: 'ET', zone: 'africa', currency: 'ETB' },
  Senegal: { iso: 'SN', zone: 'africa', currency: 'XOF' },
  'Ivory Coast': { iso: 'CI', zone: 'africa', currency: 'XOF' },
  Cameroon: { iso: 'CM', zone: 'africa', currency: 'XAF' },
  'United Kingdom': { iso: 'GB', zone: 'eu_uk', currency: 'GBP' },
  'United States': { iso: 'US', zone: 'na', currency: 'USD' },
  Canada: { iso: 'CA', zone: 'na', currency: 'CAD' },
  Germany: { iso: 'DE', zone: 'eu_uk', currency: 'EUR' },
  France: { iso: 'FR', zone: 'eu_uk', currency: 'EUR' },
  Spain: { iso: 'ES', zone: 'eu_uk', currency: 'EUR' },
  Italy: { iso: 'IT', zone: 'eu_uk', currency: 'EUR' },
  Netherlands: { iso: 'NL', zone: 'eu_uk', currency: 'EUR' },
  Ireland: { iso: 'IE', zone: 'eu_uk', currency: 'EUR' },
  Portugal: { iso: 'PT', zone: 'eu_uk', currency: 'EUR' },
  Belgium: { iso: 'BE', zone: 'eu_uk', currency: 'EUR' },
  Austria: { iso: 'AT', zone: 'eu_uk', currency: 'EUR' },
  Sweden: { iso: 'SE', zone: 'eu_uk', currency: 'SEK' },
  Norway: { iso: 'NO', zone: 'eu_uk', currency: 'NOK' },
  Denmark: { iso: 'DK', zone: 'eu_uk', currency: 'DKK' },
  Switzerland: { iso: 'CH', zone: 'eu_uk', currency: 'CHF' },
  Poland: { iso: 'PL', zone: 'eu_uk', currency: 'PLN' },
  Turkey: { iso: 'TR', zone: 'eu_uk', currency: 'TRY' },
  'United Arab Emirates': { iso: 'AE', zone: 'global', currency: 'AED' },
  'Saudi Arabia': { iso: 'SA', zone: 'global', currency: 'SAR' },
  Qatar: { iso: 'QA', zone: 'global', currency: 'QAR' },
  India: { iso: 'IN', zone: 'global', currency: 'INR' },
  Pakistan: { iso: 'PK', zone: 'global', currency: 'PKR' },
  China: { iso: 'CN', zone: 'global', currency: 'CNY' },
  Japan: { iso: 'JP', zone: 'global', currency: 'JPY' },
  'South Korea': { iso: 'KR', zone: 'global', currency: 'KRW' },
  Singapore: { iso: 'SG', zone: 'global', currency: 'SGD' },
  Malaysia: { iso: 'MY', zone: 'global', currency: 'MYR' },
  Philippines: { iso: 'PH', zone: 'global', currency: 'PHP' },
  Indonesia: { iso: 'ID', zone: 'global', currency: 'IDR' },
  Australia: { iso: 'AU', zone: 'global', currency: 'AUD' },
  'New Zealand': { iso: 'NZ', zone: 'global', currency: 'NZD' },
  Mexico: { iso: 'MX', zone: 'global', currency: 'MXN' },
  Brazil: { iso: 'BR', zone: 'global', currency: 'BRL' },
  Argentina: { iso: 'AR', zone: 'global', currency: 'ARS' },
  Colombia: { iso: 'CO', zone: 'global', currency: 'COP' },
  Jamaica: { iso: 'JM', zone: 'global', currency: 'JMD' },
};

const RATE_FROM_NGN: Record<string, number> = {
  NGN: 1,
  USD: 1 / 1550,
  GBP: 1 / 1950,
  EUR: 1 / 1680,
  GHS: 1 / 100,
  KES: 1 / 12,
  ZAR: 1 / 85,
  CAD: 1 / 1120,
  AUD: 1 / 1010,
  NZD: 1 / 920,
  EGP: 1 / 32,
  MAD: 1 / 155,
  UGX: 2.38,
  TZS: 1.7,
  RWF: 0.88,
  ETB: 0.08,
  XOF: 0.39,
  XAF: 0.39,
  CHF: 1 / 1760,
  SEK: 1 / 145,
  NOK: 1 / 142,
  DKK: 1 / 225,
  PLN: 1 / 390,
  TRY: 1 / 45,
  AED: 1 / 422,
  SAR: 1 / 413,
  QAR: 1 / 425,
  INR: 1 / 18.5,
  PKR: 1 / 5.5,
  CNY: 1 / 215,
  JPY: 1 / 10.2,
  KRW: 1.09,
  SGD: 1 / 1150,
  MYR: 1 / 350,
  PHP: 1 / 26.5,
  IDR: 10.2,
  MXN: 1 / 78,
  BRL: 1 / 265,
  ARS: 0.65,
  COP: 2.75,
  JMD: 1 / 9.9,
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Server configuration missing' }, 500);
  }

  let body: {
    order?: {
      region?: string;
      currency?: string;
      items?: {
        id: string;
        quantity: number;
        aliexpressProductId?: string;
        aliexpressSkuAttr?: string;
      }[];
      discountCode?: string;
      email?: string;
      phone?: string;
      shipping?: {
        firstName?: string;
        lastName?: string;
        country?: string;
        state?: string;
        city?: string;
        address?: string;
        apartment?: string;
        postalCode?: string;
        deliveryInstructions?: string;
        method?: string;
      };
      billing?: Record<string, unknown>;
      gift?: Record<string, unknown>;
    };
    paymentMethod?: 'card' | 'crypto' | 'gpay' | 'depay';
    payCurrency?: string;
  };

  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON payload' }, 400);
  }

  const order = body.order;
  const method = body.paymentMethod;
  if (!order || !method || !['card', 'crypto', 'gpay', 'depay'].includes(method)) {
    return json({ error: 'Invalid checkout request' }, 400);
  }

  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) {
    return json({ error: 'Cart is empty' }, 400);
  }

  const email = String(order.email ?? '').trim();
  const phone = String(order.phone ?? '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email) || phone.length < 7) {
    return json({ error: 'Valid email and phone are required' }, 400);
  }

  // Server-authoritative item pricing (never trust client unit prices).
  // When mounted inside Plexy, replace CATALOG_PRICES_NGN with a lookup against
  // `ae_products` / `ae_product_skus` / `ae_product_regional_prices`.
  const verifiedItems: {
    product_id: string;
    aliexpress_product_id: string | null;
    aliexpress_sku_attr: string | null;
    quantity: number;
    unit_price_ngn: number;
    line_total_ngn: number;
  }[] = [];

  for (const item of items) {
    const unitPrice = CATALOG_PRICES_NGN[item.id];
    const qty = Math.floor(Number(item.quantity));
    if (unitPrice === undefined || !Number.isFinite(qty) || qty < 1 || qty > 10) {
      return json({ error: 'Invalid cart item' }, 400);
    }
    verifiedItems.push({
      product_id: item.id,
      aliexpress_product_id: item.aliexpressProductId ?? null,
      aliexpress_sku_attr: item.aliexpressSkuAttr ?? null,
      quantity: qty,
      unit_price_ngn: unitPrice,
      line_total_ngn: Number((unitPrice * qty).toFixed(2)),
    });
  }

  const subtotalNgn = verifiedItems.reduce((sum, i) => sum + i.line_total_ngn, 0);
  const country = String(order.shipping?.country ?? 'Nigeria');
  const countryMeta = COUNTRY_META[country];
  const shipMethod = String(order.shipping?.method ?? 'standard');
  const shippingNgn = countryMeta ? SHIPPING_BY_ZONE_NGN[countryMeta.zone]?.[shipMethod] : undefined;
  if (shippingNgn === undefined) {
    return json({ error: 'Unsupported shipping country or method' }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceKey);

  // Server-side promo lookup
  let discountCode: string | null = null;
  let discountNgn = 0;
  if (order.discountCode) {
    const code = String(order.discountCode).trim().toUpperCase();
    const { data: promo } = await supabase
      .from('checkout_promo_codes')
      .select('code, discount_percent, active, expires_at')
      .eq('code', code)
      .maybeSingle();

    const notExpired = !promo?.expires_at || new Date(promo.expires_at) > new Date();
    if (promo?.active && notExpired) {
      discountCode = promo.code;
      discountNgn = Number(((subtotalNgn * Number(promo.discount_percent)) / 100).toFixed(2));
    }
  }

  const discountedSubtotal = Math.max(0, subtotalNgn - discountNgn);
  const taxNgn = Number((discountedSubtotal * VAT_RATE).toFixed(2));
  const totalNgn = Number((discountedSubtotal + taxNgn + shippingNgn).toFixed(2));

  const region = countryMeta.iso;
  const requestedCurrency = String(order.currency ?? countryMeta.currency).toUpperCase();
  const currency = requestedCurrency in RATE_FROM_NGN ? requestedCurrency : countryMeta.currency;
  const totalLocal = Number((totalNgn * RATE_FROM_NGN[currency]).toFixed(2));

  const orderNumber = `ORD-${Math.floor(100000 + Math.random() * 900000)}`;
  const invoiceId = `PLX-${Math.floor(100000 + Math.random() * 900000)}`;
  const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();

  // Persist order before initiating external payment provider
  const { data: insertedOrder, error: orderError } = await supabase
    .from('checkout_orders')
    .insert({
      order_number: orderNumber,
      invoice_id: invoiceId,
      status: 'pending',
      payment_method: method,
      pay_currency: method === 'crypto' ? body.payCurrency ?? 'usdttrc20' : null,
      email,
      phone,
      region,
      currency,
      subtotal_ngn: subtotalNgn,
      discount_code: discountCode,
      discount_ngn: discountNgn,
      tax_ngn: taxNgn,
      shipping_ngn: shippingNgn,
      total_ngn: totalNgn,
      total_local: totalLocal,
      shipping_address: order.shipping ?? {},
      billing_address: order.billing ?? {},
      gift_details: order.gift ?? null,
      expires_at: method === 'crypto' ? expiresAt : null,
    })
    .select('id')
    .single();

  if (orderError || !insertedOrder) {
    return json({ error: 'Could not create order' }, 500);
  }

  const { error: itemsError } = await supabase.from('checkout_order_items').insert(
    verifiedItems.map((row) => ({ ...row, order_id: insertedOrder.id }))
  );

  if (itemsError) {
    return json({ error: 'Could not save order items' }, 500);
  }

  // Provider handoff:
  // - Flutterwave: use Deno.env.get('FLUTTERWAVE_SECRET_KEY') to create a hosted payment link.
  // - NOWPayments: use Deno.env.get('NOWPAYMENTS_API_KEY') to create an invoice for payCurrency.
  // Update checkout_orders.provider_reference / pay_address / pay_amount once created.

  return json({
    orderNumber,
    invoiceId,
    paymentMethod: method,
  });
});
