import { useCallback, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { supabase } from '../../lib/supabase';
import {
  RIDE_SELECT,
  PHASE_TEXT,
  addDays,
  badgeFor,
  firstNameOf,
  fmtDayMonth,
  fmtRand,
  fmtTime,
  greeting,
  isActive,
  isLate,
  ridePhase,
  routeText,
  rideTypeShort,
  sameDay,
  startOfDay,
  startOfWeek,
  useDriverId,
  useNow,
  useRidesRealtime,
  WEEKDAYS,
  type RideRow,
} from '../../lib/rides';
import { ChildAvatar, LateBadge, Pulse, StatusBadge } from '../../components/ui';
import { licenceState } from '../../lib/documents';
import { CallSchoolRideButton, PrimaryButton, useRideActions } from '../../components/RideActions';

function openRide(id: string) {
  router.push(`/ride/${id}` as Href);
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = startOfDay(new Date());
  if (sameDay(d, addDays(today, 1))) return 'Tomorrow';
  return `${WEEKDAYS[(d.getDay() + 6) % 7]} ${fmtDayMonth(d)}`;
}

export default function HomeScreen() {
  const driverId = useDriverId();
  const now = useNow();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [todaysRides, setTodaysRides] = useState<RideRow[]>([]);
  const [laterRide, setLaterRide] = useState<RideRow | null>(null);
  const [todayEarnings, setTodayEarnings] = useState(0);
  const [weekEarnings, setWeekEarnings] = useState(0);
  const [licenceExpired, setLicenceExpired] = useState(false);

  const loadData = useCallback(async () => {
    setError(false);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setError(true);
        return;
      }

      const { data: driverRow, error: driverError } = await supabase
        .from('drivers')
        .select('id, full_name')
        .eq('id', user.id)
        .single();
      if (driverError || !driverRow) {
        setError(true);
        return;
      }
      setFirstName(firstNameOf(driverRow.full_name));

      // Separate, non-fatal query: a problem here must never hide today's rides.
      const { data: docRow } = await supabase
        .from('drivers')
        .select('licence_expiry')
        .eq('id', driverRow.id)
        .maybeSingle();
      setLicenceExpired(licenceState(docRow?.licence_expiry) === 'expired');

      const now = new Date();
      const weekStart = startOfWeek(now);
      const todayStart = startOfDay(now);
      const tomorrowStart = addDays(todayStart, 1);

      const { data: rideRows, error: ridesError } = await supabase
        .from('rides')
        .select(RIDE_SELECT)
        .eq('driver_id', driverRow.id)
        .gte('scheduled_time', weekStart.toISOString())
        .lt('scheduled_time', tomorrowStart.toISOString())
        .order('scheduled_time', { ascending: true });
      if (ridesError) {
        setError(true);
        return;
      }

      const weekRides = (rideRows ?? []) as unknown as RideRow[];
      const today = weekRides.filter((r) => new Date(r.scheduled_time) >= todayStart);
      setTodaysRides(today);

      // Nothing left to do today? Look for the first ride on a later day.
      const nothingLeft = !today.some((r) => r.status === 'scheduled' || r.status === 'in_progress');
      if (nothingLeft) {
        const { data: laterRows } = await supabase
          .from('rides')
          .select(RIDE_SELECT)
          .eq('driver_id', driverRow.id)
          .eq('status', 'scheduled')
          .gte('scheduled_time', tomorrowStart.toISOString())
          .order('scheduled_time', { ascending: true })
          .limit(1);
        setLaterRide(((laterRows ?? []) as unknown as RideRow[])[0] ?? null);
      } else {
        setLaterRide(null);
      }

      // No earnings table yet: summed from completed rides' fare_amount.
      // The Earnings screen will replace this.
      const sumFares = (rows: RideRow[]) =>
        rows.filter((r) => r.status === 'completed').reduce((sum, r) => sum + (r.fare_amount ?? 0), 0);
      setTodayEarnings(sumFares(today));
      setWeekEarnings(sumFares(weekRides));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // Changes made in the database (or on another phone) appear without a refresh.
  useRidesRealtime(driverId, loadData);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const activeRide = todaysRides.find((r) => isActive(ridePhase(r))) ?? null;
  // Next ride = the earliest ride still upcoming today (even if it is running late).
  const nextRide = todaysRides.find((r) => ridePhase(r) === 'upcoming') ?? null;

  const activeActions = useRideActions(activeRide, loadData);
  const nextActions = useRideActions(nextRide, loadData);

  const activePhase = activeRide ? ridePhase(activeRide) : null;
  const noRidesToday = !loading && !error && todaysRides.length === 0;
  const noMoreRidesToday = !loading && !error && todaysRides.length > 0 && !activeRide && !nextRide;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <Image source={require('../../assets/logo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.greeting} numberOfLines={1}>
          {greeting()}
          {firstName ? `, ${firstName}` : ''}
        </Text>
      </View>

      {loading ? (
        <View style={styles.centreWrap}>
          <ActivityIndicator size="large" color="#5c6f8f" />
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5c6f8f" />}
        >
          {licenceExpired && (
            <TouchableOpacity
              style={styles.expiredBanner}
              onPress={() => router.push('/account' as Href)}
              activeOpacity={0.85}
            >
              <Ionicons name="alert-circle" size={20} color="#ffffff" />
              <Text style={styles.expiredBannerText}>
                Your licence has expired. Contact School Ride now.
              </Text>
            </TouchableOpacity>
          )}

          {error && (
            <Text style={styles.errorText}>
              Something went wrong loading your rides. Pull down to try again.
            </Text>
          )}

          {activeRide && activePhase && (
            <View style={styles.activeCard}>
              <View style={styles.activeTopRow}>
                <Pulse>
                  <View style={styles.liveBadge}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveBadgeText}>LIVE</Text>
                  </View>
                </Pulse>
              </View>
              <TouchableOpacity onPress={() => openRide(activeRide.id)} activeOpacity={0.8}>
                <Text style={styles.activeChildName}>{activeRide.children?.full_name ?? 'Child'}</Text>
                <Text style={styles.activeStatus}>{PHASE_TEXT[activePhase]}</Text>
                <Text style={styles.activeRoute}>{routeText(activeRide)}</Text>
              </TouchableOpacity>
              <PrimaryButton label="Open navigation" icon="navigate" gold onPress={activeActions.goToNavigate} />
              {activePhase === 'en_route' && (
                <TouchableOpacity
                  style={[styles.whiteButton, activeActions.busy && styles.dim]}
                  onPress={activeActions.openCollect}
                  disabled={activeActions.busy}
                  activeOpacity={0.85}
                >
                  <Text style={styles.whiteButtonText}>Confirm collection</Text>
                </TouchableOpacity>
              )}
              {activePhase === 'on_board' && (
                <TouchableOpacity
                  style={[styles.whiteButton, activeActions.busy && styles.dim]}
                  onPress={activeActions.openDeliver}
                  disabled={activeActions.busy}
                  activeOpacity={0.85}
                >
                  <Text style={styles.whiteButtonText}>Confirm delivery</Text>
                </TouchableOpacity>
              )}
              <CallSchoolRideButton dark />
            </View>
          )}

          {!activeRide && nextRide && (
            <View style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <Text style={styles.heroTitle}>NEXT RIDE</Text>
                <View style={styles.badgeRow}>
                  {isLate(nextRide, now) && <LateBadge />}
                  <View style={styles.todayBadge}>
                    <Text style={styles.todayBadgeText}>TODAY</Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity style={styles.heroChildRow} onPress={() => openRide(nextRide.id)} activeOpacity={0.8}>
                <ChildAvatar
                  name={nextRide.children?.full_name ?? '?'}
                  photoUrl={nextRide.children?.photo_url}
                  size={48}
                  light
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroChildName}>{nextRide.children?.full_name ?? 'Child'}</Text>
                  <Text style={styles.heroRideType}>{rideTypeShort(nextRide)}</Text>
                </View>
                <Text style={styles.heroTime}>{fmtTime(nextRide.scheduled_time)}</Text>
              </TouchableOpacity>
              <View>
                <Text style={styles.heroRoute}>{routeText(nextRide)}</Text>
                <Text style={styles.heroAddress} numberOfLines={2}>
                  {nextRide.pickup_address}
                </Text>
              </View>
              <PrimaryButton
                label="Start navigation"
                icon="navigate"
                gold
                busy={nextActions.busy}
                onPress={nextActions.start}
              />
            </View>
          )}

          {noMoreRidesToday && (
            <Text style={styles.emptyText}>No more rides today. Well done.</Text>
          )}
          {noRidesToday && <Text style={styles.emptyText}>No rides today. Enjoy your day off!</Text>}

          {laterRide && (
            <TouchableOpacity style={styles.laterCard} onPress={() => openRide(laterRide.id)} activeOpacity={0.8}>
              <Text style={styles.laterLabel}>
                {dayLabel(laterRide.scheduled_time) === 'Tomorrow' ? "TOMORROW'S FIRST RIDE" : 'NEXT RIDE'}
              </Text>
              <Text style={styles.laterMain}>
                {laterRide.children?.full_name ?? 'Child'} · {fmtTime(laterRide.scheduled_time)}
              </Text>
              <Text style={styles.laterMeta}>
                {dayLabel(laterRide.scheduled_time)} · {routeText(laterRide)}
              </Text>
            </TouchableOpacity>
          )}

          {todaysRides.length > 0 && (
            <View style={styles.listSection}>
              <Text style={styles.listHeading}>TODAY'S RIDES</Text>
              {todaysRides.map((ride) => (
                <TouchableOpacity
                  key={ride.id}
                  style={styles.rideRow}
                  onPress={() => openRide(ride.id)}
                  activeOpacity={0.7}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rideRowChild}>{ride.children?.full_name ?? 'Child'}</Text>
                    <Text style={styles.rideRowMeta}>
                      {fmtTime(ride.scheduled_time)} · {routeText(ride)}
                    </Text>
                  </View>
                  <View style={styles.badgeRow}>
                    {isLate(ride, now) && <LateBadge />}
                    <StatusBadge kind={badgeFor(ridePhase(ride))} />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      <TouchableOpacity style={styles.earningsStrip} onPress={() => router.navigate('/earnings')} activeOpacity={0.85}>
        <View style={styles.earningsItem}>
          <Text style={styles.earningsLabel}>Today</Text>
          <Text style={styles.earningsValue}>{fmtRand(todayEarnings)}</Text>
        </View>
        <View style={styles.earningsDivider} />
        <View style={styles.earningsItem}>
          <Text style={styles.earningsLabel}>This week</Text>
          <Text style={styles.earningsValue}>{fmtRand(weekEarnings)}</Text>
        </View>
      </TouchableOpacity>

      {activeActions.modals}
      {nextActions.modals}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3efe6' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  logo: {
    // Logo image is 4:1, so 144x36 shows it at the full 36px height.
    width: 144,
    height: 36,
  },
  greeting: {
    flex: 1,
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 15,
    color: '#1f2b45',
    textAlign: 'right',
  },
  centreWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  expiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#b84040',
    borderRadius: 12,
    padding: 14,
  },
  expiredBannerText: { flex: 1, fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#ffffff' },
  errorText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#b84040',
    textAlign: 'center',
  },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 16, flexGrow: 1 },

  activeCard: { backgroundColor: '#1f2b45', borderRadius: 12, padding: 16, gap: 10 },
  activeTopRow: { flexDirection: 'row' },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(200,162,77,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#c8a24d' },
  liveBadgeText: { fontFamily: 'OpenSans_700Bold', fontSize: 11, color: '#c8a24d', letterSpacing: 0.8 },
  activeChildName: { fontFamily: 'Poppins_700Bold', fontSize: 20, color: '#ffffff' },
  activeRoute: { fontFamily: 'OpenSans_500Medium', fontSize: 14, color: '#c8a24d' },
  activeStatus: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: 'rgba(255,255,255,0.8)' },
  whiteButton: {
    height: 52,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  whiteButtonText: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: '#1f2b45' },
  dim: { opacity: 0.55 },

  heroCard: { backgroundColor: '#5c6f8f', borderRadius: 12, padding: 16, gap: 12 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: 'rgba(255,255,255,0.85)',
    letterSpacing: 0.8,
  },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  todayBadge: { backgroundColor: '#c8a24d', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  todayBadgeText: { fontFamily: 'OpenSans_700Bold', fontSize: 11, color: '#1f2b45', letterSpacing: 0.6 },
  heroChildRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroChildName: { fontFamily: 'Poppins_700Bold', fontSize: 17, color: '#ffffff' },
  heroRideType: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 1,
  },
  heroTime: { fontFamily: 'Poppins_700Bold', fontSize: 20, color: '#ffffff' },
  heroRoute: { fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#ffffff', marginBottom: 2 },
  heroAddress: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: 'rgba(255,255,255,0.9)' },

  emptyText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 16,
    color: '#8e8e8e',
    textAlign: 'center',
    paddingVertical: 12,
  },
  laterCard: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, gap: 2 },
  laterLabel: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#8e8e8e',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  laterMain: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: '#1f2b45' },
  laterMeta: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e' },

  listSection: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, gap: 14 },
  listHeading: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#8e8e8e',
    letterSpacing: 0.8,
  },
  rideRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rideRowChild: { fontFamily: 'OpenSans_500Medium', fontSize: 15, color: '#1f2b45' },
  rideRowMeta: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#8e8e8e', marginTop: 2 },

  earningsStrip: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e0dbd2',
    paddingVertical: 12,
  },
  earningsItem: { flex: 1, alignItems: 'center' },
  earningsDivider: { width: 1, backgroundColor: '#e0dbd2' },
  earningsLabel: { fontFamily: 'OpenSans_400Regular', fontSize: 12, color: '#8e8e8e' },
  earningsValue: { fontFamily: 'Poppins_700Bold', fontSize: 16, color: '#1f2b45', marginTop: 2 },
});
