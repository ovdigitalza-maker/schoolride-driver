import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';

// Spec 11 events. Only SAVES the choices (drivers.notification_preferences,
// migration 009). Sending notifications is built in Checkpoint 3.

type PrefKey =
  | 'new_ride_assigned'
  | 'ride_changed'
  | 'ride_cancelled'
  | 'ride_reminder'
  | 'earnings_summary'
  | 'document_expiry';

const OPTIONS: { key: PrefKey; label: string; hint: string }[] = [
  { key: 'new_ride_assigned', label: 'New ride assigned', hint: 'When School Ride gives you a new ride' },
  { key: 'ride_changed', label: 'Ride changed', hint: 'When the time or address of a ride changes' },
  { key: 'ride_cancelled', label: 'Ride cancelled', hint: 'When a parent or School Ride cancels a ride' },
  { key: 'ride_reminder', label: 'Ride reminders', hint: 'Shortly before a ride is due' },
  { key: 'earnings_summary', label: 'Earnings summary', hint: 'A summary of what you earned' },
  { key: 'document_expiry', label: 'Document expiry', hint: 'Before your licence or clearance expires' },
];

type Prefs = Record<PrefKey, boolean>;
const ALL_ON: Prefs = {
  new_ride_assigned: true,
  ride_changed: true,
  ride_cancelled: true,
  ride_reminder: true,
  earnings_summary: true,
  document_expiry: true,
};

export function NotificationSettings({ driverId }: { driverId: string | null }) {
  const [saved, setSaved] = useState<Prefs>(ALL_ON);
  const [draft, setDraft] = useState<Prefs>(ALL_ON);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!driverId) return;
    setLoadFailed(false);
    const { data, error } = await supabase
      .from('drivers')
      .select('notification_preferences')
      .eq('id', driverId)
      .maybeSingle();
    if (error) {
      setLoadFailed(true);
      setLoading(false);
      return;
    }
    const stored = (data?.notification_preferences ?? {}) as Partial<Prefs>;
    const merged = { ...ALL_ON, ...stored };
    setSaved(merged);
    setDraft(merged);
    setLoading(false);
  }, [driverId]);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = OPTIONS.some((o) => draft[o.key] !== saved[o.key]);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const { error } = await supabase.rpc('set_driver_notification_preferences', { prefs: draft });
    setSaving(false);
    if (error) {
      setMessage({ text: 'Could not save your settings. Please try again.', ok: false });
      return;
    }
    setSaved(draft);
    setMessage({ text: 'Notification settings saved.', ok: true });
  };

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Notification settings</Text>
      {loading ? (
        <ActivityIndicator color="#5c6f8f" style={{ paddingVertical: 16 }} />
      ) : loadFailed ? (
        <Text style={styles.errorText}>Could not load your notification settings.</Text>
      ) : (
        <>
          {OPTIONS.map((o) => (
            <View key={o.key} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{o.label}</Text>
                <Text style={styles.hint}>{o.hint}</Text>
              </View>
              <Switch
                value={draft[o.key]}
                onValueChange={(v) => {
                  setMessage(null);
                  setDraft((p) => ({ ...p, [o.key]: v }));
                }}
                trackColor={{ false: '#d6d9e0', true: '#c8a24d' }}
                thumbColor="#ffffff"
              />
            </View>
          ))}
          {message && (
            <Text style={message.ok ? styles.savedText : styles.errorText}>{message.text}</Text>
          )}
          <TouchableOpacity
            style={[styles.saveButton, (!dirty || saving) && { opacity: 0.5 }]}
            onPress={save}
            disabled={!dirty || saving}
            activeOpacity={0.85}
          >
            {saving ? <ActivityIndicator color="#1f2b45" /> : <Text style={styles.saveText}>Save</Text>}
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { backgroundColor: '#ffffff', borderRadius: 12, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12 },
  sectionTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#1f2b45', marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#f0ece3',
  },
  label: { fontFamily: 'OpenSans_500Medium', fontSize: 14, color: '#1f2b45' },
  hint: { fontFamily: 'OpenSans_400Regular', fontSize: 12, color: '#8e8e8e', marginTop: 2 },
  savedText: { fontFamily: 'OpenSans_500Medium', fontSize: 13, color: '#4a7c59', paddingVertical: 8 },
  errorText: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#b84040', paddingVertical: 8 },
  saveButton: {
    backgroundColor: '#c8a24d',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 8,
  },
  saveText: { fontFamily: 'OpenSans_700Bold', fontSize: 15, color: '#1f2b45' },
});
