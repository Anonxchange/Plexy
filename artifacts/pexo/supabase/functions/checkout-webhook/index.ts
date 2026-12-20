import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  type FulfillmentOrder,
  type FulfillmentOrderItem,
  placeAliExpressOrder,
  sendOrderConfirmationEmail,
} from '../_shared/orderFulfillment.ts';

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha512Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sortKeysRecursively(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysRecursively);
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeysRecursively((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}

/**
 * Payment-confirmation webhook for Flutterwave & NOWPayments.
 * Verifies provider signature, marks the order paid idempotently,
 * places the AliExpress dropship order, and sends the customer email receipt.
 */
serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Server configuration missing' }, 500);
  }

  const rawBody = await req.text();
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON payload' }, 400);
  }

  // Detect provider and verify signature strictly using server secrets
  const flwHash = req.headers.get('verif-hash');
  const nowSig = req.headers.get('x-nowpayments-sig');

  let invoiceId = '';
  let nextStatus: 'paid' | 'confirming' | 'partially_paid' | 'expired' | 'failed' = 'paid';
  let providerReference: string | null = null;

  if (flwHash) {
    const flwSecret = Deno.env.get('FLUTTERWAVE_WEBHOOK_HASH');
    if (!flwSecret || !timingSafeEqual(flwHash, flwSecret)) {
      return json({ error: 'Invalid Flutterwave signature' }, 401);
    }
    const data = (payload.data ?? {}) as Record<string, unknown>;
    invoiceId = String(data.tx_ref ?? '');
    providerReference = data.id ? String(data.id) : null;
    const status = String(data.status ?? '').toLowerCase();
    nextStatus = status === 'successful' ? 'paid' : 'failed';
  } else if (nowSig) {
    const ipnSecret = Deno.env.get('NOWPAYMENTS_IPN_SECRET');
    if (!ipnSecret) {
      return json({ error: 'NOWPayments IPN secret not configured' }, 500);
    }
    const canonical = JSON.stringify(sortKeysRecursively(payload));
    const expectedSig = await hmacSha512Hex(ipnSecret, canonical);
    if (!timingSafeEqual(nowSig.toLowerCase(), expectedSig.toLowerCase())) {
      return json({ error: 'Invalid NOWPayments signature' }, 401);
    }
    invoiceId = String(payload.order_id ?? '');
    providerReference = payload.payment_id ? String(payload.payment_id) : null;
    const status = String(payload.payment_status ?? '').toLowerCase();
    if (status === 'finished' || status === 'confirmed') nextStatus = 'paid';
    else if (status === 'confirming' || status === 'sending') nextStatus = 'confirming';
    else if (status === 'partially_paid') nextStatus = 'partially_paid';
    else if (status === 'expired') nextStatus = 'expired';
    else nextStatus = 'failed';
  } else {
    return json({ error: 'Unsupported webhook source' }, 400);
  }

  if (!invoiceId || !/^PLX-\d{6}$/.test(invoiceId)) {
    return json({ error: 'Invalid invoice reference' }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: order, error: orderError } = await supabase
    .from('checkout_orders')
    .select('*')
    .eq('invoice_id', invoiceId)
    .maybeSingle();

  if (orderError || !order) {
    return json({ error: 'Order not found' }, 404);
  }

  // Update payment status first
  await supabase
    .from('checkout_orders')
    .update({
      status: nextStatus,
      provider_reference: providerReference ?? order.provider_reference,
      paid_at: nextStatus === 'paid' ? order.paid_at ?? new Date().toISOString() : order.paid_at,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id);

  if (nextStatus !== 'paid') {
    return json({ ok: true, status: nextStatus });
  }

  // Fetch order items for fulfillment & receipt email
  const { data: items, error: itemsError } = await supabase
    .from('checkout_order_items')
    .select('*')
    .eq('order_id', order.id);

  if (itemsError || !items) {
    return json({ error: 'Could not load order items' }, 500);
  }

  const typedOrder = order as FulfillmentOrder;
  const typedItems = items as FulfillmentOrderItem[];

  // 1. Auto-place AliExpress order (idempotent: skip if already placed)
  let fulfillmentStatus = order.fulfillment_status;
  let aliexpressOrderId = order.aliexpress_order_id;
  if (!order.aliexpress_order_id) {
    const ae = await placeAliExpressOrder(typedOrder, typedItems);
    fulfillmentStatus = ae.status;
    aliexpressOrderId = ae.aliexpressOrderId ?? null;
    await supabase
      .from('checkout_orders')
      .update({
        fulfillment_status: ae.status,
        aliexpress_order_id: ae.aliexpressOrderId ?? null,
        aliexpress_error: ae.error ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id);
  }

  // 2. Send confirmation email receipt (idempotent: skip if already sent)
  let emailSent = Boolean(order.email_sent_at);
  if (!order.email_sent_at) {
    const emailRes = await sendOrderConfirmationEmail(typedOrder, typedItems);
    if (emailRes.sent) {
      emailSent = true;
      await supabase
        .from('checkout_orders')
        .update({
          email_sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', order.id);
    }
  }

  return json({
    ok: true,
    status: 'paid',
    fulfillmentStatus,
    aliexpressOrderId,
    emailSent,
  });
});
