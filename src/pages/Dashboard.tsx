import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2, Bell, MessageSquare, Phone, AlarmClock, MessageCircle,
  HelpCircle, AlertTriangle, ArrowRight, Sparkles, Heart, RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import ShellHeader from "@/components/ShellHeader";
import BigButton from "@/components/BigButton";
import ChoiceCard from "@/components/ChoiceCard";
import ProgressBar from "@/components/ProgressBar";
import StatusBadge from "@/components/StatusBadge";
import { useTreatment } from "@/lib/treatmentStore";
import { formatTime } from "@/lib/scheduling";
import { CONDITION_LABELS } from "@/lib/mockData";
import type { DoseEntry, ReminderMode } from "@/lib/types";
import type { AppLang } from "@/lib/i18n";
import {
  ensureServiceWorker,
  requestNotificationPermission,
  scheduleAllReminders,
  reminderEnvironment,
} from "@/lib/notifications";
import { buildReminderBody, recordDoseEvent, scheduleReminderJobs } from "@/lib/cloud";
import { toast } from "sonner";

type View = "dashboard" | "missed" | "help" | "complete" | "continuation";

const LANG_IDS: AppLang[] = ["en", "pcm", "yo", "ha", "ig"];
const REMINDER_ICONS: Partial<Record<ReminderMode, any>> = {
  sms: MessageSquare,
  whatsapp: MessageCircle,
  alarm: AlarmClock,
};

