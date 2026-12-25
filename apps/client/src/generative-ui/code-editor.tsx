import { useCallback, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import * as Clipboard from 'expo-clipboard';
import { MAX_DEVELOPER_SOURCE_CHARS } from '@ai-chat/contracts';
import { useTheme } from '../theme';
import { showToast } from '../toast';
import { Button, Field } from '../ui';
import { useWidgetInputFocus } from './input-focus';

interface CodeEditorProps {
  source: string;
}

export function WidgetCodeEditor({ source }: CodeEditorProps) {
  const { colors } = useTheme();
  const { focus, blur } = useWidgetInputFocus();
  const [draft, setDraft] = useState(source);
  const reset = useCallback(() => setDraft(source), [source]);
  const change = useCallback((value: string) => {
    setDraft(
      value.length <= MAX_DEVELOPER_SOURCE_CHARS
        ? value
        : value.slice(0, MAX_DEVELOPER_SOURCE_CHARS),
    );
  }, []);
  const copy = useCallback(async () => {
    try {
      showToast((await Clipboard.setStringAsync(draft)) ? 'Code copied' : 'Could not copy code');
    } catch {
      showToast('Could not copy code');
    }
  }, [draft]);

  return (
    <View style={styles.editor}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Code editor
      </Text>
      <Text style={{ color: colors.muted }}>Local draft. Code is not executed or saved.</Text>
      <Field
        accessibilityLabel="Edit code"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        multiline
        maxLength={MAX_DEVELOPER_SOURCE_CHARS}
        value={draft}
        onChangeText={change}
        onFocus={focus}
        onBlur={blur}
        style={styles.input}
      />
      <View style={styles.actions}>
        <Button label="Copy draft" secondary onPress={copy} disabled={!draft}>
          Copy draft
        </Button>
        <Button label="Reset draft" secondary onPress={reset} disabled={draft === source}>
          Reset draft
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { gap: 8 },
  title: { fontWeight: '600' },
  input: {
    height: 150,
    textAlignVertical: 'top',
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
