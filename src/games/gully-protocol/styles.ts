export const PROTOCOL_STYLE_ID = 'gully-protocol-styles';

export const PROTOCOL_SCOPED_CSS = `
.gully-protocol-root {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  background: #121214;
  color: #fafafa;
  font-family: 'Courier New', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  overflow: hidden;
  box-sizing: border-box;
}

.gully-protocol-root *,
.gully-protocol-root *::before,
.gully-protocol-root *::after {
  box-sizing: border-box;
}

.gully-protocol-root .gp-hud-bar {
  width: 100%;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: #18181b;
  border-bottom: 2px solid #27272a;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.04em;
  z-index: 3;
}

.gully-protocol-root .gp-hud-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.gully-protocol-root .gp-hud-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 4px;
  background: #121214;
  border: 1px solid #3f3f46;
  color: #fafafa;
  white-space: nowrap;
}

.gully-protocol-root .gp-hud-pill--stage {
  border-color: rgba(250, 204, 21, 0.55);
  color: #facc15;
}

.gully-protocol-root .gp-hud-pill--hearts {
  color: #f87171;
  letter-spacing: 0.1em;
}

.gully-protocol-root .gp-hud-pill--score {
  color: #facc15;
}

.gully-protocol-root .gp-hud-pill--timer {
  color: #d4d4d8;
  font-variant-numeric: tabular-nums;
}

.gully-protocol-root .gp-stage-area {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #121214;
  overflow: hidden;
  container-type: size;
}

.gully-protocol-root .gp-canvas-wrap {
  position: relative;
  width: min(100%, 100cqw, calc(100cqh * 16 / 9));
  height: min(100%, 100cqh, calc(100cqw * 9 / 16));
  aspect-ratio: 16 / 9;
  max-width: 100%;
  max-height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #121214;
  overflow: hidden;
}

.gully-protocol-root .gp-canvas-wrap canvas[data-testid='game-canvas'] {
  width: 100%;
  height: 100%;
  aspect-ratio: 16 / 9;
  display: block;
  object-fit: contain;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
  touch-action: none;
  cursor: crosshair;
}

.gully-protocol-root.gp-layout--portrait .gp-stage-area {
  flex: 0 0 auto;
  container-type: normal;
  padding: 6px 0;
}

.gully-protocol-root.gp-layout--portrait .gp-canvas-wrap {
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9;
}

.gully-protocol-root .gp-controls-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  touch-action: none;
  z-index: 4;
}

.gully-protocol-root.gp-layout--portrait .gp-controls-bar {
  position: static;
  width: 100%;
  flex: 1 1 auto;
  padding: 12px 14px 16px;
  background: #141417;
  border-top: 2px solid #27272a;
  align-items: center;
}

.gully-protocol-root.gp-layout--landscape .gp-controls-bar {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 10px;
  pointer-events: none;
}

.gully-protocol-root .gp-thumb-btn {
  pointer-events: auto;
  touch-action: none;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 108px;
  min-height: 52px;
  padding: 8px 14px;
  border-radius: 6px;
  border: 2px solid #121214;
  font-family: inherit;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
  transition: transform 60ms linear, opacity 120ms ease, filter 80ms linear;
}

.gully-protocol-root .gp-thumb-btn--jump {
  background: #facc15;
  color: #121214;
  box-shadow: 0 3px 0 #854d0e;
}

.gully-protocol-root .gp-thumb-btn--smash {
  background: #fb923c;
  color: #121214;
  box-shadow: 0 3px 0 #9a3412;
}

.gully-protocol-root.gp-layout--portrait .gp-thumb-btn {
  flex: 1 1 0;
  max-width: 170px;
  min-height: 62px;
  font-size: 14px;
}

.gully-protocol-root.gp-layout--landscape .gp-thumb-btn {
  opacity: 0.72;
  min-width: 92px;
  min-height: 44px;
  padding: 6px 12px;
  font-size: 12px;
}

.gully-protocol-root.gp-layout--landscape .gp-thumb-btn:hover,
.gully-protocol-root.gp-layout--landscape .gp-thumb-btn:active {
  opacity: 1;
}

.gully-protocol-root .gp-thumb-btn:active {
  transform: translateY(2px);
}

.gully-protocol-root .gp-thumb-sub {
  font-size: 10px;
  font-weight: 700;
  opacity: 0.8;
}

.gully-protocol-root .gp-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: rgba(12, 12, 14, 0.88);
  backdrop-filter: blur(4px);
}

.gully-protocol-root .gp-card {
  width: min(100%, 440px);
  max-height: 100%;
  overflow-y: auto;
  background: #18181b;
  border: 2px solid #facc15;
  border-radius: 8px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.78);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gully-protocol-root .gp-card--danger {
  border-color: #f87171;
}

.gully-protocol-root .gp-card-kicker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 800;
  color: #facc15;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.gully-protocol-root .gp-card-title {
  margin: 0;
  font-size: 18px;
  font-weight: 900;
  color: #fafafa;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.gully-protocol-root .gp-comic-panel {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  background: #121214;
  border: 1px solid #3f3f46;
  border-radius: 6px;
}

.gully-protocol-root .gp-comic-copy {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: #fef3c7;
}

.gully-protocol-root .gp-skip-hint {
  font-size: 10px;
  color: #a1a1aa;
  text-align: center;
  letter-spacing: 0.06em;
}

.gully-protocol-root .gp-stats-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gully-protocol-root .gp-stat-cell {
  background: #121214;
  border: 1px solid #27272a;
  border-radius: 5px;
  padding: 7px 9px;
}

.gully-protocol-root .gp-stat-label {
  font-size: 10px;
  color: #a1a1aa;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.gully-protocol-root .gp-stat-val {
  margin-top: 2px;
  font-size: 15px;
  font-weight: 900;
  color: #fafafa;
}

.gully-protocol-root .gp-reward-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: flex-start;
  padding: 4px 10px;
  border-radius: 4px;
  background: rgba(250, 204, 21, 0.16);
  border: 1px solid #facc15;
  color: #facc15;
  font-size: 12px;
  font-weight: 900;
}

.gully-protocol-root .gp-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gully-protocol-root .gp-actions-row {
  display: flex;
  gap: 8px;
}

.gully-protocol-root .gp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1 1 auto;
  min-height: 40px;
  padding: 8px 12px;
  border-radius: 5px;
  border: 2px solid #09090b;
  font-family: inherit;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
}

.gully-protocol-root .gp-btn--gold {
  background: #facc15;
  color: #121214;
  box-shadow: 0 3px 0 #854d0e;
}

.gully-protocol-root .gp-btn--orange {
  background: #fb923c;
  color: #121214;
  box-shadow: 0 3px 0 #9a3412;
}

.gully-protocol-root .gp-btn--dark {
  background: #27272a;
  color: #fafafa;
  border-color: #3f3f46;
  box-shadow: 0 3px 0 #09090b;
}

.gully-protocol-root .gp-btn:active {
  transform: translateY(2px);
}

.gully-protocol-root .gp-toast {
  font-size: 11px;
  font-weight: 800;
  color: #4ade80;
  text-align: center;
}

@media (max-width: 540px) {
  .gully-protocol-root .gp-hud-bar {
    padding: 5px 6px;
    font-size: 11px;
    gap: 4px;
  }

  .gully-protocol-root .gp-hud-pill {
    padding: 2px 6px;
  }
}
`;

let activeStyleMountCount = 0;
let mountedStyleEl: HTMLStyleElement | null = null;

export function mountProtocolStyles(fallbackRoot?: HTMLElement): () => void {
  activeStyleMountCount += 1;

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const existing =
      typeof document.getElementById === 'function'
        ? (document.getElementById(PROTOCOL_STYLE_ID) as HTMLStyleElement | null)
        : null;

    if (existing) {
      mountedStyleEl = existing;
    } else {
      const styleEl = document.createElement('style');
      if (styleEl) {
        styleEl.id = PROTOCOL_STYLE_ID;
        styleEl.textContent = PROTOCOL_SCOPED_CSS;
        const target = document.head ?? fallbackRoot;
        if (target && typeof target.appendChild === 'function') {
          target.appendChild(styleEl);
          mountedStyleEl = styleEl;
        }
      }
    }
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeStyleMountCount = Math.max(0, activeStyleMountCount - 1);
    if (activeStyleMountCount === 0) {
      if (mountedStyleEl && typeof mountedStyleEl.remove === 'function') {
        mountedStyleEl.remove();
      } else if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        document.getElementById(PROTOCOL_STYLE_ID)?.remove?.();
      }
      mountedStyleEl = null;
    }
  };
}
