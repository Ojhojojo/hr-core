import { payrollCutoffRange } from './payroll-cutoffs';

describe('payrollCutoffRange', () => {
  it('sets the 1st to the 15th of the month being viewed', () => {
    expect(payrollCutoffRange('first-half', '2026-11-23')).toEqual({
      from: '2026-11-01',
      to: '2026-11-15',
    });
  });

  it('ends the second cutoff on the last day of 28, 29, 30 and 31 day months', () => {
    expect(payrollCutoffRange('second-half', '2026-02-10').to).toBe('2026-02-28');
    expect(payrollCutoffRange('second-half', '2028-02-10').to).toBe('2028-02-29');
    expect(payrollCutoffRange('second-half', '2026-11-03')).toEqual({
      from: '2026-11-16',
      to: '2026-11-30',
    });
    expect(payrollCutoffRange('second-half', '2026-12-31')).toEqual({
      from: '2026-12-16',
      to: '2026-12-31',
    });
  });
});
