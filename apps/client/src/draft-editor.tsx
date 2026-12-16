import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { DocumentBlock } from '@ai-chat/contracts';
import {
  addListItem,
  addTableRow,
  appendBlock,
  blankParagraph,
  blankTable,
  patchBlockText,
  patchListItem,
  patchTableCell,
  removeBlockAt,
  removeListItem,
  removeTableRow,
  replaceBlock,
  setBlockKind,
  tableRow,
  type BlockKind,
} from './draft-blocks';
import { Pressable, Text, TextInput } from './locale-ui';
import { useTheme } from './theme';

interface DraftDocumentProps {
  blocks: DocumentBlock[];
  locked: boolean;
  onChange: (recipe: (blocks: DocumentBlock[]) => DocumentBlock[]) => void;
}

const KINDS: { kind: BlockKind; name: string }[] = [
  { kind: 'paragraph', name: 'Paragraph' },
  { kind: 'heading', name: 'Heading' },
  { kind: 'bullet', name: 'Bulleted list' },
  { kind: 'numbered', name: 'Numbered list' },
];

function kindMark(kind: BlockKind, block: DocumentBlock | undefined): string {
  if (kind === 'heading') return block?.type === 'heading' ? `H${block.level}` : 'H';
  if (kind === 'paragraph') return 'P';
  if (kind === 'bullet') return '•';
  return '1.';
}

function kindOn(block: DocumentBlock | undefined, kind: BlockKind): boolean {
  if (!block) return false;
  if (kind === 'paragraph') return block.type === 'paragraph';
  if (kind === 'heading') return block.type === 'heading';
  if (kind === 'bullet') return block.type === 'list' && !block.ordered;
  return block.type === 'list' && block.ordered;
}

