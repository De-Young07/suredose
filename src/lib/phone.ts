/**
 * Normalize Nigerian (and international E.164) phone numbers for Twilio + Supabase RPC matching.
 * Examples:
 *   "0803 123 4567"    -> "+2348031234567"
 *   "2348031234567"    -> "+2348031234567"
 *   "+234 803-123-4567"-> "+2348031234567"
 *   "+14155552671"     -> "+14155552671"
 */
export function normalizeNgPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s()-]/g, "").trim();
  if (!cleaned) return null;

  // Local Nigerian format: 08031234567 (11 digits starting with 0)
  if (/^0[789]\d{9}$/.test(cleaned) || /^0\d{10}$/.test(cleaned)) {
    return `+234${cleaned.slice(1)}`;
  }

  // Country code without '+': 2348031234567 (13 digits)
  if (/^234\d{10}$/.test(cleaned)) {
    return `+${cleaned}`;
  }

  // Already E.164 Nigerian: +2348031234567
  if (/^\+234\d{10}$/.test(cleaned)) {
    return cleaned;
  }

  // International E.164 fallback (e.g. test numbers): +[1-9]...
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }

  return null;
}

export function formatPhoneOrRaw(raw: string): string {
  return normalizeNgPhone(raw) ?? raw.trim();
}
