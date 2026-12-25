export const ui = {
  radius: { row: 14, card: 20, bubble: 22, sheet: 26, pill: 999 },
  gap: { tiny: 4, small: 8, medium: 12, large: 16, section: 24, page: 32 },
  desktop: 1024,
  target: 44,
  icon: { secondary: 18, primary: 20 },
  motion: { feedback: 150, enter: 200, exit: 170 },
  type: { caption: 13, action: 14, label: 15, body: 16, title: 18 },
  blue: '#0285ff',
  floatingShadow: '0 2px 6px rgba(0,0,0,0.05), 0 8px 26px rgba(0,0,0,0.08)',
};

export const cardFrame = {
  borderWidth: 1,
  borderRadius: ui.radius.card,
  padding: ui.gap.large,
  gap: ui.gap.medium,
  minWidth: 0,
};

export const fileRow = {
  ...cardFrame,
  padding: ui.gap.small,
  alignSelf: 'flex-start',
  maxWidth: 400,
  minHeight: 72,
  flexDirection: 'row',
  alignItems: 'center',
} as const;
