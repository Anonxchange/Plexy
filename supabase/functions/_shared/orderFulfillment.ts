export interface FulfillmentOrder {
  id: string;
  order_number: string;
  invoice_id: string;
  email: string;
  phone: string;
  region: string;
  currency: string;
  subtotal_ngn: number;
  discount_ngn: number;
  discount_code: string | null;
  tax_ngn: number;
  shipping_ngn: number;
  total_ngn: number;
  payment_method: string;
  pay_currency: string | null;
  shipping_address: {
    firstName?: string;
    lastName?: string;
    country?: string;
    state?: string;
    city?: string;
    address?: string;
    apartment?: string;
    postalCode?: string;
    deliveryInstructions?: string;
  };
  billing_address: {
    firstName?: string;
    lastName?: string;
  };
  gift_details: {
    recipientName?: string;
    message?: string;
  } | null;
  aliexpress_order_id: string | null;
  email_sent_at: string | null;
}

export interface FulfillmentOrderItem {
  product_id: string;
  aliexpress_product_id: string | null;
  aliexpress_sku_attr: string | null;
  quantity: number;
  unit_price_ngn: number;
  line_total_ngn: number;
}

const COUNTRY_ISO_MAP: Record<string, string> = {
  Nigeria: 'NG',
  Ghana: 'GH',
  Kenya: 'KE',
  'South Africa': 'ZA',
  Egypt: 'EG',
  Morocco: 'MA',
  Uganda: 'UG',
  Tanzania: 'TZ',
  Rwanda: 'RW',
  Ethiopia: 'ET',
  Senegal: 'SN',
  'Ivory Coast': 'CI',
  Cameroon: 'CM',
  'United Kingdom': 'GB',
  'United States': 'US',
  Canada: 'CA',
  Germany: 'DE',
  France: 'FR',
  Spain: 'ES',
  Italy: 'IT',
  Netherlands: 'NL',
  Ireland: 'IE',
  Portugal: 'PT',
  Belgium: 'BE',
  Austria: 'AT',
  Sweden: 'SE',
  Norway: 'NO',
  Denmark: 'DK',
  Switzerland: 'CH',
  Poland: 'PL',
  Turkey: 'TR',
  'United Arab Emirates': 'AE',
  'Saudi Arabia': 'SA',
  Qatar: 'QA',
  India: 'IN',
  Pakistan: 'PK',
  China: 'CN',
  Japan: 'JP',
  'South Korea': 'KR',
  Singapore: 'SG',
  Malaysia: 'MY',
  Philippines: 'PH',
  Indonesia: 'ID',
  Australia: 'AU',
  'New Zealand': 'NZ',
  Mexico: 'MX',
  Brazil: 'BR',
  Argentina: 'AR',
  Colombia: 'CO',
  Jamaica: 'JM',
};

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const CURRENCY_FORMATS: Record<string, { symbol: string; rateFromNgn: number }> = {
  NGN: { symbol: '₦', rateFromNgn: 1 },
  USD: { symbol: '$', rateFromNgn: 1 / 1550 },
  GBP: { symbol: '£', rateFromNgn: 1 / 1950 },
  EUR: { symbol: '€', rateFromNgn: 1 / 1680 },
  GHS: { symbol: 'GH₵', rateFromNgn: 1 / 100 },
  KES: { symbol: 'KSh', rateFromNgn: 1 / 12 },
  ZAR: { symbol: 'R', rateFromNgn: 1 / 85 },
  CAD: { symbol: 'CA$', rateFromNgn: 1 / 1120 },
  AUD: { symbol: 'A$', rateFromNgn: 1 / 1010 },
  NZD: { symbol: 'NZ$', rateFromNgn: 1 / 920 },
  EGP: { symbol: 'E£', rateFromNgn: 1 / 32 },
  MAD: { symbol: 'MAD ', rateFromNgn: 1 / 155 },
  UGX: { symbol: 'USh', rateFromNgn: 2.38 },
  TZS: { symbol: 'TSh', rateFromNgn: 1.7 },
  RWF: { symbol: 'FRw', rateFromNgn: 0.88 },
  ETB: { symbol: 'Br', rateFromNgn: 0.08 },
  XOF: { symbol: 'CFA ', rateFromNgn: 0.39 },
  XAF: { symbol: 'FCFA ', rateFromNgn: 0.39 },
  CHF: { symbol: 'CHF ', rateFromNgn: 1 / 1760 },
  SEK: { symbol: 'kr', rateFromNgn: 1 / 145 },
  NOK: { symbol: 'kr', rateFromNgn: 1 / 142 },
  DKK: { symbol: 'kr', rateFromNgn: 1 / 225 },
  PLN: { symbol: 'zł', rateFromNgn: 1 / 390 },
  TRY: { symbol: '₺', rateFromNgn: 1 / 45 },
  AED: { symbol: 'AED ', rateFromNgn: 1 / 422 },
  SAR: { symbol: 'SAR ', rateFromNgn: 1 / 413 },
  QAR: { symbol: 'QAR ', rateFromNgn: 1 / 425 },
  INR: { symbol: '₹', rateFromNgn: 1 / 18.5 },
  PKR: { symbol: 'Rs', rateFromNgn: 1 / 5.5 },
  CNY: { symbol: '¥', rateFromNgn: 1 / 215 },
  JPY: { symbol: '¥', rateFromNgn: 1 / 10.2 },
  KRW: { symbol: '₩', rateFromNgn: 1.09 },
  SGD: { symbol: 'S$', rateFromNgn: 1 / 1150 },
  MYR: { symbol: 'RM', rateFromNgn: 1 / 350 },
  PHP: { symbol: '₱', rateFromNgn: 1 / 26.5 },
  IDR: { symbol: 'Rp', rateFromNgn: 10.2 },
  MXN: { symbol: 'MX$', rateFromNgn: 1 / 78 },
  BRL: { symbol: 'R$', rateFromNgn: 1 / 265 },
  ARS: { symbol: 'AR$', rateFromNgn: 0.65 },
  COP: { symbol: 'COL$', rateFromNgn: 2.75 },
  JMD: { symbol: 'J$', rateFromNgn: 1 / 9.9 },
};

