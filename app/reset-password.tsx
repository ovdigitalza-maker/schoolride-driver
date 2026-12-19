import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router, type Href } from 'expo-router';
import { supabase } from '../lib/supabase';

// Opened by the link in the password reset email (see forgot-password.tsx).
// Supabase puts the session tokens after the # in the link. We sign in with
// them, let the driver choose a new password, then sign out so they sign in
// fresh with the new password.

type Stage = 'checking' | 'ready' | 'invalid';

function paramsFrom(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = [url.split('#')[1], url.split('?')[1]?.split('#')[0]];
  for (const part of parts) {
    if (!part) continue;
    for (const pair of part.split('&')) {
      const [k, v] = pair.split('=');
      if (k) out[decodeURIComponent(k)] = decodeURIComponent((v ?? '').replace(/\+/g, ' '));
    }
  }
  return out;
}

export default function ResetPasswordScreen() {
  const url = Linking.useURL();
  const [stage, setStage] = useState<Stage>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    const p = paramsFrom(url);
    if (p.access_token && p.refresh_token) {
      supabase.auth
        .setSession({ access_token: p.access_token, refresh_token: p.refresh_token })
        .then(({ error: sessionError }) => setStage(sessionError ? 'invalid' : 'ready'))
        .catch(() => setStage('invalid'));
    } else {
      setStage('invalid');
    }
  }, [url]);

  // If no link arrives (screen opened some other way), stop waiting.
  useEffect(() => {
    const t = setTimeout(() => setStage((s) => (s === 'checking' ? 'invalid' : s)), 5000);
    return () => clearTimeout(t);
  }, []);

  const handleSave = async () => {
    if (password.length < 8) {
      setError('Your new password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError("The passwords don't match. Please try again.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(
          /different|same/i.test(updateError.message)
            ? 'Please choose a password you have not used before.'
            : 'Something went wrong. Please check your connection and try again.'
        );
        return;
      }
      await supabase.auth.signOut();
      Alert.alert('Password updated', 'Please sign in with your new password.');
      router.replace('/login' as Href);
    } catch {
      setError('No internet connection. Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.heading}>Choose a new password</Text>

          {stage === 'checking' ? (
            <ActivityIndicator size="large" color="#5c6f8f" style={{ marginTop: 32 }} />
          ) : stage === 'invalid' ? (
            <>
              <Text style={styles.subheading}>
                This reset link has expired or has already been used. Please request a new one.
              </Text>
              <TouchableOpacity
                style={styles.button}
                onPress={() => router.replace('/forgot-password' as Href)}
                activeOpacity={0.85}
              >
                <Text style={styles.buttonText}>Request a new link</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.linkButton} onPress={() => router.replace('/login' as Href)}>
                <Text style={styles.linkText}>Back to sign in</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.subheading}>Use at least 8 characters.</Text>
              <Text style={styles.label}>New password</Text>
              <View style={styles.passwordBox}>
                <TextInput
                  style={styles.passwordInput}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!show}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                />
                <TouchableOpacity onPress={() => setShow(!show)} hitSlop={10}>
                  <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color="#8e8e8e" />
                </TouchableOpacity>
              </View>
              <Text style={styles.label}>Confirm new password</Text>
              <View style={styles.passwordBox}>
                <TextInput
                  style={styles.passwordInput}
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry={!show}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  onSubmitEditing={handleSave}
                />
              </View>
              <TouchableOpacity
                style={[styles.button, saving && styles.buttonDisabled]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <Text style={styles.buttonText}>Save new password</Text>
                )}
              </TouchableOpacity>
              {error && <Text style={styles.error}>{error}</Text>}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#ffffff' },
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 48, paddingBottom: 32, gap: 12 },
  heading: { fontFamily: 'Poppins_700Bold', fontSize: 22, color: '#1f2b45' },
  subheading: { fontFamily: 'OpenSans_400Regular', fontSize: 15, color: '#8e8e8e', lineHeight: 22 },
  label: { fontFamily: 'OpenSans_500Medium', fontSize: 13, color: '#1f2b45', marginTop: 8 },
  passwordBox: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e0dbd2',
    borderRadius: 8,
    paddingHorizontal: 14,
  },
  passwordInput: { flex: 1, fontFamily: 'OpenSans_400Regular', fontSize: 15, color: '#1f2b45' },
  button: {
    height: 52,
    backgroundColor: '#5c6f8f',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: '#ffffff' },
  linkButton: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: 'OpenSans_400Regular', fontSize: 15, color: '#5c6f8f' },
  error: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#b84040',
    textAlign: 'center',
    lineHeight: 20,
  },
});
