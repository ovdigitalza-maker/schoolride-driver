import { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import { SUPPORT_PHONE, callSchoolRide, useDriverId } from '../../lib/rides';
import { ChildAvatar } from '../../components/ui';
import { AvailabilityCard } from '../../components/AvailabilityCard';
import { NotificationSettings } from '../../components/NotificationSettings';
import { CLEARANCE_TEXT, daysUntil, fmtDate, licenceState } from '../../lib/documents';

// Spec 10. Drivers can only READ their own row in `drivers` (migration 005),
// so profile, vehicle and document details are read-only here: School Ride
// updates them. Drivers CAN edit their weekly availability (migration 008) and
// notification settings (migration 009).

type Driver = {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  photo_url: string | null;
  vehicle_make: string | null;
  vehicle_model: string | null;
  vehicle_colour: string | null;
  vehicle_reg: string | null;
  years_experience: number | null;
};

type Documents = {
  licence_number: string | null;
  licence_expiry: string | null;
  police_clearance_status: string | null;
};

const SUPPORT_EMAIL = 'info@schoolride.co.za';
const WEBSITE = 'https://www.schoolride.co.za';

export default function AccountScreen() {
  const driverId = useDriverId();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [docs, setDocs] = useState<Documents | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const load = useCallback(async () => {
    if (!driverId) return;
    setError(false);
    try {
      const { data, error: queryError } = await supabase
        .from('drivers')
        .select(
          'full_name, email, phone, photo_url, vehicle_make, vehicle_model, vehicle_colour, vehicle_reg, years_experience'
        )
        .eq('id', driverId)
        .maybeSingle();
      if (queryError || !data) {
        setError(true);
        return;
      }
      setDriver(data as Driver);

      // Documents are loaded separately so a problem here never hides the profile.
      const docsRes = await supabase
        .from('drivers')
        .select('licence_number, licence_expiry, police_clearance_status')
        .eq('id', driverId)
        .maybeSingle();
      setDocs(docsRes.error ? null : ((docsRes.data as Documents | null) ?? null));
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

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const confirmSignOut = () => {
    Alert.alert('Sign out?', 'You will need your email and password to sign in again.', [
      { text: 'Stay signed in', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          setSigningOut(true);
          try {
            await supabase.auth.signOut();
          } finally {
            setSigningOut(false);
            router.replace('/login' as Href);
          }
        },
      },
    ]);
  };

  const vehicle = driver
    ? [driver.vehicle_colour, driver.vehicle_make, driver.vehicle_model].filter(Boolean).join(' ')
    : '';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.topBar}>
        <Text style={styles.title}>Account</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5c6f8f" />}
      >
        {loading ? (
          <ActivityIndicator size="large" color="#5c6f8f" style={{ marginTop: 40 }} />
        ) : error || !driver ? (
          <Text style={styles.errorText}>
            Something went wrong loading your account. Pull down to try again.
          </Text>
        ) : (
          <>
            <View style={styles.profileCard}>
              <ChildAvatar name={driver.full_name ?? ''} photoUrl={driver.photo_url} size={64} light />
              <View style={{ flex: 1 }}>
                <Text style={styles.profileName}>{driver.full_name ?? 'Driver'}</Text>
                <Text style={styles.profileRole}>
                  {(driver.years_experience ?? 0) >= 2 ? 'Senior driver' : 'Junior driver'}
                </Text>
              </View>
            </View>

            <Section title="My profile">
              <Row icon="mail-outline" label="Email" value={driver.email} />
              <Row icon="call-outline" label="Phone" value={driver.phone} />
            </Section>

            <Section title="My vehicle">
              <Row icon="car-outline" label="Vehicle" value={vehicle || null} />
              <Row icon="card-outline" label="Registration" value={driver.vehicle_reg} />
              <Row
                icon="time-outline"
                label="Experience"
                value={
                  driver.years_experience != null
                    ? `${driver.years_experience} ${driver.years_experience === 1 ? 'year' : 'years'}`
                    : null
                }
              />
            </Section>

            <Text style={styles.note}>
              Need to change your details? Contact School Ride and we'll update them for you.
            </Text>

            <Section title="Documents">
              <LicenceRows docs={docs} />
            </Section>

            <AvailabilityCard driverId={driverId} />

            <NotificationSettings driverId={driverId} />

            <Section title="Help & contact">
              <LinkRow icon="call-outline" label={`Call School Ride: ${SUPPORT_PHONE}`} onPress={callSchoolRide} />
              <LinkRow
                icon="mail-outline"
                label={SUPPORT_EMAIL}
                onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})}
              />
              <LinkRow
                icon="globe-outline"
                label="www.schoolride.co.za"
                onPress={() => Linking.openURL(WEBSITE).catch(() => {})}
              />
            </Section>

            <TouchableOpacity
              style={[styles.signOut, signingOut && { opacity: 0.6 }]}
              onPress={confirmSignOut}
              disabled={signingOut}
              activeOpacity={0.85}
            >
              {signingOut ? (
                <ActivityIndicator color="#b84040" />
              ) : (
                <>
                  <Ionicons name="log-out-outline" size={20} color="#b84040" />
                  <Text style={styles.signOutText}>Sign out</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function LicenceRows({ docs }: { docs: Documents | null }) {
  const expiry = docs?.licence_expiry ?? null;
  const state = licenceState(expiry);
  const days = expiry ? daysUntil(expiry) : 0;
  const clearance = docs?.police_clearance_status
    ? (CLEARANCE_TEXT[docs.police_clearance_status] ?? docs.police_clearance_status)
    : null;
  return (
    <>
      <Row icon="document-text-outline" label="Licence number" value={docs?.licence_number ?? null} />
      <Row icon="calendar-outline" label="Licence expires" value={expiry ? fmtDate(expiry) : null} />
      {state === 'expiring' && (
        <View style={[styles.docBanner, styles.docAmber]}>
          <Ionicons name="warning-outline" size={18} color="#8a6410" />
          <Text style={[styles.docBannerText, { color: '#6b4d0c' }]}>
            Your licence expires {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}. Please
            renew it and send the new details to School Ride.
          </Text>
        </View>
      )}
      {state === 'expired' && (
        <View style={[styles.docBanner, styles.docRed]}>
          <Ionicons name="alert-circle-outline" size={18} color="#b84040" />
          <Text style={[styles.docBannerText, { color: '#8a2a2a' }]}>
            Your licence has expired. Contact School Ride now.
          </Text>
        </View>
      )}
      <Row icon="shield-checkmark-outline" label="Police clearance" value={clearance} />
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Row({ icon, label, value }: { icon: IconName; label: string; value: string | null }) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={20} color="#c8a24d" />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value || 'Not set'}
      </Text>
    </View>
  );
}

function LinkRow({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7}>
      <Ionicons name={icon} size={20} color="#c8a24d" />
      <Text style={[styles.rowLabel, styles.linkText]}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color="#8e8e8e" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3efe6' },
  topBar: { backgroundColor: '#ffffff', paddingHorizontal: 16, paddingVertical: 14 },
  title: { fontFamily: 'Poppins_700Bold', fontSize: 20, color: '#1f2b45' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 32 },
  errorText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#b84040',
    textAlign: 'center',
    marginTop: 40,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#1f2b45',
    borderRadius: 12,
    padding: 16,
  },
  profileName: { fontFamily: 'Poppins_700Bold', fontSize: 18, color: '#ffffff' },
  profileRole: { fontFamily: 'OpenSans_500Medium', fontSize: 13, color: '#c8a24d', marginTop: 2 },
  section: { backgroundColor: '#ffffff', borderRadius: 12, paddingHorizontal: 14, paddingTop: 12 },
  sectionTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#1f2b45', marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: '#f0ece3',
  },
  rowLabel: { fontFamily: 'OpenSans_500Medium', fontSize: 14, color: '#1f2b45', flex: 1 },
  rowValue: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#8e8e8e', maxWidth: '60%' },
  linkText: { color: '#1f2b45' },
  docBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  docAmber: { backgroundColor: '#fbf1d9', borderWidth: 1, borderColor: '#e6c36a' },
  docRed: { backgroundColor: '#fbe4e4', borderWidth: 1, borderColor: '#e2a3a3' },
  docBannerText: { flex: 1, fontFamily: 'OpenSans_500Medium', fontSize: 13 },
  note: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#8e8e8e',
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingVertical: 15,
    borderWidth: 1,
    borderColor: '#f0d6d6',
    marginTop: 4,
  },
  signOutText: { fontFamily: 'OpenSans_700Bold', fontSize: 15, color: '#b84040' },
});
