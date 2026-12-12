import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Clock, Calendar, KeyRound, QrCode, Smartphone, LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import ShellHeader from "@/components/ShellHeader";
import BigButton from "@/components/BigButton";
import ChoiceCard from "@/components/ChoiceCard";
import StatusBadge from "@/components/StatusBadge";
import { DRUGS, lookupCode } from "@/lib/mockData";
import { buildSchedule, recommendDose, toLocalDateTimeInput, validateDose } from "@/lib/scheduling";
import { normalizeNgPhone } from "@/lib/phone";
import { useTreatment } from "@/lib/treatmentStore";
import { useAuth } from "@/lib/auth";
import { buildReminderBody, createTreatmentCloud, generateUniqueCode, scheduleReminderJobs } from "@/lib/cloud";
import type { Drug, PatientType, Treatment } from "@/lib/types";
import { toast } from "sonner";

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export default function PharmacistFlow() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setTreatment } = useTreatment();
  const { user, signOut } = useAuth();
  const [step, setStep] = useState<Step>(1);

  const malariaDrugs = DRUGS.filter((d) => d.condition === "malaria");
  const [drug, setDrug] = useState<Drug>(malariaDrugs[0]);
  const [codeMode, setCodeMode] = useState<"existing" | "generate" | null>(null);
  const [existingCode, setExistingCode] = useState("");
  const [generatedCode, setGeneratedCode] = useState("");
  const [patientType, setPatientType] = useState<PatientType>("adult");
  const [age, setAge] = useState<string>("");
  const [weight, setWeight] = useState<string>("");
  const [dose, setDose] = useState<string>(drug.defaultDosePerIntake);
  const [frequency, setFrequency] = useState<number>(drug.defaultFrequencyHours);
  const [duration, setDuration] = useState<number>(drug.defaultDurationDays);
  const [doseError, setDoseError] = useState<string | null>(null);
  const [firstDoseChoice, setFirstDoseChoice] = useState<"taken" | "now" | "schedule" | null>(null);
  const [firstDoseTime, setFirstDoseTime] = useState<string>(() => toLocalDateTimeInput());
  const [contactPhone, setContactPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [busy, setBusy] = useState(false);
  const [activated, setActivated] = useState(false);
  const [finalCode, setFinalCode] = useState("");

  // Auto-pregenerate when entering generate mode
  useEffect(() => {
    if (codeMode === "generate" && !generatedCode) {
      generateUniqueCode("MAL").then(setGeneratedCode).catch(() => undefined);
    }
  }, [codeMode, generatedCode]);

  const back = () => (step === 1 ? navigate("/") : setStep((s) => (s - 1) as Step));

  const onSelectDrug = (d: Drug) => {
    setDrug(d);
    setDose(d.defaultDosePerIntake);
    setFrequency(d.defaultFrequencyHours);
    setDuration(d.defaultDurationDays);
  };

  const onApplyRecommendation = () => {
    const rec = recommendDose({ drug, patientType, weightKg: weight ? Number(weight) : undefined, age: age ? Number(age) : undefined });
    setDose(rec.dosePerIntake);
    setFrequency(rec.frequencyHours);
    setDuration(rec.durationDays);
    setDoseError(null);
    toast.success(t("pharmacist.appliedRecommendation"));
  };

  const onChangeDose = (v: string) => {
    setDose(v);
    setDoseError(validateDose(v, drug));
  };

  const onCodeStep = () => {
    if (codeMode === "existing") {
      if (!existingCode.trim()) { toast.error(t("patient.invalidCode")); return; }
      const found = lookupCode(existingCode);
      if (found) setDrug(found.drug);
      setStep(3);
    } else {
      setStep(3);
    }
  };

  const activate = async () => {
    const normalizedPhone = contactPhone.trim() ? normalizeNgPhone(contactPhone) : null;
    if (contactPhone.trim() && !normalizedPhone) {
      toast.error("Enter a valid Nigerian phone number (e.g. 08031234567 or +2348031234567).");
      return;
    }
    const normalizedWa = whatsapp.trim() ? normalizeNgPhone(whatsapp) : null;
    if (whatsapp.trim() && !normalizedWa) {
      toast.error("Enter a valid WhatsApp number (e.g. 08031234567 or +2348031234567).");
      return;
    }

    setBusy(true);
    try {
      let firstAt = new Date();
      if (firstDoseChoice === "taken" || firstDoseChoice === "schedule") firstAt = new Date(firstDoseTime);
      const totalDoses = Math.max(1, Math.round((duration * 24) / frequency));
      const code = (codeMode === "existing" ? existingCode : generatedCode).trim().toUpperCase();
      const schedule = buildSchedule(totalDoses, frequency, firstAt);
      if (firstDoseChoice === "taken") {
        schedule[0] = { ...schedule[0], status: "taken", takenAt: firstAt.toISOString() };
      }

      await createTreatmentCloud({
        drug,
        code,
        dosePerIntake: dose,
        frequencyHours: frequency,
        durationDays: duration,
        totalDoses,
        patientType,
        age: age ? Number(age) : undefined,
        weightKg: weight ? Number(weight) : undefined,
        patientPhone: normalizedPhone ?? undefined,
        firstDoseAt: firstAt.toISOString(),
        schedule,
        activatorRole: "pharmacist",
      });

      const reminderTarget = normalizedWa ?? normalizedPhone;
      const reminderChannel = normalizedWa ? "whatsapp" : "sms";
      if (reminderTarget && normalizedPhone) {
        try {
          await scheduleReminderJobs({
            code,
            phone: normalizedPhone,
            channel: reminderChannel,
            toPhone: reminderTarget,
            schedule,
            drugName: drug.name,
            bodyTemplate: (n, name) => buildReminderBody(n, dose, name),
          });
        } catch {
          toast.warning("Treatment created, but SMS/WhatsApp reminders could not be queued yet.");
        }
      }

      const treatment: Treatment = {
        code, condition: drug.condition, drug,
        dosePerIntake: dose, frequencyHours: frequency, durationDays: duration, totalDoses,
        patientType, age: age ? Number(age) : undefined, weightKg: weight ? Number(weight) : undefined,
        contactPhone: normalizedPhone ?? undefined, whatsappPhone: normalizedWa ?? undefined,
        firstDoseAt: firstAt.toISOString(),
        schedule,
        startedVia: "pharmacist", createdAt: new Date().toISOString(),
      };
      setTreatment(treatment);
      setFinalCode(code);
      setActivated(true);
      toast.success(t("pharmacist.activated"));
    } catch (e: any) {
      toast.error(e?.message ?? t("pharmacist.activationFailed"));
    } finally {
      setBusy(false);
    }
  };

  // ===== Success view =====
  if (activated) {
    return (
      <ShellHeader title={t("pharmacist.activated")}>
        <div className="sd-card sd-soft text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h2 className="mt-3 text-lg font-semibold">{t("pharmacist.guidanceLive")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("pharmacist.smsSent", { phone: contactPhone })}</p>
          <div className="mt-4 rounded-xl bg-card p-3">
            <div className="text-xs text-muted-foreground">{t("pharmacist.treatmentCodeShort")}</div>
            <div className="text-xl font-bold tracking-wide text-primary">{finalCode}</div>
          </div>
        </div>
        <div className="mt-6 space-y-3">
          <BigButton onClick={() => navigate("/dashboard")} variant="primary">
            <Smartphone className="mr-2 h-5 w-5" /> {t("pharmacist.continueOnDevice")}
          </BigButton>
          <BigButton onClick={() => navigate("/")} variant="outline">{t("common.done")}</BigButton>
        </div>
      </ShellHeader>
    );
  }

  // ===== Steps =====
  if (step === 1)
    return (
      <ShellHeader title={t("pharmacist.signIn")} subtitle={t("pharmacist.signInSubtitle")} onBack={back} step={{ current: 1, total: 7 }}>
        <div className="sd-card text-center">
          <div className="text-xs uppercase text-muted-foreground">{t("auth.signedIn")}</div>
          <div className="mt-1 text-sm font-semibold">{user?.email}</div>
          <button onClick={() => signOut().then(() => navigate("/auth?role=pharmacist"))} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            <LogOut className="h-3.5 w-3.5" /> {t("auth.signOut")}
          </button>
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(2)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 2)
    return (
      <ShellHeader title={t("pharmacist.selectDrug")} subtitle={t("pharmacist.selectDrugSubtitle")} onBack={back} step={{ current: 2, total: 7 }}>
        <StatusBadge tone="success">{t("pharmacist.conditionMalaria")}</StatusBadge>
        <div className="mt-4 space-y-2.5">
          {malariaDrugs.map((d) => (
            <ChoiceCard key={d.id} title={d.name} description={`${d.strength} • ${d.packSizes[0]}`} selected={drug.id === d.id} onClick={() => onSelectDrug(d)} />
          ))}
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(3)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 3)
    return (
      <ShellHeader title={t("pharmacist.treatmentCode")} subtitle={t("pharmacist.treatmentCodeSubtitle")} onBack={back} step={{ current: 3, total: 7 }}>
        <div className="space-y-2.5">
          <ChoiceCard title={t("pharmacist.enterExisting")} description={t("pharmacist.enterExistingDesc")} icon={<KeyRound className="h-5 w-5" />} selected={codeMode === "existing"} onClick={() => setCodeMode("existing")} />
          <ChoiceCard title={t("pharmacist.generateNew")} description={t("pharmacist.generateNewDesc")} icon={<QrCode className="h-5 w-5" />} selected={codeMode === "generate"} onClick={() => setCodeMode("generate")} />
        </div>

        {codeMode === "existing" && (
          <div className="sd-card mt-4">
            <label className="text-sm font-medium">{t("pharmacist.treatmentCode")}</label>
            <input value={existingCode} onChange={(e) => setExistingCode(e.target.value)} placeholder="SD-MAL-2024" className="mt-2 h-12 w-full rounded-xl border border-input bg-background px-3 text-base uppercase focus:border-primary focus:outline-none" />
          </div>
        )}
        {codeMode === "generate" && (
          <div className="sd-card sd-soft mt-4 text-center">
            <QrCode className="mx-auto h-16 w-16 text-primary" />
            <div className="mt-2 text-xs uppercase tracking-wide text-muted-foreground">{t("pharmacist.newCodeLabel")}</div>
            <div className="mt-1 text-2xl font-bold tracking-wide text-primary">
              {generatedCode || "Generating…"}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t("pharmacist.scanOrEnter")}</p>
          </div>
        )}
        <div className="mt-6"><BigButton onClick={onCodeStep} disabled={!codeMode || (codeMode === "existing" && !existingCode) || (codeMode === "generate" && !generatedCode)}>
          {codeMode === "generate" && !generatedCode ? "Generating code…" : t("common.continue")}
        </BigButton></div>
      </ShellHeader>
    );

  if (step === 4)
    return (
      <ShellHeader title={t("pharmacist.patientInfo")} subtitle={t("pharmacist.patientInfoSubtitle")} onBack={back} step={{ current: 4, total: 7 }}>
        <div className="grid grid-cols-2 gap-2.5">
          <ChoiceCard title={t("pharmacist.adult")} selected={patientType === "adult"} onClick={() => setPatientType("adult")} />
          <ChoiceCard title={t("pharmacist.child")} selected={patientType === "child"} onClick={() => setPatientType("child")} />
        </div>
        <div className="sd-card mt-4 space-y-3">
          <div>
            <label className="text-sm font-medium">{t("pharmacist.age")} ({t("common.optional")})</label>
            <input value={age} onChange={(e) => setAge(e.target.value)} inputMode="numeric" className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
          <div>
            <label className="text-sm font-medium">{t("pharmacist.weightKg")} ({t("common.optional")})</label>
            <input value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(5)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 5)
    return (
      <ShellHeader title={t("pharmacist.dosage")} subtitle={t("pharmacist.dosageSubtitle")} onBack={back} step={{ current: 5, total: 7 }}>
        <div className="sd-card sd-soft">
          <div className="text-xs font-semibold uppercase text-primary">{t("pharmacist.recommended")}</div>
          <div className="mt-1 text-base font-semibold">
            {t("pharmacist.recommendedLine", { dose: drug.defaultDosePerIntake, freq: drug.defaultFrequencyHours, duration: drug.defaultDurationDays })}
          </div>
          <button onClick={onApplyRecommendation} className="mt-3 text-sm font-semibold text-primary underline">{t("pharmacist.applyRecommendation")}</button>
        </div>

        <div className="sd-card mt-4 space-y-3">
          <div>
            <label className="text-sm font-medium">{t("patient.dosePerIntake")}</label>
            <input value={dose} onChange={(e) => onChangeDose(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            {doseError && <p className="mt-2 text-xs font-medium text-destructive">⚠ {doseError}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">{t("pharmacist.every")}</label>
              <input type="number" value={frequency} onChange={(e) => setFrequency(Number(e.target.value))} className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            </div>
            <div>
              <label className="text-sm font-medium">{t("pharmacist.durationDays")}</label>
              <input type="number" value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            </div>
          </div>
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(6)} disabled={!!doseError}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 6)
    return (
      <ShellHeader title={t("pharmacist.firstDoseTiming")} onBack={back} step={{ current: 6, total: 7 }}>
        <div className="space-y-2.5">
          <ChoiceCard title={t("pharmacist.alreadyTaken")} icon={<CheckCircle2 className="h-5 w-5" />} selected={firstDoseChoice === "taken"} onClick={() => setFirstDoseChoice("taken")} />
          <ChoiceCard title={t("pharmacist.startNow")} icon={<Clock className="h-5 w-5" />} selected={firstDoseChoice === "now"} onClick={() => setFirstDoseChoice("now")} />
          <ChoiceCard title={t("pharmacist.scheduleLater")} icon={<Calendar className="h-5 w-5" />} selected={firstDoseChoice === "schedule"} onClick={() => setFirstDoseChoice("schedule")} />
        </div>
        {(firstDoseChoice === "taken" || firstDoseChoice === "schedule") && (
          <div className="sd-card mt-4">
            <label className="text-sm font-medium">{firstDoseChoice === "taken" ? t("pharmacist.timeTaken") : t("pharmacist.startTime")}</label>
            <input type="datetime-local" value={firstDoseTime} onChange={(e) => setFirstDoseTime(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
        )}
        <div className="mt-6"><BigButton onClick={() => setStep(7)} disabled={!firstDoseChoice}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 7) {
    const code = codeMode === "existing" ? existingCode.toUpperCase() : generatedCode;
    return (
      <ShellHeader title={t("pharmacist.review")} onBack={back} step={{ current: 7, total: 7 }}>
        <div className="sd-card space-y-3">
          <div>
            <label className="text-sm font-medium">{t("pharmacist.patientContact")} ({t("common.optional")})</label>
            <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="080... (leave blank to let patient claim)" className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            <p className="mt-1.5 text-xs text-muted-foreground">If left blank, the patient will bind their own phone when they enter the code.</p>
          </div>
          <div>
            <label className="text-sm font-medium">{t("pharmacist.whatsappOptional")}</label>
            <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
        </div>

        <div className="sd-card mt-4 space-y-3">
          <Row label={t("patient.condition")} value="Malaria" />
          <Row label={t("patient.drug")} value={drug.name} />
          <Row label={t("patient.strength")} value={drug.strength} />
          <Row label={t("patient.dosePerIntake")} value={dose} />
          <Row label={t("patient.frequency")} value={t("patient.frequencyEvery", { hours: frequency })} />
          <Row label={t("patient.duration")} value={t("patient.days", { count: duration })} />
          <Row label={t("common.code")} value={code} />
        </div>

        <div className="mt-6"><BigButton onClick={activate} disabled={busy}>{t("pharmacist.activate")}</BigButton></div>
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
