import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { ChildAvatar } from './ui';
import {
  CANCEL_REASONS,
  cancelRide,
  confirmCollection,
  confirmDelivery,
  firstNameOf,
  fmtTime,
  startRide,
  type ActionResult,
  type RidePhase,
  type RideRow,
} from '../lib/rides';

type ModalKind = 'collect' | 'deliver' | 'cancel' | null;

// All ride actions for one ride, plus the confirmation windows to render.
// Usage: const a = useRideActions(ride, reload);  ... {a.modals}
export function useRideActions(ride: RideRow | null, onChanged: () => void) {
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);
  const busyRef = useRef(false); // blocks double taps before state updates

  const run = async (action: () => Promise<ActionResult>, after?: () => void) => {
    if (!ride || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const result = await action();
    busyRef.current = false;
    setBusy(false);
    if (!result.ok) {
      Alert.alert('Could not update ride', result.message);
      if (result.stale) setModal(null);
      onChanged();
      return;
    }
    setModal(null);
    onChanged();
    after?.();
  };

  const goToNavigate = () => router.navigate('/(tabs)/navigate' as Href);

  return {
    busy,
    // Start navigation: ride becomes "en route", then open the Navigate tab.
    start: () => run(() => startRide(ride!.id), goToNavigate),
    openCollect: () => setModal('collect'),
    openDeliver: () => setModal('deliver'),
    openCancel: () => setModal('cancel'),
    goToNavigate,
    modals: ride ? (
      <>
        <CollectModal
          visible={modal === 'collect'}
          ride={ride}
          busy={busy}
          onNo={() => setModal(null)}
          onYes={() => run(() => confirmCollection(ride.id), goToNavigate)}
        />
        <DeliverModal
          visible={modal === 'deliver'}
          ride={ride}
          busy={busy}
          onNo={() => setModal(null)}
          onYes={() => run(() => confirmDelivery(ride.id))}
        />
        <CancelModal
          visible={modal === 'cancel'}
          ride={ride}
          busy={busy}
          onNo={() => setModal(null)}
          onYes={(reason) => run(() => cancelRide(ride.id, reason))}
        />
      </>
    ) : null,
  };
}

type Actions = ReturnType<typeof useRideActions>;

