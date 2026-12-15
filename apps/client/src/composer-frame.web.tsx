import { useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react';
import { filesFromDataTransfer } from './upload-allow';
import { useTheme } from './theme';

export function ComposerFrame({
  focused,
  compact = false,
  onDropFiles,
  children,
}: {
  focused: boolean;
  compact?: boolean;
  onDropFiles?: (files: File[]) => void;
  children: ReactNode;
}) {
  const { colors: c, isDark } = useTheme();
  const [dragging, setDragging] = useState(false);
  const active = focused || dragging;

  const onDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!onDropFiles) return;
    event.preventDefault();
    setDragging(true);
  };
  const onDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!onDropFiles) return;
    event.preventDefault();
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setDragging(false);
  };
  const onDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!onDropFiles) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!onDropFiles) return;
    event.preventDefault();
    setDragging(false);
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length) onDropFiles(files);
  };

  return (
    <div
      data-testid="composer-frame"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: isDark
          ? dragging
            ? 'rgba(255, 255, 255, 0.45)'
            : active
              ? 'rgba(255, 255, 255, 0.2)'
              : 'rgba(255, 255, 255, 0.08)'
          : dragging
            ? 'rgba(13, 13, 13, 0.4)'
            : active
              ? 'rgba(13, 13, 13, 0.22)'
              : 'rgba(13, 13, 13, 0.1)',
        borderRadius: 26,
        minHeight: compact ? 52 : undefined,
        backgroundColor: c.composer,
        paddingLeft: compact ? 10 : 14,
        paddingRight: compact ? 10 : 14,
        paddingTop: compact ? 7 : 10,
        paddingBottom: compact ? 7 : 10,
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 0 : 6,
        justifyContent: 'center',
        boxShadow: isDark
          ? 'inset 0 0 1px 0 rgba(255, 255, 255, 0.12), 0 4px 24px rgba(0, 0, 0, 0.22)'
          : '0 0 0 1px rgba(0, 0, 0, 0.03), 0 2px 8px rgba(0, 0, 0, 0.04), 0 8px 32px rgba(0, 0, 0, 0.04)',
      }}
    >
      {children}
    </div>
  );
}
