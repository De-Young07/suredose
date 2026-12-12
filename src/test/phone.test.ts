import { describe, it, expect } from "vitest";
import { normalizeNgPhone, formatPhoneOrRaw } from "@/lib/phone";

describe("normalizeNgPhone", () => {
  it("normalizes local Nigerian 080/081/070/090 numbers to E.164", () => {
    expect(normalizeNgPhone("08031234567")).toBe("+2348031234567");
    expect(normalizeNgPhone("0812 345 6789")).toBe("+2348123456789");
    expect(normalizeNgPhone("0701-234-5678")).toBe("+2347012345678");
  });

  it("normalizes 234-prefixed numbers without plus", () => {
    expect(normalizeNgPhone("2348031234567")).toBe("+2348031234567");
  });

  it("keeps valid +234 and international E.164 numbers", () => {
    expect(normalizeNgPhone("+234 803 123 4567")).toBe("+2348031234567");
    expect(normalizeNgPhone("+14155552671")).toBe("+14155552671");
  });

  it("returns null for empty or malformed inputs", () => {
    expect(normalizeNgPhone("")).toBeNull();
    expect(normalizeNgPhone("12345")).toBeNull();
    expect(normalizeNgPhone("0803123")).toBeNull();
    expect(normalizeNgPhone("abc")).toBeNull();
  });

  it("formatPhoneOrRaw falls back to trimmed raw string when invalid", () => {
    expect(formatPhoneOrRaw(" 08031234567 ")).toBe("+2348031234567");
    expect(formatPhoneOrRaw(" 123 ")).toBe("123");
  });
});