function formatCurrency(amountNgn: number, currency = 'NGN'): string {
  const code = currency.toUpperCase();
  const meta = CURRENCY_FORMATS[code];
  const converted = Number(amountNgn) * (meta?.rateFromNgn ?? 1);
  const symbol = meta?.symbol ?? `${code} `;
  return `${symbol}${converted.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function hmacSha256HexUpper(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export interface AliExpressResult {
  status: 'submitted' | 'pending_manual' | 'failed';
  aliexpressOrderId?: string;
  error?: string;
}

/**
 * Places a dropship order via AliExpress Open Platform (`aliexpress.ds.order.create`).
 * Requires Supabase secrets: ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, ALIEXPRESS_ACCESS_TOKEN.
 * Falls back cleanly to `pending_manual` if credentials or product mappings aren't configured yet.
 */
export async function placeAliExpressOrder(
  order: FulfillmentOrder,
  items: FulfillmentOrderItem[]
): Promise<AliExpressResult> {
  const appKey = Deno.env.get('ALIEXPRESS_APP_KEY');
  const appSecret = Deno.env.get('ALIEXPRESS_APP_SECRET');
  const accessToken = Deno.env.get('ALIEXPRESS_ACCESS_TOKEN');

  if (!appKey || !appSecret || !accessToken) {
    return {
      status: 'pending_manual',
      error: 'AliExpress API credentials not configured.',
    };
  }

  const mappedItems = items.filter((item) => Boolean(item.aliexpress_product_id));
  if (mappedItems.length !== items.length) {
    return {
      status: 'pending_manual',
      error: 'One or more order items are missing an AliExpress product ID mapping.',
    };
  }

  const country = order.shipping_address.country ?? 'Nigeria';
  const fullName =
    [order.shipping_address.firstName, order.shipping_address.lastName]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    [order.billing_address.firstName, order.billing_address.lastName]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    'Customer';

  const paramPlaceOrder = {
    logistics_address: {
      address: order.shipping_address.address ?? '',
      address2: order.shipping_address.apartment ?? '',
      city: order.shipping_address.city ?? '',
      contact_person: fullName,
      country: order.region || COUNTRY_ISO_MAP[country] || 'NG',
      full_name: fullName,
      mobile_no: order.phone.replace(/\D/g, ''),
      phone_country: order.phone.startsWith('+') ? order.phone.split(' ')[0] : '+234',
      province: order.shipping_address.state ?? '',
      zip: order.shipping_address.postalCode || '000000',
    },
    product_items: mappedItems.map((item) => ({
      product_id: Number(item.aliexpress_product_id),
      product_count: item.quantity,
      sku_attr: item.aliexpress_sku_attr ?? '',
      order_memo: order.shipping_address.deliveryInstructions ?? '',
    })),
    out_order_id: order.order_number,
  };

  const apiPath = '/sync';
  const params: Record<string, string> = {
    app_key: appKey,
    access_token: accessToken,
    method: 'aliexpress.ds.order.create',
    timestamp: String(Date.now()),
    sign_method: 'sha256',
    param_place_order_request4_open_api_d_t_o: JSON.stringify(paramPlaceOrder),
  };

  const sortedPayload = Object.keys(params)
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join('');

  params.sign = await hmacSha256HexUpper(appSecret, sortedPayload);

  try {
    const res = await fetch(`https://api-sg.aliexpress.com${apiPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams(params).toString(),
    });

    const data = await res.json();
    const orderId =
      data?.aliexpress_ds_order_create_response?.result?.order_list?.number?.[0];

    if (!res.ok || !orderId) {
      const errMsg =
        data?.aliexpress_ds_order_create_response?.result?.error_msg ??
        data?.error_response?.msg ??
        'AliExpress did not return an order ID.';
      return { status: 'failed', error: String(errMsg).slice(0, 300) };
    }

    return { status: 'submitted', aliexpressOrderId: String(orderId) };
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 300) : 'Network error calling AliExpress.',
    };
  }
}

export interface EmailResult {
  sent: boolean;
  error?: string;
}

