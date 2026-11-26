import { FederalBracketLine, PaycheckBreakdown, TaxSettings } from "./types";

// 2026 IRS Single Filer Standard Deduction & Brackets
const FEDERAL_STANDARD_DEDUCTION_2026 = 16_100;
const FEDERAL_BRACKETS_2026: Array<{ upTo: number; rate: number; label: string }> = [
  { upTo: 12_400, rate: 0.1, label: "$0 – $12,400" },
  { upTo: 50_400, rate: 0.12, label: "$12,401 – $50,400" },
  { upTo: 105_700, rate: 0.22, label: "$50,401 – $105,700" },
  { upTo: 201_775, rate: 0.24, label: "$105,701 – $201,775" },
  { upTo: 256_225, rate: 0.32, label: "$201,776 – $256,225" },
  { upTo: 640_600, rate: 0.35, label: "$256,226 – $640,600" },
  { upTo: Infinity, rate: 0.37, label: "Over $640,600" },
];

// 2026 Louisiana Single Filer (Act 11 reform: 3.0% flat rate, $12,875 std deduction)
const LA_STANDARD_DEDUCTION_2026 = 12_875;
const LA_FLAT_RATE_2026 = 0.03;

// 2026 FICA limits
const SS_WAGE_BASE_2026 = 184_500;
const SS_RATE = 0.062;
const MEDICARE_RATE = 0.0145;
const ADDITIONAL_MEDICARE_THRESHOLD = 200_000;
const ADDITIONAL_MEDICARE_RATE = 0.009;

function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}

export function calculateLouisianaSinglePaycheck(settings: TaxSettings): PaycheckBreakdown {
  const gross = Math.max(0, settings.grossAnnual);
  const preTax401kAnnual = roundCents(gross * Math.max(0, Math.min(0.6, settings.preTax401kPct / 100)));
  const preTaxHsaAnnual = roundCents(Math.max(0, settings.preTaxHsaAnnual));
  const preTaxHealthAnnual = roundCents(Math.max(0, settings.preTaxHealthMonthly * 12));

  const totalPreTaxAnnual = roundCents(preTax401kAnnual + preTaxHsaAnnual + preTaxHealthAnnual);

  // Federal & LA income tax exclude 401k, HSA, and Section 125 health premiums
  const agi = Math.max(0, gross - totalPreTaxAnnual);

  const federalTaxableIncome = Math.max(0, agi - FEDERAL_STANDARD_DEDUCTION_2026);
  let federalTaxAnnual = 0;
  let prevCap = 0;
  let marginalFederalRatePct = 10;
  const federalBrackets: FederalBracketLine[] = [];

  for (const b of FEDERAL_BRACKETS_2026) {
    const slice = Math.max(0, Math.min(federalTaxableIncome, b.upTo) - prevCap);
    const taxAmount = roundCents(slice * b.rate);
    federalTaxAnnual += taxAmount;
    if (slice > 0) {
      marginalFederalRatePct = b.rate * 100;
    }
    federalBrackets.push({
      rate: b.rate * 100,
      rangeLabel: b.label,
      taxableInBracket: roundCents(slice),
      taxAmount,
    });
    prevCap = b.upTo;
    if (federalTaxableIncome <= b.upTo) {
      // Keep remaining brackets visible at $0 only up to relevant ones or include all?
      // Including all 7 makes UI tables predictable, or stop after first zero? Let's include all 7.
    }
  }
  federalTaxAnnual = roundCents(federalTaxAnnual);

  // FICA excludes Section 125 (HSA + Health), NOT 401k
  const ficaTaxable = Math.max(0, gross - preTaxHsaAnnual - preTaxHealthAnnual);
  const socialSecurityAnnual = roundCents(Math.min(ficaTaxable, SS_WAGE_BASE_2026) * SS_RATE);
  const medicareBase = ficaTaxable * MEDICARE_RATE;
  const medicareExtra =
    ficaTaxable > ADDITIONAL_MEDICARE_THRESHOLD
      ? (ficaTaxable - ADDITIONAL_MEDICARE_THRESHOLD) * ADDITIONAL_MEDICARE_RATE
      : 0;
  const medicareAnnual = roundCents(medicareBase + medicareExtra);
  const ficaAnnual = roundCents(socialSecurityAnnual + medicareAnnual);

  // Louisiana 2026 flat 3% over $12,875 standard deduction
  const laTaxableIncome = Math.max(0, agi - LA_STANDARD_DEDUCTION_2026);
  const laTaxAnnual =
    settings.stateCode === "LA" ? roundCents(laTaxableIncome * LA_FLAT_RATE_2026) : 0;

  const totalTaxAnnual = roundCents(federalTaxAnnual + laTaxAnnual + ficaAnnual);
  const netAnnual = roundCents(Math.max(0, gross - totalPreTaxAnnual - totalTaxAnnual));

  return {
    grossAnnual: gross,
    preTax401kAnnual,
    preTaxHsaAnnual,
    preTaxHealthAnnual,
    totalPreTaxAnnual,
    federalStandardDeduction: FEDERAL_STANDARD_DEDUCTION_2026,
    federalTaxableIncome: roundCents(federalTaxableIncome),
    federalTaxAnnual,
    federalBrackets,
    laStandardDeduction: LA_STANDARD_DEDUCTION_2026,
    laTaxableIncome: roundCents(laTaxableIncome),
    laTaxAnnual,
    socialSecurityAnnual,
    medicareAnnual,
    ficaAnnual,
    totalTaxAnnual,
    netAnnual,
    netMonthly: roundCents(netAnnual / 12),
    netBiweekly: roundCents(netAnnual / 26),
    netWeekly: roundCents(netAnnual / 52),
    grossMonthly: roundCents(gross / 12),
    grossBiweekly: roundCents(gross / 26),
    grossWeekly: roundCents(gross / 52),
    effectiveTaxRatePct: gross > 0 ? roundCents((totalTaxAnnual / gross) * 100) : 0,
    marginalFederalRatePct,
  };
}
