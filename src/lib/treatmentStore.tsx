import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from "react";
import type { Treatment } from "./types";
import { patientUpdate } from "./cloud";

const KEY = "suredose:treatment";
const CODE_KEY = "suredose:patient-code";
const PHONE_KEY = "suredose:patient-phone";
const SYNC_ERR_KEY = "suredose:reminder-sync-error";

interface Ctx {
  treatment: Treatment | null;
  setTreatment: (t: Treatment | null) => void;
  patch: (p: Partial<Treatment>) => void;
  // Patient credentials used for Cloud RPCs (code+phone, no auth)
  patientCode: string;
  patientPhone: string;
  setPatientCreds: (code: string, phone: string) => void;
  clearPatientCreds: () => void;
  reminderSyncError: boolean;
  setReminderSyncError: (v: boolean) => void;
}

const TreatmentCtx = createContext<Ctx | null>(null);

export function TreatmentProvider({ children }: { children: ReactNode }) {
  const [treatment, setTreatmentState] = useState<Treatment | null>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Treatment) : null;
    } catch {
      return null;
    }
  });
  const [patientCode, setPatientCode] = useState<string>(() => localStorage.getItem(CODE_KEY) || "");
  const [patientPhone, setPatientPhone] = useState<string>(() => localStorage.getItem(PHONE_KEY) || "");
  const [reminderSyncError, setReminderSyncErrorState] = useState<boolean>(
    () => localStorage.getItem(SYNC_ERR_KEY) === "true"
  );

  useEffect(() => {
    if (treatment) localStorage.setItem(KEY, JSON.stringify(treatment));
    else localStorage.removeItem(KEY);
  }, [treatment]);

  const setReminderSyncError = useCallback((v: boolean) => {
    setReminderSyncErrorState(v);
    if (v) localStorage.setItem(SYNC_ERR_KEY, "true");
    else localStorage.removeItem(SYNC_ERR_KEY);
  }, []);

  const setTreatment = useCallback((t: Treatment | null) => setTreatmentState(t), []);

  const patch = useCallback(
    (p: Partial<Treatment>) => {
      setTreatmentState((prev) => (prev ? { ...prev, ...p } : prev));
      const code = patientCode || (treatment?.code ?? "");
      const phone = patientPhone || (treatment?.contactPhone ?? "");
      if (code) {
        patientUpdate(code, phone, {
          language: p.language as string | undefined,
          reminderMode: p.reminderMode as string | undefined,
          schedule: p.schedule,
          firstDoseAt: p.firstDoseAt,
        })
          .then(() => setReminderSyncError(false))
          .catch(() => setReminderSyncError(true));
      }
    },
    [patientCode, patientPhone, treatment, setReminderSyncError]
  );

  const setPatientCreds = useCallback((code: string, phone: string) => {
    setPatientCode(code);
    setPatientPhone(phone);
    localStorage.setItem(CODE_KEY, code);
    localStorage.setItem(PHONE_KEY, phone);
  }, []);

  const clearPatientCreds = useCallback(() => {
    setPatientCode("");
    setPatientPhone("");
    localStorage.removeItem(CODE_KEY);
    localStorage.removeItem(PHONE_KEY);
  }, []);

  return (
    <TreatmentCtx.Provider
      value={{
        treatment,
        setTreatment,
        patch,
        patientCode,
        patientPhone,
        setPatientCreds,
        clearPatientCreds,
        reminderSyncError,
        setReminderSyncError,
      }}
    >
      {children}
    </TreatmentCtx.Provider>
  );
}

export function useTreatment() {
  const ctx = useContext(TreatmentCtx);
  if (!ctx) throw new Error("useTreatment must be used within TreatmentProvider");
  return ctx;
}
