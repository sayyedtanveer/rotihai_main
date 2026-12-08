export type GstRuleVersion = {
  id: string;
  version: number;
  supplyKey: string;
  from: string;
  until?: string;
  status: "draft" | "approved" | "withdrawn";
  approvalReference?: string;
  classificationCode: string;
  rateBps: number;
  inclusive: boolean;
  supplierId: string;
  issuerId: string;
  liablePartyId: string;
  section95: boolean;
  itcRestricted: boolean;
};

function isCivilDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const value = new Date(day + "T00:00:00Z");
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day;
}

export function resolveGstRule(rules: readonly GstRuleVersion[], supplyKey: string, supplyDay: string) {
  if (!isCivilDate(supplyDay) || !supplyKey.trim()) {
    throw new Error("A valid supply date and approved supply classification are required.");
  }
  const candidates = rules.filter(rule => rule.supplyKey === supplyKey && rule.status === "approved");
  for (const rule of candidates) {
    if (!isCivilDate(rule.from) || (rule.until && (!isCivilDate(rule.until) || rule.until <= rule.from))) {
      throw new Error("An approved rule has an invalid effective period.");
    }
  }
  const effective = candidates.filter(rule => rule.from <= supplyDay && (!rule.until || supplyDay < rule.until));
  if (effective.length !== 1) throw new Error("The supply requires exactly one effective approved tax rule.");
  const rule = effective[0];
  if (!rule.id.trim() || !Number.isSafeInteger(rule.version) || rule.version < 1 ||
      !rule.approvalReference?.trim() || !rule.classificationCode.trim() || !rule.supplierId.trim() ||
      !rule.issuerId.trim() || !rule.liablePartyId.trim() || !Number.isInteger(rule.rateBps) ||
      rule.rateBps < 0 || rule.rateBps > 10000) {
    throw new Error("The effective tax rule is incomplete.");
  }
  return rule;
}

function integerPaise(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Amounts must be non-negative whole paise.");
  return BigInt(value);
}

function safePaise(value: bigint) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("A calculated amount exceeds the supported range.");
  return Number(value);
}

function roundRatio(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

type DiscountLine = { id: string; grossPaise: number; eligible: boolean };

// Use a stable line ID to allocate otherwise indistinguishable fractional remainders.
export function allocateGstDiscount(lines: readonly DiscountLine[], discountPaise: number) {
  if (new Set(lines.map(line => line.id)).size !== lines.length || lines.some(line => !line.id.trim())) {
    throw new Error("Each line needs a unique identifier.");
  }
  const discount = integerPaise(discountPaise);
  const weighted = lines.map(line => {
    const gross = integerPaise(line.grossPaise);
    return { id: line.id, weight: line.eligible ? gross : 0n };
  });
  const total = weighted.reduce((sum, line) => sum + line.weight, 0n);
  if (discount > total) throw new Error("The approved discount exceeds the eligible basis.");
  if (discount === 0n) return new Map(lines.map(line => [line.id, 0]));

  const allocations = weighted.map(line => {
    const numerator = discount * line.weight;
    return { id: line.id, amount: numerator / total, remainder: numerator % total };
  });
  const outstanding = Number(discount - allocations.reduce((sum, line) => sum + line.amount, 0n));
  allocations.sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return a.id < b.id ? -1 : a.id === b.id ? 0 : 1;
  });
  return new Map(allocations.map((line, index) => [line.id, safePaise(line.amount + (index < outstanding ? 1n : 0n))]));
}

type Jurisdiction = "igst" | "cgst_sgst" | "cgst_utgst";

export function calculateGstLine(input: {
  rules: readonly GstRuleVersion[];
  supplyKey: string;
  supplyDay: string;
  grossPaise: number;
  eligibleDiscountPaise: number;
  jurisdiction: Jurisdiction;
}) {
  const { rules, supplyKey, supplyDay, jurisdiction } = input;
  if (!["igst", "cgst_sgst", "cgst_utgst"].includes(jurisdiction)) {
    throw new Error("A verified GST jurisdiction is required.");
  }
  const rule = resolveGstRule(rules, supplyKey, supplyDay);
  const amount = integerPaise(input.grossPaise) - integerPaise(input.eligibleDiscountPaise);
  if (amount < 0n) throw new Error("The discount exceeds the charge for this supply.");

  const rate = BigInt(rule.rateBps);
  const tax = roundRatio(amount * rate, rule.inclusive ? 10000n + rate : 10000n);
  const taxable = rule.inclusive ? amount - tax : amount;
  const split = jurisdiction !== "igst";
  const central = split ? tax / 2n : 0n;
  const remainder = split ? tax - central : 0n;
  return {
    rule: { ...rule },
    supplyDay,
    jurisdiction,
    grossPaise: input.grossPaise,
    eligibleDiscountPaise: input.eligibleDiscountPaise,
    taxablePaise: safePaise(taxable),
    gstPaise: safePaise(tax),
    cgstPaise: safePaise(central),
    sgstPaise: jurisdiction === "cgst_sgst" ? safePaise(remainder) : 0,
    utgstPaise: jurisdiction === "cgst_utgst" ? safePaise(remainder) : 0,
    igstPaise: jurisdiction === "igst" ? safePaise(tax) : 0,
    totalPaise: safePaise(taxable + tax),
  };
}
