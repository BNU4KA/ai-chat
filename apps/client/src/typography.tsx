import { Platform, Text as SystemText, type TextProps, type TextStyle } from 'react-native';

// The Android XML family maps each weight and italic to the bundled Inter fonts.
export const androidType: TextStyle | undefined = Platform.select({
  android: { fontFamily: 'ChatInter', includeFontPadding: false, letterSpacing: -0.25 },
});

// Model output and widget labels must not go through the UI translation dictionary.
function AndroidText({ style, ...props }: TextProps) {
  return <SystemText {...props} style={[androidType, style]} />;
}

export const Text = Platform.OS === 'android' ? AndroidText : SystemText;
