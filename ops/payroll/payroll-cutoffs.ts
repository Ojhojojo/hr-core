/**
 * Quick-pick payroll periods. The pay dates are labels only: they do not run payroll
 * or mark anyone paid, and From/To stay editable after a pick.
 */
export type PayrollCutoff = 'first-half' | 'second-half';

export const PAYROLL_CUTOFF_LABELS: Record<PayrollCutoff, string> = {
  'first-half': '1st–15th (paid on the 20th)',
  'second-half': '16th–end of month (paid on the 5th)',
};

/** From and To for a cutoff in the month that `anchor` (YYYY-MM-DD, normally today) falls in. */
export function payrollCutoffRange(
  cutoff: PayrollCutoff,
  anchor: string,
): { from: string; to: string } {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const prefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  if (cutoff === 'first-half') {
    return { from: `${prefix}-01`, to: `${prefix}-15` };
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${prefix}-16`, to: `${prefix}-${String(lastDay).padStart(2, '0')}` };
}
