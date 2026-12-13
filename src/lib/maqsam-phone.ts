import { marketCode } from "./outreach-copy.ts";
import { selectWhatsAppPhone } from "./whatsapp-outreach.ts";

// Only expand local numbers for markets the workspace can identify. Never
// concatenate extensions, multiple numbers or arbitrary text into a dial string.
const regional = /^(?:(?:966|962)[1-9]\d{8}|971[1-9]\d{7,8}|(?:965|973|974|968)[1-9]\d{7}|961[1-9]\d{6,7}|20[1-9]\d{8,9})$/;

export function maqsamPhone(input: string, country = "") {
  if (typeof input !== "string" || input.length > 60) return "";
  const raw = input.trim()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6f0));
  if (!/^\+?[\d ()\u00a0.-]+$/.test(raw) || /\(0\)/.test(raw)) return "";
  const value = raw.replace(/[ ()\u00a0.-]/g, "");
  const digits = value.replace(/^(\+|00)/, "");
  if (regional.test(digits)) return "+" + digits;
  if (/^(\+|00)/.test(value)) {
    if (/^(966|971|965|974|973|968|962|961|20)/.test(digits)) return "";
    return /^[1-9]\d{7,14}$/.test(digits) ? "+" + digits : "";
  }
  if (!country) return "";
  const code = marketCode(country);
  const local = selectWhatsAppPhone({ phone: value, country: code === "OTHER" ? country : code });
  return local && regional.test(local.digits) ? local.phone : "";
}
