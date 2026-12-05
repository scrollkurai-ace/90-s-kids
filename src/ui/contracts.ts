import type { IAudioEngine, IStorageService } from '../engine/types';
import type { MatchSnapshot, RivalAvatarPalette } from '../games/goli/types';

export interface GoliOverlayCallbacks {
  onRestart: () => void;
  onBackToMap: () => void;
  onToggleMute: () => void;
  onOpenLocker: () => void;
  onNextRival: () => void;
  onStartEndless: () => void;
  onDismissIntro: () => void;
}

export interface IGoliOverlays {
  updateSnapshot(snapshot: MatchSnapshot, muted: boolean): void;
  showQuip(
    speaker: 'rival' | 'announcer',
    title: string,
    text: string,
    avatarPalette?: RivalAvatarPalette,
    autoHideMs?: number,
  ): void;
  hideQuip(): void;
  showMatchEnd(snapshot: MatchSnapshot, hasNextRival: boolean): void;
  hideMatchEnd(): void;
  openDailyShare(params: {
    shareText: string;
    streak: number;
    bestStreak: number;
    dateKey: string;
    shotsUsed: number;
    maxShots: number;
  }): void;
  destroy(): void;
}

export type GoliOverlayFactory = (
  container: HTMLElement,
  callbacks: GoliOverlayCallbacks,
  audio: IAudioEngine,
  storage: IStorageService,
) => IGoliOverlays;