/**
 * Sends a branded Pexly order confirmation email via Resend.
 * Requires Supabase secrets: RESEND_API_KEY and ORDER_FROM_EMAIL (e.g. orders@yourdomain.com).
 */
export async function sendOrderConfirmationEmail(
  order: FulfillmentOrder,
  items: FulfillmentOrderItem[]
): Promise<EmailResult> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('ORDER_FROM_EMAIL');

  if (!apiKey || !fromEmail) {
    return { sent: false, error: 'Email provider secrets not configured.' };
  }

  const addressParts = [
    order.shipping_address.address,
    order.shipping_address.apartment,
    order.shipping_address.city,
    order.shipping_address.state,
    order.shipping_address.country,
  ]
    .filter(Boolean)
    .map((p) => escapeHtml(String(p)));

  const orderCurrency = order.currency || 'NGN';
  const itemsHtml = items
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #e4e8de;color:#0a211f;font-size:14px;">
          ${escapeHtml(item.product_id)} &times; ${item.quantity}
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #e4e8de;color:#0a211f;font-size:14px;text-align:right;font-variant-numeric:tabular-nums;">
          ${formatCurrency(item.line_total_ngn, orderCurrency)}
        </td>
      </tr>`
    )
    .join('');

  const noteHtml = order.shipping_address.deliveryInstructions
    ? `<p style="margin:12px 0 0;font-size:13px;color:#4c5b57;"><strong>Courier note:</strong> ${escapeHtml(order.shipping_address.deliveryInstructions)}</p>`
    : '';

  const giftHtml = order.gift_details?.message
    ? `<p style="margin:8px 0 0;font-size:13px;color:#4c5b57;"><strong>Gift note:</strong> ${escapeHtml(order.gift_details.message)}</p>`
    : '';

  const html = `
<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#fafbf8;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0a211f;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dce1d6;border-radius:12px;padding:28px;">
      <div style="display:inline-block;background:#d8ff85;color:#0a211f;font-weight:700;font-size:12px;padding:4px 10px;border-radius:6px;margin-bottom:16px;">
        Payment confirmed
      </div>
      <h1 style="margin:0 0 6px;font-size:22px;letter-spacing:-0.02em;color:#0a211f;">
        Thanks for your order
      </h1>
      <p style="margin:0 0 20px;font-size:14px;color:#4c5b57;">
        We’ve received your payment for order <strong>${escapeHtml(order.order_number)}</strong> and started preparing your shipment.
      </p>

      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
        ${itemsHtml}
        <tr>
          <td style="padding:10px 0 4px;font-size:13px;color:#4c5b57;">Subtotal</td>
          <td style="padding:10px 0 4px;font-size:13px;color:#4c5b57;text-align:right;">${formatCurrency(order.subtotal_ngn, orderCurrency)}</td>
        </tr>
        ${
          order.discount_ngn > 0
            ? `<tr>
                <td style="padding:4px 0;font-size:13px;color:#0a211f;">Discount${order.discount_code ? ` (${escapeHtml(order.discount_code)})` : ''}</td>
                <td style="padding:4px 0;font-size:13px;color:#0a211f;text-align:right;">&minus;${formatCurrency(order.discount_ngn, orderCurrency)}</td>
              </tr>`
            : ''
        }
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#4c5b57;">Shipping</td>
          <td style="padding:4px 0;font-size:13px;color:#4c5b57;text-align:right;">${order.shipping_ngn === 0 ? 'Free' : formatCurrency(order.shipping_ngn, orderCurrency)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#4c5b57;">Estimated VAT (7.5%)</td>
          <td style="padding:4px 0;font-size:13px;color:#4c5b57;text-align:right;">${formatCurrency(order.tax_ngn, orderCurrency)}</td>
        </tr>
        <tr>
          <td style="padding:12px 0 0;border-top:1px solid #e4e8de;font-size:15px;font-weight:700;color:#0a211f;">Total paid</td>
          <td style="padding:12px 0 0;border-top:1px solid #e4e8de;font-size:16px;font-weight:700;color:#0a211f;text-align:right;">${formatCurrency(order.total_ngn, orderCurrency)} (${escapeHtml(orderCurrency)})</td>
        </tr>
      </table>

      <div style="background:#f4f8ee;border:1px solid #dce1d6;border-radius:8px;padding:14px;margin-top:18px;">
        <p style="margin:0 0 4px;font-size:12px;color:#6b7672;">Delivering to</p>
        <p style="margin:0;font-size:13.5px;font-weight:600;color:#0a211f;">${addressParts.join(', ')}</p>
        ${noteHtml}
        ${giftHtml}
      </div>

      <p style="margin:20px 0 0;font-size:12px;color:#6b7672;">
        Invoice ID: ${escapeHtml(order.invoice_id)} &middot; Need help? Reply to this email or contact support@pexly.app.
      </p>
    </div>
  </body>
</html>`.trim();

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [order.email],
        subject: `Order confirmed — ${order.order_number}`,
        html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return { sent: false, error: errText.slice(0, 300) };
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message.slice(0, 300) : 'Network error sending email.',
    };
  }
}
