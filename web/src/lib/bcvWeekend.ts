// BCV effective-date rules (America/Caracas).
//
// Two related concepts:
// - isBcvWeekend(): Sat 00:00 → Mon 00:00 VET — the window where we should
//   fetch the rate directly from bcv.org.ve (DolarAPI lags behind, still
//   serving Friday's rate while BCV already published Monday's).
// - rateEffectiveTag(): derives the badge text from the rate's OWN effective
//   date (fechaActualizacion / Fecha Valor), not from the calendar — so the
//   UI never lies: Monday data shows "LUNES", stale Friday data shows "VIE".
//   Binance trades 24/7 and never gets a tag.

const VET_TZ = 'America/Caracas';

const DAY_NAMES = [
  'DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO',
];

function vetNow(): Date {
  // Reinterpret the instant in Caracas civil time (UTC-4, no DST)
  return new Date(new Date().toLocaleString('en-US', { timeZone: VET_TZ }));
}

// Parse an ISO date (with any offset) into a Date whose local fields
// represent the instant in Caracas civil time.
function vetDate(iso: string): Date | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.toLocaleString('en-US', { timeZone: VET_TZ }));
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isBcvWeekend(now: Date = vetNow()): boolean {
  const day = now.getDay();
  return day === 6 || day === 0; // Saturday or Sunday in VET
}

export function nextMondayVet(now: Date = vetNow()): string {
  const day = now.getDay();
  const ahead = day === 6 ? 2 : day === 0 ? 1 : (8 - day) % 7 || 7;
  const monday = new Date(now);
  monday.setDate(now.getDate() + ahead);
  const dd = String(monday.getDate()).padStart(2, '0');
  const mm = String(monday.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

// Badge text from the rate's effective date, e.g. "LUNES 21/09" —
// shown only when that date differs from today (VET). Returns null when
// the rate is today's or the ISO is unparsable.
export function rateEffectiveTag(isoDate?: string): string | null {
  if (!isoDate) return null;
  const eff = vetDate(isoDate);
  if (!eff || sameDay(eff, vetNow())) return null;
  const dd = String(eff.getDate()).padStart(2, '0');
  const mm = String(eff.getMonth() + 1).padStart(2, '0');
  return `${DAY_NAMES[eff.getDay()]} ${dd}/${mm}`;
}
