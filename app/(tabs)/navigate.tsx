import { StyleSheet, Text, View } from 'react-native';

export default function NavigateScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>Navigation coming soon, will load when a ride is active</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f3efe6',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  text: {
    fontFamily: 'OpenSans_400Regular',
    fontSize: 15,
    color: '#8e8e8e',
    textAlign: 'center',
  },
});