export function DraftDocument({ blocks, locked, onChange }: DraftDocumentProps) {
  const { colors: c } = useTheme();
  const [focus, setFocus] = useState(0);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        fill: { flex: 1 },
        plaque: {
          alignSelf: 'flex-start',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 2,
          marginBottom: 8,
          padding: 4,
          borderWidth: 1,
          borderRadius: 12,
          borderColor: c.border,
          backgroundColor: c.raised,
        },
        plaqueButton: {
          minWidth: 36,
          height: 32,
          paddingHorizontal: 8,
          borderRadius: 8,
          alignItems: 'center',
          justifyContent: 'center',
        },
        plaqueLabel: { fontSize: 14, fontWeight: '700', color: c.text },
        paper: {
          marginBottom: 8,
          paddingHorizontal: 8,
          paddingVertical: 12,
          borderRadius: 16,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.border,
          gap: 2,
        },
        block: { borderLeftWidth: 2, borderLeftColor: 'transparent', paddingLeft: 8, paddingVertical: 2 },
        blockOn: { borderLeftColor: c.info },
        input: {
          color: c.text,
          paddingVertical: 2,
          paddingHorizontal: 0,
          borderWidth: 0,
          backgroundColor: 'transparent',
          outlineWidth: 0,
        },
        h1: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
        h2: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
        h3: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
        paragraph: { fontSize: 16, lineHeight: 24, minHeight: 28 },
        listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
        marker: { width: 24, paddingTop: 4, fontSize: 16, lineHeight: 24, color: c.muted },
        item: {
          flex: 1,
          fontSize: 16,
          lineHeight: 24,
          color: c.text,
          paddingVertical: 2,
          borderWidth: 0,
          backgroundColor: 'transparent',
          outlineWidth: 0,
        },
        iconButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
        icon: { fontSize: 16, color: c.muted },
        table: { gap: 4, paddingVertical: 4 },
        tableRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
        cell: {
          flex: 1,
          minWidth: 0,
          minHeight: 36,
          paddingHorizontal: 8,
          paddingVertical: 6,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 8,
          color: c.text,
          fontSize: 14,
        },
        headerCell: { fontWeight: '700', backgroundColor: c.raised },
        addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8, paddingLeft: 10 },
        addButton: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
        addLabel: { fontSize: 13, fontWeight: '600', color: c.info },
      }),
    [c],
  );
  const index = blocks.length ? Math.min(focus, blocks.length - 1) : 0;
  const current = blocks[index];
  const choose = useCallback(
    (kind: BlockKind) => {
      onChange((currentBlocks) => {
        const at = currentBlocks.length ? Math.min(focus, currentBlocks.length - 1) : 0;
        const block = currentBlocks[at];
        if (!block) return [setBlockKind(blankParagraph(), kind)];
        return replaceBlock(currentBlocks, at, setBlockKind(block, kind));
      });
    },
    [focus, onChange],
  );
  const edit = useCallback(
    (at: number, next: (block: DocumentBlock) => DocumentBlock) => {
      onChange((currentBlocks) => {
        const block = currentBlocks[at];
        if (!block) return currentBlocks;
        return replaceBlock(currentBlocks, at, next(block));
      });
    },
    [onChange],
  );
  const add = useCallback(
    (block: DocumentBlock) => {
      onChange((currentBlocks) => appendBlock(currentBlocks, block));
      setFocus(blocks.length);
    },
    [blocks.length, onChange],
  );
  const remove = useCallback(() => {
    onChange((currentBlocks) => removeBlockAt(currentBlocks, index));
    setFocus(Math.max(0, index - 1));
  }, [index, onChange]);

  return (
    <View style={styles.fill}>
      {!locked && (
        <View style={styles.plaque}>
          {KINDS.map((item) => {
            const on = kindOn(current, item.kind);
            return (
              <Pressable
                key={item.kind}
                accessibilityRole="button"
                accessibilityLabel={item.name}
                onPress={() => choose(item.kind)}
                style={({ hovered, pressed }) => [
                  styles.plaqueButton,
                  { backgroundColor: on || hovered || pressed ? c.hover : 'transparent' },
                ]}
              >
                <Text style={styles.plaqueLabel}>{kindMark(item.kind, current)}</Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove block"
            onPress={remove}
            style={({ hovered, pressed }) => [
              styles.plaqueButton,
              { backgroundColor: hovered || pressed ? c.hover : 'transparent' },
            ]}
          >
            <Text style={styles.plaqueLabel}>×</Text>
          </Pressable>
        </View>
      )}
      <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled">
        <View style={styles.paper}>
          {blocks.map((block, blockIndex) => {
            const on = blockIndex === index;
            const frame = [styles.block, on && !locked ? styles.blockOn : null];
            if (block.type === 'heading') {
              const heading = block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3;
              return (
                <View key={`${blockIndex}-heading`} style={frame}>
                  <TextInput
                    accessibilityLabel="Heading text"
                    value={block.text}
                    editable={!locked}
                    maxLength={300}
                    onFocus={() => setFocus(blockIndex)}
                    onChangeText={(text) => edit(blockIndex, (item) => patchBlockText(item, text))}
                    style={[styles.input, heading]}
                  />
                </View>
              );
            }
            if (block.type === 'paragraph') {
              return (
                <View key={`${blockIndex}-paragraph`} style={frame}>
                  <TextInput
                    accessibilityLabel="Paragraph text"
                    value={block.text}
                    editable={!locked}
                    multiline
                    maxLength={4000}
                    textAlignVertical="top"
                    onFocus={() => setFocus(blockIndex)}
                    onChangeText={(text) => edit(blockIndex, (item) => patchBlockText(item, text))}
                    style={[styles.input, styles.paragraph]}
                  />
                </View>
              );
            }
            if (block.type === 'list') {
              return (
                <View key={`${blockIndex}-list`} style={frame}>
                  {block.items.map((item, itemIndex) => (
                    <View key={itemIndex} style={styles.listRow}>
                      <Text translate={false} style={styles.marker}>
                        {block.ordered ? `${itemIndex + 1}.` : '•'}
                      </Text>
                      <TextInput
                        accessibilityLabel="List item"
                        value={item}
                        editable={!locked}
                        maxLength={1000}
                        onFocus={() => setFocus(blockIndex)}
                        onChangeText={(text) =>
                          edit(blockIndex, (currentBlock) => patchListItem(currentBlock, itemIndex, text))
                        }
                        onSubmitEditing={() =>
                          edit(blockIndex, (currentBlock) => addListItem(currentBlock, itemIndex))
                        }
                        blurOnSubmit={false}
                        style={styles.item}
                      />
                      {!locked && (block.items.length > 1 || item !== '') && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Remove list item"
                          onPress={() =>
                            edit(blockIndex, (currentBlock) => removeListItem(currentBlock, itemIndex))
                          }
                          style={styles.iconButton}
                        >
                          <Text style={styles.icon}>×</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
                  {!locked && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Add list item"
                      onPress={() =>
                        edit(blockIndex, (currentBlock) =>
                          currentBlock.type === 'list'
                            ? addListItem(currentBlock, currentBlock.items.length - 1)
                            : currentBlock,
                        )
                      }
                      style={styles.addButton}
                    >
                      <Text style={styles.addLabel}>Add item</Text>
                    </Pressable>
                  )}
                </View>
              );
            }
            return (
              <View key={`${blockIndex}-table`} style={frame}>
                <View style={styles.table}>
                  <View style={styles.tableRow}>
                    {block.header.map((cell, column) => (
                      <TextInput
                        key={`header-${column}`}
                        accessibilityLabel="Table header"
                        value={cell}
                        editable={!locked}
                        maxLength={300}
                        onFocus={() => setFocus(blockIndex)}
                        onChangeText={(text) =>
                          edit(blockIndex, (currentBlock) => patchTableCell(currentBlock, -1, column, text))
                        }
                        style={[styles.cell, styles.headerCell]}
                      />
                    ))}
                    {!locked && block.rows.length > 1 && <View style={styles.iconButton} />}
                  </View>
                  {block.rows.map((_, rowIndex) => {
                    const cells = tableRow(block, rowIndex);
                    return (
                      <View key={rowIndex} style={styles.tableRow}>
                        {cells.map((cell, column) => (
                          <TextInput
                            key={column}
                            accessibilityLabel="Table cell"
                            value={cell}
                            editable={!locked}
                            maxLength={300}
                            onFocus={() => setFocus(blockIndex)}
                            onChangeText={(text) =>
                              edit(blockIndex, (currentBlock) =>
                                patchTableCell(currentBlock, rowIndex, column, text),
                              )
                            }
                            style={styles.cell}
                          />
                        ))}
                        {!locked && block.rows.length > 1 && (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Remove table row"
                            onPress={() =>
                              edit(blockIndex, (currentBlock) => removeTableRow(currentBlock, rowIndex))
                            }
                            style={styles.iconButton}
                          >
                            <Text style={styles.icon}>×</Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })}
                  {!locked && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Add table row"
                      onPress={() => edit(blockIndex, (currentBlock) => addTableRow(currentBlock))}
                      style={styles.addButton}
                    >
                      <Text style={styles.addLabel}>Add row</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
          {!locked && (
            <View style={styles.addRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add paragraph"
                onPress={() => add(blankParagraph())}
                style={styles.addButton}
              >
                <Text style={styles.addLabel}>Add paragraph</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add table"
                onPress={() => add(blankTable())}
                style={styles.addButton}
              >
                <Text style={styles.addLabel}>Add table</Text>
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
