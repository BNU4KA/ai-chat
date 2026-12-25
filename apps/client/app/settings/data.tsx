import { SafeAreaView } from 'react-native-safe-area-context';
import { View } from 'react-native';
import { SettingsContent } from '../../src/settings-modal';
import { useTheme } from '../../src/theme';

export default function DataSettings() {
  const { colors: c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View
        style={{
          flex: 1,
          width: '100%',
          maxWidth: 780,
          alignSelf: 'center',
        }}
      >
        <SettingsContent initialTab="data" />
      </View>
    </SafeAreaView>
  );
}
