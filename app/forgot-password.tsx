import { useState } from 'react';
import {
  ActivityIndicator,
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
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';

// Spec 3.3 "Forgot password": driver enters their email and gets a reset link.
// The link opens app/reset-password.tsx. For that to work, the link address
// must be allowed in Supabase: Authentication → URL Configuration → Redirect URLs
// (add schoolridedriver://** and, for testing in Expo Go, exp://**).

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = /^\S+@\S+\.\S+$/.test(email.trim());

  const handleSend = async () => {
    if (!valid) {
      setError('Please enter the email address you sign in with.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: Linking.createURL('reset-password'),
      });
      if (resetError) {
        const tooMany = resetError.status === 429 || /rate|seconds/i.test(resetError.message);
        setError(
          tooMany
            ? 'Too many reset requests. Please wait a few minutes and try again.'
            : 'Something went wrong. Please check your connection and try again.'
        );
        return;
      }
      // Shown whether or not the email has an account, so the screen
      // never reveals who is registered.
      setSent(true);
    } catch {
      setError('No internet connection. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={24} color="#1f2b45" />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.heading}>Reset your password</Text>

          {sent ? (
            <>
              <View style={styles.sentIcon}>
                <Ionicons name="mail-open-outline" size={34} color="#c8a24d" />
              </View>
              <Text style={styles.sentText}>A reset link has been sent to your email address.</Text>
              <Text style={styles.subheading}>
                Open the email on this phone and tap the link to choose a new password. Check your spam
                folder if it doesn't arrive within a few minutes.
              </Text>
              <TouchableOpacity style={styles.button} onPress={() => router.back()} activeOpacity={0.85}>
                <Text style={styles.buttonText}>Back to sign in</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.subheading}>
                Enter the email address you sign in with and we'll send you a link to reset your password.
              </Text>
              <Text style={styles.label}>Email address</Text>
              <TextInput
                style={[styles.input, focused && styles.inputFocused]}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onSubmitEditing={handleSend}
                returnKeyType="send"
              />
              <TouchableOpacity
                style={[styles.button, loading && styles.buttonDisabled]}
                onPress={handleSend}
                disabled={loading}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <Text style={styles.buttonText}>Send reset link</Text>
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
  header: { paddingHorizontal: 16, paddingVertical: 12 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 12 },
  heading: { fontFamily: 'Poppins_700Bold', fontSize: 22, color: '#1f2b45' },
  subheading: { fontFamily: 'OpenSans_400Regular', fontSize: 15, color: '#8e8e8e', lineHeight: 22 },
  label: { fontFamily: 'OpenSans_500Medium', fontSize: 13, color: '#1f2b45', marginTop: 12 },
  input: {
    height: 52,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e0dbd2',
    borderRadius: 8,
    paddingHorizontal: 14,
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#1f2b45',
  },
  inputFocused: { borderColor: '#5c6f8f', borderWidth: 1.5 },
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
  error: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#b84040',
    textAlign: 'center',
    lineHeight: 20,
  },
  sentIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#f3efe6',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  sentText: { fontFamily: 'OpenSans_700Bold', fontSize: 16, color: '#1f2b45' },
});
