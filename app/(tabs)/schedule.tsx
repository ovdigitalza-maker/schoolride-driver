import { useCallback, useEffect, useState } from 'react';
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
import { router, useFocusEffect, type Href } from 'expo-router';
import { supabase } from '../../lib/supabase';
import {
  RIDE_SELECT,
  WEEKDAYS,
  addDays,
  badgeFor,
  fmtDayMonth,
  fmtTime,
  isLate,
  ridePhase,
  routeText,
  sameDay,
  startOfDay,
  startOfWeek,
  useDriverId,
  useNow,
  useRidesRealtime,
  type RideRow,
} from '../../lib/rides';
import { LateBadge, StatusBadge } from '../../components/ui';

export default function ScheduleScreen() {
  const driverId = useDriverId();
  const now = useNow();
  const [weekOffset, setWeekOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [rides, setRides] = useState<RideRow[]>([]);

  const weekStart = addDays(startOfWeek(new Date()), weekOffset * 7);
  const weekEnd = addDays(weekStart, 7);

  const load = useCallback(async () => {
    if (!driverId) return;
    setError(false);
    try {
      const { data, error: queryError } = await supabase
        .from('rides')
        .select(RIDE_SELECT)
        .eq('driver_id', driverId)
        .gte('scheduled_time', weekStart.toISOString())
        .lt('scheduled_time', weekEnd.toISOString())
        .order('scheduled_time', { ascending: true });
      if (queryError) {
        setError(true);
        return;
      }
      setRides((data ?? []) as unknown as RideRow[]);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
    // weekStart/weekEnd change only when weekOffset does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverId, weekOffset]);

  // Show the spinner when moving to another week.
  useEffect(() => {
    setLoading(true);
  }, [weekOffset]);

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

  // Cancelled rides are not counted as rides for the week.
  const counted = rides.filter((r) => r.status !== 'cancelled');
  const completed = counted.filter((r) => r.status === 'completed').length;
  const upcoming = counted.filter((r) => r.status === 'scheduled' || r.status === 'in_progress').length;

  const today = startOfDay(new Date());
  const lastDay = addDays(weekStart, 6);
  const weekTitle =
    weekOffset === 0 ? 'This week' : weekOffset === 1 ? 'Next week' : weekOffset === -1 ? 'Last week' : 'Week of';
  const range = `${fmtDayMonth(weekStart)} – ${fmtDayMonth(lastDay)}`;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <Text style={styles.title}>Schedule</Text>
      </View>

      <View style={styles.weekSelector}>
        <TouchableOpacity
          style={styles.arrow}
          onPress={() => setWeekOffset((w) => w - 1)}
          hitSlop={8}
          accessibilityLabel="Previous week"
        >
          <Ionicons name="chevron-back" size={24} color="#1f2b45" />
        </TouchableOpacity>
        <View style={styles.weekLabelWrap}>
          <Text style={styles.weekTitle}>{weekTitle}</Text>
          <Text style={styles.weekRange}>{range}</Text>
        </View>
        <TouchableOpacity
          style={styles.arrow}
          onPress={() => setWeekOffset((w) => w + 1)}
          hitSlop={8}
          accessibilityLabel="Next week"
        >
          <Ionicons name="chevron-forward" size={24} color="#1f2b45" />
        </TouchableOpacity>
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
            Something went wrong loading your schedule. Pull down to try again.
          </Text>
        ) : (
          <>
            <View style={styles.summary}>
              <Text style={styles.summaryText}>
                {weekTitle === 'Week of' ? 'This week' : weekTitle}:{' '}
                <Text style={styles.summaryBold}>
                  {counted.length} {counted.length === 1 ? 'ride' : 'rides'}
                </Text>{' '}
                — {completed} completed, {upcoming} upcoming
              </Text>
            </View>

            {WEEKDAYS.map((name, i) => {
              const day = addDays(weekStart, i);
              const dayRides = rides.filter((r) => sameDay(new Date(r.scheduled_time), day));
              const isToday = sameDay(day, today);
              return (
                <View key={name} style={styles.dayCard}>
                  <View style={styles.dayHeader}>
                    <Text style={[styles.dayName, isToday && styles.dayNameToday]}>{name}</Text>
                    <Text style={styles.dayDate}>{fmtDayMonth(day)}</Text>
                    {isToday && (
                      <View style={styles.todayPill}>
                        <Text style={styles.todayPillText}>TODAY</Text>
                      </View>
                    )}
                  </View>
                  {dayRides.length === 0 ? (
                    <Text style={styles.noRides}>No rides</Text>
                  ) : (
                    dayRides.map((ride) => (
                      <TouchableOpacity
                        key={ride.id}
                        style={styles.rideRow}
                        onPress={() => router.push(`/ride/${ride.id}` as Href)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.rideTime}>{fmtTime(ride.scheduled_time)}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rideChild}>{ride.children?.full_name ?? 'Child'}</Text>
                          <View style={styles.typeRow}>
                            <Ionicons
                              name={ride.ride_direction === 'to_school'
                                ? 'sunny-outline'
                                : ride.ride_direction === 'from_school'
                                  ? 'partly-sunny-outline'
                                  : 'swap-horizontal-outline'}
                              size={14}
                              color="#8e8e8e"
                            />
                            <Text style={styles.rideType} numberOfLines={1}>
                              {routeText(ride)}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.badgeRow}>
                          {isLate(ride, now) && <LateBadge />}
                          <StatusBadge kind={badgeFor(ridePhase(ride))} />
                        </View>
                      </TouchableOpacity>
                    ))
                  )}
                </View>
              );
            })}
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
  weekSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0dbd2',
    paddingHorizontal: 8,
    paddingBottom: 10,
  },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  weekLabelWrap: { flex: 1, alignItems: 'center' },
  weekTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: '#1f2b45' },
  weekRange: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  errorText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#b84040',
    textAlign: 'center',
    marginTop: 40,
  },
  summary: { backgroundColor: '#1f2b45', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16 },
  summaryText: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#ffffff' },
  summaryBold: { fontFamily: 'OpenSans_700Bold', color: '#c8a24d' },
  dayCard: { backgroundColor: '#ffffff', borderRadius: 12, padding: 14, gap: 10 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dayName: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#1f2b45' },
  dayNameToday: { color: '#b5862a' },
  dayDate: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e' },
  todayPill: { backgroundColor: '#c8a24d', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  todayPillText: { fontFamily: 'OpenSans_700Bold', fontSize: 10, color: '#1f2b45', letterSpacing: 0.5 },
  noRides: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#8e8e8e' },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#f0ece3',
    paddingTop: 10,
  },
  rideTime: { fontFamily: 'Poppins_700Bold', fontSize: 15, color: '#1f2b45', width: 50 },
  rideChild: { fontFamily: 'OpenSans_500Medium', fontSize: 15, color: '#1f2b45' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  rideType: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e' },
});
