import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, AlertTriangle, Stethoscope, Smartphone, Pill, Syringe, Beaker, LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import ShellHeader from "@/components/ShellHeader";
import BigButton from "@/components/BigButton";
import ChoiceCard from "@/components/ChoiceCard";
import { DRUGS } from "@/lib/mockData";
import { buildSchedule, recommendDose, toLocalDateTimeInput, validateDose } from "@/lib/scheduling";
import { normalizeNgPhone } from "@/lib/phone";
import { useTreatment } from "@/lib/treatmentStore";
import { useAuth } from "@/lib/auth";
import { buildReminderBody, createTreatmentCloud, generateUniqueCode, scheduleReminderJobs } from "@/lib/cloud";
import type { Drug, Severity, Treatment } from "@/lib/types";
import { toast } from "sonner";

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export default function DoctorFlow() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setTreatment } = useTreatment();
  const { user, signOut } = useAuth();
  const [step, setStep] = useState<Step>(1);

  const [age, setAge] = useState("");
  const [weight, setWeight] = useState("");
  const [sex, setSex] = useState<"male" | "female" | null>(null);
  const [pregnant, setPregnant] = useState<boolean | null>(null);
  const [severity, setSeverity] = useState<Severity>("uncomplicated");

  const [prescriptionType, setPrescriptionType] = useState<"standard" | "custom" | null>(null);

  const malariaDrugs = DRUGS.filter((d) => d.condition === "malaria");
  const [drug, setDrug] = useState<Drug>(malariaDrugs[0]);
  const [form, setForm] = useState<Drug["form"]>("tablet");

  const [dose, setDose] = useState(drug.defaultDosePerIntake);
  const [frequency, setFrequency] = useState(drug.defaultFrequencyHours);
  const [duration, setDuration] = useState(drug.defaultDurationDays);
  const [doseError, setDoseError] = useState<string | null>(null);
  const [reconfirm, setReconfirm] = useState(false);

  const [firstDoseStatus, setFirstDoseStatus] = useState<"clinic" | "home" | "later" | null>(null);
  const [firstDoseTime, setFirstDoseTime] = useState<string>(() => toLocalDateTimeInput());
  const [contactPhone, setContactPhone] = useState("");
  const [caregiverPhone, setCaregiverPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [activated, setActivated] = useState(false);

  const back = () => (step === 1 ? navigate("/") : setStep((s) => (s - 1) as Step));

  const runEngine = () => {
    const rec = recommendDose({
      drug,
      patientType: age && Number(age) < 12 ? "child" : "adult",
      weightKg: weight ? Number(weight) : undefined,
      age: age ? Number(age) : undefined,
      severity,
    });
    setDose(rec.dosePerIntake);
    setFrequency(rec.frequencyHours);
    setDuration(rec.durationDays);
    setDoseError(null);
    setReconfirm(false);
    if (rec.warning) toast.warning(rec.warning);
    return rec;
  };

  const onChangeDose = (v: string) => {
    setDose(v);
    const err = validateDose(v, drug);
    setDoseError(err);
    setReconfirm(!!err);
  };

  const activate = async () => {
    const normalizedPhone = contactPhone.trim() ? normalizeNgPhone(contactPhone) : null;
    if (contactPhone.trim() && !normalizedPhone) {
      toast.error("Enter a valid Nigerian patient phone number (e.g. 08031234567).");
      return;
    }
    const normalizedCaregiver = caregiverPhone.trim() ? normalizeNgPhone(caregiverPhone) : null;
    if (caregiverPhone.trim() && !normalizedCaregiver) {
      toast.error("Enter a valid Nigerian caregiver phone number (e.g. 08031234567).");
      return;
    }

    setBusy(true);
    try {
      let firstAt = new Date();
      if (firstDoseStatus === "later" || firstDoseStatus === "clinic") firstAt = new Date(firstDoseTime);
      const totalDoses = Math.max(1, Math.round((duration * 24) / frequency));
      const code = await generateUniqueCode("DOC");
      const schedule = buildSchedule(totalDoses, frequency, firstAt);
      if (firstDoseStatus === "clinic") {
        schedule[0] = { ...schedule[0], status: "taken", takenAt: firstAt.toISOString() };
      }

      await createTreatmentCloud({
        drug, code,
        dosePerIntake: dose, frequencyHours: frequency, durationDays: duration, totalDoses,
        patientType: age && Number(age) < 12 ? "child" : "adult",
        age: age ? Number(age) : undefined,
        weightKg: weight ? Number(weight) : undefined,
        patientPhone: normalizedPhone ?? undefined,
        caregiverPhone: normalizedCaregiver ?? undefined,
        firstDoseAt: firstAt.toISOString(),
        schedule,
        activatorRole: "doctor",
      });

      if (normalizedPhone) {
        try {
          await scheduleReminderJobs({
            code,
            phone: normalizedPhone,
            channel: "sms",
            toPhone: normalizedPhone,
            schedule,
            drugName: drug.name,
            bodyTemplate: (n, name) => buildReminderBody(n, dose, name),
          });
        } catch {
          toast.warning("Treatment created, but SMS reminders could not be queued yet.");
        }
      }

      const treatment: Treatment = {
        code, condition: drug.condition, drug,
        dosePerIntake: dose, frequencyHours: frequency, durationDays: duration, totalDoses,
        patientType: age && Number(age) < 12 ? "child" : "adult",
        age: age ? Number(age) : undefined,
        weightKg: weight ? Number(weight) : undefined,
        severity,
        contactPhone: normalizedPhone ?? undefined,
        caregiverPhone: normalizedCaregiver ?? undefined,
        firstDoseAt: firstAt.toISOString(),
        schedule,
        startedVia: "doctor", createdAt: new Date().toISOString(),
      };
      setTreatment(treatment);
      setActivated(true);
      toast.success(t("doctor.activated"));
    } catch (e: any) {
      toast.error(e?.message ?? t("pharmacist.activationFailed"));
    } finally {
      setBusy(false);
    }
  };

  if (activated) {
    return (
      <ShellHeader title={t("doctor.activated")}>
        <div className="sd-card sd-soft text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h2 className="mt-3 text-lg font-semibold">{t("doctor.onboardingSent")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("doctor.notified", { phone: contactPhone })}</p>
        </div>
        <div className="mt-6 space-y-3">
          <BigButton onClick={() => navigate("/dashboard")} variant="primary">
            <Smartphone className="mr-2 h-5 w-5" /> {t("doctor.openDashboard")}
          </BigButton>
          <BigButton onClick={() => navigate("/")} variant="outline">{t("common.done")}</BigButton>
        </div>
      </ShellHeader>
    );
  }

  if (step === 1)
    return (
      <ShellHeader title={t("doctor.signIn")} subtitle={t("doctor.signInSubtitle")} onBack={back} step={{ current: 1, total: 7 }}>
        <div className="sd-card text-center">
          <div className="text-xs uppercase text-muted-foreground">{t("auth.signedIn")}</div>
          <div className="mt-1 text-sm font-semibold">{user?.email}</div>
          <button onClick={() => signOut().then(() => navigate("/auth?role=doctor"))} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            <LogOut className="h-3.5 w-3.5" /> {t("auth.signOut")}
          </button>
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(2)}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 2)
    return (
      <ShellHeader title={t("doctor.patientProfile")} onBack={back} step={{ current: 2, total: 7 }}>
        <div className="sd-card space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">{t("pharmacist.age")}</label>
              <input value={age} onChange={(e) => setAge(e.target.value)} inputMode="numeric" className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            </div>
            <div>
              <label className="text-sm font-medium">{t("pharmacist.weightKg")}</label>
              <input value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            </div>
          </div>
          <div>
            <label className="text-sm font-medium">{t("doctor.sex")}</label>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <ChoiceCard title={t("doctor.male")} selected={sex === "male"} onClick={() => setSex("male")} />
              <ChoiceCard title={t("doctor.female")} selected={sex === "female"} onClick={() => setSex("female")} />
            </div>
          </div>
          {sex === "female" && (
            <div>
              <label className="text-sm font-medium">{t("doctor.pregnancy")}</label>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                <ChoiceCard title={t("doctor.notPregnant")} selected={pregnant === false} onClick={() => setPregnant(false)} />
                <ChoiceCard title={t("doctor.pregnant")} selected={pregnant === true} onClick={() => setPregnant(true)} />
              </div>
            </div>
          )}
          <div>
            <label className="text-sm font-medium">{t("doctor.severity")}</label>
            <div className="mt-2 space-y-2.5">
              <ChoiceCard title={t("doctor.uncomplicated")} selected={severity === "uncomplicated"} onClick={() => setSeverity("uncomplicated")} />
              <ChoiceCard title={t("doctor.severe")} description={t("doctor.severeDesc")} selected={severity === "severe"} onClick={() => setSeverity("severe")} />
            </div>
          </div>
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(3)} disabled={!age || !weight || !sex}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 3)
    return (
      <ShellHeader title={t("doctor.prescriptionType")} onBack={back} step={{ current: 3, total: 7 }}>
        <div className="space-y-2.5">
          <ChoiceCard title={t("doctor.standardAct")} description={t("doctor.standardActDesc")} icon={<Stethoscope className="h-5 w-5" />} selected={prescriptionType === "standard"} onClick={() => setPrescriptionType("standard")} />
          <ChoiceCard title={t("doctor.custom")} description={t("doctor.customDesc")} icon={<Pill className="h-5 w-5" />} selected={prescriptionType === "custom"} onClick={() => setPrescriptionType("custom")} />
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(4)} disabled={!prescriptionType}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 4)
    return (
      <ShellHeader title={t("doctor.drugSelection")} subtitle="Condition: Malaria" onBack={back} step={{ current: 4, total: 7 }}>
        <div className="space-y-2.5">
          {malariaDrugs.map((d) => (
            <ChoiceCard key={d.id} title={d.name} description={d.strength} selected={drug.id === d.id} onClick={() => { setDrug(d); setDose(d.defaultDosePerIntake); setFrequency(d.defaultFrequencyHours); setDuration(d.defaultDurationDays); }} />
          ))}
        </div>
        <div className="mt-5">
          <label className="text-sm font-medium">{t("doctor.form")}</label>
          <div className="mt-2 grid grid-cols-3 gap-2.5">
            <ChoiceCard title={t("doctor.tablet")} icon={<Pill className="h-5 w-5" />} selected={form === "tablet"} onClick={() => setForm("tablet")} />
            <ChoiceCard title={t("doctor.suspension")} icon={<Beaker className="h-5 w-5" />} selected={form === "suspension"} onClick={() => setForm("suspension")} />
            <ChoiceCard title={t("doctor.iv")} icon={<Syringe className="h-5 w-5" />} selected={form === "iv"} onClick={() => setForm("iv")} />
          </div>
        </div>
        <div className="mt-6"><BigButton onClick={() => { runEngine(); setStep(5); }}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 5)
    return (
      <ShellHeader title={t("doctor.dosageEngine")} subtitle={t("doctor.dosageEngineSubtitle")} onBack={back} step={{ current: 5, total: 7 }}>
        <div className="sd-card sd-soft">
          <div className="text-xs font-semibold uppercase text-primary">{t("pharmacist.recommended")}</div>
          <div className="mt-1 text-base font-semibold">{dose}, every {frequency}h, for {duration} days</div>
          <div className="mt-1 text-sm text-muted-foreground">{t("patient.totalDoses")}: {Math.round((duration * 24) / frequency)}</div>
          <button onClick={runEngine} className="mt-3 text-sm font-semibold text-primary underline">{t("doctor.recalculate")}</button>
        </div>
        <div className="sd-card mt-4 space-y-3">
          <div>
            <label className="text-sm font-medium">{t("patient.dosePerIntake")}</label>
            <input value={dose} onChange={(e) => onChangeDose(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
            {doseError && (
              <div className="mt-2 flex items-start gap-2 rounded-lg bg-[hsl(var(--warning-soft))] p-2.5 text-[hsl(var(--warning-strong))]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="text-xs font-medium">{t("doctor.outOfRangeReconfirm", { error: doseError })}</p>
              </div>
            )}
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
          {doseError && (
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={reconfirm} onChange={(e) => setReconfirm(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
              {t("doctor.confirmIntentional")}
            </label>
          )}
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(6)} disabled={!!doseError && !reconfirm}>{t("common.continue")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 6)
    return (
      <ShellHeader title={t("doctor.confirmPlan")} onBack={back} step={{ current: 6, total: 7 }}>
        <div className="sd-card space-y-3">
          <Row label={t("patient.condition")} value="Malaria" />
          <Row label={t("patient.drug")} value={drug.name} />
          <Row label={t("doctor.form")} value={form} />
          <Row label={t("patient.dosePerIntake")} value={dose} />
          <Row label={t("patient.frequency")} value={t("patient.frequencyEvery", { hours: frequency })} />
          <Row label={t("patient.duration")} value={t("patient.days", { count: duration })} />
          <Row label={t("patient.totalDoses")} value={`${Math.round((duration * 24) / frequency)}`} />
          <Row label="Patient" value={`${age}y, ${weight}kg, ${sex}${pregnant ? ", pregnant" : ""}`} />
          <Row label={t("doctor.severity")} value={severity} />
        </div>
        <div className="mt-6"><BigButton onClick={() => setStep(7)}>{t("doctor.confirmPlan")}</BigButton></div>
      </ShellHeader>
    );

  if (step === 7)
    return (
      <ShellHeader title={t("doctor.firstDoseStatus")} onBack={back} step={{ current: 7, total: 7 }}>
        <div className="space-y-2.5">
          <ChoiceCard title={t("doctor.administeredClinic")} description={t("doctor.administeredClinicDesc")} selected={firstDoseStatus === "clinic"} onClick={() => setFirstDoseStatus("clinic")} />
          <ChoiceCard title={t("doctor.takenAtHome")} description={t("doctor.takenAtHomeDesc")} selected={firstDoseStatus === "home"} onClick={() => setFirstDoseStatus("home")} />
          <ChoiceCard title={t("doctor.scheduledLater")} selected={firstDoseStatus === "later"} onClick={() => setFirstDoseStatus("later")} />
        </div>
        {(firstDoseStatus === "clinic" || firstDoseStatus === "later") && (
          <div className="sd-card mt-4">
            <label className="text-sm font-medium">{t("pharmacist.startTime")}</label>
            <input type="datetime-local" value={firstDoseTime} onChange={(e) => setFirstDoseTime(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
        )}
        <div className="sd-card mt-4 space-y-3">
          <div>
            <label className="text-sm font-medium">{t("doctor.patientPhone")} <span className="text-xs text-muted-foreground">(optional — patient can bind their own)</span></label>
            <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Leave blank for patient self-bind" className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
          <div>
            <label className="text-sm font-medium">{t("doctor.caregiverPhone")} <span className="text-xs text-muted-foreground">(optional)</span></label>
            <input value={caregiverPhone} onChange={(e) => setCaregiverPhone(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none" />
          </div>
        </div>
        <div className="mt-6"><BigButton onClick={activate} disabled={!firstDoseStatus || busy}>{busy ? "Activating..." : t("doctor.activateGuidance")}</BigButton></div>
      </ShellHeader>
    );

  return null;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-semibold capitalize">{value}</span>
    </div>
  );
}
