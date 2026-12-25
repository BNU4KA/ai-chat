import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Platform, StyleSheet, View } from 'react-native';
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
import { DraftControl, DraftIcon, DraftInput } from './draft-controls';
import { Pressable, Text } from './locale-ui';
import { useTheme } from './theme';

interface DraftDocumentProps {
  title: string;
  onTitle: (value: string) => void;
  undo?: () => void;
  redo?: () => void;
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

function kindOn(block: DocumentBlock | undefined, kind: BlockKind): boolean {
  if (!block) return false;
  if (kind === 'paragraph') return block.type === 'paragraph';
  if (kind === 'heading') return block.type === 'heading';
  if (kind === 'bullet') return block.type === 'list' && !block.ordered;
  return block.type === 'list' && block.ordered;
}

export function DraftDocument({ title, onTitle, undo, redo, blocks, locked, onChange }: DraftDocumentProps) {
  const { colors: c } = useTheme();
  const [focus, setFocus] = useState(0);
  const [width, setWidth] = useState(390);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const compact = width < 520;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        fill: { flex: 1 },
        toolbar: {
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
          paddingHorizontal: compact ? 4 : 16, paddingVertical: 4, gap: compact ? 0 : 4,
          borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border,
        },
        divider: { width: 1, height: 18, backgroundColor: c.border, marginHorizontal: compact ? 4 : 8 },
        paper: {
          alignSelf: 'center', width: '100%', maxWidth: 760,
          paddingHorizontal: compact ? 21 : 46, paddingTop: compact ? 22 : 36,
          paddingBottom: 80, gap: 10,
        },
        title: {
          fontSize: compact ? 27 : 32, fontWeight: '700', lineHeight: compact ? 34 : 40,
          letterSpacing: -0.75, marginBottom: 10,
        },
        block: { position: 'relative' },
        cursor: { position: 'absolute', top: 4, bottom: 4, width: 2, left: -11, borderRadius: 2, backgroundColor: c.info },
        input: {
          color: c.text,
          paddingVertical: 2,
          paddingHorizontal: 0,
          borderWidth: 0,
          backgroundColor: 'transparent',
          outlineWidth: 0,
        },
        h1: { fontSize: 22, lineHeight: 29, fontWeight: '700', marginTop: 6 },
        h2: { fontSize: 19, lineHeight: 26, fontWeight: '600', marginTop: 6 },
        h3: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
        paragraph: { fontSize: 16, lineHeight: 26, minHeight: 30 },
        listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
        marker: { minWidth: 16, textAlign: 'center', paddingTop: 2, fontSize: 16, lineHeight: 24, color: c.muted },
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
        iconButton: { alignSelf: 'center', width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
        icon: { fontSize: 16, color: c.muted },
        table: { gap: 4, paddingVertical: 4, flexGrow: 1 },
        tableRow: { flexDirection: 'row', alignItems: 'stretch', gap: 4 },
        cell: {
          flex: 1,
          minWidth: 0,
          outlineWidth: 0,
          minHeight: 36,
          paddingHorizontal: 7,
          paddingVertical: 7,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 8,
          color: c.text,
          fontSize: Platform.OS === 'web' ? 16 : 14,
        },
        headerCell: { fontWeight: '700', backgroundColor: c.raised },
        addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6, paddingTop: 10,
          borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border },
        addButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 40, paddingHorizontal: 4 },
        addLabel: { fontSize: 14, fontWeight: '500', color: c.muted },
      }),
    [c, compact],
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
      requestAnimationFrame(() => scroll.current?.scrollToEnd());
    },
    [blocks.length, onChange],
  );
  const remove = useCallback(() => {
    onChange((currentBlocks) => removeBlockAt(currentBlocks, index));
    setFocus(Math.max(0, index - 1));
  }, [index, onChange]);

  return (
    <View style={styles.fill} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {!locked && (
        <View style={styles.toolbar} testID="draft-toolbar">
          <DraftControl icon="undo" label="Undo" onPress={undo} />
          <DraftControl icon="redo" label="Redo" onPress={redo} />
          <View style={styles.divider} />
          {KINDS.map(({ kind, name }) => (
            <DraftControl key={kind} icon={kind} label={name} active={kindOn(current, kind)}
              onPress={focus < 0 ? undefined : () => choose(kind)} />
          ))}
          <View style={styles.divider} />
          <DraftControl icon="trash" label="Remove block" onPress={focus < 0 ? undefined : remove} />
        </View>
      )}
      <ScrollView ref={scroll} style={styles.fill} keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag" testID="draft-scroll">
        <View style={styles.paper}>
          <DraftInput
            accessibilityLabel="Draft title"
            value={title}
            placeholder="Untitled document"
            placeholderTextColor={c.subtle}
            editable={!locked}
            onFocus={() => setFocus(-1)}
            maxLength={200}
            onChangeText={(text) => onTitle(text.replace(/[\r\n]+/g, ' '))}
            style={[styles.input, styles.title]}
          />
          {blocks.map((block, blockIndex) => {
            const on = blockIndex === index;
            const cursor = on && !locked ? <View style={styles.cursor} /> : null;
            if (block.type === 'heading') {
              const heading = block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3;
              return (
                <View key={`${blockIndex}-heading`} style={styles.block}>
                  {cursor}
                  <DraftInput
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
                <View key={`${blockIndex}-paragraph`} style={styles.block}>
                  {cursor}
                  <DraftInput
                    accessibilityLabel="Paragraph text"
                    value={block.text}
                    editable={!locked}
                    maxLength={4000}
                    onFocus={() => setFocus(blockIndex)}
                    onChangeText={(text) => edit(blockIndex, (item) => patchBlockText(item, text))}
                    style={[styles.input, styles.paragraph]}
                  />
                </View>
              );
            }
            if (block.type === 'list') {
              return (
                <View key={`${blockIndex}-list`} style={styles.block}>
                  {cursor}
                  {block.items.map((item, itemIndex) => (
                    <View key={itemIndex} style={styles.listRow}>
                      <Text translate={false} style={styles.marker}>
                        {block.ordered ? `${itemIndex + 1}.` : '•'}
                      </Text>
                      <DraftInput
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
                        submitBehavior="submit"
                        style={[styles.item, { minWidth: 0 }]}
                      />
                      {on && !locked && (block.items.length > 1 || item !== '') && (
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
                  {on && !locked && (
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
              <View key={`${blockIndex}-table`} style={styles.block}>
                  {cursor}
                <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
                <View style={[styles.table, {
                  width: Math.max(Math.min(width, 760) - (compact ? 42 : 92),
                    block.header.length * 96 + (on && !locked && block.rows.length > 1 ? 32 : 0)),
                }]}>
                  <View style={styles.tableRow}>
                    {block.header.map((cell, column) => (
                      <DraftInput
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
                    {on && !locked && block.rows.length > 1 && <View style={styles.iconButton} />}
                  </View>
                  {block.rows.map((_, rowIndex) => {
                    const cells = tableRow(block, rowIndex);
                    return (
                      <View key={rowIndex} style={styles.tableRow}>
                        {cells.map((cell, column) => (
                          <DraftInput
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
                        {on && !locked && block.rows.length > 1 && (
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
                  {on && !locked && (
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
                </ScrollView>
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
                <DraftIcon icon="plus" color={c.muted} size={16} />
                <Text style={styles.addLabel}>Add paragraph</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add table"
                onPress={() => add(blankTable())}
                style={styles.addButton}
              >
                <DraftIcon icon="table" color={c.muted} size={16} />
                <Text style={styles.addLabel}>Add table</Text>
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
