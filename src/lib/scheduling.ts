import type { DoseEntry, Drug, PatientType, Severity } from "./types";

export function buildSchedule(
  totalDoses: number,
  frequencyHours: number,
  firstDoseAt: Date
): DoseEntry[] {
  const out: DoseEntry[] = [];
  for (let i = 0; i < totalDoses; i++) {
    const t = new Date(firstDoseAt.getTime() + i * frequencyHours * 60 * 60 * 1000);
    out.push({ index: i + 1, scheduledAt: t.toISOString(), status: "pending" });
  }
  return out;
}

export interface DoseRecommendation {
  dosePerIntake: string;
  frequencyHours: number;
  durationDays: number;
  totalDoses: number;
  warning?: string;
}

// Mock clinical engine for malaria ACT (Artemether/Lumefantrine)
export function recommendDose(opts: {
  drug: Drug;
  patientType?: PatientType;
  weightKg?: number;
  age?: number;
  severity?: Severity;
}): DoseRecommendation {
  const { drug, weightKg, severity, patientType } = opts;
  let tablets = 4;

  if (drug.id === "act-al-adult" || drug.id === "act-al-child") {
    if (typeof weightKg === "number") {
      if (weightKg < 15) tablets = 1;
      else if (weightKg < 25) tablets = 2;
      else if (weightKg < 35) tablets = 3;
      else tablets = 4;
    } else if (patientType === "child") {
      tablets = 2;
    }
  }

  const rec: DoseRecommendation = {
    dosePerIntake: `${tablets} tablet${tablets > 1 ? "s" : ""}`,
    frequencyHours: drug.defaultFrequencyHours,
    durationDays: drug.defaultDurationDays,
    totalDoses: drug.totalDoses,
  };

  if (severity === "severe") {
    rec.warning =
      "Severe malaria typically requires injectable artesunate and inpatient care. Refer to hospital if not already admitted.";
  }
  return rec;
}

export function validateDose(input: string, drug: Drug): string | null {
  const m = input.match(/(\d+(?:\.\d+)?)/);
  if (!m) return "Enter a number of tablets, e.g. '4 tablets'.";
  const n = parseFloat(m[1]);
  if (drug.id.startsWith("act-al")) {
    if (n < 1 || n > 6) return "Out of safe range. ACT dose is typically 1–4 tablets per intake.";
  }
  if (drug.id === "act-asaq-adult" && (n < 1 || n > 2)) {
    return "Out of safe range for Artesunate/Amodiaquine.";
  }
  return null;
}

export function toLocalDateTimeInput(date?: Date): string {
  const d = date ? new Date(date.getTime()) : new Date();
  if (!date) d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
