import type { RivalAvatarPalette } from '../games/goli/types';

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderRivalAvatarSvg(
  palette: RivalAvatarPalette,
  order = 1,
  className = '',
): string {
  const { skin, hair, shirt, accent } = palette;
  const cls = className ? ` class="${escapeHtml(className)}"` : '';

  let accessory = '';
  if (order === 1) {
    // Sideways gully cap
    accessory = `
      <rect x="4" y="1" width="8" height="2" fill="${accent}"/>
      <rect x="3" y="3" width="11" height="1" fill="${accent}"/>
    `;
  } else if (order === 2) {
    // Twin braids + ribbon bow
    accessory = `
      <rect x="3" y="4" width="1" height="7" fill="${hair}"/>
      <rect x="12" y="4" width="1" height="7" fill="${hair}"/>
      <rect x="3" y="3" width="2" height="1" fill="${accent}"/>
      <rect x="11" y="3" width="2" height="1" fill="${accent}"/>
    `;
  } else if (order === 3) {
    // Street headband
    accessory = `
      <rect x="4" y="4" width="8" height="1" fill="${accent}"/>
      <rect x="12" y="4" width="2" height="2" fill="${accent}"/>
    `;
  } else if (order === 4) {
    // Cool pixel shades
    accessory = `
      <rect x="5" y="6" width="2" height="2" fill="#170d1b"/>
      <rect x="9" y="6" width="2" height="2" fill="#170d1b"/>
      <rect x="7" y="6" width="2" height="1" fill="#170d1b"/>
      <rect x="5" y="6" width="1" height="1" fill="${accent}"/>
      <rect x="9" y="6" width="1" height="1" fill="${accent}"/>
    `;
  } else {
    // Boss #5 pompadour + shades + gold chain
    accessory = `
      <rect x="4" y="1" width="8" height="2" fill="${hair}"/>
      <rect x="5" y="6" width="2" height="2" fill="#170d1b"/>
      <rect x="9" y="6" width="2" height="2" fill="#170d1b"/>
      <rect x="7" y="6" width="2" height="1" fill="${accent}"/>
      <rect x="6" y="12" width="4" height="1" fill="${accent}"/>
      <rect x="7" y="13" width="2" height="1" fill="${accent}"/>
    `;
  }

  return `<svg${cls} viewBox="0 0 16 16" width="100%" height="100%" shape-rendering="crispEdges" aria-hidden="true">
    <rect width="16" height="16" fill="#211326"/>
    <rect x="2" y="12" width="12" height="4" fill="${shirt}"/>
    <rect x="6" y="11" width="4" height="2" fill="${skin}"/>
    <rect x="4" y="4" width="8" height="7" fill="${skin}"/>
    <rect x="4" y="2" width="8" height="3" fill="${hair}"/>
    <rect x="3" y="4" width="1" height="3" fill="${hair}"/>
    <rect x="12" y="4" width="1" height="3" fill="${hair}"/>
    <rect x="5" y="6" width="1" height="2" fill="#170d1b"/>
    <rect x="10" y="6" width="1" height="2" fill="#170d1b"/>
    <rect x="6" y="9" width="4" height="1" fill="#7a3228"/>
    ${accessory}
  </svg>`;
}

export function renderAnnouncerBadgeSvg(): string {
  return `<svg viewBox="0 0 16 16" width="100%" height="100%" shape-rendering="crispEdges" aria-hidden="true">
    <rect width="16" height="16" fill="#2a1b2e"/>
    <rect x="7" y="1" width="2" height="3" fill="#ffe2a6"/>
    <rect x="5" y="4" width="6" height="2" fill="#f5b971"/>
    <rect x="2" y="6" width="12" height="3" fill="#ffe2a6"/>
    <rect x="4" y="9" width="8" height="2" fill="#f5b971"/>
    <rect x="3" y="11" width="4" height="3" fill="#d96b43"/>
    <rect x="9" y="11" width="4" height="3" fill="#d96b43"/>
  </svg>`;
}

export interface ShowQuipOptions {
  speaker: 'rival' | 'announcer';
  title: string;
  text: string;
  avatarPalette?: RivalAvatarPalette;
  rivalOrder?: number;
  autoHideMs?: number;
  showTapHint?: boolean;
}

export class ComicDialogue {
  private readonly wrap: HTMLDivElement;
  private hideTimer: number | null = null;
  private onTap?: () => void;

  constructor(parent: HTMLElement, onTap?: () => void) {
    this.onTap = onTap;
    this.wrap = document.createElement('div');
    this.wrap.className = 'comic-dialogue-wrap';
    this.wrap.style.display = 'none';
    parent.appendChild(this.wrap);
  }

  public setOnTap(onTap: () => void): void {
    this.onTap = onTap;
  }

  public show(opts: ShowQuipOptions): void {
    this.clearTimer();
    const isAnnouncer = opts.speaker === 'announcer';
    const avatarHtml =
      opts.speaker === 'rival' && opts.avatarPalette
        ? renderRivalAvatarSvg(opts.avatarPalette, opts.rivalOrder ?? 1)
        : renderAnnouncerBadgeSvg();

    const hintHtml = opts.showTapHint
      ? '<span class="comic-tap-hint">TAP TO CONTINUE</span>'
      : '';

    this.wrap.innerHTML = `
      <button type="button" class="comic-bubble ${isAnnouncer ? 'comic-bubble--announcer' : ''}" data-testid="comic-dialogue">
        <div class="comic-avatar">${avatarHtml}</div>
        <div class="comic-copy">
          <span class="comic-speaker">${escapeHtml(opts.title)}</span>
          <span class="comic-text">${escapeHtml(opts.text)}</span>
          ${hintHtml}
        </div>
      </button>
    `;
    this.wrap.style.display = 'flex';

    const btn = this.wrap.querySelector('button');
    if (btn) {
      btn.addEventListener('click', () => {
        this.onTap?.();
      });
    }

    if (opts.autoHideMs && opts.autoHideMs > 0) {
      this.hideTimer = window.setTimeout(() => {
        this.hide();
      }, opts.autoHideMs);
    }
  }

  public hide(): void {
    this.clearTimer();
    this.wrap.style.display = 'none';
    this.wrap.innerHTML = '';
  }

  public destroy(): void {
    this.clearTimer();
    this.wrap.remove();
  }

  private clearTimer(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
