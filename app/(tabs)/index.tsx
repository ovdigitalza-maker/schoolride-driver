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
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';

type RideStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

type RideRow = {
  id: string;
  scheduled_time: string;
  pickup_address: string;
  dropoff_address: string;
  status: RideStatus;
  fare_amount: number | null;
  children: { full_name: string; school_name: string } | null;
};

const STATUS_LABEL: Record<RideStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const STATUS_COLORS: Record<RideStatus, { fg: string; bg: string }> = {
  scheduled: { fg: '#5c6f8f', bg: '#eef1f5' },
  in_progress: { fg: '#b5862a', bg: '#fdf3dc' },
  completed: { fg: '#4a7c59', bg: '#e8f2ec' },
  cancelled: { fg: '#b84040', bg: '#fceaea' },
};

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function fmtRand(amount: number): string {
  return `R${amount.toFixed(2)}`;
}

function rideType(pickup: string, dropoff: string, school: string): string {
  if (school) {
    const s = school.toLowerCase();
    if (dropoff.toLowerCase().includes(s)) return 'Home to school';
    if (pickup.toLowerCase().includes(s)) return 'School to home';
  }
  return 'School ride';
}

function getInitials(fullName: string): string {
  return fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function startOfWeek(d: Date): Date {
  const day = d.getDay();
  const diff = (day + 6) % 7; // Monday-start week
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff);
  return monday;
}

