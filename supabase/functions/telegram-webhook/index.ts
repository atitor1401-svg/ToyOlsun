// telegram-webhook
// 1) DB trigger (new pending `service`) -> sends the admin a Telegram message
//    with inline "Approve / Reject" buttons.
// 2) Admin taps a button -> this webhook approves/rejects the service.
//    Approve sets status='approved' and sends an OWNER-ONLY push
//    ("your page is approved") -- it does NOT broadcast to all users
//    (the broadcast trigger `service_push` stays disabled by design).
// 3) GET ?setup=<WEBHOOK_SECRET> registers the Telegram webhook (one-time).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const TG_TOKEN = Deno.env.get("TELEGRAM_TOKEN")!;
const TG_CHAT = Deno.env.get("TELEGRAM_CHAT_ID")!;
// Shared secrets (gate the webhook and the database notify call): Supabase
// function secrets. If one is missing, the matching calls are refused.
const WEBHOOK_SECRET = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
const NOTIFY_SECRET = Deno.env.get("TELEGRAM_NOTIFY_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

const CATS: Record<string, string> = {
  venues: "Zallar", artists: "Artistlər", dj: "DJ", media: "Foto & Video",
  cars: "VIP Kortej", wedding_dress: "Gəlinlik", flowers: "Gül Dükanı",
  decor: "Dekor", tourism: "Bal Ayı", other: "Digər",
};

async function tg(method: string, body: unknown) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json().catch(() => ({}));
  } catch (_e) {
    return {};
  }
}

// deno-lint-ignore no-explicit-any
function pendingText(s: any): string {
  return [
    "🆕 YENİ PARTNYOR (təsdiq gözləyir)",
    "",
    `🏷 ${s.title || "—"}`,
    `📂 ${CATS[s.category] || s.category || "—"}`,
    `📞 ${s.phone || "—"}`,
    s.address ? `📍 ${s.address}` : "",
    s.price ? `💰 ${s.price}${s.unit ? " " + s.unit : ""}` : "",
  ].filter((l) => l !== "").join("\n");
}

serve(async (req) => {
  const url = new URL(req.url);

  // 1) One-time setup: register the Telegram webhook.
  if (WEBHOOK_SECRET && url.searchParams.get("setup") === WEBHOOK_SECRET) {
    const r = await tg("setWebhook", {
      url: `${SUPABASE_URL}/functions/v1/telegram-webhook`,
      secret_token: WEBHOOK_SECRET,
      allowed_updates: ["callback_query"],
    });
    return Response.json({ setWebhook: r });
  }

  if (req.method !== "POST") return new Response("ok");

  const tgSecret = req.headers.get("x-telegram-bot-api-secret-token");

  // 2) DB trigger notify (no Telegram secret header, carries NOTIFY_SECRET).
  if (!tgSecret) {
    // deno-lint-ignore no-explicit-any
    let body: any = {};
    try { body = await req.json(); } catch (_e) { /* ignore */ }
    if (body.action === "notify" && NOTIFY_SECRET && body.secret === NOTIFY_SECRET) {
      const { data: s } = await admin
        .from("service")
        .select("id,title,category,phone,address,price,unit,status")
        .eq("id", body.id)
        .maybeSingle();
      if (!s || s.status !== "pending") return Response.json({ ok: true, skipped: true });
      await tg("sendMessage", {
        chat_id: TG_CHAT,
        text: pendingText(s),
        reply_markup: {
          inline_keyboard: [[
            { text: "✅ Təsdiqlə", callback_data: `approve:${s.id}` },
            { text: "❌ İmtina", callback_data: `reject:${s.id}` },
          ]],
        },
      });
      return Response.json({ ok: true });
    }
    return new Response("forbidden", { status: 403 });
  }

  // 3) Telegram update — must carry the webhook secret.
  if (!WEBHOOK_SECRET || tgSecret !== WEBHOOK_SECRET) return new Response("forbidden", { status: 403 });
  const update = await req.json().catch(() => ({}));
  const cq = update.callback_query;
  if (!cq) return new Response("ok");

  // Only the admin chat may approve/reject.
  if (String(cq.from?.id) !== String(TG_CHAT)) {
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "İcazə yoxdur" });
    return new Response("ok");
  }

  const [action, id] = String(cq.data || "").split(":");
  const msg = cq.message;
  const baseText = msg?.text || "";
  const editDone = (suffix: string) =>
    tg("editMessageText", { chat_id: msg.chat.id, message_id: msg.message_id, text: baseText + suffix });

  if (action === "approve") {
    const { data: rows } = await admin
      .from("service")
      .update({ status: "approved" })
      .eq("id", id)
      .eq("status", "pending")
      .select("owner_id,title");
    const row = rows?.[0];
    if (row) {
      if (row.owner_id) {
        // owner-only push (NOT a broadcast)
        await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}` },
          body: JSON.stringify({
            user_ids: [row.owner_id],
            title: "🎉 Xidmətiniz təsdiqləndi",
            body: `${row.title || "Xidmətiniz"} artıq kataloqda görünür.`,
          }),
        }).catch(() => {});
      }
      await editDone("\n\n✅ TƏSDİQLƏNDİ");
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Təsdiqləndi ✅" });
    } else {
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Artıq emal olunub" });
    }
    return new Response("ok");
  }

  if (action === "reject") {
    const { data: rows } = await admin
      .from("service")
      .update({ status: "rejected" })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
    if (rows?.[0]) {
      await editDone("\n\n❌ İMTİNA EDİLDİ");
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "İmtina edildi" });
    } else {
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Artıq emal olunub" });
    }
    return new Response("ok");
  }

  await tg("answerCallbackQuery", { callback_query_id: cq.id });
  return new Response("ok");
});
