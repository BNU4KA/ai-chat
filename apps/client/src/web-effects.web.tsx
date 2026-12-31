import { createElement } from 'react';

const css = `
@media (prefers-reduced-motion: no-preference) {
  @keyframes photo-open { from { opacity: 0; } to { opacity: 1; } }
  [data-testid="photo-viewer"] { animation: photo-open 160ms ease-out; }
}
@keyframes chatgpt-spin {
  to { transform: rotate(360deg); }
}
@keyframes answering-spark {
  0%, 100% { transform: rotate(0deg) scale(0.9); opacity: 0.85; }
  38% { transform: rotate(72deg) scale(1.12); opacity: 1; }
  62% { transform: rotate(188deg) scale(0.74); opacity: 0.5; }
  84% { transform: rotate(300deg) scale(1.04); opacity: 1; }
}
@keyframes answering-glint {
  0%, 30%, 100% { opacity: 0; transform: scale(0.4); }
  48% { opacity: 1; transform: scale(1); }
  62% { opacity: 0; transform: scale(0.5); }
}
@keyframes chatgpt-dot-pulse {
  0%, 100% { transform: scale(1); opacity: 0.85; }
  50% { transform: scale(1.28); opacity: 1; }
}
@keyframes brain-pulse {
  0%, 35%, 87%, 100% { transform: scale(1); opacity: 0.7; }
  59% { transform: scale(1.12); opacity: 1; }
}
@keyframes reply-sweep {
  from { background-position: 100% 0; }
  85%, to { background-position: 0% 0; }
}
@keyframes chatgpt-panel-enter {
  from { opacity: 0; transform: translateY(6px) scale(0.982); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes chatgpt-menu-enter {
  from { opacity: 0; transform: translateY(-4px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes chatgpt-tooltip-enter {
  from { opacity: 0; transform: translateY(2px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes chatgpt-skeleton-sweep {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
@keyframes ai-chat-name-shimmer {
  0% { background-position: 0% 50%; }
  100% { background-position: 200% 50%; }
}
@keyframes ai-chat-photo-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
@keyframes chatgpt-tail-in {
  from { opacity: 0.56; }
  to { opacity: 1; }
}
@keyframes kawasaki-go {
  0% { transform: scale(1) rotate(0deg); color: #39ff14; text-shadow: 0 0 10px #39ff14; }
  18% { transform: scale(1.18) rotate(-8deg) skewX(-12deg); color: #39ff14; text-shadow: 0 0 18px #39ff14; }
  42% { transform: scale(1.24) rotate(368deg) skewX(8deg); color: #00f5d4; text-shadow: 0 0 22px #00f5d4; }
  65% { transform: scale(1.12) translateX(8px) rotate(356deg); color: #fee440; text-shadow: 0 0 16px #fee440; }
  82% { transform: scale(1.06) translateX(-4px) rotate(362deg); color: #39ff14; }
  100% { transform: scale(1) rotate(360deg); }
}
@keyframes kawasaki-particle {
  0% { opacity: 1; transform: translate(0, 0) scale(0.7) rotate(0deg); }
  100% { opacity: 0; transform: translate(var(--kx, 36px), var(--ky, -34px)) scale(1.35) rotate(220deg); }
}

html, body, #root {
  height: var(--app-height, 100dvh);
  overflow: hidden;
}
body {
  position: fixed;
  top: var(--app-top, 0px);
  left: 0;
  right: 0;
  width: 100%;
}

* {
  scrollbar-width: thin;
  scrollbar-color: rgba(142, 142, 142, 0.25) transparent;
}
*::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
*::-webkit-scrollbar-track {
  background: transparent;
}
*::-webkit-scrollbar-thumb {
  background: rgba(142, 142, 142, 0.25);
  border-radius: 9999px;
}
*::-webkit-scrollbar-thumb:hover {
  background: rgba(142, 142, 142, 0.45);
}

@keyframes chat-message-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: no-preference) {
  [data-arrival="sent"] {
    animation: chat-message-in 210ms cubic-bezier(0.2, 0, 0, 1);
  }
  [data-arrival="reply"] {
    animation: chat-message-in 180ms 40ms cubic-bezier(0.2, 0, 0, 1) backwards;
  }
  [data-testid="jump-latest"], [data-testid="chat-home"], [data-testid="workspace-content"] {
    animation: chat-message-in 160ms ease-out;
  }
}
[data-testid="chat-thread-scroll"] {
  /* Chat controls following the stream and pausing for focused widgets. */
  overflow-anchor: none;
  overscroll-behavior-y: contain;
}
[data-testid="composer-frame"] {
  interpolate-size: allow-keywords;
  transition: height 180ms cubic-bezier(0.2, 0, 0, 1), padding 160ms ease,
    border-radius 160ms ease, box-shadow 180ms ease, border-color 180ms ease;
}
[data-testid="composer-frame"] textarea,
[data-testid="composer-frame"] textarea:focus,
[data-testid="composer-frame"] textarea:focus-visible {
  outline: none !important;
  outline-width: 0 !important;
  outline-style: none !important;
  box-shadow: none !important;
  border: 0 !important;
}

[data-testid="dialog-panel"] input:focus,
[data-testid="dialog-panel"] input:focus-visible,
[data-testid="dialog-header"] input:focus,
[data-testid="dialog-header"] input:focus-visible,
[data-testid="model-popover"] input:focus,
[data-testid="model-popover"] input:focus-visible {
  outline: 2px solid rgba(142, 142, 142, 0.65);
  outline-offset: -2px;
}

[data-testid="dialog-header"] {
  position: relative;
  z-index: 2;
}

[data-testid="model-popover"] input {
  position: relative;
  z-index: 2;
}

[data-testid="effort-trigger"], [data-testid="effort-track"] {
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
  cursor: pointer;
}
[role="button"]:focus-visible, [role="radio"]:focus-visible, [role="switch"]:focus-visible, [role="menuitem"]:focus-visible {
  outline: 2px solid #0285ff;
  outline-offset: -2px;
}
button, [role="button"], [role="menuitem"], [role="radio"], [role="switch"] {
  transition: opacity 140ms ease, transform 120ms ease, background-color 140ms ease;
}
@media (prefers-reduced-motion:no-preference) {
  button:not(:disabled):active, [role="button"]:not([aria-disabled="true"]):active {
    transform: scale(0.97);
  }
}

[data-testid="effort-hold"] {
  animation: chatgpt-panel-enter 170ms cubic-bezier(0.16, 1, 0.3, 1);
}
[data-testid="popover-menu"]:not([aria-modal="true"] *),
[data-testid="model-popover"] {
  animation: chatgpt-menu-enter 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
[data-testid="action-tooltip"] {
  animation: chatgpt-tooltip-enter 110ms ease-out;
}
[data-testid="chatgpt-thinking-dot"],
[data-testid="streaming-cursor"] {
  animation: chatgpt-dot-pulse 1.2s ease-in-out infinite;
}
@media (prefers-reduced-motion: no-preference) and (forced-colors: none) {
  [data-testid="tool-activity-icon"],
  [data-testid="thinking-brain"] {
    animation: brain-pulse 1.8s ease-in-out infinite;
  }
  @supports (background-clip: text) {
    [data-testid="tool-activity-text"],
    [data-testid="reply-activity"] {
      background-image: linear-gradient(105deg, currentColor 38%, var(--activity-ink, currentColor) 50%, currentColor 62%);
      background-size: 300% 100%;
      background-clip: text;
      -webkit-text-fill-color: transparent;
      animation: reply-sweep 1.8s linear infinite;
    }
  }
}
[data-testid="chatgpt-spinner-ring"] {
  animation: chatgpt-spin 0.8s linear infinite;
}
[data-testid="answering-spark"] {
  transform-origin: center;
  animation: answering-spark 1.35s cubic-bezier(0.45, 0.05, 0.2, 1) infinite;
}
[data-testid="answering-glint"] {
  transform-origin: center;
  animation: answering-glint 1.35s ease-in-out infinite;
}
[data-testid="thinking-skeleton-line"] {
  background-size: 200% 100%;
  animation: chatgpt-skeleton-sweep 1.6s ease-in-out infinite;
}
[data-testid="streaming-tail"] {
  animation: chatgpt-tail-in 145ms ease-out;
}
[data-testid="kawasaki-party"] {
  animation: kawasaki-go 950ms cubic-bezier(0.22, 1, 0.36, 1);
}
[data-testid="kawasaki-particle"] {
  animation: kawasaki-particle 850ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

/* Keep the width transition in the same cascade as reduced motion and visibility. */
@media (prefers-reduced-motion: no-preference) {
  [data-testid="conversation-sidebar"] {
    transition: width 220ms cubic-bezier(0.2, 0, 0, 1);
  }
}
:is([data-testid="conversation-sidebar"], [data-testid="conversation-drawer"]) [role="button"],
[data-testid="sidebar-chat-row"] {
  transition: background-color 150ms ease;
}
@media (hover: hover) {
  [data-testid="sidebar-chat-row"][data-active="false"]:hover {
    background-color: var(--sidebar-hover);
  }
}
[data-testid="sidebar-chat-row"] [data-testid="sidebar-row-more"] {
  opacity: 0;
  transition: opacity 120ms ease, background-color 150ms ease;
}
[data-testid="sidebar-chat-row"]:hover [data-testid="sidebar-row-more"],
[data-testid="sidebar-chat-row"]:focus-within [data-testid="sidebar-row-more"],
[data-testid="sidebar-chat-row"][data-active="true"] [data-testid="sidebar-row-more"] {
  opacity: 1;
}

[data-testid="chat-message"] [data-testid="user-message-actions"] {
  opacity: 0;
  transition: opacity 140ms ease;
}
[data-testid="chat-message"]:hover [data-testid="user-message-actions"],
[data-testid="chat-message"]:focus-within [data-testid="user-message-actions"] {
  opacity: 1;
}

@media (hover: none) {
  [data-testid="sidebar-chat-row"] [data-testid="sidebar-row-more"],
  [data-testid="chat-message"] [data-testid="user-message-actions"] {
    opacity: 0.85;
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    scroll-behavior: auto !important;
  }
}
:root[data-motion-hidden] *, :root[data-motion-hidden] *::before, :root[data-motion-hidden] *::after {
  animation-play-state: paused !important;
  transition-duration: 0s !important;
}
`;

export function WebEffects() {
  return createElement('style', { 'data-ai-chat-effects': 'true' }, css);
}
