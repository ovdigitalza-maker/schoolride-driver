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

// Spec 9 + 13.5. Driver pay rules (rate tiers, trip 1 vs trip 2+, km rate)
// are not in the database yet. Until they are, each completed ride's
// recorded fare (rides.fare_amount) is shown as its earnings.
// TODO (pre-launch): read driver pay from a settings table and show the
// hourly + km breakdown per ride.

type EarningRide = {
  id: string;
  scheduled_time: string;
  actual_pickup_time: string | null;
  actual_dropoff_time: string | null;
  fare_amount: number | null;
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

// Rate tiers from spec 13.5. Shown for transparency only.
const JUNIOR_RATE = 85;
const SENIOR_RATE = 95;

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
  const [period, setPeriod] = useState<Period>('month');
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!driverId) return;
    setError(false);
    try {
      const [driverRes, ridesRes] = await Promise.all([
        supabase.from('drivers').select('years_experience').eq('id', driverId).maybeSingle(),
        supabase
          .from('rides')
          .select(
            'id, scheduled_time, actual_pickup_time, actual_dropoff_time, fare_amount, ' +
              'ride_direction, pickup_label, pickup_address, dropoff_label, dropoff_address, ' +
              'children(full_name)'
          )
          .eq('driver_id', driverId)
          .eq('status', 'completed')
          .order('scheduled_time', { ascending: false }),
      ]);
      if (ridesRes.error) {
        setError(true);
        return;
      }
      setRides((ridesRes.data ?? []) as unknown as EarningRide[]);
      setYearsExperience(driverRes.data?.years_experience ?? null);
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
  const isSenior = (yearsExperience ?? 0) >= 2;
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
                  {fmtRand(isSenior ? SENIOR_RATE : JUNIOR_RATE)}/hour
                </Text>
                <Text style={styles.rateNote}>
                  Your first ride of the day is billed at the full hourly rate. Additional rides the
                  same day are billed at 50% of the hourly rate plus the full km rate.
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
                          <Text style={styles.detailMuted}>
                            The full fare breakdown (hours and km) will show here soon.
                          </Text>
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
  detailMuted: { fontFamily: 'OpenSans_400Regular', fontSize: 12, color: '#8e8e8e' },
});
