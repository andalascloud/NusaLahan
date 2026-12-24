import type { KprSchemeSnapshot } from '../types/domain';

export type RateMode = 'annuity' | 'flat' | 'tiered';

export interface KprInput {
  propertyPrice: number;
  dpPercent: number;
  tenorYears: number;
  interestRate: number;
  rateMode: RateMode;
  fixedYears: number;
  floatingRate: number;
}

export interface AmortizationRow {
  month: number;
  year: number;
  ratePercent: number;
  phase: 'Fixed' | 'Floating' | 'Flat';
  installment: number;
  principal: number;
  interest: number;
  remainingBalance: number;
}

export interface KprResult {
  dpAmount: number;
  loanPrincipal: number;
  monthlyInstallment: number;
  floatingInstallment: number;
  totalPayment: number;
  totalInterest: number;
  estimatedBphtb: number;
  estimatedNotaryAndAjb: number;
  estimatedProvision: number;
  estimatedAdminInsurance: number;
  totalUpfrontCash: number;
  minMonthlyIncome: number;
  schedule: AmortizationRow[];
  yearlySummary: {
    year: number;
    principalPaid: number;
    interestPaid: number;
    endingBalance: number;
  }[];
  snapshot: KprSchemeSnapshot;
}

function annuityMonthly(principal: number, annualRatePercent: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRatePercent / 100 / 12;
  if (r <= 0) return principal / months;
  const factor = Math.pow(1 + r, months);
  return (principal * r * factor) / (factor - 1);
}

