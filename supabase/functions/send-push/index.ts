import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Admin-only: sends a push notification to one or more users' saved
// push_tokens via Expo's push API. Callers must present the Supabase
// service_role key as a Bearer token — this is never shipped in the app,
// so only someone with dashboard/API access (the admin) can call it.
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authHeader = req.headers.get('Authorization') || '';
  const callerToken = authHeader.replace('Bearer ', '');
  if (!SERVICE_ROLE_KEY || callerToken !== SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const { user_ids, all, title, body } = await req.json();

    if (!title || !body) {
      return new Response(JSON.stringify({ error: 'title and body are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!all && (!Array.isArray(user_ids) || user_ids.length === 0)) {
      return new Response(JSON.stringify({ error: 'user_ids (array) is required unless all=true' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE_ROLE_KEY);

    // Queued in the outbox; push-worker sends, retries and checks receipts.
    const run = crypto.randomUUID();
    const targets: (string | null)[] = all ? [null] : [...new Set(user_ids as string[])];
    for (const userId of targets) {
      const { error } = await supabaseAdmin.rpc('enqueue_notification', {
        p_recipient: userId, p_type: 'announcement', p_payload: {}, p_title: title, p_body: body,
        p_dedupe_key: `announcement:${run}:${userId ?? 'all'}`, p_broadcast: userId === null,
      });
      if (error) throw error;
    }
    return new Response(JSON.stringify({ queued: targets.length }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
