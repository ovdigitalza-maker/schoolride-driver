import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Dimensions,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { supabase } from '../lib/supabase';

const { width } = Dimensions.get('window');
const SUPPORT_PHONE = '060 819 9675';
const SUPPORT_PHONE_TEL = 'tel:0608199675';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState<'credentials' | 'no_account' | null>(null);

  const handleSignIn = async () => {
    setLoginError(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('user') && msg.includes('not found')) {
          setLoginError('no_account');
        } else {
          setLoginError('credentials');
        }
      } else {
        // Cast needed: .expo/types/router.d.ts is a Metro-generated artifact
        // that isn't kept in sync outside a running dev server, so its typed
        // href union doesn't reliably include this real, working route.
        router.replace('/(tabs)/index' as Href);
      }
    } catch {
      setLoginError('credentials');
    } finally {
      setLoading(false);
    }
  };

  const handleCallSupport = () => {
    Linking.openURL(SUPPORT_PHONE_TEL);
  };

  const handleForgotPassword = () => {
    // TODO: navigate to forgot password screen
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={require('../assets/logo.png')}
            style={styles.logo}
            resizeMode="contain"
          />

          <Text style={styles.heading}>Driver sign in</Text>
          <Text style={styles.subheading}>Sign in to your account</Text>

          <View style={styles.form}>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Email address</Text>
              <TextInput
                style={[styles.input, emailFocused && styles.inputFocused]}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                onFocus={() => setEmailFocused(true)}
                onBlur={() => setEmailFocused(false)}
                placeholderTextColor="#8e8e8e"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View
                style={[
                  styles.passwordContainer,
                  passwordFocused && styles.inputFocused,
                ]}
              >
                <TextInput
                  style={styles.passwordInput}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password"
                  onFocus={() => setPasswordFocused(true)}
                  onBlur={() => setPasswordFocused(false)}
                  placeholderTextColor="#8e8e8e"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeButton}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color="#8e8e8e"
                  />
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.signInButton, loading && styles.signInButtonDisabled]}
              onPress={handleSignIn}
              activeOpacity={0.85}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.signInText}>Sign in</Text>
              )}
            </TouchableOpacity>

            {loginError === 'credentials' && (
              <Text style={styles.credentialsError}>
                Incorrect email or password. Please try again.
              </Text>
            )}

            {loginError === 'no_account' && (
              <Text style={styles.contactPrompt}>
                {'Contact School Ride on '}
                <Text style={styles.phoneLink} onPress={handleCallSupport}>
                  {SUPPORT_PHONE}
                </Text>
                {' to get started.'}
              </Text>
            )}

            <TouchableOpacity
              style={styles.forgotButton}
              onPress={handleForgotPassword}
            >
              <Text style={styles.forgotText}>Forgot your password?</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 32,
    paddingBottom: 32,
  },
  logo: {
    width: width * 0.4,
    height: 56,
    marginBottom: 32,
  },
  heading: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 22,
    color: '#1f2b45',
    marginBottom: 6,
    textAlign: 'center',
  },
  subheading: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#8e8e8e',
    marginBottom: 40,
    textAlign: 'center',
  },
  form: {
    width: '100%',
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontFamily: 'OpenSans_500Medium',
    fontSize: 13,
    color: '#1f2b45',
  },
  input: {
    height: 52,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e0dbd2',
    borderRadius: 8,
    paddingHorizontal: 14,
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#000000',
  },
  inputFocused: {
    borderWidth: 2,
    borderColor: '#5c6f8f',
  },
  passwordContainer: {
    height: 52,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e0dbd2',
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    paddingHorizontal: 14,
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#000000',
  },
  eyeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInButton: {
    height: 52,
    backgroundColor: '#5c6f8f',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  signInButtonDisabled: {
    opacity: 0.6,
  },
  signInText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 15,
    color: '#ffffff',
  },
  credentialsError: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#b84040',
    textAlign: 'center',
    lineHeight: 20,
  },
  forgotButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  forgotText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#5c6f8f',
  },
  contactPrompt: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#8e8e8e',
    textAlign: 'center',
    lineHeight: 20,
  },
  phoneLink: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 13,
    color: '#5c6f8f',
    textDecorationLine: 'underline',
  },
});
