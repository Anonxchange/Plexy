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

  let code = '';
  try {
    const body = await req.json();
    code = String(body.code ?? '').trim().toUpperCase();
  } catch {
    return json({ error: 'Invalid JSON payload' }, 400);
  }

  if (!code || code.length > 32) {
    return json({ valid: false, message: 'Enter a valid promo code.' });
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: promo, error } = await supabase
    .from('checkout_promo_codes')
    .select('code, discount_percent, active, expires_at')
    .eq('code', code)
    .maybeSingle();

  if (error) {
    return json({ error: 'Could not verify promo code' }, 500);
  }

  const expired = promo?.expires_at && new Date(promo.expires_at) <= new Date();
  if (!promo || !promo.active || expired) {
    return json({ valid: false, message: 'That code is invalid or expired.' });
  }

  return json({
    valid: true,
    code: promo.code,
    discountPercent: Number(promo.discount_percent),
  });
});