const PROMPT_KEY = "suredose:reminder-prompt-shown";

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { treatment, setTreatment, patch, patientCode, patientPhone, reminderSyncError, setReminderSyncError } = useTreatment();
  const [view, setView] = useState<View>("dashboard");
  const [selectedHelp, setSelectedHelp] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<"yes" | "no" | "unsure" | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);

  const HELP_ISSUES = [
    { id: "forgot", title: t("help.forgot"), body: t("help.forgotBody") },
    { id: "vomit", title: t("help.vomit"), body: t("help.vomitBody") },
    { id: "side", title: t("help.side"), body: t("help.sideBody"), escalate: true },
    { id: "still-sick", title: t("help.stillSick"), body: t("help.stillSickBody"), escalate: true },
    { id: "speak", title: t("help.speak"), body: t("help.speakBody"), escalate: true },
  ];
  const REMINDERS: { id: ReminderMode; label: string }[] = [
    { id: "sms", label: t("reminders.sms") },
    { id: "whatsapp", label: t("reminders.whatsapp") },
    { id: "alarm", label: t("reminders.alarm") },
  ];

  const syncRemindersToCloud = async (
    mode: ReminderMode | undefined,
    schedule: DoseEntry[],
    showSuccess = false
  ) => {
    if (!treatment) return;
    if (mode !== "sms" && mode !== "whatsapp") {
      setReminderSyncError(false);
      return;
    }
    const activeCode = patientCode || treatment.code;
    const activePhone = patientPhone || treatment.contactPhone || "";
    if (!activeCode || !activePhone) return;
    try {
      await scheduleReminderJobs({
        code: activeCode,
        phone: activePhone,
        channel: mode,
        toPhone: activePhone,
        schedule,
        drugName: treatment.drug.name,
        bodyTemplate: (n, name) => buildReminderBody(n, treatment.dosePerIntake, name),
      });
      setReminderSyncError(false);
      if (showSuccess) toast.success("Reminders synced.");
    } catch {
      setReminderSyncError(true);
      toast.warning("Could not sync SMS/WhatsApp reminders. Tap Retry on your dashboard.");
    }
  };

  // Continuation (pharmacist/doctor activations without language yet)
  const needsContinuation = treatment && !treatment.language;
  const [contStep, setContStep] = useState<1 | 2>(1);
  const [language, setLanguage] = useState<AppLang>((i18n.resolvedLanguage as AppLang) || "en");
  const [reminder, setReminder] = useState<ReminderMode>("sms");

  const dosesTaken = useMemo(
    () => treatment?.schedule.filter((d) => d.status === "taken" || d.status === "late").length ?? 0,
    [treatment]
  );
  const currentDose = useMemo(
    () => treatment?.schedule.find((d) => d.status === "pending"),
    [treatment]
  );

  // Reminder permission prompt + scheduling
  const [showReminderPrompt, setShowReminderPrompt] = useState(false);
  useEffect(() => {
    if (!treatment) return;
    if (typeof Notification === "undefined") return;
    const shown = localStorage.getItem(PROMPT_KEY);
    if (!shown && Notification.permission === "default") setShowReminderPrompt(true);

    // If permission already granted, register SW (when supported) and schedule.
    if (Notification.permission === "granted") {
      ensureServiceWorker().catch(() => undefined);
      scheduleAllReminders({
        schedule: treatment.schedule,
        drugName: treatment.drug.name,
        doseLabel: t("patient.doseN", { n: 0 }),
        title: t("common.appName"),
        bodyTemplate: (n, drug) => `${t("patient.doseN", { n })} — ${drug}`,
      });
    }
  }, [treatment, t]);

  // In-app reminder toasts (works in preview without permission)
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ title: string; body: string }>).detail;
      toast(detail.title, { description: detail.body });
    };
    window.addEventListener("suredose:reminder", handler);
    return () => window.removeEventListener("suredose:reminder", handler);
  }, []);

  if (!treatment) {
    return (
      <ShellHeader title={t("dashboard.noActiveTitle")}>
        <div className="sd-card text-center">
          <p className="text-sm text-muted-foreground">{t("dashboard.noActiveBody")}</p>
        </div>
        <div className="mt-6"><BigButton onClick={() => navigate("/")}>{t("dashboard.goHome")}</BigButton></div>
      </ShellHeader>
    );
  }

  // Continuation flow for pharmacist/doctor activations
  if (needsContinuation) {
    if (contStep === 1)
      return (
        <ShellHeader title={t("dashboard.contTitle")} subtitle={t("dashboard.contSubtitle")} step={{ current: 1, total: 2 }}>
          <div className="space-y-2.5">
            {LANG_IDS.map((l) => (
              <ChoiceCard
                key={l}
                title={t(`languages.${l}`)}
                selected={language === l}
                onClick={() => { setLanguage(l); i18n.changeLanguage(l); }}
              />
            ))}
          </div>
          <div className="mt-6"><BigButton onClick={() => setContStep(2)}>{t("common.continue")}</BigButton></div>
        </ShellHeader>
      );
    return (
      <ShellHeader title={t("dashboard.contReminderTitle")} step={{ current: 2, total: 2 }} onBack={() => setContStep(1)}>
        <div className="space-y-2.5">
          {REMINDERS.map((r) => {
            const Icon = REMINDER_ICONS[r.id] ?? Bell;
            return (
              <ChoiceCard key={r.id} title={r.label} icon={<Icon className="h-5 w-5" />} selected={reminder === r.id} onClick={() => setReminder(r.id)} />
            );
          })}
        </div>
        <div className="mt-6">
          <BigButton onClick={() => {
            patch({ language, reminderMode: reminder });
            syncRemindersToCloud(reminder, treatment.schedule);
            toast.success(t("dashboard.youAreSet"));
          }}>
            {t("dashboard.openDashboard")}
          </BigButton>
        </div>
      </ShellHeader>
    );
  }

  const total = treatment.totalDoses;
  const remaining = total - dosesTaken;
  const isComplete = dosesTaken >= total;

  // ===== Completion =====
  if (view === "complete" || isComplete) {
    return (
      <ShellHeader title={t("dashboard.completeTitle")} subtitle={t("dashboard.completeSubtitle")}>
        <div className="sd-card sd-soft text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Sparkles className="h-8 w-8" />
          </div>
          <p className="mt-3 text-base font-semibold">
            {t("dashboard.completeBody", { total, drug: treatment.drug.name })}
          </p>
        </div>

        <div className="sd-card mt-4">
          <h3 className="text-sm font-semibold">{t("dashboard.postCare")}</h3>
          <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
            <li>• {t("dashboard.postCare1")}</li>
            <li>• {t("dashboard.postCare2")}</li>
            <li>• {t("dashboard.postCare3")}</li>
          </ul>
        </div>

        <div className="sd-card mt-4">
          <h3 className="text-sm font-semibold">{t("dashboard.feelingBetter")}</h3>
          <div className="mt-3 grid grid-cols-3 gap-2.5">
            <ChoiceCard title={t("common.yes")} selected={feedback === "yes"} onClick={() => { setFeedback("yes"); toast.success(t("dashboard.thanks")); }} />
            <ChoiceCard title={t("common.no")} selected={feedback === "no"} onClick={() => { setFeedback("no"); toast.info(t("dashboard.consultProvider")); }} />
            <ChoiceCard title={t("common.notSure")} selected={feedback === "unsure"} onClick={() => setFeedback("unsure")} />
          </div>
        </div>

        <div className="mt-6 space-y-3">
          <BigButton onClick={() => { setTreatment(null); navigate("/"); }}>{t("common.done")}</BigButton>
        </div>
      </ShellHeader>
    );
  }

  // ===== Missed dose flow =====
  if (view === "missed") {
    return (
      <ShellHeader title={t("dashboard.missedTitle")} subtitle={t("dashboard.missedSubtitle")} onBack={() => setView("dashboard")}>
        <div className="space-y-2.5">
          <ChoiceCard title={t("dashboard.tookLate")} description={t("dashboard.tookLateDesc")} onClick={() => {
            if (!currentDose) return;
            const now = new Date().toISOString();
            const updated = treatment.schedule.map((d) =>
              d.index === currentDose.index ? { ...d, status: "late" as const, takenAt: now } : d
            );
            patch({ schedule: updated });
            if (patientCode) recordDoseEvent(patientCode, patientPhone, currentDose.index, "late", currentDose.scheduledAt).catch(() => undefined);
            toast.success(t("dashboard.lateRecorded"));
            setView("dashboard");
          }} />
          <ChoiceCard title={t("dashboard.skipped")} description={t("dashboard.skippedDesc")} onClick={() => {
            if (!currentDose) return;
            const skipIdx = currentDose.index;
            const shifted = treatment.schedule.map((d) => {
              if (d.index === skipIdx) return { ...d, status: "skipped" as const };
              if (d.index > skipIdx && d.status === "pending") {
                const shiftTime = new Date(d.scheduledAt);
                shiftTime.setHours(shiftTime.getHours() + Math.round(treatment.frequencyHours / 2));
                return { ...d, scheduledAt: shiftTime.toISOString() };
              }
              return d;
            });
            patch({ schedule: shifted });
            syncRemindersToCloud(treatment.reminderMode, shifted);
            if (patientCode) recordDoseEvent(patientCode, patientPhone, skipIdx, "skipped", currentDose.scheduledAt).catch(() => undefined);
            toast.warning(t("dashboard.skippedRecorded"));
            setView("dashboard");
          }} />
          <ChoiceCard title={t("dashboard.notSureMissed")} description={t("dashboard.notSureMissedDesc")} onClick={() => {
            toast.info(t("dashboard.notSureGuidance"));
            setView("dashboard");
          }} />
        </div>
      </ShellHeader>
    );
  }

  // ===== Help flow =====
  if (view === "help") {
    if (selectedHelp) {
      const issue = HELP_ISSUES.find((h) => h.id === selectedHelp)!;
      return (
        <ShellHeader title={issue.title} onBack={() => setSelectedHelp(null)}>
          <div className="sd-card">
            <p className="text-sm leading-relaxed">{issue.body}</p>
            {issue.escalate && (
              <div className="mt-4 flex items-start gap-2 rounded-xl bg-[hsl(var(--warning-soft))] p-3 text-[hsl(var(--warning-strong))]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="text-xs font-medium">{t("dashboard.severeWarning")}</p>
              </div>
            )}
          </div>
          <div className="mt-6 space-y-3">
            {issue.escalate && (
              import.meta.env.VITE_CLINIC_CONTACT_PHONE ? (
                <a href={`tel:${import.meta.env.VITE_CLINIC_CONTACT_PHONE}`} className="block">
                  <BigButton variant="primary">
                    <Phone className="mr-2 h-5 w-5" /> Call clinic ({import.meta.env.VITE_CLINIC_CONTACT_PHONE})
                  </BigButton>
                </a>
              ) : (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
                  Please contact or visit your dispensing clinic immediately if symptoms worsen.
                </div>
              )
            )}
            <BigButton variant="outline" onClick={() => { setSelectedHelp(null); setView("dashboard"); }}>{t("dashboard.backToTreatment")}</BigButton>
          </div>
        </ShellHeader>
      );
    }
    return (
      <ShellHeader title={t("dashboard.helpTitle")} subtitle={t("dashboard.helpSubtitle")} onBack={() => setView("dashboard")}>
        <div className="space-y-2.5">
          {HELP_ISSUES.map((h) => (
            <ChoiceCard key={h.id} title={h.title} icon={<HelpCircle className="h-5 w-5" />} onClick={() => setSelectedHelp(h.id)} />
          ))}
        </div>
      </ShellHeader>
    );
  }

  // ===== Dashboard =====
  const ReminderIcon = (treatment.reminderMode && REMINDER_ICONS[treatment.reminderMode]) || Bell;
  const reminderLabel = treatment.reminderMode ? t(`reminders.${treatment.reminderMode}`) : "—";
  const langKey = (treatment.language as AppLang) || (i18n.resolvedLanguage as AppLang) || "en";
  const langLabel = t(`languages.${langKey}`);
  const wasMissed = treatment.schedule.some((d) => d.status === "skipped");

  const markTaken = () => {
    if (!currentDose) return;
    const now = new Date().toISOString();
    const updated = treatment.schedule.map((d) =>
      d.index === currentDose.index ? { ...d, status: "taken" as const, takenAt: now } : d
    );
    patch({ schedule: updated });
    if (patientCode) recordDoseEvent(patientCode, patientPhone, currentDose.index, "taken", currentDose.scheduledAt).catch(() => undefined);
    const nowTaken = updated.filter((d) => d.status === "taken" || d.status === "late").length;
    const next = updated.find((d) => d.status === "pending");
    if (nowTaken >= total) {
      toast.success(t("dashboard.finalDose"));
      setView("complete");
    } else {
      toast.success(
        next
          ? t("dashboard.doseRecorded", { n: currentDose.index, time: formatTime(next.scheduledAt) })
          : t("dashboard.doseRecorded", { n: currentDose.index, time: "—" })
      );
    }
  };

  const acceptReminders = async () => {
    localStorage.setItem(PROMPT_KEY, "1");
    setShowReminderPrompt(false);
    const perm = await requestNotificationPermission();
    if (perm === "granted") {
      await ensureServiceWorker();
      scheduleAllReminders({
        schedule: treatment.schedule,
        drugName: treatment.drug.name,
        doseLabel: t("patient.doseN", { n: 0 }),
        title: t("common.appName"),
        bodyTemplate: (n, drug) => `${t("patient.doseN", { n })} — ${drug}`,
      });
      toast.success(t("dashboard.remindersOn"));
      if (reminderEnvironment.isPreview) toast.info(t("dashboard.previewWarn"));
    } else {
      toast.error(t("dashboard.remindersBlocked"));
    }
  };

  return (
    <ShellHeader title={t("dashboard.title")}>
      {showReminderPrompt && (
        <div className="sd-card sd-soft mb-4">
          <div className="flex items-start gap-3">
            <Bell className="mt-0.5 h-5 w-5 text-primary" />
            <div className="flex-1">
              <div className="text-sm font-semibold">{t("dashboard.enableReminders")}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">{t("dashboard.enableRemindersDesc")}</div>
              <div className="mt-3 flex gap-2">
                <button onClick={acceptReminders} className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">{t("dashboard.enable")}</button>
                <button onClick={() => { localStorage.setItem(PROMPT_KEY, "1"); setShowReminderPrompt(false); }} className="rounded-xl border border-border px-3 py-1.5 text-xs font-medium">{t("dashboard.notNow")}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {reminderSyncError && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          <span className="font-medium">Cloud reminder sync failed. Tap retry to queue SMS/WhatsApp reminders.</span>
          <button
            onClick={async () => {
              setRetryingSync(true);
              await syncRemindersToCloud(treatment.reminderMode, treatment.schedule, true);
              setRetryingSync(false);
            }}
            disabled={retryingSync}
            className="shrink-0 rounded-lg bg-destructive px-2.5 py-1.5 font-semibold text-destructive-foreground disabled:opacity-60"
          >
            {retryingSync ? "Syncing…" : "Retry"}
          </button>
        </div>
      )}

      {wasMissed && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-[hsl(var(--warning-soft))] p-3 text-[hsl(var(--warning-strong))]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="text-xs font-medium">{t("dashboard.missedBanner")}</p>
        </div>
      )}

      <div className="sd-card">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("patient.condition")}</div>
            <div className="text-lg font-semibold">{CONDITION_LABELS[treatment.condition] ?? treatment.condition}</div>
            <div className="mt-0.5 text-sm text-muted-foreground">{treatment.drug.name}</div>
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[hsl(var(--primary-soft))] px-2.5 py-1 text-xs font-semibold text-primary">
              Take {treatment.dosePerIntake} · every {treatment.frequencyHours}h
            </div>
          </div>
          <StatusBadge tone="success">{t("dashboard.active")}</StatusBadge>
        </div>

        <div className="mt-5">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted-foreground">{t("dashboard.progress")}</span>
            <span className="text-sm font-semibold">
              {t("dashboard.doseOfTotal", { n: Math.min(dosesTaken + (currentDose ? 1 : 0), total), total })}
            </span>
          </div>
          <div className="mt-2"><ProgressBar value={dosesTaken} max={total} /></div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-muted p-3">
            <div className="text-xs text-muted-foreground">{t("dashboard.nextDose")}</div>
            <div className="mt-0.5 font-semibold">{currentDose ? formatTime(currentDose.scheduledAt) : "—"}</div>
          </div>
          <div className="rounded-xl bg-muted p-3">
            <div className="text-xs text-muted-foreground">{t("dashboard.remaining")}</div>
            <div className="mt-0.5 font-semibold">
              {remaining === 1 ? t("dashboard.doseSingular", { n: remaining }) : t("dashboard.dosePlural", { n: remaining })}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <BigButton onClick={markTaken} disabled={!currentDose}>
          <CheckCircle2 className="mr-2 h-5 w-5" /> {t("dashboard.iTook")}
        </BigButton>
        <BigButton variant="outline" onClick={() => setView("missed")} disabled={!currentDose}>
          <RefreshCw className="mr-2 h-5 w-5" /> {t("dashboard.iMissed")}
        </BigButton>
        <BigButton variant="ghost" onClick={() => setView("help")}>
          <HelpCircle className="mr-2 h-5 w-5" /> {t("dashboard.iNeedHelp")}
        </BigButton>
      </div>

      <div className="sd-card mt-6">
        <h3 className="text-sm font-semibold">{t("dashboard.settings")}</h3>
        <div className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{t("common.language")}</span>
            <span className="font-semibold">{langLabel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{t("common.reminder")}</span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <ReminderIcon className="h-3.5 w-3.5" />
              {reminderLabel}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{t("common.code")}</span>
            <span className="font-semibold">{treatment.code}</span>
          </div>
        </div>
      </div>

      <div className="sd-card mt-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Heart className="h-4 w-4 text-primary" /> {t("dashboard.tipsTitle")}
        </h3>
        <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
          <li>• {t("dashboard.tip1")}</li>
          <li>• {t("dashboard.tip2")}</li>
          <li>• {t("dashboard.tip3")}</li>
        </ul>
      </div>

      <div className="mt-6">
        <button
          onClick={() => { setTreatment(null); navigate("/"); }}
          className="flex w-full items-center justify-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          {t("dashboard.endTreatment")} <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </ShellHeader>
  );
}
