import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';
import {
  WEEKDAYS,
  addDays,
  fmtDayMonth,
  fmtRand,
  fmtTime,
  routeText,
  rideTypeShort,
  startOfDay,
  startOfWeek,
  useDriverId,
  useRidesRealtime,
  type RideDirection,
} from '../../lib/rides';

// Spec 9 + 13.5. The fare is calculated by the database when a ride becomes
// completed (migration 007): hourly part (rate tier, trip 1 vs trip 2+,
// minimum billable time) plus km part. The rates are read from
// driver_pay_settings; the app only displays what the database stored.
// Until live GPS exists the distance is the straight line between pickup and
// drop-off.

type EarningRide = {
  id: string;
  scheduled_time: string;
  actual_pickup_time: string | null;
  actual_dropoff_time: string | null;
  fare_amount: number | null;
  distance_km: number | null;
  trip_number_of_day: number | null;
  hourly_component: number | null;
  km_component: number | null;
  ride_direction: RideDirection;
  pickup_label: string | null;
  pickup_address: string;
  dropoff_label: string | null;
  dropoff_address: string;
  children: { full_name: string } | null;
};

type Period = 'today' | 'week' | 'month' | 'all';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'all', label: 'All time' },
];

type PaySettings = {
  junior_hourly_rate: number;
  senior_hourly_rate: number;
  senior_min_years: number;
  km_rate: number;
  additional_trip_hourly_factor: number;
  min_billable_minutes: number;
};

// Shown until driver_pay_settings has loaded (same values as migration 007).
const DEFAULT_SETTINGS: PaySettings = {
  junior_hourly_rate: 85,
  senior_hourly_rate: 95,
  senior_min_years: 2,
  km_rate: 6.8,
  additional_trip_hourly_factor: 0.5,
  min_billable_minutes: 60,
};

function tripLabel(r: EarningRide): string | null {
  if (r.trip_number_of_day == null) return null;
  return r.trip_number_of_day === 1 ? 'Trip 1' : 'Trip 2+';
}

function minutesBetween(r: EarningRide): number | null {
  if (!r.actual_pickup_time || !r.actual_dropoff_time) return null;
  const m = Math.round(
    (new Date(r.actual_dropoff_time).getTime() - new Date(r.actual_pickup_time).getTime()) / 60000
  );
  return m < 0 ? null : m;
}

function rideDate(r: EarningRide): Date {
  return new Date(r.actual_dropoff_time ?? r.scheduled_time);
}

function periodStart(period: Period, now: Date): Date | null {
  if (period === 'today') return startOfDay(now);
  if (period === 'week') return startOfWeek(now);
  if (period === 'month') return new Date(now.getFullYear(), now.getMonth(), 1);
  return null;
}

function total(rides: EarningRide[]): number {
  return rides.reduce((sum, r) => sum + (Number(r.fare_amount) || 0), 0);
}

