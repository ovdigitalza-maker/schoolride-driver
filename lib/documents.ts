// Driver documents (migration 010). Read-only in the app.

export type LicenceState = 'none' | 'valid' | 'expiring' | 'expired';

export const LICENCE_WARNING_DAYS = 30;

// Whole days from today until the expiry date (negative once expired).
// licence_expiry is a plain date ("2026-12-31"), so compare calendar days.
export function daysUntil(expiry: string, now: Date = new Date()): number {
  const [y, m, d] = expiry.slice(0, 10).split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function licenceState(expiry: string | null | undefined, now: Date = new Date()): LicenceState {
  if (!expiry) return 'none';
  const days = daysUntil(expiry, now);
  if (days < 0) return 'expired';
  return days <= LICENCE_WARNING_DAYS ? 'expiring' : 'valid';
}

export function fmtDate(expiry: string): string {
  const [y, m, d] = expiry.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export const CLEARANCE_TEXT: Record<string, string> = {
  not_submitted: 'Not submitted',
  pending: 'Pending review',
  approved: 'Approved',
  expired: 'Expired',
  rejected: 'Rejected',
};
