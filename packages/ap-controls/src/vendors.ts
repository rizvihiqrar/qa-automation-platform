// The vendor compliance gate: who must be held from payment on an as-of date, and why.
import type { VendorRecord } from './inputs.ts';
import { daysBetween, parseDay } from './dates.ts';

export const WAIVER_STATUSES = ['none', 'pending', 'approved', 'expired'] as const;

export interface VendorFinding {
  vendor: string;
  name: string;
  insuranceExpiry: string;
  waiver: string;
  reasons: string[];
  /** Said when an approved waiver is the reason a vendor with weak insurance is not held. */
  notes: string[];
}

export interface VendorResult {
  asOf: string;
  warnDays: number;
  held: VendorFinding[];
  /** Every vendor that is not held, with any note. */
  clear: VendorFinding[];
}

const inDays = (n: number): string => (n === 0 ? 'today' : `in ${n} ${n === 1 ? 'day' : 'days'}`);

export function checkVendors(vendors: readonly VendorRecord[], asOf: string, warnDays: number): VendorResult {
  if (parseDay(asOf) === null) throw new Error(`Not a real YYYY-MM-DD date: ${asOf}`);
  const held: VendorFinding[] = [];
  const clear: VendorFinding[] = [];
  for (const v of vendors) {
    const reasons: string[] = [];
    const notes: string[] = [];
    if (v.onHold) reasons.push('already flagged on hold in the vendor list');

    let insuranceProblem: string | null = null;
    // Missing or unreadable data cannot be waived: only a real date that is expired or expiring can be covered.
    let unwaivable = false;
    if (v.insuranceExpiry === '') { insuranceProblem = 'insurance expiry date is blank'; unwaivable = true; }
    else if (parseDay(v.insuranceExpiry) === null) { insuranceProblem = `insurance expiry date "${v.insuranceExpiry}" is not a real YYYY-MM-DD date`; unwaivable = true; }
    else {
      const left = daysBetween(asOf, v.insuranceExpiry);
      if (left < 0) insuranceProblem = `insurance expired on ${v.insuranceExpiry}, ${-left} ${left === -1 ? 'day' : 'days'} before ${asOf}`;
      else if (left <= warnDays) insuranceProblem = `insurance expires on ${v.insuranceExpiry}, ${inDays(left)} (the warning window is ${warnDays} days)`;
    }

    const known = v.waiver === '' || (WAIVER_STATUSES as readonly string[]).includes(v.waiver);
    if (!known) reasons.push(`waiver status "${v.waiver}" is not one of ${WAIVER_STATUSES.join(', ')}`);
    const waiver = known && v.waiver !== '' ? v.waiver : 'none';

    if (insuranceProblem !== null) {
      if (waiver === 'approved' && !unwaivable) notes.push(`${insuranceProblem}, covered by an approved waiver`);
      else {
        reasons.push(insuranceProblem);
        reasons.push(waiver === 'approved' ? 'an approved waiver cannot cover missing or unreadable insurance data' : waiver === 'pending' ? 'the waiver is still pending' : waiver === 'expired' ? 'the waiver has expired' : 'there is no waiver');
      }
    }
    const finding: VendorFinding = { vendor: v.id, name: v.name, insuranceExpiry: v.insuranceExpiry, waiver: v.waiver, reasons, notes };
    (reasons.length > 0 ? held : clear).push(finding);
  }
  return { asOf, warnDays, held, clear };
}
