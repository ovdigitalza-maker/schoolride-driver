import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';

// Spec 10.2. One row per day in driver_availability (migration 008).
// A day with no row counts as "Available".

type DayStatus = 'available' | 'partial' | 'unavailable';
type Day = { status: DayStatus; start: string; end: string }; // times as "HH:MM"

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DEFAULT_START = '07:00';
const DEFAULT_END = '15:00';
const STEP_MINUTES = 30;

const STATUS_OPTIONS: { key: DayStatus; label: string }[] = [
  { key: 'available', label: 'Available' },
  { key: 'partial', label: 'Partially' },
  { key: 'unavailable', label: 'Unavailable' },
];

const defaultDays = (): Day[] =>
  DAY_NAMES.map(() => ({ status: 'available', start: DEFAULT_START, end: DEFAULT_END }));

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMinutes = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function summary(d: Day): string {
  if (d.status === 'available') return 'Available';
  if (d.status === 'unavailable') return 'Unavailable';
  return `${d.start} – ${d.end}`;
}

export function AvailabilityCard({ driverId }: { driverId: string | null }) {
  const [saved, setSaved] = useState<Day[]>(defaultDays());
  const [draft, setDraft] = useState<Day[]>(defaultDays());
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!driverId) return;
    setLoadFailed(false);
    const { data, error } = await supabase
      .from('driver_availability')
      .select('day_of_week, status, start_time, end_time')
      .eq('driver_id', driverId);
    if (error) {
      setLoadFailed(true);
      setLoading(false);
      return;
    }
    const days = defaultDays();
    for (const row of data ?? []) {
      const i = Number(row.day_of_week) - 1;
      if (i < 0 || i > 6) continue;
      days[i] = {
        status: row.status as DayStatus,
        start: row.start_time ? String(row.start_time).slice(0, 5) : DEFAULT_START,
        end: row.end_time ? String(row.end_time).slice(0, 5) : DEFAULT_END,
      };
    }
    setSaved(days);
    setLoading(false);
  }, [driverId]);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = () => {
    setDraft(saved.map((d) => ({ ...d })));
    setMessage(null);
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setMessage(null);
  };

  const update = (i: number, patch: Partial<Day>) =>
    setDraft((prev) => prev.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));

  // Moves a time by 30 minutes, keeping the window valid (start < end, same day).
  const shift = (i: number, which: 'start' | 'end', delta: number) => {
    const d = draft[i];
    const start = toMinutes(d.start);
    const end = toMinutes(d.end);
    if (which === 'start') {
      const next = Math.min(Math.max(start + delta, 0), end - STEP_MINUTES);
      update(i, { start: fromMinutes(next) });
    } else {
      const next = Math.max(Math.min(end + delta, 23 * 60 + 30), start + STEP_MINUTES);
      update(i, { end: fromMinutes(next) });
    }
  };

  const save = async () => {
    if (!driverId) return;
    setSaving(true);
    setMessage(null);
    const rows = draft.map((d, i) => ({
      driver_id: driverId,
      day_of_week: i + 1,
      status: d.status,
      start_time: d.status === 'partial' ? `${d.start}:00` : null,
      end_time: d.status === 'partial' ? `${d.end}:00` : null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase
      .from('driver_availability')
      .upsert(rows, { onConflict: 'driver_id,day_of_week' });
    setSaving(false);
    if (error) {
      setMessage('Could not save your availability. Please try again.');
      return;
    }
    setSaved(draft.map((d) => ({ ...d })));
    setEditing(false);
    setMessage('Availability saved.');
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>My availability</Text>
        {!editing && !loading && !loadFailed && (
          <TouchableOpacity onPress={startEdit} style={styles.editButton} activeOpacity={0.7}>
            <Ionicons name="create-outline" size={16} color="#c8a24d" />
            <Text style={styles.editText}>Edit</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <ActivityIndicator color="#5c6f8f" style={{ paddingVertical: 16 }} />
      ) : loadFailed ? (
        <Text style={styles.errorText}>Could not load your availability. Pull down to try again.</Text>
      ) : !editing ? (
        <>
          {saved.map((d, i) => (
            <View key={DAY_NAMES[i]} style={styles.row}>
              <Text style={styles.dayName}>{DAY_NAMES[i]}</Text>
              <Text style={[styles.dayValue, d.status === 'unavailable' && styles.unavailable]}>
                {summary(d)}
              </Text>
            </View>
          ))}
          {message && <Text style={styles.savedText}>{message}</Text>}
        </>
      ) : (
        <>
          {draft.map((d, i) => (
            <View key={DAY_NAMES[i]} style={styles.editDay}>
              <Text style={styles.dayName}>{DAY_NAMES[i]}</Text>
              <View style={styles.chipRow}>
                {STATUS_OPTIONS.map((o) => {
                  const active = d.status === o.key;
                  return (
                    <TouchableOpacity
                      key={o.key}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => update(i, { status: o.key })}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {d.status === 'partial' && (
                <View style={styles.windowRow}>
                  <TimeStepper label="From" value={d.start} onMinus={() => shift(i, 'start', -STEP_MINUTES)} onPlus={() => shift(i, 'start', STEP_MINUTES)} />
                  <TimeStepper label="Until" value={d.end} onMinus={() => shift(i, 'end', -STEP_MINUTES)} onPlus={() => shift(i, 'end', STEP_MINUTES)} />
                </View>
              )}
            </View>
          ))}
          {message && <Text style={styles.errorText}>{message}</Text>}
          <View style={styles.buttonRow}>
            <TouchableOpacity style={[styles.button, styles.cancelButton]} onPress={cancel} disabled={saving} activeOpacity={0.85}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.saveButton, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} activeOpacity={0.85}>
              {saving ? <ActivityIndicator color="#1f2b45" /> : <Text style={styles.saveText}>Save</Text>}
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
}

function TimeStepper({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <View style={styles.stepperControls}>
        <TouchableOpacity onPress={onMinus} style={styles.stepperButton} hitSlop={8} accessibilityLabel={`${label} earlier`}>
          <Ionicons name="remove" size={18} color="#1f2b45" />
        </TouchableOpacity>
        <Text style={styles.stepperValue}>{value}</Text>
        <TouchableOpacity onPress={onPlus} style={styles.stepperButton} hitSlop={8} accessibilityLabel={`${label} later`}>
          <Ionicons name="add" size={18} color="#1f2b45" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { backgroundColor: '#ffffff', borderRadius: 12, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  sectionTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#1f2b45' },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 },
  editText: { fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#c8a24d' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#f0ece3',
  },
  dayName: { fontFamily: 'OpenSans_500Medium', fontSize: 14, color: '#1f2b45' },
  dayValue: { fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#1f2b45' },
  unavailable: { color: '#8e8e8e' },
  savedText: { fontFamily: 'OpenSans_500Medium', fontSize: 13, color: '#4a7c59', paddingVertical: 10 },
  errorText: { fontFamily: 'OpenSans_400Regular', fontSize: 13, color: '#b84040', paddingVertical: 10 },
  editDay: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#f0ece3', gap: 8 },
  chipRow: { flexDirection: 'row', gap: 6 },
  chip: { flex: 1, paddingVertical: 9, borderRadius: 20, backgroundColor: '#f3efe6', alignItems: 'center' },
  chipActive: { backgroundColor: '#1f2b45' },
  chipText: { fontFamily: 'OpenSans_500Medium', fontSize: 12, color: '#1f2b45' },
  chipTextActive: { color: '#c8a24d', fontFamily: 'OpenSans_700Bold' },
  windowRow: { flexDirection: 'row', gap: 12 },
  stepper: { flex: 1, backgroundColor: '#f9f6ef', borderRadius: 10, padding: 8 },
  stepperLabel: { fontFamily: 'OpenSans_500Medium', fontSize: 12, color: '#8e8e8e' },
  stepperControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  stepperButton: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  stepperValue: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: '#1f2b45' },
  buttonRow: { flexDirection: 'row', gap: 10, paddingVertical: 12 },
  button: { flex: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  cancelButton: { backgroundColor: '#f3efe6' },
  cancelText: { fontFamily: 'OpenSans_700Bold', fontSize: 15, color: '#1f2b45' },
  saveButton: { backgroundColor: '#c8a24d' },
  saveText: { fontFamily: 'OpenSans_700Bold', fontSize: 15, color: '#1f2b45' },
});
