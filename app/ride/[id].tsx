import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { supabase } from '../../lib/supabase';
import {
  PHASE_TEXT,
  RIDE_SELECT,
  ageFrom,
  badgeFor,
  dropoffLabelOf,
  pickupLabelOf,
  routeText,
  fmtDayMonth,
  fmtTime,
  hasOpenSupportRequest,
  isLate,
  ridePhase,
  rideTypeLong,
  sameDay,
  useDriverId,
  useNow,
  useRidesRealtime,
  WEEKDAYS,
  type RideRow,
} from '../../lib/rides';
import { ChildAvatar, LateBadge, StatusBadge } from '../../components/ui';
import { RideActionButtons, SupportBanner, useRideActions } from '../../components/RideActions';

type ParentContact = { full_name: string | null; phone: string | null };

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)' as Href);
}

function openInMaps(address: string) {
  Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`
  ).catch(() => {});
}

function callNumber(phone: string) {
  Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {});
}

function whenLabel(iso: string): string {
  const d = new Date(iso);
  const time = fmtTime(iso);
  if (sameDay(d, new Date())) return `Today, ${time}`;
  return `${WEEKDAYS[(d.getDay() + 6) % 7]} ${fmtDayMonth(d)}, ${time}`;
}

export default function RideDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const driverId = useDriverId();
  const now = useNow();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [ride, setRide] = useState<RideRow | null>(null);
  const [parent, setParent] = useState<ParentContact | null>(null);
  const [supportSent, setSupportSent] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setError(false);
    try {
      const { data, error: rideError } = await supabase
        .from('rides')
        .select(RIDE_SELECT)
        .eq('id', id)
        .maybeSingle();
      if (rideError) {
        setError(true);
        return;
      }
      setRide((data as unknown as RideRow) ?? null);

      // Parent name + phone come from a database function that only answers
      // for this driver's own rides.
      const { data: contact } = await supabase.rpc('get_ride_parent_contact', { p_ride_id: id });
      const row = Array.isArray(contact) ? contact[0] : null;
      setParent(row ? (row as ParentContact) : null);
      setSupportSent(await hasOpenSupportRequest(id));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  useRidesRealtime(driverId, load, id);

  const actions = useRideActions(ride, load);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const phase = ride ? ridePhase(ride) : null;
  const child = ride?.children ?? null;
  const age = ageFrom(child?.date_of_birth ?? null);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} style={styles.backButton} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Ride details</Text>
      </View>

      {loading ? (
        <View style={styles.centreWrap}>
          <ActivityIndicator size="large" color="#5c6f8f" />
        </View>
      ) : !ride ? (
        <View style={styles.centreWrap}>
          <Text style={styles.messageText}>
            {error
              ? 'Something went wrong loading this ride. Please try again.'
              : 'This ride could not be found.'}
          </Text>
          <TouchableOpacity style={styles.retryButton} onPress={error ? load : goBack} activeOpacity={0.85}>
            <Text style={styles.retryText}>{error ? 'Try again' : 'Go back'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5c6f8f" />}
          >
            {supportSent && phase && (phase === 'upcoming' || phase === 'en_route' || phase === 'on_board') && (
              <SupportBanner />
            )}

            {/* Child */}
            <View style={styles.card}>
              <View style={styles.childRow}>
                <ChildAvatar name={child?.full_name ?? '?'} photoUrl={child?.photo_url} size={72} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.childName}>{child?.full_name ?? 'Child'}</Text>
                  {age !== null && <Text style={styles.childMeta}>Age {age}</Text>}
                  {!!child?.school_name && <Text style={styles.childMeta}>{child.school_name}</Text>}
                </View>
              </View>
              {!!child?.special_requirements && (
                <View style={styles.warning}>
                  <Ionicons name="warning" size={20} color="#1f2b45" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.warningTitle}>Special requirements</Text>
                    <Text style={styles.warningText}>{child.special_requirements}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* Ride */}
            <View style={styles.card}>
              <View style={styles.statusRow}>
                <Text style={styles.rideType}>{rideTypeLong(ride)}</Text>
                <View style={styles.badgeRow}>
                  {isLate(ride, now) && <LateBadge />}
                  {phase && <StatusBadge kind={badgeFor(phase)} />}
                </View>
              </View>
              {phase && <Text style={styles.phaseText}>{PHASE_TEXT[phase]}</Text>}
              <Text style={styles.routeLine}>{routeText(ride)}</Text>
              <View style={styles.infoRow}>
                <Ionicons name="time-outline" size={18} color="#8e8e8e" />
                <Text style={styles.infoText}>Pickup {whenLabel(ride.scheduled_time)}</Text>
              </View>
              {phase === 'completed' && (
                <>
                  {!!ride.actual_pickup_time && (
                    <Text style={styles.detailLine}>Collected at {fmtTime(ride.actual_pickup_time)}</Text>
                  )}
                  {!!ride.actual_dropoff_time && (
                    <Text style={styles.detailLine}>Delivered at {fmtTime(ride.actual_dropoff_time)}</Text>
                  )}
                </>
              )}
              {phase === 'cancelled' && (
                <View style={styles.cancelBox}>
                  <Text style={styles.cancelTitle}>
                    Cancelled
                    {ride.cancelled_by ? ` by ${ride.cancelled_by === 'driver' ? 'you' : ride.cancelled_by}` : ''}
                  </Text>
                  {!!ride.cancellation_reason && (
                    <Text style={styles.cancelReason}>{ride.cancellation_reason}</Text>
                  )}
                </View>
              )}
            </View>

            {/* Route */}
            <View style={styles.card}>
              <TouchableOpacity style={styles.stopRow} onPress={() => openInMaps(ride.pickup_address)} activeOpacity={0.7}>
                <View style={styles.stopMarkerCol}>
                  <View style={[styles.dot, styles.dotPickup]} />
                  <View style={styles.connector} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stopLabel}>PICKUP</Text>
                  <Text style={styles.stopName}>{pickupLabelOf(ride)}</Text>
                  <Text style={styles.stopAddress}>{ride.pickup_address}</Text>
                </View>
                <Ionicons name="navigate-outline" size={20} color="#5c6f8f" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.stopRow} onPress={() => openInMaps(ride.dropoff_address)} activeOpacity={0.7}>
                <View style={styles.stopMarkerCol}>
                  <View style={[styles.dot, styles.dotDropoff]} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stopLabel}>DROP-OFF</Text>
                  <Text style={styles.stopName}>{dropoffLabelOf(ride)}</Text>
                  <Text style={styles.stopAddress}>{ride.dropoff_address}</Text>
                </View>
                <Ionicons name="navigate-outline" size={20} color="#5c6f8f" />
              </TouchableOpacity>
            </View>

            {/* Parent */}
            <View style={styles.card}>
              <Text style={styles.sectionLabel}>PARENT</Text>
              <Text style={styles.parentName}>{parent?.full_name || 'Parent'}</Text>
              {parent?.phone ? (
                <TouchableOpacity style={styles.phoneRow} onPress={() => callNumber(parent.phone!)} activeOpacity={0.7}>
                  <Ionicons name="call" size={18} color="#5c6f8f" />
                  <Text style={styles.phoneText}>{parent.phone}</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.detailLine}>No contact number available</Text>
              )}
            </View>
          </ScrollView>

          {phase && (
            <View style={[styles.footer, { paddingBottom: 8 + insets.bottom }]}>
              <RideActionButtons phase={phase} actions={actions} supportSent={supportSent} />
            </View>
          )}
        </>
      )}

      {actions.modals}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#1f2b45' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1f2b45',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 18, color: '#ffffff' },
  centreWrap: {
    flex: 1,
    backgroundColor: '#f3efe6',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 16,
  },
  messageText: { fontFamily: 'OpenSans_400Regular', fontSize: 15, color: '#8e8e8e', textAlign: 'center' },
  retryButton: { backgroundColor: '#1f2b45', borderRadius: 10, paddingHorizontal: 24, paddingVertical: 12 },
  retryText: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#ffffff' },
  scroll: { flex: 1, backgroundColor: '#f3efe6' },
  scrollContent: { padding: 16, gap: 14 },
  card: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, gap: 10 },
  childRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  childName: { fontFamily: 'Poppins_700Bold', fontSize: 22, color: '#1f2b45' },
  childMeta: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#8e8e8e', marginTop: 2 },
  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#c8a24d',
    borderRadius: 10,
    padding: 12,
  },
  warningTitle: { fontFamily: 'OpenSans_700Bold', fontSize: 12, color: '#1f2b45', letterSpacing: 0.4 },
  warningText: { fontFamily: 'OpenSans_700Bold', fontSize: 15, color: '#1f2b45', marginTop: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rideType: { flex: 1, fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#1f2b45' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeLine: { fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#1f2b45' },
  phaseText: { fontFamily: 'OpenSans_500Medium', fontSize: 14, color: '#5c6f8f' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoText: { fontFamily: 'OpenSans_500Medium', fontSize: 15, color: '#1f2b45' },
  detailLine: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#8e8e8e' },
  cancelBox: { backgroundColor: '#fceaea', borderRadius: 10, padding: 12, gap: 4 },
  cancelTitle: { fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#b84040' },
  cancelReason: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#1f2b45' },
  stopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 56 },
  stopMarkerCol: { width: 16, alignItems: 'center', paddingTop: 4 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  dotPickup: { backgroundColor: '#c8a24d' },
  dotDropoff: { backgroundColor: '#1f2b45' },
  connector: { flex: 1, width: 2, backgroundColor: '#e0dbd2', marginTop: 4, marginBottom: -4 },
  stopLabel: { fontFamily: 'OpenSans_700Bold', fontSize: 11, color: '#8e8e8e', letterSpacing: 0.6 },
  stopName: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: '#1f2b45', marginTop: 2 },
  stopAddress: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#5c6f8f', marginTop: 1 },
  sectionLabel: { fontFamily: 'OpenSans_700Bold', fontSize: 11, color: '#8e8e8e', letterSpacing: 0.6 },
  parentName: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: '#1f2b45' },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  phoneText: {
    fontFamily: 'OpenSans_700Bold',
    fontSize: 16,
    color: '#5c6f8f',
    textDecorationLine: 'underline',
  },
  footer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e0dbd2',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
});
