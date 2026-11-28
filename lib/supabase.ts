import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://hbmodcdhqvtxcvertyms.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhibW9kY2RocXZ0eGN2ZXJ0eW1zIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5NDAzNTksImV4cCI6MjA5NTUxNjM1OX0.5C__3-K9FPuw-P6tqoxzvODBAIeYEfZqZvnnblQSLL0';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