export default function HomeScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [available, setAvailable] = useState(true);
  const [todaysRides, setTodaysRides] = useState<RideRow[]>([]);
  const [todayEarnings, setTodayEarnings] = useState(0);
  const [weekEarnings, setWeekEarnings] = useState(0);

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
      setFirstName(driverRow.full_name.split(' ')[0] ?? '');

      const now = new Date();
      const weekStart = startOfWeek(now);
      const todayStart = startOfDay(now);
      const tomorrowStart = new Date(todayStart);
      tomorrowStart.setDate(tomorrowStart.getDate() + 1);

      // driver_id is the FK column name by Supabase's standard embed-naming
      // convention (matches the pattern the parent app relies on for
      // children.parent_id) — not directly verified against a live schema dump.
      const { data: rideRows, error: ridesError } = await supabase
        .from('rides')
        .select('id, scheduled_time, pickup_address, dropoff_address, status, fare_amount, children(full_name, school_name)')
        .eq('driver_id', driverRow.id)
        .gte('scheduled_time', weekStart.toISOString())
        .lt('scheduled_time', tomorrowStart.toISOString())
        .order('scheduled_time', { ascending: true });
      if (ridesError) {
        setError(true);
        return;
      }

      const allRides = (rideRows ?? []) as unknown as RideRow[];
      const today = allRides.filter((r) => {
        const t = new Date(r.scheduled_time);
        return t >= todayStart && t < tomorrowStart;
      });
      setTodaysRides(today);

      // No earnings/payouts table exists yet in the shared schema — derived
      // here from completed rides' fare_amount as the closest available proxy.
      const sumFares = (rows: RideRow[]) =>
        rows
          .filter((r) => r.status === 'completed')
          .reduce((sum, r) => sum + (r.fare_amount ?? 0), 0);
      setTodayEarnings(sumFares(today));
      setWeekEarnings(sumFares(allRides));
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

  const activeRide = todaysRides.find((r) => r.status === 'in_progress') ?? null;
  const nextRide =
    todaysRides.find((r) => r.status === 'scheduled' && new Date(r.scheduled_time) >= new Date()) ?? null;
  const noMoreRidesToday = !loading && !error && !activeRide && !nextRide;

  const goNavigate = () => router.push('/navigate');
  const goEarnings = () => router.push('/earnings');

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <Image source={require('../../assets/logo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.greeting} numberOfLines={1}>
          Good morning{firstName ? ` ${firstName}` : ''}
        </Text>
        <View style={styles.availabilityRow}>
          <Text style={[styles.availabilityLabel, { color: available ? '#4a7c59' : '#8e8e8e' }]}>
            {available ? 'Available' : 'Unavailable'}
          </Text>
          <Switch
            value={available}
            onValueChange={setAvailable}
            trackColor={{ false: '#e0dbd2', true: '#9caf9b' }}
            thumbColor="#ffffff"
          />
        </View>
      </View>

      {loading ? (
        <View style={styles.centreWrap}>
          <ActivityIndicator size="large" color="#5c6f8f" />
        </View>
      ) : error ? (
        <View style={styles.centreWrap}>
          <Text style={styles.errorText}>
            Something went wrong loading your rides. Pull down to try again.
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={false} onRefresh={loadData} tintColor="#5c6f8f" />}
        >
          {activeRide && (
            <View style={styles.activeCard}>
              <View style={styles.liveBadge}>
                <View style={styles.liveDot} />
                <Text style={styles.liveBadgeText}>LIVE</Text>
              </View>
              <Text style={styles.activeChildName}>
                {activeRide.children?.full_name ?? 'Child'}
              </Text>
              <Text style={styles.activeStatus}>{STATUS_LABEL[activeRide.status]}</Text>
              <TouchableOpacity style={styles.goldButton} onPress={goNavigate} activeOpacity={0.85}>
                <Text style={styles.goldButtonText}>Open navigation</Text>
              </TouchableOpacity>
            </View>
          )}

          {nextRide && (
            <View style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <Text style={styles.heroTitle}>Next ride</Text>
                <View style={styles.todayBadge}>
                  <Text style={styles.todayBadgeText}>TODAY</Text>
                </View>
              </View>
              <View style={styles.heroChildRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {getInitials(nextRide.children?.full_name ?? '?')}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroChildName}>{nextRide.children?.full_name ?? 'Child'}</Text>
                  <Text style={styles.heroRideType}>
                    {rideType(nextRide.pickup_address, nextRide.dropoff_address, nextRide.children?.school_name ?? '')}
                  </Text>
                </View>
                <Text style={styles.heroTime}>{fmtTime(nextRide.scheduled_time)}</Text>
              </View>
              <Text style={styles.heroAddress} numberOfLines={1}>
                {nextRide.pickup_address}
              </Text>
              <TouchableOpacity style={styles.goldButton} onPress={goNavigate} activeOpacity={0.85}>
                <Text style={styles.goldButtonText}>Start navigation</Text>
              </TouchableOpacity>
            </View>
          )}

          {noMoreRidesToday && (
            <Text style={styles.noMoreRides}>No more rides today. Well done.</Text>
          )}

          {todaysRides.length > 0 && (
            <View style={styles.listSection}>
              <Text style={styles.listHeading}>Today's rides</Text>
              {todaysRides.map((ride) => {
                const colors = STATUS_COLORS[ride.status];
                return (
                  <View key={ride.id} style={styles.rideRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rideRowChild}>{ride.children?.full_name ?? 'Child'}</Text>
                      <Text style={styles.rideRowMeta}>
                        {fmtTime(ride.scheduled_time)} · {rideType(ride.pickup_address, ride.dropoff_address, ride.children?.school_name ?? '')}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: colors.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: colors.fg }]}>
                        {STATUS_LABEL[ride.status].toUpperCase()}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      <TouchableOpacity style={styles.earningsStrip} onPress={goEarnings} activeOpacity={0.85}>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f3efe6',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  logo: {
    width: 32,
    height: 32,
  },
  greeting: {
    flex: 1,
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 15,
    color: '#1f2b45',
  },
  availabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  availabilityLabel: {
    fontFamily: 'OpenSans_500Medium',
    fontSize: 12,
  },
  centreWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  errorText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#8e8e8e',
    textAlign: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  activeCard: {
    backgroundColor: '#1f2b45',
    borderRadius: 12,
    padding: 16,
    gap: 8,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(200,162,77,0.2)',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#c8a24d',
  },
  liveBadgeText: {
    fontFamily: 'OpenSans_700Bold',
    fontSize: 11,
    color: '#c8a24d',
    letterSpacing: 0.8,
  },
  activeChildName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#ffffff',
  },
  activeStatus: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 14,
    color: 'rgba(255,255,255,0.8)',
  },
  goldButton: {
    backgroundColor: '#c8a24d',
    height: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  goldButtonText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 15,
    color: '#1f2b45',
  },
  heroCard: {
    backgroundColor: '#5c6f8f',
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: 'rgba(255,255,255,0.85)',
    letterSpacing: 0.6,
  },
  todayBadge: {
    backgroundColor: '#c8a24d',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  todayBadgeText: {
    fontFamily: 'OpenSans_700Bold',
    fontSize: 11,
    color: '#1f2b45',
    letterSpacing: 0.6,
  },
  heroChildRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#ffffff',
  },
  heroChildName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#ffffff',
  },
  heroRideType: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 1,
  },
  heroTime: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#ffffff',
  },
  heroAddress: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: 'rgba(255,255,255,0.85)',
  },
  noMoreRides: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#8e8e8e',
    textAlign: 'center',
    paddingVertical: 8,
  },
  listSection: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  listHeading: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: '#8e8e8e',
    letterSpacing: 0.6,
  },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rideRowChild: {
    fontFamily: 'OpenSans_500Medium',
    fontSize: 15,
    color: '#1f2b45',
  },
  rideRowMeta: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#8e8e8e',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusBadgeText: {
    fontFamily: 'OpenSans_700Bold',
    fontSize: 11,
    letterSpacing: 0.4,
  },
  earningsStrip: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e0dbd2',
    paddingVertical: 12,
  },
  earningsItem: {
    flex: 1,
    alignItems: 'center',
  },
  earningsDivider: {
    width: 1,
    backgroundColor: '#e0dbd2',
  },
  earningsLabel: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 12,
    color: '#8e8e8e',
  },
  earningsValue: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#1f2b45',
    marginTop: 2,
  },
});
