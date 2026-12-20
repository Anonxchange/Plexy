import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

  let invoiceId = '';
  try {
    const body = await req.json();
    invoiceId = String(body.invoiceId ?? '').trim();
  } catch {
    return json({ error: 'Invalid JSON payload' }, 400);
  }

  if (!invoiceId || !/^PLX-\d{6}$/.test(invoiceId)) {
    return json({ error: 'Invalid invoice ID' }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: order, error } = await supabase
    .from('checkout_orders')
    .select('invoice_id, status, confirmations')
    .eq('invoice_id', invoiceId)
    .maybeSingle();

  if (error) {
    return json({ error: 'Could not check invoice status' }, 500);
  }
  if (!order) {
    return json({ error: 'Invoice not found' }, 404);
  }

  return json({
    invoiceId: order.invoice_id,
    status: order.status,
    confirmations: order.confirmations,
  });
});
