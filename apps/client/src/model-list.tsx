import { haptic } from './motion';
import { ui } from './ui-tokens';
import { Pressable, Text } from './locale-ui';
import { StyleSheet, View } from 'react-native';
import { ChatGptIcon } from './chatgpt-icons';
import { pickPopularModels } from './popular-models';
import { useTheme } from './theme';
import { Copy } from './ui';
import type { Model } from './types';

function ModelRow({
  model,
  selected,
  onSelect,
}: {
  model: Model;
  selected: boolean;
  onSelect: (model: Model) => void;
}) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        if (!selected) haptic();
        onSelect(model);
      }}
      style={({ hovered, pressed }) => ({
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: ui.radius.row,
        backgroundColor: selected ? c.infoSoft : hovered || pressed ? c.hover : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text translate={false} style={{ color: c.text, fontSize: ui.type.label, fontWeight: '500' }}>
          {model.name}
        </Text>
        <Copy small muted>
          {model.supports_tools ? 'Tools supported' : 'Text chat'}
          {model.supports_images ? ' · Photos' : ''} ·{' '}
          {model.context_length?.toLocaleString() ?? 'Unknown'} {'context'}
        </Copy>
        <Copy small muted>
          Input ${model.input_price_per_million_usd ?? '?'} / Output $
          {model.output_price_per_million_usd ?? '?'} per 1M tokens
          {model.catalog_stale ? ' · Cached catalog' : ''}
        </Copy>
      </View>
      {selected && <ChatGptIcon name="check" size={16} color={c.text} />}
    </Pressable>
  );
}

export function ModelList({
  models,
  selected,
  onSelect,
  showPopular = false,
}: {
  models: Model[];
  selected: string | null;
  onSelect: (model: Model) => void;
  showPopular?: boolean;
}) {
  const { colors: c } = useTheme();
  const popular = showPopular ? pickPopularModels(models) : [];
  const popularIds = new Set(popular.map((m) => m.id));
  const rest = (popular.length ? models.filter((m) => !popularIds.has(m.id)) : models).slice(
    0,
    60,
  );

  return (
    <View style={{ gap: 4 }}>
      {!!popular.length && (
        <View style={{ gap: 4, marginBottom: 4 }}>
          <Text
            style={{
              color: c.subtle,
              fontSize: 12,
              fontWeight: '600',
              paddingHorizontal: 12,
              paddingTop: 4,
              paddingBottom: 2,
            }}
          >
            Popular
          </Text>
          {popular.map((model) => (
            <ModelRow
              key={model.id}
              model={model}
              selected={selected === model.id}
              onSelect={onSelect}
            />
          ))}
          {!!rest.length && (
            <>
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: c.borderSubtle,
                  marginVertical: 6,
                  marginHorizontal: 8,
                }}
              />
              <Text
                style={{
                  color: c.subtle,
                  fontSize: 12,
                  fontWeight: '600',
                  paddingHorizontal: 12,
                  paddingBottom: 2,
                }}
              >
                All models
              </Text>
            </>
          )}
        </View>
      )}
      {rest.map((model) => (
        <ModelRow
          key={model.id}
          model={model}
          selected={selected === model.id}
          onSelect={onSelect}
        />
      ))}
    </View>
  );
}
