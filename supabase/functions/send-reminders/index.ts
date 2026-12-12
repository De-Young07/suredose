// Sends due SMS/WhatsApp dose reminders directly via Twilio REST API.
// Triggered by pg_cron (with x-cron-secret) or by an authenticated clinician retrying their own job.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TWILIO_ACCOUNT_SID = Deno.env.get("TWILIO_ACCOUNT_SID");
const TWILIO_AUTH_TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN");
const CRON_SECRET = Deno.env.get("CRON_SECRET");

interface Job {
  id: string;
  treatment_id: string;
  channel: "sms" | "whatsapp";
  to_phone: string;
  body: string;
  attempts: number;
}

async function sendViaTwilio(job: Job, fromSms: string, fromWa: string) {
  const to = job.channel === "whatsapp" ? `whatsapp:${job.to_phone}` : job.to_phone;
  const from = job.channel === "whatsapp" ? `whatsapp:${fromWa}` : fromSms;
  const params = new URLSearchParams({ To: to, From: from, Body: job.body });
  const authHeader = "Basic " + btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`);

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Twilio ${res.status}: ${JSON.stringify(data)}`);
  }
  return data.sid as string | undefined;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN) {
    return new Response(JSON.stringify({ error: "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN not configured" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  const body = await req.json().catch(() => ({} as { job_id?: string }));
  const requestedJobId: string | null = typeof body?.job_id === "string" ? body.job_id : null;

  // Authorize caller: either x-cron-secret OR authenticated clinician owning requestedJobId
  const cronHeader = req.headers.get("x-cron-secret");
  const isCron = Boolean(CRON_SECRET && cronHeader && cronHeader === CRON_SECRET);

  if (!isCron) {
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!requestedJobId) {
      return new Response(JSON.stringify({ error: "job_id required for clinician retry" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: ownedJob } = await supabase
      .from("reminder_jobs")
      .select("id, treatments!inner(activated_by)")
      .eq("id", requestedJobId)
      .eq("treatments.activated_by", userData.user.id)
      .maybeSingle();

    if (!ownedJob) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  const fromSms = Deno.env.get("TWILIO_SMS_FROM") ?? "";
  const fromWa = Deno.env.get("TWILIO_WHATSAPP_FROM") ?? "";

  // Atomically claim due pending jobs via FOR UPDATE SKIP LOCKED
  const { data: jobs, error } = await supabase.rpc("claim_due_reminder_jobs", {
    _limit: 50,
    _job_id: requestedJobId,
  });

  if (error) {
    console.error("Failed to claim jobs:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let sent = 0, failed = 0, skipped = 0;
  for (const job of (jobs ?? []) as Job[]) {
    const fromConfigured = job.channel === "whatsapp" ? !!fromWa : !!fromSms;
    if (!fromConfigured) {
      skipped++;
      await supabase.from("reminder_jobs").update({
        status: "failed",
        last_error: `No ${job.channel.toUpperCase()} sender number configured`,
        attempts: job.attempts + 1,
      }).eq("id", job.id);
      continue;
    }
    try {
      const sid = await sendViaTwilio(job, fromSms, fromWa);
      sent++;
      await supabase.from("reminder_jobs").update({
        status: "sent",
        provider_sid: sid ?? null,
        sent_at: new Date().toISOString(),
        attempts: job.attempts + 1,
      }).eq("id", job.id);
    } catch (e) {
      failed++;
      const msg = e instanceof Error ? e.message : String(e);
      console.error("Twilio send failed", job.id, msg);
      const nextAttempts = job.attempts + 1;
      await supabase.from("reminder_jobs").update({
        status: nextAttempts >= 3 ? "failed" : "pending",
        last_error: msg,
        attempts: nextAttempts,
      }).eq("id", job.id);
    }
  }

  return new Response(JSON.stringify({ processed: jobs?.length ?? 0, sent, failed, skipped }), {
    status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
