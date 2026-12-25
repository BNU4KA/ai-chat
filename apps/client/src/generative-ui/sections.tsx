import { ChatGptIcon } from '../chatgpt-icons';
import { ui } from '../ui-tokens';
import { useCallback, useContext, useId, useMemo, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../typography';
import { useTheme } from '../theme';
import { WidgetPanelVisibility } from './panel-visibility';
import { WidgetTabNavigation } from './tab-navigation';

interface Panel {
  id: string;
  label: string;
  content: ReactNode;
}

interface SectionsProps {
  label: string;
  mode: 'tabs' | 'accordion' | 'explainer';
  panels: readonly Panel[];
}

const focusablePanel = Platform.select({ web: 0 as const, default: undefined });

export function WidgetSections({ label, mode, panels }: SectionsProps) {
  const { colors } = useTheme();
  const visible = useContext(WidgetPanelVisibility);
  const prefix = useId();
  const [selected, setSelected] = useState<string | undefined>(() => panels[0]?.id);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const active = panels.some(({ id }) => id === selected) ? selected : panels[0]?.id;
  const explainer = mode === 'explainer';
  const toggle = useCallback(
    (id: string) => {
      if (explainer) {
        setSelected((previous) => (previous === id ? undefined : id));
        return;
      }
      setExpanded((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [explainer],
  );
  const items = useMemo(
    () => panels.map((panel) => ({ ...panel, press: () => toggle(panel.id) })),
    [panels, toggle],
  );
  if (mode === 'tabs' && selected !== active) setSelected(active);
  if (!active) return null;
  const tabs = mode === 'tabs';
  return (
    <View style={!explainer && styles.group}>
      {tabs && (
        <WidgetTabNavigation
          label={label}
          prefix={prefix}
          options={panels}
          active={active}
          onSelect={setSelected}
        />
      )}
      {items.map((panel) => {
        const open = tabs
          ? panel.id === active
          : explainer
            ? panel.id === selected
            : expanded.has(panel.id);
        const triggerId = `${prefix}-${tabs ? 'tab' : 'section'}-${panel.id}`;
        const panelId = `${prefix}-panel-${panel.id}`;
        return (
          <View
            key={panel.id}
            style={[
              tabs && !open && styles.hidden,
              explainer && { borderTopWidth: 1, borderColor: colors.borderSubtle },
            ]}
          >
            {!tabs && (
              <Pressable
                nativeID={triggerId}
                accessibilityRole="button"
                accessibilityLabel={panel.label}
                aria-controls={panelId}
                aria-expanded={open}
                style={
                  explainer
                    ? styles.row
                    : [
                        styles.trigger,
                        {
                          borderColor: colors.borderSubtle,
                          backgroundColor: open ? colors.infoSoft : colors.raised,
                        },
                      ]
                }
                onPress={panel.press}
              >
                {explainer ? (
                  <>
                    <Text style={[styles.label, { color: open ? colors.info : colors.text }]}>
                      {panel.label}
                    </Text>
                    <ChatGptIcon
                      name={open ? 'chevronDown' : 'chevronRight'}
                      color={colors.muted}
                      size={16}
                    />
                  </>
                ) : (
                  <Text style={{ color: colors.text }}>
                    {open ? `− ${panel.label}` : `+ ${panel.label}`}
                  </Text>
                )}
              </Pressable>
            )}
            <View
              nativeID={panelId}
              role={tabs ? 'tabpanel' : 'region'}
              aria-labelledby={triggerId}
              aria-hidden={!open}
              tabIndex={tabs && open ? focusablePanel : undefined}
              style={[
                explainer ? styles.explanation : !tabs && styles.details,
                !open && styles.hidden,
              ]}
            >
              <WidgetPanelVisibility.Provider value={visible && open}>
                {panel.content}
              </WidgetPanelVisibility.Provider>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8, minWidth: 0 },
  row: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  label: { flex: 1, fontSize: ui.type.label, fontWeight: '600', lineHeight: 21 },
  explanation: { paddingBottom: 14, paddingRight: 20 },
  trigger: {
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: ui.radius.row,
    paddingHorizontal: 10,
  },
  details: { marginTop: 6 },
  hidden: { display: 'none' },
});
