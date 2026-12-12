import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { DRUGS, CONDITION_LABELS, CONDITION_PREFIX } from "@/lib/mockData";
import { bulkGenerateCodes } from "@/lib/cloud";
import type { Drug } from "@/lib/types";
import { toast } from "sonner";
import {
  ShieldCheck, LogOut, Printer, RefreshCw, Users, KeyRound, Sparkles, ArrowLeft,
  CheckCircle2, Clock, XCircle, Activity,
} from "lucide-react";

interface TreatmentRow {
  id: string;
  condition: string;
  drug_name: string;
  drug_strength: string | null;
  dose_per_intake: string;
  frequency_hours: number;
  total_doses: number;
  duration_days: number;
  patient_phone: string | null;
  status: string;
  first_dose_at: string | null;
  created_at: string;
  schedule: any;
}

interface CodeRow {
  code: string;
  treatment_id: string;
  created_at: string;
}

interface DoseEventRow {
  id: string;
  dose_index: number;
  status: string;
  scheduled_at: string | null;
  recorded_at: string;
}

type Tab = "treatments" | "codes" | "bulk";

export default function Portal() {
  const { user, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("treatments");
  const [treatments, setTreatments] = useState<TreatmentRow[]>([]);
  const [codes, setCodes] = useState<CodeRow[]>([]);
  const [doseCountsByT, setDoseCountsByT] = useState<Record<string, { taken: number; total: number }>>({});
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<TreatmentRow | null>(null);
  const [doseEvents, setDoseEvents] = useState<DoseEventRow[]>([]);

  // Bulk gen state
  const [bulkDrugId, setBulkDrugId] = useState(DRUGS[0].id);
  const [bulkCount, setBulkCount] = useState(20);
  const [bulking, setBulking] = useState(false);
  const [generatedSheet, setGeneratedSheet] = useState<string[]>([]);

  const load = async () => {
    setLoading(true);
    const [{ data: tdata }, { data: cdata }] = await Promise.all([
      supabase.from("treatments").select("*").order("created_at", { ascending: false }),
      supabase.from("treatment_codes").select("code, treatment_id, created_at").order("created_at", { ascending: false }),
    ]);
    const ts = (tdata ?? []) as TreatmentRow[];
    setTreatments(ts);
    setCodes((cdata ?? []) as CodeRow[]);

    if (ts.length) {
      const ids = ts.map((t) => t.id);
      const { data: ev } = await supabase
        .from("dose_events")
        .select("treatment_id, status")
        .in("treatment_id", ids);
      const counts: Record<string, { taken: number; total: number }> = {};
      for (const t of ts) counts[t.id] = { taken: 0, total: t.total_doses };
      for (const e of ev ?? []) {
        const c = counts[(e as any).treatment_id];
        if (c && (e as any).status === "taken") c.taken += 1;
      }
      setDoseCountsByT(counts);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const codeByTreatment = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of codes) if (!map[c.treatment_id]) map[c.treatment_id] = c.code;
    return map;
  }, [codes]);

  const treatmentById = useMemo(() => {
    const m: Record<string, TreatmentRow> = {};
    for (const t of treatments) m[t.id] = t;
    return m;
  }, [treatments]);

  const openDetail = async (t: TreatmentRow) => {
    setSelected(t);
    setDoseEvents([]);
    const { data } = await supabase
      .from("dose_events")
      .select("*")
      .eq("treatment_id", t.id)
      .order("dose_index", { ascending: true });
    setDoseEvents((data ?? []) as DoseEventRow[]);
  };

  const runBulk = async () => {
    const drug = DRUGS.find((d) => d.id === bulkDrugId)!;
    setBulking(true);
    setGeneratedSheet([]);
    try {
      const prefix = CONDITION_PREFIX[drug.condition] ?? "RX";
      const newCodes = await bulkGenerateCodes({
        drug,
        count: Math.max(1, Math.min(20, bulkCount)),
        prefix,
        activatorRole: role === "doctor" ? "doctor" : "pharmacist",
      });
      setGeneratedSheet(newCodes);
      toast.success(`Generated ${newCodes.length} codes`);
      load();
    } catch (e: any) {
      toast.error(e?.message ?? "Bulk generation failed");
    } finally {
      setBulking(false);
    }
  };

  const printSheet = () => {
    const drug = DRUGS.find((d) => d.id === bulkDrugId)!;
    const html = `<!doctype html><html><head><title>SureDose Codes — ${drug.name}</title>
      <style>
        body{font-family:ui-sans-serif,system-ui;padding:24px;color:#0f172a}
        h1{font-size:18px;margin:0 0 4px} .sub{color:#64748b;font-size:12px;margin-bottom:18px}
        .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
        .card{border:1.5px dashed #94a3b8;border-radius:10px;padding:14px}
        .code{font-family:ui-monospace,monospace;font-size:20px;font-weight:700;letter-spacing:.06em;color:#0369a1}
        .meta{font-size:11px;color:#475569;margin-top:4px}
        .foot{margin-top:20px;font-size:11px;color:#64748b}
      </style></head><body>
      <h1>SureDose — Treatment Codes</h1>
      <div class="sub">${drug.name} · ${drug.strength} · ${CONDITION_LABELS[drug.condition]} · ${new Date().toLocaleString()}</div>
      <div class="grid">${generatedSheet.map((c) => `<div class="card"><div class="code">${c}</div><div class="meta">${drug.defaultDosePerIntake} every ${drug.defaultFrequencyHours}h for ${drug.defaultDurationDays} days · ${drug.totalDoses} doses</div><div class="meta">Patient: go to suredose app → Enter code → add phone</div></div>`).join("")}</div>
      <div class="foot">Patients claim a code at the SureDose app and bind their own phone to start reminders.</div>
      </body></html>`;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); w.focus(); w.print(); }
  };

  if (!user) return null;

  return (
    <div className="min-h-screen sd-gradient">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 pt-6">
        <Link to="/" className="flex items-center gap-1.5">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <span className="text-sm font-semibold">SureDose Portal</span>
        </Link>
        <div className="flex items-center gap-3 text-xs">
          <span className="hidden sm:inline text-muted-foreground">{user.email}</span>
          <span className="rounded-full bg-[hsl(var(--primary-soft))] px-2 py-0.5 font-semibold text-primary capitalize">{role ?? "user"}</span>
          <button onClick={() => signOut().then(() => navigate("/"))} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-5 py-6">
        <h1 className="text-2xl font-semibold tracking-tight">Clinician dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">Treatments you've activated, codes you've issued, and bulk printing for your clinic.</p>

        <div className="mt-5 flex gap-1.5 rounded-xl bg-card p-1.5">
          <TabBtn active={tab === "treatments"} onClick={() => setTab("treatments")} icon={<Users className="h-4 w-4" />} label={`Treatments (${treatments.length})`} />
          <TabBtn active={tab === "codes"} onClick={() => setTab("codes")} icon={<KeyRound className="h-4 w-4" />} label={`Generated codes (${codes.length})`} />
          <TabBtn active={tab === "bulk"} onClick={() => setTab("bulk")} icon={<Sparkles className="h-4 w-4" />} label="Bulk generate" />
        </div>

        {loading && <div className="mt-8 text-center text-sm text-muted-foreground">Loading…</div>}

        {/* ===== Treatments ===== */}
        {!loading && tab === "treatments" && (
          <div className="mt-5">
            {treatments.length === 0 ? (
              <EmptyState
                title="No treatments yet"
                desc="Activate a treatment from the pharmacist or doctor flow."
                cta={
                  <div className="flex gap-2 justify-center">
                    <Link to="/pharmacist" className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Pharmacist flow</Link>
                    <Link to="/doctor" className="rounded-xl border border-input px-4 py-2 text-sm font-semibold">Doctor flow</Link>
                  </div>
                }
              />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Code</th>
                      <th className="px-3 py-2 text-left">Drug</th>
                      <th className="px-3 py-2 text-left">Patient phone</th>
                      <th className="px-3 py-2 text-left">Progress</th>
                      <th className="px-3 py-2 text-left">Adherence</th>
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {treatments.map((t) => {
                      const counts = doseCountsByT[t.id] ?? { taken: 0, total: t.total_doses };
                      const pct = counts.total ? Math.round((counts.taken / counts.total) * 100) : 0;
                      return (
                        <tr key={t.id} className="border-t border-border hover:bg-muted/30">
                          <td className="px-3 py-2 font-mono font-semibold text-primary">{codeByTreatment[t.id] ?? "—"}</td>
                          <td className="px-3 py-2"><div className="font-medium">{t.drug_name}</div><div className="text-xs text-muted-foreground">{CONDITION_LABELS[t.condition] ?? t.condition}</div></td>
                          <td className="px-3 py-2">{t.patient_phone ? <span className="font-mono">{t.patient_phone}</span> : <span className="text-xs text-muted-foreground">unbound</span>}</td>
                          <td className="px-3 py-2">{counts.taken} / {counts.total}</td>
                          <td className="px-3 py-2"><AdherencePill pct={pct} /></td>
                          <td className="px-3 py-2"><span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{t.status}</span></td>
                          <td className="px-3 py-2 text-right"><button onClick={() => openDetail(t)} className="text-xs font-semibold text-primary hover:underline">View</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ===== Codes ===== */}
        {!loading && tab === "codes" && (
          <div className="mt-5">
            {codes.length === 0 ? (
              <EmptyState title="No codes generated" desc="Codes you create appear here with their claim status." />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Code</th>
                      <th className="px-3 py-2 text-left">Drug</th>
                      <th className="px-3 py-2 text-left">Created</th>
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2 text-left">Patient phone</th>
                    </tr>
                  </thead>
                  <tbody>
                    {codes.map((c) => {
                      const t = treatmentById[c.treatment_id];
                      const claimed = !!t?.patient_phone;
                      return (
                        <tr key={c.code} className="border-t border-border hover:bg-muted/30">
                          <td className="px-3 py-2 font-mono font-semibold text-primary">{c.code}</td>
                          <td className="px-3 py-2">{t?.drug_name ?? "—"}</td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{new Date(c.created_at).toLocaleString()}</td>
                          <td className="px-3 py-2">
                            {claimed
                              ? <span className="rounded-full bg-[hsl(var(--primary-soft))] px-2 py-0.5 text-xs font-semibold text-primary">Claimed</span>
                              : <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Unclaimed</span>}
                          </td>
                          <td className="px-3 py-2">{t?.patient_phone ?? <span className="text-xs text-muted-foreground">—</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ===== Bulk ===== */}
        {tab === "bulk" && (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-base font-semibold">Print a sheet of treatment codes</h2>
              <p className="mt-1 text-xs text-muted-foreground">Pre-generates treatments tied to a drug. Patients claim a code at the SureDose app and bind their own phone.</p>
              <label className="mt-4 block text-sm font-medium">Drug (Malaria Day-1)</label>
              <select value={bulkDrugId} onChange={(e) => setBulkDrugId(e.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-input bg-background px-3 text-sm">
                {DRUGS.filter((d) => d.condition === "malaria").map((d) => (
                  <option key={d.id} value={d.id}>{d.name} — {d.strength}</option>
                ))}
              </select>
              <label className="mt-3 block text-sm font-medium">Quantity (max 20)</label>
              <input type="number" min={1} max={20} value={bulkCount} onChange={(e) => setBulkCount(Number(e.target.value))} className="mt-1.5 h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" />
              <button onClick={runBulk} disabled={bulking} className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                {bulking ? <><RefreshCw className="h-4 w-4 animate-spin" /> Generating…</> : <><Sparkles className="h-4 w-4" /> Generate codes</>}
              </button>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Result</h2>
                {generatedSheet.length > 0 && (
                  <button onClick={printSheet} className="inline-flex items-center gap-1.5 rounded-lg border border-input px-3 py-1.5 text-xs font-semibold">
                    <Printer className="h-3.5 w-3.5" /> Print sheet
                  </button>
                )}
              </div>
              {generatedSheet.length === 0 ? (
                <p className="mt-3 text-xs text-muted-foreground">Generated codes appear here.</p>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {generatedSheet.map((c) => (
                    <div key={c} className="rounded-lg border border-dashed border-border bg-background px-3 py-2 font-mono text-sm font-semibold text-primary">{c}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ===== Detail modal ===== */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6" onClick={() => setSelected(null)}>
          <div className="w-full max-w-2xl rounded-t-3xl bg-background p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <button onClick={() => setSelected(null)} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <span className="font-mono text-sm font-semibold text-primary">{codeByTreatment[selected.id]}</span>
            </div>
            <h2 className="mt-2 text-lg font-semibold">{selected.drug_name}</h2>
            <p className="text-xs text-muted-foreground">{CONDITION_LABELS[selected.condition] ?? selected.condition} · {selected.dose_per_intake} every {selected.frequency_hours}h · {selected.total_doses} doses</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <Stat label="Patient phone" value={selected.patient_phone ?? "—"} />
              <Stat label="Started" value={selected.first_dose_at ? new Date(selected.first_dose_at).toLocaleDateString() : "—"} />
              <Stat label="Status" value={selected.status} />
            </div>
            <h3 className="mt-5 flex items-center gap-1.5 text-sm font-semibold"><Activity className="h-4 w-4" /> Dose history</h3>
            <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-border">
              {doseEvents.length === 0 ? (
                <div className="p-4 text-xs text-muted-foreground">No dose events recorded yet.</div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 text-muted-foreground"><tr><th className="px-3 py-1.5 text-left">#</th><th className="px-3 py-1.5 text-left">Status</th><th className="px-3 py-1.5 text-left">Scheduled</th><th className="px-3 py-1.5 text-left">Recorded</th></tr></thead>
                  <tbody>
                    {doseEvents.map((e) => (
                      <tr key={e.id} className="border-t border-border">
                        <td className="px-3 py-1.5 font-mono">{e.dose_index}</td>
                        <td className="px-3 py-1.5"><DoseStatus status={e.status} /></td>
                        <td className="px-3 py-1.5 text-muted-foreground">{e.scheduled_at ? new Date(e.scheduled_at).toLocaleString() : "—"}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{new Date(e.recorded_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TabBtn({ active, onClick, label, icon }: { active: boolean; onClick: () => void; label: string; icon: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>
      {icon}{label}
    </button>
  );
}
function AdherencePill({ pct }: { pct: number }) {
  const tone = pct >= 80 ? "bg-[hsl(var(--primary-soft))] text-primary" : pct >= 50 ? "bg-yellow-100 text-yellow-800" : "bg-red-100 text-red-700";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{pct}%</span>;
}
function EmptyState({ title, desc, cta }: { title: string; desc: string; cta?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
      <div className="text-base font-semibold">{title}</div>
      <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
      {cta && <div className="mt-4">{cta}</div>}
    </div>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-semibold">{value}</div>
    </div>
  );
}
function DoseStatus({ status }: { status: string }) {
  if (status === "taken") return <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 className="h-3.5 w-3.5" />taken</span>;
  if (status === "late") return <span className="inline-flex items-center gap-1 text-yellow-700"><Clock className="h-3.5 w-3.5" />late</span>;
  if (status === "skipped") return <span className="inline-flex items-center gap-1 text-red-700"><XCircle className="h-3.5 w-3.5" />skipped</span>;
  return <span className="text-muted-foreground">{status}</span>;
}
