import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCountry } from "../src/lib/country-normalization.ts";

test("normalizes Saudi country aliases and misplaced city values", () => {
  for (const value of ["KSA", "Sa", "Saudi Arabia", "Saudia Arabia", "Kingdom of Saudi Arabia", "Riyadh", "Jeddah"]) {
    assert.equal(normalizeCountry(value), "Saudi Arabia");
  }
});

test("normalizes UAE aliases", () => {
  for (const value of ["UAE", "United Arab Emirate", "United Arab Emirates", "Dubai", "Abu Dhabi"]) {
    assert.equal(normalizeCountry(value), "United Arab Emirates");
  }
});

test("normalizes Gulf country codes, punctuation and Arabic spellings without combining markets", () => {
  const cases = {
    "Saudi Arabia": ["K.S.A.", "SAU", "Saudi", "السعودية", "السعوديه", "المملكة العربية السعودية"],
    "United Arab Emirates": ["U.A.E.", "aE", "ARE", "الامارات", "الإمارات العربية المتحدة", "دولة الإمارات العربية المتحدة"],
    Kuwait: ["KW", "KWT", "State of Kuwait", "دولة الكويت"],
    Bahrain: ["BH", "BHR", "Kingdom of Bahrain", "البحرين"],
    Qatar: ["qa", "QAT", "State of Qatar", "دولة قطر"],
    Oman: ["OM", "OMN", "Sultanate of Oman", "سلطنة عُمان"],
  };
  for (const [expected,aliases] of Object.entries(cases)) {
    for (const alias of aliases) assert.equal(normalizeCountry(alias),expected);
  }
  assert.equal(normalizeCountry("KSA & UAE"),"KSA & UAE");
});

test("preserves unknown countries for review", () => {
  assert.equal(normalizeCountry("Qatar"), "Qatar");
  assert.equal(normalizeCountry("G"), "G");
  assert.equal(normalizeCountry(""), "");
});
