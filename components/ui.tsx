import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getInitials, type BadgeKind } from '../lib/rides';

// Gently pulses its children (used for ACTIVE badges and the LIVE dot).
export function Pulse({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.45, duration: 800, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}

const BADGE_COLOURS: Record<BadgeKind, { bg: string; fg: string }> = {
  UPCOMING: { bg: '#c8a24d', fg: '#1f2b45' },
  ACTIVE: { bg: '#4a7c59', fg: '#ffffff' },
  COMPLETED: { bg: '#9caf9b', fg: '#1f2b45' },
  CANCELLED: { bg: '#b84040', fg: '#ffffff' },
};

export function StatusBadge({ kind }: { kind: BadgeKind }) {
  const c = BADGE_COLOURS[kind];
  const badge = (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      <Text style={[styles.badgeText, { color: c.fg }]}>{kind}</Text>
    </View>
  );
  return kind === 'ACTIVE' ? <Pulse>{badge}</Pulse> : badge;
}

// Red badge for upcoming rides that are 10+ minutes past their pickup time.
export function LateBadge() {
  return (
    <View style={[styles.badge, { backgroundColor: '#d32f2f' }]}>
      <Text style={[styles.badgeText, { color: '#ffffff' }]}>LATE</Text>
    </View>
  );
}

// Child photo, or initials on a coloured circle when there is no photo.
export function ChildAvatar({
  name,
  photoUrl,
  size = 44,
  light = false,
}: {
  name: string;
  photoUrl: string | null | undefined;
  size?: number;
  light?: boolean;
}) {
  const circle = { width: size, height: size, borderRadius: size / 2 };
  if (photoUrl) {
    return <Image source={{ uri: photoUrl }} style={[circle, styles.photo]} />;
  }
  return (
    <View
      style={[
        circle,
        styles.initialsCircle,
        { backgroundColor: light ? 'rgba(255,255,255,0.2)' : '#1f2b45' },
      ]}
    >
      <Text style={[styles.initialsText, { fontSize: size * 0.34 }]}>{getInitials(name) || '?'}</Text>
    </View>
  );
}

// Used on the tabs that are not built yet.
export function Placeholder({
  icon,
  title,
  text,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  text: string;
}) {
  return (
    <View style={styles.placeholder}>
      <View style={styles.placeholderIcon}>
        <Ionicons name={icon} size={34} color="#c8a24d" />
      </View>
      <Text style={styles.placeholderTitle}>{title}</Text>
      <Text style={styles.placeholderText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  badgeText: { fontFamily: 'OpenSans_700Bold', fontSize: 11, letterSpacing: 0.4 },
  photo: { backgroundColor: '#e0dbd2' },
  initialsCircle: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontFamily: 'Poppins_700Bold', color: '#ffffff' },
  placeholder: {
    flex: 1,
    backgroundColor: '#f3efe6',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 8,
  },
  placeholderIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  placeholderTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 18, color: '#1f2b45' },
  placeholderText: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 14,
    color: '#8e8e8e',
    textAlign: 'center',
  },
});
