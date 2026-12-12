import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw, RotateCw, AlertCircle, CheckCircle2, Clock, XCircle } from "lucide-react";
import ShellHeader from "@/components/ShellHeader";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

interface Job {
  id: string;
  treatment_id: string;
  dose_index: number;
  scheduled_at: string;
  channel: string;
  to_phone: string;
  status: string;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  provider_sid: string | null;
}

const STATUS_TONE: Record<string, { icon: any; cls: string }> = {
  pending: { icon: Clock, cls: "bg-muted text-foreground" },
  sent: { icon: CheckCircle2, cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  failed: { icon: XCircle, cls: "bg-destructive/15 text-destructive" },
  cancelled: { icon: AlertCircle, cls: "bg-muted text-muted-foreground" },
};

export default function AdminReminders() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("reminder_jobs")
      .select("*")
      .order("scheduled_at", { ascending: false })
      .limit(100);
    if (error) toast.error(error.message);
    setJobs((data ?? []) as Job[]);
    setLoading(false);
  };

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth?redirect=/admin/reminders");
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (user) load();
  }, [user]);

  const retry = async (j: Job) => {
    setBusyId(j.id);
    const { error } = await supabase
      .from("reminder_jobs")
      .update({ status: "pending", attempts: 0, last_error: null, scheduled_at: new Date().toISOString() })
      .eq("id", j.id);
    if (error) toast.error(error.message);
    else {
      const { error: fnErr } = await supabase.functions.invoke("send-reminders", {
        body: { job_id: j.id },
      });
      if (fnErr) toast.warning(`Queued, but immediate send failed: ${fnErr.message}`);
      else toast.success("Queued and triggered resend");
      await load();
    }
    setBusyId(null);
  };

  return (
    <ShellHeader title="Reminder jobs" subtitle="Track every SMS / WhatsApp dose reminder.">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs text-muted-foreground">{jobs.length} job{jobs.length === 1 ? "" : "s"}</p>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="sd-card text-sm text-muted-foreground">Loading…</div>
      ) : jobs.length === 0 ? (
        <div className="sd-card text-sm text-muted-foreground">No reminder jobs yet.</div>
      ) : (
        <ul className="space-y-2.5">
          {jobs.map((j) => {
            const tone = STATUS_TONE[j.status] ?? STATUS_TONE.pending;
            const Icon = tone.icon;
            return (
              <li key={j.id} className="sd-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${tone.cls}`}>
                        <Icon className="h-3 w-3" /> {j.status}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground uppercase">{j.channel}</span>
                      <span className="text-xs text-muted-foreground">dose {j.dose_index}</span>
                    </div>
                    <div className="mt-1.5 truncate text-sm font-medium">{j.to_phone}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {new Date(j.scheduled_at).toLocaleString()}
                      {j.attempts > 0 && <> · {j.attempts} attempt{j.attempts === 1 ? "" : "s"}</>}
                    </div>
                    {j.last_error && (
                      <div className="mt-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
                        {j.last_error}
                      </div>
                    )}
                  </div>
                  {(j.status === "failed" || j.status === "cancelled") && (
                    <button
                      onClick={() => retry(j)}
                      disabled={busyId === j.id}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                      <RotateCw className={`h-3.5 w-3.5 ${busyId === j.id ? "animate-spin" : ""}`} /> Retry
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </ShellHeader>
  );
}
