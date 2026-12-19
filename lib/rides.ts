import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { supabase } from './supabase';

// ─── Types ───────────────────────────────────────────────────────────────────

export type RideStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export type ChildInfo = {
  full_name: string;
  school_name: string;
  photo_url: string | null;
  special_requirements: string | null;
  date_of_birth: string | null;
};

export type RideDirection = 'to_school' | 'from_school' | 'other';

export type RideRow = {
  id: string;
  scheduled_time: string;
  pickup_address: string;
  dropoff_address: string;
  ride_direction: RideDirection;
  pickup_label: string | null;
  dropoff_label: string | null;
  status: RideStatus;
  fare_amount: number | null;
  actual_pickup_time: string | null;
  actual_dropoff_time: string | null;
  cancellation_reason: string | null;
  cancelled_by: 'parent' | 'driver' | 'admin' | null;
  children: ChildInfo | null;
};

// Columns every screen needs. Addresses are included but the Schedule screen
// never displays them (spec 8.2).
export const RIDE_SELECT =
  'id, scheduled_time, pickup_address, dropoff_address, ride_direction, pickup_label, dropoff_label, ' +
  'status, fare_amount, ' +
  'actual_pickup_time, actual_dropoff_time, cancellation_reason, cancelled_by, ' +
  'children(full_name, school_name, photo_url, special_requirements, date_of_birth)';

// ─── Status ──────────────────────────────────────────────────────────────────
// The database has four statuses. "En route" and "child on board" are both
// in_progress; they are told apart by whether the collection time is set
// (see migration 005).

export type RidePhase = 'upcoming' | 'en_route' | 'on_board' | 'completed' | 'cancelled';

export function ridePhase(ride: Pick<RideRow, 'status' | 'actual_pickup_time'>): RidePhase {
  switch (ride.status) {
    case 'scheduled':
      return 'upcoming';
    case 'in_progress':
      return ride.actual_pickup_time ? 'on_board' : 'en_route';
    case 'completed':
      return 'completed';
    default:
      return 'cancelled';
  }
}