function durationText(r: EarningRide): string | null {
  if (!r.actual_pickup_time || !r.actual_dropoff_time) return null;
  const mins = Math.round(
    (new Date(r.actual_dropoff_time).getTime() - new Date(r.actual_pickup_time).getTime()) / 60000
  );
  if (mins < 0) return null;
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

export default function EarningsScreen() {
  const driverId = useDriverId();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [rides, setRides] = useState<EarningRide[]>([]);
  const [yearsExperience, setYearsExperience] = useState<number | null>(null);
  const [settings, setSettings] = useState<PaySettings>(DEFAULT_SETTINGS);
  const [period, setPeriod] = useState<Period>('month');
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!driverId) return;
    setError(false);
    try {
      const [driverRes, ridesRes, settingsRes] = await Promise.all([
        supabase.from('drivers').select('years_experience').eq('id', driverId).maybeSingle(),
        supabase
          .from('rides')
          .select(
            'id, scheduled_time, actual_pickup_time, actual_dropoff_time, fare_amount, ' +
              'distance_km, trip_number_of_day, hourly_component, km_component, ' +
              'ride_direction, pickup_label, pickup_address, dropoff_label, dropoff_address, ' +
              'children(full_name)'
          )
          .eq('driver_id', driverId)
          .eq('status', 'completed')
          .order('scheduled_time', { ascending: false }),
        supabase.from('driver_pay_settings').select('*').limit(1).maybeSingle(),
      ]);
      if (ridesRes.error) {
        setError(true);
        return;
      }
      setRides((ridesRes.data ?? []) as unknown as EarningRide[]);
      setYearsExperience(driverRes.data?.years_experience ?? null);
      if (settingsRes.data) {
        const d = settingsRes.data as Record<string, unknown>;
        setSettings({
          junior_hourly_rate: Number(d.junior_hourly_rate),
          senior_hourly_rate: Number(d.senior_hourly_rate),
          senior_min_years: Number(d.senior_min_years),
          km_rate: Number(d.km_rate),
          additional_trip_hourly_factor: Number(d.additional_trip_hourly_factor),
          min_billable_minutes: Number(d.min_billable_minutes),
        });
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [driverId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  useRidesRealtime(driverId, load);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const now = new Date();
  const inPeriod = (p: Period) => {
    const start = periodStart(p, now);
    return start ? rides.filter((r) => rideDate(r) >= start) : rides;
  };

  const listed = [...inPeriod(period)].sort((a, b) => rideDate(b).getTime() - rideDate(a).getTime());
  const isSenior = (yearsExperience ?? 0) >= settings.senior_min_years;
  const hourlyRate = isSenior ? settings.senior_hourly_rate : settings.junior_hourly_rate;
  const factorPct = Math.round(settings.additional_trip_hourly_factor * 100);
  const emptyText =
    period === 'month'
      ? 'No completed rides this month yet. Earnings will appear here after your first completed ride.'
      : period === 'today'
        ? 'No completed rides today yet.'
        : period === 'week'
          ? 'No completed rides this week yet.'
          : 'No completed rides yet. Earnings will appear here after your first completed ride.';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <Text style={styles.title}>Earnings</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5c6f8f" />}
      >
        {loading ? (
          <ActivityIndicator size="large" color="#5c6f8f" style={{ marginTop: 40 }} />
        ) : error ? (
          <Text style={styles.errorText}>
            Something went wrong loading your earnings. Pull down to try again.
          </Text>
        ) : (
          <>
            <View style={styles.cardsRow}>
              {(['today', 'week', 'month'] as Period[]).map((p) => (
                <View key={p} style={styles.summaryCard}>
                  <Text style={styles.summaryLabel}>
                    {p === 'today' ? 'Today' : p === 'week' ? 'This week' : 'This month'}
                  </Text>
                  <Text style={styles.summaryAmount} numberOfLines={1} adjustsFontSizeToFit>
                    {fmtRand(total(inPeriod(p)))}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.rateCard}>
              <Ionicons name="ribbon-outline" size={20} color="#c8a24d" />
              <View style={{ flex: 1 }}>
                <Text style={styles.rateTitle}>
                  Your current rate: {isSenior ? 'Senior' : 'Junior'} driver —{' '}
                  {fmtRand(hourlyRate)}/hour
                </Text>
                <Text style={styles.rateNote}>
                  Pricing: a child's first trip of the day is billed at the full hourly rate. Additional
                  trips for the same child that day are billed at {factorPct}% of the hourly rate. Every
                  trip also earns the km rate of {fmtRand(settings.km_rate)} per km. Trips are billed for
                  at least {settings.min_billable_minutes} minutes.
                </Text>
              </View>
            </View>

            <View style={styles.periodRow}>
              {PERIODS.map((p) => {
                const active = p.key === period;
                return (
                  <TouchableOpacity
                    key={p.key}
                    style={[styles.periodChip, active && styles.periodChipActive]}
                    onPress={() => setPeriod(p.key)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.periodText, active && styles.periodTextActive]}>{p.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {listed.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="wallet-outline" size={28} color="#c8a24d" />
                <Text style={styles.emptyText}>{emptyText}</Text>
              </View>
            ) : (
              <View style={styles.listCard}>
                <View style={styles.listHeader}>
                  <Text style={styles.listHeaderText}>
                    {listed.length} completed {listed.length === 1 ? 'ride' : 'rides'}
                  </Text>
                  <Text style={styles.listHeaderAmount}>{fmtRand(total(listed))}</Text>
                </View>
                {listed.map((r) => {
                  const d = rideDate(r);
                  const open = expanded === r.id;
                  const duration = durationText(r);
                  const trip = tripLabel(r);
                  const mins = minutesBetween(r);
                  const billedMins = mins == null ? null : Math.max(mins, settings.min_billable_minutes);
                  const hasBreakdown = r.hourly_component != null && r.km_component != null;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      style={styles.row}
                      onPress={() => setExpanded(open ? null : r.id)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.rowMain}>
                        <View style={styles.dateBox}>
                          <Text style={styles.dateDay}>{WEEKDAYS[(d.getDay() + 6) % 7].slice(0, 3)}</Text>
                          <Text style={styles.dateNum}>{fmtDayMonth(d)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowChild}>{r.children?.full_name ?? 'Child'}</Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {trip ? `${trip} · ` : ''}
                            {rideTypeShort(r)}
                            {duration ? ` · ${duration}` : ''}
                          </Text>
                        </View>
                        <Text style={styles.rowAmount}>{fmtRand(Number(r.fare_amount) || 0)}</Text>
                        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color="#8e8e8e" />
                      </View>
                      {open && (
                        <View style={styles.details}>
                          <Text style={styles.detailText}>{routeText(r)}</Text>
                          <Text style={styles.detailText}>
                            Collected {r.actual_pickup_time ? fmtTime(r.actual_pickup_time) : '—'} · Delivered{' '}
                            {r.actual_dropoff_time ? fmtTime(r.actual_dropoff_time) : '—'}
                          </Text>
                          {hasBreakdown ? (
                            <View style={styles.breakdown}>
                              <Text style={styles.breakdownTitle}>Fare breakdown</Text>
                              <BreakdownLine
                                label={
                                  billedMins != null
                                    ? `Time: ${billedMins} min${mins != null && mins < billedMins ? ' (minimum)' : ''}`
                                    : 'Time'
                                }
                                value={fmtRand(Number(r.hourly_component))}
                              />
                              <Text style={styles.detailMuted}>
                                {trip === 'Trip 1'
                                  ? `Trip 1: full hourly rate`
                                  : `Trip 2+: ${factorPct}% of the hourly rate`}
                              </Text>
                              <BreakdownLine
                                label={`Distance: ${Number(r.distance_km ?? 0).toFixed(2)} km × ${fmtRand(settings.km_rate)}`}
                                value={fmtRand(Number(r.km_component))}
                              />
                              <BreakdownLine label="Total" value={fmtRand(Number(r.fare_amount) || 0)} bold />
                            </View>
                          ) : (
                            <Text style={styles.detailMuted}>
                              No fare breakdown is available for this ride.
                            </Text>
                          )}
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function BreakdownLine({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.breakdownLine}>
      <Text style={[styles.detailText, bold && styles.breakdownBold, { flex: 1 }]}>{label}</Text>
      <Text style={[styles.detailText, bold && styles.breakdownBold]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3efe6' },
  topBar: { backgroundColor: '#ffffff', paddingHorizontal: 16, paddingVertical: 14 },
  title: { fontFamily: 'Poppins_700Bold', fontSize: 20, color: '#1f2b45' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  errorText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#b84040',
    textAlign: 'center',
    marginTop: 40,
  },
  cardsRow: { flexDirection: 'row', gap: 8 },
  summaryCard: {
    flex: 1,
    backgroundColor: '#1f2b45',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderBottomWidth: 3,
    borderBottomColor: '#c8a24d',
  },
  summaryLabel: { fontFamily: 'OpenSans_500Medium', fontSize: 12, color: '#d6d9e0' },
  summaryAmount: { fontFamily: 'Poppins_700Bold', fontSize: 20, color: '#c8a24d', marginTop: 4 },
  rateCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 14,
  },
  rateTitle: { fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#1f2b45' },
  rateNote: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e', marginTop: 4 },
  periodRow: { flexDirection: 'row', gap: 6 },
  periodChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  periodChipActive: { backgroundColor: '#c8a24d' },
  periodText: { fontFamily: 'OpenSans_500Medium', fontSize: 12, color: '#1f2b45' },
  periodTextActive: { fontFamily: 'OpenSans_700Bold' },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 14,
    color: '#8e8e8e',
    textAlign: 'center',
  },
  listCard: { backgroundColor: '#ffffff', borderRadius: 12, paddingHorizontal: 14, paddingBottom: 4 },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  listHeaderText: { fontFamily: 'Poppins_600SemiBold', fontSize: 14, color: '#1f2b45' },
  listHeaderAmount: { fontFamily: 'Poppins_700Bold', fontSize: 14, color: '#1f2b45' },
  row: { borderTopWidth: 1, borderTopColor: '#f0ece3', paddingVertical: 12 },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dateBox: { width: 52 },
  dateDay: { fontFamily: 'OpenSans_700Bold', fontSize: 12, color: '#8e8e8e' },
  dateNum: { fontFamily: 'Poppins_600SemiBold', fontSize: 13, color: '#1f2b45' },
  rowChild: { fontFamily: 'OpenSans_500Medium', fontSize: 15, color: '#1f2b45' },
  rowSub: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e', marginTop: 2 },
  rowAmount: { fontFamily: 'Poppins_700Bold', fontSize: 15, color: '#1f2b45' },
  details: { marginTop: 10, marginLeft: 62, gap: 4 },
  detailText: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#1f2b45' },
  breakdown: {
    marginTop: 6,
    backgroundColor: '#f9f6ef',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  breakdownTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 13, color: '#1f2b45' },
  breakdownLine: { flexDirection: 'row', gap: 8 },
  breakdownBold: { fontFamily: 'OpenSans_700Bold' },
  detailMuted: { fontFamily: 'OpenSans_400Regular', fontSize: 12, color: '#8e8e8e' },
});
