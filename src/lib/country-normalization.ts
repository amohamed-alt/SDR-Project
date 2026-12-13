const COUNTRY_ALIASES: Record<string, string> = {
  ae: "United Arab Emirates",
  are: "United Arab Emirates",
  uae: "United Arab Emirates",
  "u a e": "United Arab Emirates",
  emirates: "United Arab Emirates",
  "the united arab emirates": "United Arab Emirates",
  "united arab emirate": "United Arab Emirates",
  "united arab emirates": "United Arab Emirates",
  "الامارات": "United Arab Emirates",
  "الامارات العربية المتحدة": "United Arab Emirates",
  "دولة الامارات العربية المتحدة": "United Arab Emirates",
  "دبي": "United Arab Emirates",
  "ابو ظبي": "United Arab Emirates",
  "ابوظبي": "United Arab Emirates",
  dubai: "United Arab Emirates",
  "abu dhabi": "United Arab Emirates",
  sa: "Saudi Arabia",
  sau: "Saudi Arabia",
  ksa: "Saudi Arabia",
  "k s a": "Saudi Arabia",
  saudi: "Saudi Arabia",
  "kingdom of saudi arabia": "Saudi Arabia",
  "the kingdom of saudi arabia": "Saudi Arabia",
  "saudi arabia": "Saudi Arabia",
  "saudia arabia": "Saudi Arabia",
  "السعودية": "Saudi Arabia",
  "المملكة العربية السعودية": "Saudi Arabia",
  "الرياض": "Saudi Arabia",
  "جدة": "Saudi Arabia",
  riyadh: "Saudi Arabia",
  jeddah: "Saudi Arabia",
  khobar: "Saudi Arabia",
  makkah: "Saudi Arabia",
  mecca: "Saudi Arabia",
  kw: "Kuwait",
  kwt: "Kuwait",
  kuwait: "Kuwait",
  "state of kuwait": "Kuwait",
  "الكويت": "Kuwait",
  "دولة الكويت": "Kuwait",
  qa: "Qatar",
  qat: "Qatar",
  qatar: "Qatar",
  "state of qatar": "Qatar",
  "قطر": "Qatar",
  "دولة قطر": "Qatar",
  bh: "Bahrain",
  bhr: "Bahrain",
  bahrain: "Bahrain",
  "kingdom of bahrain": "Bahrain",
  "البحرين": "Bahrain",
  "مملكة البحرين": "Bahrain",
  om: "Oman",
  omn: "Oman",
  oman: "Oman",
  "sultanate of oman": "Oman",
  "عمان": "Oman",
  "سلطنة عمان": "Oman",
};

function aliasKey(value: string) {
  return value
    .toLowerCase()
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ه(?=\s|$)/g, "ة")
    .replace(/[._-]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeCountry(value: string) {
  const normalized = value.trim();
  if (!normalized) return "";
  const key = aliasKey(normalized);
  return Object.hasOwn(COUNTRY_ALIASES,key) ? COUNTRY_ALIASES[key] : normalized;
}