export function calculateKpr(input: KprInput): KprResult {
  const price = Math.max(0, input.propertyPrice);
  const dpPercent = Math.min(80, Math.max(0, input.dpPercent));
  const tenorYears = Math.min(30, Math.max(1, Math.round(input.tenorYears)));
  const totalMonths = tenorYears * 12;
  const dpAmount = Math.round((price * dpPercent) / 100);
  const loanPrincipal = Math.max(0, price - dpAmount);
  const fixedRate = Math.max(0, input.interestRate);
  const floatRate = Math.max(0, input.floatingRate);
  const fixedMonths = Math.min(totalMonths, Math.max(12, Math.round(input.fixedYears) * 12));

  const schedule: AmortizationRow[] = [];
  let balance = loanPrincipal;
  let totalInterest = 0;
  let monthlyInstallment = 0;
  let floatingInstallment = 0;

  if (input.rateMode === 'flat') {
    const monthlyPrincipal = loanPrincipal / totalMonths;
    const monthlyInterest = (loanPrincipal * (fixedRate / 100)) / 12;
    monthlyInstallment = monthlyPrincipal + monthlyInterest;
    floatingInstallment = monthlyInstallment;
    for (let m = 1; m <= totalMonths; m += 1) {
      const principal = m === totalMonths ? balance : monthlyPrincipal;
      balance = Math.max(0, balance - principal);
      totalInterest += monthlyInterest;
      schedule.push({
        month: m,
        year: Math.ceil(m / 12),
        ratePercent: fixedRate,
        phase: 'Flat',
        installment: principal + monthlyInterest,
        principal,
        interest: monthlyInterest,
        remainingBalance: balance,
      });
    }
  } else if (input.rateMode === 'annuity') {
    monthlyInstallment = annuityMonthly(loanPrincipal, fixedRate, totalMonths);
    floatingInstallment = monthlyInstallment;
    const r = fixedRate / 100 / 12;
    for (let m = 1; m <= totalMonths; m += 1) {
      const interest = balance * r;
      const principal = m === totalMonths ? balance : Math.min(balance, monthlyInstallment - interest);
      balance = Math.max(0, balance - principal);
      totalInterest += interest;
      schedule.push({
        month: m,
        year: Math.ceil(m / 12),
        ratePercent: fixedRate,
        phase: 'Fixed',
        installment: principal + interest,
        principal,
        interest,
        remainingBalance: balance,
      });
    }
  } else {
    monthlyInstallment = annuityMonthly(loanPrincipal, fixedRate, totalMonths);
    const rFixed = fixedRate / 100 / 12;
    const rFloat = floatRate / 100 / 12;
    for (let m = 1; m <= totalMonths; m += 1) {
      const isFloating = m > fixedMonths;
      if (m === fixedMonths + 1) {
        const remainingMonths = totalMonths - fixedMonths;
        floatingInstallment = annuityMonthly(balance, floatRate, remainingMonths);
      }
      const activeRate = isFloating ? floatRate : fixedRate;
      const activeMonthlyRate = isFloating ? rFloat : rFixed;
      const plannedPayment = isFloating ? floatingInstallment : monthlyInstallment;
      const interest = balance * activeMonthlyRate;
      const principal = m === totalMonths ? balance : Math.min(balance, plannedPayment - interest);
      balance = Math.max(0, balance - principal);
      totalInterest += interest;
      schedule.push({
        month: m,
        year: Math.ceil(m / 12),
        ratePercent: activeRate,
        phase: isFloating ? 'Floating' : 'Fixed',
        installment: principal + interest,
        principal,
        interest,
        remainingBalance: balance,
      });
    }
    if (totalMonths <= fixedMonths) {
      floatingInstallment = monthlyInstallment;
    }
  }

  const yearlyMap = new Map<
    number,
    { year: number; principalPaid: number; interestPaid: number; endingBalance: number }
  >();
  for (const row of schedule) {
    const existing = yearlyMap.get(row.year) ?? {
      year: row.year,
      principalPaid: 0,
      interestPaid: 0,
      endingBalance: row.remainingBalance,
    };
    existing.principalPaid += row.principal;
    existing.interestPaid += row.interest;
    existing.endingBalance = row.remainingBalance;
    yearlyMap.set(row.year, existing);
  }

  // Indonesian property purchase upfront cost estimates
  const npoptkp = 80_000_000;
  const estimatedBphtb = Math.round(Math.max(0, price - npoptkp) * 0.05);
  const estimatedNotaryAndAjb = Math.round(price * 0.015);
  const estimatedProvision = Math.round(loanPrincipal * 0.01);
  const estimatedAdminInsurance = Math.round(loanPrincipal * 0.015);
  const totalUpfrontCash =
    dpAmount + estimatedBphtb + estimatedNotaryAndAjb + estimatedProvision + estimatedAdminInsurance;

  const peakInstallment = Math.max(monthlyInstallment, floatingInstallment);

  return {
    dpAmount,
    loanPrincipal,
    monthlyInstallment: Math.round(monthlyInstallment),
    floatingInstallment: Math.round(floatingInstallment),
    totalPayment: Math.round(loanPrincipal + totalInterest),
    totalInterest: Math.round(totalInterest),
    estimatedBphtb,
    estimatedNotaryAndAjb,
    estimatedProvision,
    estimatedAdminInsurance,
    totalUpfrontCash: Math.round(totalUpfrontCash),
    minMonthlyIncome: Math.round(peakInstallment / 0.35),
    schedule,
    yearlySummary: Array.from(yearlyMap.values()).map((y) => ({
      ...y,
      principalPaid: Math.round(y.principalPaid),
      interestPaid: Math.round(y.interestPaid),
      endingBalance: Math.round(y.endingBalance),
    })),
    snapshot: {
      rateMode: input.rateMode,
      dpPercent,
      dpAmount,
      loanPrincipal,
      tenorYears,
      interestRate: fixedRate,
      fixedYears: input.rateMode === 'tiered' ? input.fixedYears : undefined,
      floatingRate: input.rateMode === 'tiered' ? floatRate : undefined,
      estimatedMonthly: Math.round(monthlyInstallment),
      floatingMonthly: input.rateMode === 'tiered' ? Math.round(floatingInstallment) : undefined,
    },
  };
}