export const PHASE_TEXT: Record<RidePhase, string> = {
  upcoming: 'Upcoming',
  en_route: 'En route to pickup',
  on_board: 'Child on board',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export type BadgeKind = 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export function badgeFor(phase: RidePhase): BadgeKind {
  if (phase === 'en_route' || phase === 'on_board') return 'ACTIVE';
  if (phase === 'upcoming') return 'UPCOMING';
  return phase === 'completed' ? 'COMPLETED' : 'CANCELLED';
}

// A ride that is still upcoming 10 minutes after its pickup time is late.
// It stays late until the driver starts it.
export const LATE_AFTER_MINUTES = 10;

export function isLate(ride: Pick<RideRow, 'status' | 'scheduled_time'>, now: Date = new Date()): boolean {
  return (
    ride.status === 'scheduled' &&
    now.getTime() - new Date(ride.scheduled_time).getTime() > LATE_AFTER_MINUTES * 60 * 1000
  );
}

// Current time, refreshed every 30 seconds, so LATE badges appear on their own.
export function useNow(intervalMs = 30000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function isActive(phase: RidePhase): boolean {
  return phase === 'en_route' || phase === 'on_board';
}

// ─── Formatting ──────────────────────────────────────────────────────────────
// Times use the phone's clock/timezone, which is South African time for drivers.

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtRand(amount: number): string {
  return `R${amount.toFixed(2)}`;
}

export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function getInitials(fullName: string): string {
  return fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function firstNameOf(fullName: string): string {
  return fullName.split(' ')[0] ?? '';
}

export function ageFrom(dateOfBirth: string | null): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const beforeBirthday =
    now.getMonth() < dob.getMonth() ||
    (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? age : null;
}

// The ride type comes from rides.ride_direction (set by School Ride), never
// guessed from the time or the school name.
export function rideTypeShort(ride: Pick<RideRow, 'ride_direction'>): string {
  switch (ride.ride_direction) {
    case 'to_school':
      return 'Home to school';
    case 'from_school':
      return 'School to home';
    default:
      return 'Other ride';
  }
}

export function rideTypeLong(ride: Pick<RideRow, 'ride_direction'>): string {
  switch (ride.ride_direction) {
    case 'to_school':
      return 'Morning ride: home to school';
    case 'from_school':
      return 'Afternoon ride: school to home';
    default:
      return 'Other ride';
  }
}

// Label to show for a stop. Falls back to the first part of the address if a
// ride has no label yet.
function stopLabel(label: string | null, address: string): string {
  return label?.trim() || address.split(',')[0].trim();
}

export function pickupLabelOf(ride: Pick<RideRow, 'pickup_label' | 'pickup_address'>): string {
  return stopLabel(ride.pickup_label, ride.pickup_address);
}

export function dropoffLabelOf(ride: Pick<RideRow, 'dropoff_label' | 'dropoff_address'>): string {
  return stopLabel(ride.dropoff_label, ride.dropoff_address);
}

// "Home → Curro Durbanville"
export function routeText(
  ride: Pick<RideRow, 'pickup_label' | 'pickup_address' | 'dropoff_label' | 'dropoff_address'>
): string {
  return `${pickupLabelOf(ride)} → ${dropoffLabelOf(ride)}`;
}

// ─── Dates ───────────────────────────────────────────────────────────────────

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

// Monday-start week.
export function startOfWeek(d: Date): Date {
  return addDays(startOfDay(d), -((d.getDay() + 6) % 7));
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDayMonth(d: Date): string {
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

// ─── Ride actions ────────────────────────────────────────────────────────────
// The database enforces the real rules (migration 005 guard trigger): statuses
// only move forward, drivers cannot cancel, and collection/
// delivery times are stamped by the server. The .eq() filters below also stop
// a stale screen from acting on a ride that has already moved on.
//
// TODO (later session): fare calculation when a ride is completed.
// TODO (later session): push notifications to the parent on start, collection
//   and delivery.

export type ActionResult = { ok: true } | { ok: false; message: string; stale?: boolean };

const GENERIC_ERROR = 'Something went wrong. Please check your connection and try again.';
const STALE_ERROR = 'This ride has just been updated. The screen will refresh. Please check and try again.';

async function runUpdate(
  run: () => PromiseLike<{ data: { id: string }[] | null; error: unknown }>
): Promise<ActionResult> {
  try {
    const { data, error } = await run();
    if (error) return { ok: false, message: GENERIC_ERROR };
    if (!data || data.length === 0) return { ok: false, message: STALE_ERROR, stale: true };
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC_ERROR };
  }
}

export function startRide(rideId: string): Promise<ActionResult> {
  return runUpdate(() =>
    supabase
      .from('rides')
      .update({ status: 'in_progress' })
      .eq('id', rideId)
      .eq('status', 'scheduled')
      .select('id')
  );
}

export function confirmCollection(rideId: string): Promise<ActionResult> {
  return runUpdate(() =>
    supabase
      .from('rides')
      .update({ status: 'in_progress', actual_pickup_time: new Date().toISOString() })
      .eq('id', rideId)
      .eq('status', 'in_progress')
      .is('actual_pickup_time', null)
      .select('id')
  );
}

export function confirmDelivery(rideId: string): Promise<ActionResult> {
  return runUpdate(() =>
    supabase
      .from('rides')
      .update({ status: 'completed', actual_dropoff_time: new Date().toISOString() })
      .eq('id', rideId)
      .eq('status', 'in_progress')
      .not('actual_pickup_time', 'is', null)
      .select('id')
  );
}

// Drivers cannot cancel rides (migration 006). They send a request to School
// Ride support instead; the ride itself does not change.
export async function sendSupportRequest(
  rideId: string,
  reason: string,
  note: string
): Promise<ActionResult> {
  try {
    const { data: userData } = await supabase.auth.getUser();
    const uid = userData.user?.id;
    if (!uid) return { ok: false, message: GENERIC_ERROR };
    const { error } = await supabase.from('ride_support_requests').insert({
      ride_id: rideId,
      driver_id: uid,
      reason,
      note: note.trim() || null,
    });
    if (error) return { ok: false, message: GENERIC_ERROR };
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC_ERROR };
  }
}

// True if this ride already has an open support request from the driver.
export async function hasOpenSupportRequest(rideId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('ride_support_requests')
    .select('id')
    .eq('ride_id', rideId)
    .eq('status', 'open')
    .limit(1);
  return !error && !!data && data.length > 0;
}

export const SUPPORT_PHONE = '060 819 9675';

export function callSchoolRide() {
  Linking.openURL(`tel:${SUPPORT_PHONE.replace(/\s/g, '')}`).catch(() => {});
}

export const SUPPORT_REASONS = [
  'Vehicle breakdown or maintenance required',
  'Personal illness',
  'Personal emergency',
  'Route inaccessible — road closure, flooding or similar',
  'Other',
] as const;

// ─── Realtime ────────────────────────────────────────────────────────────────

// Calls onChange whenever one of this driver's rides changes in the database.
// Pass a ride id to listen to a single ride instead.
export function useRidesRealtime(
  driverId: string | null,
  onChange: () => void,
  rideId?: string
) {
  const callback = useRef(onChange);
  callback.current = onChange;

  useEffect(() => {
    if (!driverId) return;
    const filter = rideId ? `id=eq.${rideId}` : `driver_id=eq.${driverId}`;
    const channel = supabase
      .channel(`rides-${rideId ?? driverId}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides', filter }, () =>
        callback.current()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [driverId, rideId]);
}

// The signed-in driver's id (drivers.id equals the auth user id).
export function useDriverId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (alive) setId(data.user?.id ?? null);
    });
    return () => {
      alive = false;
    };
  }, []);
  return id;
}
