import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PatientFlow from "@/pages/PatientFlow";
import { TreatmentProvider } from "@/lib/treatmentStore";
import { DRUGS } from "@/lib/mockData";
import "@/lib/i18n";

const mockClaimTreatment = vi.fn();
const mockPatientUpdate = vi.fn();
const mockScheduleReminderJobs = vi.fn();

vi.mock("@/lib/cloud", async () => {
  const actual = await vi.importActual<typeof import("@/lib/cloud")>("@/lib/cloud");
  return {
    ...actual,
    claimTreatment: (...args: unknown[]) => mockClaimTreatment(...args),
    patientUpdate: (...args: unknown[]) => mockPatientUpdate(...args),
    scheduleReminderJobs: (...args: unknown[]) => mockScheduleReminderJobs(...args),
  };
});

function renderPatientFlow() {
  return render(
    <MemoryRouter>
      <TreatmentProvider>
        <PatientFlow />
      </TreatmentProvider>
    </MemoryRouter>
  );
}

describe("PatientFlow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("preserves clinician-customized pediatric dosePerIntake from claimTreatment", async () => {
    const actAdult = DRUGS.find((d) => d.id === "act-al-adult")!;
    mockClaimTreatment.mockResolvedValueOnce({
      code: "SD-MAL-9999",
      condition: "malaria",
      drug: actAdult,
      dosePerIntake: "2 tablets",
      frequencyHours: 12,
      durationDays: 3,
      totalDoses: 6,
      schedule: [],
      startedVia: "doctor",
      createdAt: new Date().toISOString(),
    });

    renderPatientFlow();

    fireEvent.change(screen.getByPlaceholderText(/SD-MAL/i), { target: { value: "SD-MAL-9999" } });
    fireEvent.change(screen.getByPlaceholderText(/080/i), { target: { value: "08031234567" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));

    await waitFor(() => {
      expect(mockClaimTreatment).toHaveBeenCalledWith("SD-MAL-9999", "+2348031234567");
    });

    // Pediatric 2 tablets must be shown instead of adult default 4 tablets
    expect(await screen.findByText("2 tablets")).toBeInTheDocument();
  });

  it("does not fall back to mockData when a non-demo code fails claimTreatment", async () => {
    mockClaimTreatment.mockRejectedValueOnce(new Error("Invalid code or phone"));
    renderPatientFlow();

    fireEvent.change(screen.getByPlaceholderText(/SD-MAL/i), { target: { value: "SD-REAL-1234" } });
    fireEvent.change(screen.getByPlaceholderText(/080/i), { target: { value: "08031234567" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));

    await waitFor(() => {
      expect(mockClaimTreatment).toHaveBeenCalled();
    });
    // Remains on step 1
    expect(screen.getByPlaceholderText(/SD-MAL/i)).toBeInTheDocument();
  });

  it("rejects malformed Nigerian phone numbers before calling claimTreatment", async () => {
    renderPatientFlow();

    fireEvent.change(screen.getByPlaceholderText(/SD-MAL/i), { target: { value: "SD-MAL-2024" } });
    fireEvent.change(screen.getByPlaceholderText(/080/i), { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));

    expect(mockClaimTreatment).not.toHaveBeenCalled();
  });
});
