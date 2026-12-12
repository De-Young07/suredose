import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, MessageSquare, AlarmClock, MessageCircle, Clock, Calendar } from "lucide-react";
import { useTranslation } from "react-i18next";
import ShellHeader from "@/components/ShellHeader";
import BigButton from "@/components/BigButton";
import ChoiceCard from "@/components/ChoiceCard";
import StatusBadge from "@/components/StatusBadge";
import { CONDITION_LABELS, VALID_CODES, lookupCode } from "@/lib/mockData";
import { buildSchedule, formatTime, toLocalDateTimeInput } from "@/lib/scheduling";
import { normalizeNgPhone } from "@/lib/phone";
import { useTreatment } from "@/lib/treatmentStore";
import { buildReminderBody, claimTreatment, patientUpdate, scheduleReminderJobs } from "@/lib/cloud";
import type { Drug, ReminderMode, Treatment } from "@/lib/types";
import type { AppLang } from "@/lib/i18n";
import { toast } from "sonner";

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const LANG_IDS: AppLang[] = ["en", "pcm", "yo", "ha", "ig"];

export default function PatientFlow() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { setTreatment, setPatientCreds, setReminderSyncError } = useTreatment();
  const [step, setStep] = useState<Step>(1);

  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [drug, setDrug] = useState<Drug | null>(null);
  const [claimed, setClaimed] = useState<Treatment | null>(null);
  const [verifiedCode, setVerifiedCode] = useState("");
  const [language, setLanguage] = useState<AppLang>((i18n.resolvedLanguage as AppLang) || "en");
  const [reminder, setReminder] = useState<ReminderMode>("sms");
  const [firstDoseChoice, setFirstDoseChoice] = useState<"taken" | "now" | "schedule" | null>(null);
  const [firstDoseTime, setFirstDoseTime] = useState<string>(() => toLocalDateTimeInput());
  const [busy, setBusy] = useState(false);

  const REMINDERS: { id: ReminderMode; label: string; desc: string; icon: any }[] = [
    { id: "sms", label: t("reminders.sms"), desc: t("reminders.smsDesc"), icon: MessageSquare },
    { id: "whatsapp", label: t("reminders.whatsapp"), desc: t("reminders.whatsappDesc"), icon: MessageCircle },
    { id: "alarm", label: t("reminders.alarm"), desc: `${t("reminders.alarmDesc")} (Works while browser is open)`, icon: AlarmClock },
  ];

  const back = () => (step === 1 ? navigate("/") : setStep((s) => (s - 1) as Step));

  // Preserve clinician-customized regimen when available; fall back to drug defaults only for demo codes.
  const effectiveDosePerIntake = claimed?.dosePerIntake ?? drug?.defaultDosePerIntake ?? "";
  const effectiveFrequencyHours = claimed?.frequencyHours ?? drug?.defaultFrequencyHours ?? 12;
  const effectiveDurationDays = claimed?.durationDays ?? drug?.defaultDurationDays ?? 3;
  const effectiveTotalDoses = claimed?.totalDoses ?? drug?.totalDoses ?? 6;
  const conditionLabel = drug ? (CONDITION_LABELS[drug.condition] ?? drug.condition) : "";

  const onValidate = async () => {
    const normalizedPhone = normalizeNgPhone(phone);
    if (!normalizedPhone) {
      toast.error("Enter a valid Nigerian phone number (e.g. 08031234567 or +2348031234567).");
      return;
    }

    const cleanCode = code.trim().toUpperCase();
    const isDemoCode = VALID_CODES.some((c) => c.code === cleanCode);

    setBusy(true);
    try {
      try {
        const cloudT = await claimTreatment(cleanCode, normalizedPhone);
        setClaimed(cloudT);
        setDrug(cloudT.drug);
        setVerifiedCode(cleanCode);
        setPatientCreds(cleanCode, normalizedPhone);
        setStep(2);
        return;
      } catch (err: any) {
        if (!isDemoCode) {
          toast.error(err?.message || t("patient.invalidCode"));
          return;
        }
        const found = lookupCode(cleanCode);
        if (!found) {
          toast.error(t("patient.invalidCode"));
          return;
        }
        setClaimed(null);
        setDrug(found.drug);
        setVerifiedCode(found.code);
        setPatientCreds(found.code, normalizedPhone);
        setStep(2);
      }
    } finally {
      setBusy(false);
    }
  };

  const finalize = async () => {
    if (!drug) return;
    const normalizedPhone = normalizeNgPhone(phone) ?? phone.trim();

    let firstAt = new Date();
    if (firstDoseChoice === "taken" || firstDoseChoice === "schedule") {
      firstAt = new Date(firstDoseTime);
    }

    const schedule = buildSchedule(effectiveTotalDoses, effectiveFrequencyHours, firstAt);
    if (firstDoseChoice === "taken" && schedule.length > 0) {
      schedule[0] = { ...schedule[0], status: "taken", takenAt: firstAt.toISOString() };
    }

    const treatment: Treatment = {
      code: verifiedCode,
      condition: drug.condition,
      drug,
      dosePerIntake: effectiveDosePerIntake,
      frequencyHours: effectiveFrequencyHours,
      durationDays: effectiveDurationDays,
      totalDoses: effectiveTotalDoses,
      language,
      reminderMode: reminder,
      patientType: claimed?.patientType,
      age: claimed?.age,
      weightKg: claimed?.weightKg,
      contactPhone: normalizedPhone,
      caregiverPhone: claimed?.caregiverPhone,
      severity: claimed?.severity,
      firstDoseAt: firstAt.toISOString(),
      schedule,
      startedVia: claimed?.startedVia ?? "patient",
      createdAt: claimed?.createdAt ?? new Date().toISOString(),
    };
    setTreatment(treatment);
    if (language !== i18n.resolvedLanguage) i18n.changeLanguage(language);

    let syncFailed = false;
    try {
      await patientUpdate(verifiedCode, normalizedPhone, {
        language,
        reminderMode: reminder,
        schedule,
        firstDoseAt: firstAt.toISOString(),
      });
      if (reminder === "sms" || reminder === "whatsapp") {
        await scheduleReminderJobs({
          code: verifiedCode,
          phone: normalizedPhone,
          channel: reminder,
          toPhone: normalizedPhone,
          schedule,
          drugName: drug.name,
          bodyTemplate: (n, name) => buildReminderBody(n, effectiveDosePerIntake, name),
        });
      }
      setReminderSyncError(false);
    } catch {
      syncFailed = true;
      setReminderSyncError(true);
    }

    if (syncFailed) {
      toast.warning("Treatment saved locally, but cloud reminder sync failed. Use Retry on your dashboard.");
    } else {
      toast.success(t("patient.activated"));
    }
    navigate("/dashboard");
  };

  // Step 1
  if (step === 1)
    return (
      <ShellHeader title={t("patient.step1Title")} subtitle={t("patient.step1Subtitle")} onBack={back} step={{ current: 1, total: 7 }}>
        <div className="sd-card space-y-3">
          <div>
            <label className="text-sm font-medium">{t("patient.codeLabel")}</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t("patient.codePlaceholder")}
              className="mt-2 h-14 w-full rounded-xl border border-input bg-background px-4 text-lg font-semibold uppercase tracking-wide focus:border-primary focus:outline-none"
              autoFocus
            />
            <p className="mt-2 text-xs text-muted-foreground">{t("patient.codeHint")}</p>
          </div>
          <div>
            <label className="text-sm font-medium">{t("patient.phoneLabel")}</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              placeholder={t("patient.phonePlaceholder")}
              className="mt-2 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none"
            />
          </div>
        </div>
        <div className="mt-6">
          <BigButton onClick={onValidate} disabled={!code.trim() || !phone.trim() || busy}>
            {t("common.continue")}
          </BigButton>
        </div>
      </ShellHeader>
    );

  // Step 2
  if (step === 2 && drug)
    return (
      <ShellHeader title={t("patient.step2Title")} subtitle={t("patient.step2Subtitle")} onBack={back} step={{ current: 2, total: 7 }}>
        <StatusBadge tone="success"><CheckCircle2 className="h-3.5 w-3.5" /> {t("patient.codeVerified")}</StatusBadge>
        <div className="sd-card mt-4 space-y-3">
          <Row label={t("patient.condition")} value={conditionLabel} />
          <Row label={t("patient.drug")} value={drug.name} />
          <Row label={t("patient.strength")} value={drug.strength} />
          <Row label={t("patient.dosePerIntake")} value={effectiveDosePerIntake} />
          <Row label={t("patient.duration")} value={t("patient.days", { count: effectiveDurationDays })} />
          <Row label={t("patient.totalDoses")} value={`${effectiveTotalDoses}`} />
          <Row label={t("common.code")} value={verifiedCode} />
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(3)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  // Step 3
  if (step === 3 && drug)
    return (
      <ShellHeader title={t("patient.step3Title")} subtitle={t("patient.step3Subtitle")} onBack={back} step={{ current: 3, total: 7 }}>
        <div className="sd-card space-y-3">
          <Row label={t("patient.condition")} value={conditionLabel} />
          <Row label={t("patient.dosePerIntake")} value={effectiveDosePerIntake} />
          <Row label={t("patient.totalDoses")} value={`${effectiveTotalDoses}`} />
          <Row label={t("patient.duration")} value={t("patient.days", { count: effectiveDurationDays })} />
          <Row label="Status" value={t("patient.statusReady")} />
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(4)}>{t("patient.setupCta")}</BigButton></div>
      </ShellHeader>
    );

  // Step 4 — language
  if (step === 4)
    return (
      <ShellHeader title={t("patient.chooseLanguage")} subtitle={t("patient.chooseLanguageSubtitle")} onBack={back} step={{ current: 4, total: 7 }}>
        <div className="space-y-2.5">
          {LANG_IDS.map((l) => (
            <ChoiceCard
              key={l}
              title={t(`languages.${l}`)}
              selected={language === l}
              onClick={() => {
                setLanguage(l);
                i18n.changeLanguage(l);
              }}
            />
          ))}
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(5)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  // Step 5 — reminder
  if (step === 5)
    return (
      <ShellHeader title={t("patient.chooseReminder")} subtitle={t("patient.chooseReminderSubtitle")} onBack={back} step={{ current: 5, total: 7 }}>
        <div className="space-y-2.5">
          {REMINDERS.map((r) => (
            <ChoiceCard key={r.id} title={r.label} description={r.desc} icon={<r.icon className="h-5 w-5" />} selected={reminder === r.id} onClick={() => setReminder(r.id)} />
          ))}
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(6)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  // Step 6 — first dose
  if (step === 6)
    return (
      <ShellHeader title={t("patient.firstDoseTitle")} onBack={back} step={{ current: 6, total: 7 }}>
        <div className="space-y-2.5">
          <ChoiceCard title={t("patient.firstDoseTaken")} description={t("patient.firstDoseTakenDesc")} icon={<CheckCircle2 className="h-5 w-5" />} selected={firstDoseChoice === "taken"} onClick={() => setFirstDoseChoice("taken")} />
          <ChoiceCard title={t("patient.firstDoseNow")} description={t("patient.firstDoseNowDesc")} icon={<Clock className="h-5 w-5" />} selected={firstDoseChoice === "now"} onClick={() => setFirstDoseChoice("now")} />
          <ChoiceCard title={t("patient.firstDoseSchedule")} description={t("patient.firstDoseScheduleDesc")} icon={<Calendar className="h-5 w-5" />} selected={firstDoseChoice === "schedule"} onClick={() => setFirstDoseChoice("schedule")} />
        </div>

        {(firstDoseChoice === "taken" || firstDoseChoice === "schedule") && (
          <div className="sd-card mt-4">
            <label className="text-sm font-medium">
              {firstDoseChoice === "taken" ? t("patient.timeTakenLabel") : t("patient.startTimeLabel")}
            </label>
            <input
              type="datetime-local"
              value={firstDoseTime}
              onChange={(e) => setFirstDoseTime(e.target.value)}
              className="mt-2 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none"
            />
          </div>
        )}
        <div className="mt-6"><BigButton onClick={() => setStep(7)} disabled={!firstDoseChoice}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  // Step 7 — review
  if (step === 7 && drug) {
    let firstAt = new Date();
    if (firstDoseChoice === "taken" || firstDoseChoice === "schedule") firstAt = new Date(firstDoseTime);
    const schedule = buildSchedule(effectiveTotalDoses, effectiveFrequencyHours, firstAt);
    const endDate = new Date(schedule[schedule.length - 1].scheduledAt);
    const nextDose = firstDoseChoice === "taken" ? schedule[1] : schedule[0];

    return (
      <ShellHeader title={t("patient.confirmScheduleTitle")} subtitle={t("patient.confirmScheduleSubtitle")} onBack={back} step={{ current: 7, total: 7 }}>
        <div className="sd-card space-y-3">
          <Row label={t("patient.condition")} value={conditionLabel} />
          <Row label={t("patient.drug")} value={drug.name} />
          <Row label={t("patient.dosePerIntake")} value={effectiveDosePerIntake} />
          <Row label={t("patient.frequency")} value={t("patient.frequencyEvery", { hours: effectiveFrequencyHours })} />
          <Row label={t("patient.totalDoses")} value={`${effectiveTotalDoses}`} />
          <Row label={t("patient.firstDose")} value={formatTime(schedule[0].scheduledAt)} />
          {nextDose && <Row label={t("patient.nextDose")} value={formatTime(nextDose.scheduledAt)} />}
          <Row label={t("patient.treatmentEnds")} value={endDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} />
        </div>

        <div className="sd-card mt-4">
          <h3 className="text-sm font-semibold">{t("patient.yourSchedule")}</h3>
          <ol className="mt-3 space-y-2.5">
            {schedule.map((d) => (
              <li key={d.index} className="flex items-center justify-between text-sm">
                <span className="font-medium">{t("patient.doseN", { n: d.index })}</span>
                <span className="text-muted-foreground">{formatTime(d.scheduledAt)}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="mt-6"><BigButton onClick={finalize}>{t("patient.confirmCta")}</BigButton></div>
      </ShellHeader>
    );
  }

  return null;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-semibold">{value}</span>
    </div>
  );
}
