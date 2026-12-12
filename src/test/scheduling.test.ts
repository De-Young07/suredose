import { describe, it, expect } from "vitest";
import { buildSchedule, recommendDose, toLocalDateTimeInput, validateDose } from "@/lib/scheduling";
import { buildReminderBody } from "@/lib/cloud";
import { DRUGS } from "@/lib/mockData";

const actAdult = DRUGS.find((d) => d.id === "act-al-adult")!;
const asaqAdult = DRUGS.find((d) => d.id === "act-asaq-adult")!;

describe("scheduling & clinical dosing", () => {
  it("builds exact number of doses spaced by frequencyHours", () => {
    const start = new Date("2026-12-12T08:00:00.000Z");
    const schedule = buildSchedule(6, 12, start);
    expect(schedule).toHaveLength(6);
    expect(schedule[0].index).toBe(1);
    expect(schedule[0].status).toBe("pending");
    expect(new Date(schedule[1].scheduledAt).getTime() - new Date(schedule[0].scheduledAt).getTime()).toBe(
      12 * 60 * 60 * 1000
    );
  });

  it("calculates pediatric weight-based ACT doses and severe warning", () => {
    expect(recommendDose({ drug: actAdult, weightKg: 12 }).dosePerIntake).toBe("1 tablet");
    expect(recommendDose({ drug: actAdult, weightKg: 20 }).dosePerIntake).toBe("2 tablets");
    expect(recommendDose({ drug: actAdult, weightKg: 30 }).dosePerIntake).toBe("3 tablets");
    expect(recommendDose({ drug: actAdult, weightKg: 60 }).dosePerIntake).toBe("4 tablets");

    const severe = recommendDose({ drug: actAdult, weightKg: 60, severity: "severe" });
    expect(severe.warning).toContain("injectable artesunate");
  });

  it("validates ACT and ASAQ dose ranges", () => {
    expect(validateDose("4 tablets", actAdult)).toBeNull();
    expect(validateDose("8 tablets", actAdult)).toContain("Out of safe range");
    expect(validateDose("1 tablet", asaqAdult)).toBeNull();
    expect(validateDose("3 tablets", asaqAdult)).toContain("Out of safe range");
    expect(validateDose("none", actAdult)).toContain("Enter a number");
  });

  it("formats local datetime-local string without UTC shift", () => {
    const d = new Date(2026, 11, 12, 9, 30, 0);
    expect(toLocalDateTimeInput(d)).toBe("2026-12-12T09:30");
  });

  it("builds SMS reminder body with dosePerIntake and no fake two-way reply", () => {
    const msg = buildReminderBody(2, "2 tablets", "Artemether/Lumefantrine (ACT)");
    expect(msg).toContain("2 tablets");
    expect(msg).toContain("dose 2");
    expect(msg).not.toContain("Reply TAKEN");
  });
});
