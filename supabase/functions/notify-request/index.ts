import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Called by the app right after a customer posts a package request. Finds the
// approved partners serving the requested categories and sends them a push.
// Only generic text is sent (no customer data), and the caller must be a
// signed-in user. The service role stays server-side (env), never in the app.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
    const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Require a signed-in caller.
    const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const asUser = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...cors, 'Content-Type': 'application/json' } });

    const { categories } = await req.json();
    if (!Array.isArray(categories) || categories.length === 0) {
      return new Response(JSON.stringify({ error: 'categories required' }), { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    const admin = createClient(SUPABASE_URL, SERVICE);
    const { data: svcs } = await admin.from('service').select('owner_id').in('category', categories).eq('status', 'approved');
    const ownerIds = [...new Set((svcs || []).map((s: { owner_id: string }) => s.owner_id).filter(Boolean))];
    if (ownerIds.length === 0) return new Response(JSON.stringify({ sent: 0 }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });

    const { data: tokenRows } = await admin.from('push_tokens').select('token').in('user_id', ownerIds);
    const tokens = [...new Set((tokenRows || []).map((r: { token: string }) => r.token))];
    if (tokens.length === 0) return new Response(JSON.stringify({ sent: 0 }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });

    const title = 'Yeni paket sorğusu 📦';
    const body = 'Xidmətinizə uyğun yeni sorğu var — təklif verin!';
    const chunks: string[][] = [];
    for (let i = 0; i < tokens.length; i += 100) chunks.push(tokens.slice(i, i + 100));
    for (const chunk of chunks) {
      const messages = chunk.map((to) => ({ to, title, body, sound: 'default', data: { type: 'request' } }));
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages),
      });
    }
    return new Response(JSON.stringify({ sent: tokens.length }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({ error: String((error as any)?.message || error) }), { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
});
