import { ui } from './ui-tokens';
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
        boxSizing: 'border-box',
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
              ? 'rgba(13, 13, 13, 0.32)'
              : 'rgba(13, 13, 13, 0.1)',
        borderRadius: compact ? ui.radius.sheet : ui.radius.bubble,
        height: compact ? 52 : 'auto',
        minHeight: 52,
        backgroundColor: c.composer,
        paddingLeft: compact ? 7 : 12,
        paddingRight: compact ? 7 : 12,
        paddingTop: compact ? 7 : 10,
        paddingBottom: compact ? 7 : 10,
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 0 : 6,
        justifyContent: 'center',
        boxShadow: isDark
          ? 'inset 0 0 1px 0 rgba(255, 255, 255, 0.12), 0 4px 24px rgba(0, 0, 0, 0.32)'
          : ui.floatingShadow,
      }}
    >
      {children}
    </div>
  );
}