// Buttons for the Ride Detail screen, exactly per the spec 5.2 table.
export function RideActionButtons({ phase, actions }: { phase: RidePhase; actions: Actions }) {
  const { busy } = actions;
  if (phase === 'completed' || phase === 'cancelled') return null;

  return (
    <View style={styles.buttonStack}>
      {phase === 'upcoming' && (
        <PrimaryButton label="Start navigation" icon="navigate" busy={busy} onPress={actions.start} />
      )}
      {phase === 'en_route' && (
        <PrimaryButton label="Confirm collection" icon="checkmark-circle" busy={busy} onPress={actions.openCollect} />
      )}
      {phase === 'on_board' && (
        <PrimaryButton label="Confirm delivery" icon="flag" busy={busy} onPress={actions.openDeliver} />
      )}
      {(phase === 'upcoming' || phase === 'en_route') && (
        <TouchableOpacity
          style={styles.cancelLink}
          onPress={actions.openCancel}
          disabled={busy}
          activeOpacity={0.7}
        >
          <Text style={styles.cancelLinkText}>Cancel ride</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function PrimaryButton({
  label,
  icon,
  busy,
  onPress,
  gold = false,
}: {
  label: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  busy?: boolean;
  onPress: () => void;
  gold?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.primaryButton, gold ? styles.goldBg : styles.navyBg, busy && styles.disabled]}
      onPress={onPress}
      disabled={busy}
      activeOpacity={0.85}
    >
      {busy ? (
        <ActivityIndicator color={gold ? '#1f2b45' : '#ffffff'} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={20} color={gold ? '#1f2b45' : '#ffffff'} />}
          <Text style={[styles.primaryText, { color: gold ? '#1f2b45' : '#ffffff' }]}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

// ─── Confirmation windows ────────────────────────────────────────────────────
// They sit on a plain (non-pressable) backdrop and ignore the Android back
// button, so they can only be closed with their own buttons.

function Sheet({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => {}}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>{children}</View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type ModalProps = { visible: boolean; ride: RideRow; busy: boolean; onNo: () => void };

function CollectModal({ visible, ride, busy, onNo, onYes }: ModalProps & { onYes: () => void }) {
  const child = ride.children;
  const name = child?.full_name ?? 'the child';
  return (
    <Sheet visible={visible}>
      <Text style={styles.heading}>Confirm collection</Text>
      <View style={styles.photoWrap}>
        <ChildAvatar name={name} photoUrl={child?.photo_url} size={120} />
      </View>
      <Text style={styles.body}>
        Confirm you have collected {name} from {ride.pickup_address}
      </Text>
      {!!child?.special_requirements && (
        <View style={styles.warning}>
          <Ionicons name="warning" size={18} color="#1f2b45" />
          <Text style={styles.warningText}>
            Reminder: {firstNameOf(name)} — {child.special_requirements}
          </Text>
        </View>
      )}
      <ModalButtons busy={busy} noLabel="Not yet" yesLabel="Confirm, child collected" onNo={onNo} onYes={onYes} />
    </Sheet>
  );
}

function DeliverModal({ visible, ride, busy, onNo, onYes }: ModalProps & { onYes: () => void }) {
  const name = ride.children?.full_name ?? 'the child';
  return (
    <Sheet visible={visible}>
      <Text style={styles.heading}>Confirm delivery</Text>
      <Text style={styles.body}>
        Confirm you have delivered {name} safely to {ride.dropoff_address}
      </Text>
      <ModalButtons busy={busy} noLabel="Not yet" yesLabel="Confirm, child delivered" onNo={onNo} onYes={onYes} />
    </Sheet>
  );
}

function CancelModal({ visible, ride, busy, onNo, onYes }: ModalProps & { onYes: (reason: string) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const name = ride.children?.full_name ?? 'the child';
  // Start fresh each time the window opens.
  useEffect(() => {
    if (!visible) {
      setReason(null);
      setNote('');
    }
  }, [visible]);
  const isOther = reason === 'Other';
  const ready = !!reason && (!isOther || note.trim().length > 0);

  const submit = () => {
    if (!ready || !reason) return;
    onYes(isOther ? `Other: ${note.trim()}` : reason);
  };
  const keep = () => {
    setReason(null);
    setNote('');
    onNo();
  };

  return (
    <Sheet visible={visible}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.heading}>Cancel this ride?</Text>
        <Text style={styles.body}>
          You are about to cancel your ride with {name} at {fmtTime(ride.scheduled_time)}. Please select a reason.
        </Text>
        <View style={styles.reasons}>
          {CANCEL_REASONS.map((r) => {
            const selected = reason === r;
            return (
              <TouchableOpacity
                key={r}
                style={[styles.reasonRow, selected && styles.reasonRowSelected]}
                onPress={() => setReason(r)}
                disabled={busy}
                activeOpacity={0.8}
              >
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={selected ? '#1f2b45' : '#8e8e8e'}
                />
                <Text style={styles.reasonText}>{r}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {isOther && (
          <TextInput
            style={styles.noteInput}
            placeholder="Add a short note (required)"
            placeholderTextColor="#8e8e8e"
            value={note}
            onChangeText={setNote}
            editable={!busy}
            multiline
            maxLength={200}
          />
        )}
        <View style={styles.modalButtons}>
          <TouchableOpacity style={styles.secondaryButton} onPress={keep} disabled={busy} activeOpacity={0.8}>
            <Text style={styles.secondaryText}>Keep this ride</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.dangerButton, (!ready || busy) && styles.disabled]}
            onPress={submit}
            disabled={!ready || busy}
            activeOpacity={0.85}
          >
            {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.dangerText}>Cancel ride</Text>}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </Sheet>
  );
}

function ModalButtons({
  busy,
  noLabel,
  yesLabel,
  onNo,
  onYes,
}: {
  busy: boolean;
  noLabel: string;
  yesLabel: string;
  onNo: () => void;
  onYes: () => void;
}) {
  return (
    <View style={styles.modalButtons}>
      <TouchableOpacity style={styles.secondaryButton} onPress={onNo} disabled={busy} activeOpacity={0.8}>
        <Text style={styles.secondaryText}>{noLabel}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.confirmButton, busy && styles.disabled]}
        onPress={onYes}
        disabled={busy}
        activeOpacity={0.85}
      >
        {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.confirmText}>{yesLabel}</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  buttonStack: { gap: 8 },
  primaryButton: {
    height: 52,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  navyBg: { backgroundColor: '#1f2b45' },
  goldBg: { backgroundColor: '#c8a24d' },
  primaryText: { fontFamily: 'Poppins_600SemiBold', fontSize: 16 },
  disabled: { opacity: 0.55 },
  cancelLink: { height: 44, alignItems: 'center', justifyContent: 'center' },
  cancelLinkText: { fontFamily: 'OpenSans_700Bold', fontSize: 15, color: '#b84040' },

  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(31,43,69,0.6)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    maxHeight: '88%',
  },
  heading: { fontFamily: 'Poppins_700Bold', fontSize: 20, color: '#1f2b45', marginBottom: 8 },
  body: { fontFamily: 'OpenSans_400Regular', fontSize: 15, color: '#1f2b45', lineHeight: 22 },
  photoWrap: { alignItems: 'center', marginVertical: 12 },
  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#c8a24d',
    borderRadius: 8,
    padding: 12,
    marginTop: 14,
  },
  warningText: { flex: 1, fontFamily: 'OpenSans_700Bold', fontSize: 14, color: '#1f2b45' },
  modalButtons: { flexDirection: 'row', gap: 10, marginTop: 20 },
  secondaryButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#5c6f8f',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  secondaryText: { fontFamily: 'Poppins_600SemiBold', fontSize: 14, color: '#5c6f8f', textAlign: 'center' },
  confirmButton: {
    flex: 1.3,
    minHeight: 50,
    borderRadius: 10,
    backgroundColor: '#1f2b45',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  confirmText: { fontFamily: 'Poppins_600SemiBold', fontSize: 14, color: '#ffffff', textAlign: 'center' },
  dangerButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 10,
    backgroundColor: '#b84040',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerText: { fontFamily: 'Poppins_600SemiBold', fontSize: 14, color: '#ffffff' },
  reasons: { marginTop: 14, gap: 8 },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#e0dbd2',
    borderRadius: 10,
    padding: 12,
  },
  reasonRowSelected: { borderColor: '#1f2b45', backgroundColor: '#f3efe6' },
  reasonText: { flex: 1, fontFamily: 'OpenSans_400Regular', fontSize: 14, color: '#1f2b45' },
  noteInput: {
    marginTop: 10,
    minHeight: 64,
    borderWidth: 1,
    borderColor: '#e0dbd2',
    borderRadius: 10,
    padding: 12,
    fontFamily: 'OpenSans_400Regular',
    fontSize: 14,
    color: '#1f2b45',
    textAlignVertical: 'top',
  },
});
