import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];
type IconProps = { color: string; size: number; focused: boolean };

// Filled icon when the tab is active, outline when inactive.
function icon(active: IoniconName, inactive: IoniconName) {
  return ({ color, focused }: IconProps) => (
    <Ionicons name={focused ? active : inactive} size={22} color={color} />
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: '#1f2b45',
          borderTopWidth: 0,
          // Bottom inset keeps the bar above the Android navigation bar (Samsung fix).
          height: 70 + insets.bottom,
          paddingTop: 10,
          paddingBottom: insets.bottom + 10,
          elevation: 8,
          shadowColor: '#000000',
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.12,
          shadowRadius: 4,
        },
        tabBarActiveTintColor: '#c8a24d',
        tabBarInactiveTintColor: '#8e8e8e',
        tabBarLabelStyle: {
          fontFamily: 'OpenSans_500Medium',
          fontSize: 11,
          marginBottom: 2,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Home', tabBarIcon: icon('home', 'home-outline') }}
      />
      <Tabs.Screen
        name="navigate"
        options={{ title: 'Navigate', tabBarIcon: icon('navigate', 'navigate-outline') }}
      />
      <Tabs.Screen
        name="schedule"
        options={{ title: 'Schedule', tabBarIcon: icon('calendar', 'calendar-outline') }}
      />
      <Tabs.Screen
        name="earnings"
        options={{ title: 'Earnings', tabBarIcon: icon('wallet', 'wallet-outline') }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: 'Account', tabBarIcon: icon('person', 'person-outline') }}
      />
    </Tabs>
  );
}
