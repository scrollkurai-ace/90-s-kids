import type { IAudioEngine, IStorageService } from '../engine/types';
import type { MatchSnapshot, RivalAvatarPalette } from '../games/goli/types';
import type { GoliOverlayCallbacks, GoliOverlayFactory, IGoliOverlays } from './contracts';
import { ComicDialogue } from './ComicDialogue';
import { DailyShareModal } from './DailyShareModal';
import { HudOverlay } from './HudOverlay';
import { PostMatchModal } from './PostMatchModal';

function tagGameCanvas(container: HTMLElement): boolean {
  const canvas = container.querySelector('canvas');
  if (canvas) {
    if (!canvas.getAttribute('data-testid')) {
      canvas.setAttribute('data-testid', 'game-canvas');
    }
    return true;
  }
  return false;
}

export const createGoliOverlays: GoliOverlayFactory = (
  container: HTMLElement,
  callbacks: GoliOverlayCallbacks,
  audio: IAudioEngine,
  storage: IStorageService,
): IGoliOverlays => {
  let latestSnapshot: MatchSnapshot | null = null;

  const hud = new HudOverlay(container, callbacks, storage);
  const comic = new ComicDialogue(container, () => {
    if (latestSnapshot?.phase === 'intro') {
      audio.playUiTap();
      callbacks.onDismissIntro();
    } else {
      comic.hide();
    }
  });
  const dailyShare = new DailyShareModal(container, audio);
  const postMatch = new PostMatchModal(container, callbacks, audio, storage, {
    onShareDaily: (snapshot) => {
      const save = storage.load();
      if (snapshot.mode === 'endless') {
        dailyShare.open({
          mode: 'endless',
          shareText: snapshot.endlessShareText ?? '',
          streak: snapshot.endlessStreak ?? 0,
          bestStreak: save.bestEndlessStreak,
          dateKey: 'ENDLESS',
          shotsUsed: snapshot.playerShots,
          maxShots: snapshot.playerShots,
        });
        return;
      }
      dailyShare.open({
        mode: 'daily',
        shareText: snapshot.dailyShareText ?? '',
        streak: save.daily.streak,
        bestStreak: save.daily.bestStreak,
        dateKey: snapshot.dailyDateKey ?? '',
        shotsUsed: snapshot.playerShots,
        maxShots: snapshot.dailyMaxShots ?? 3,
      });
    },
  });

  let observer: MutationObserver | null = null;
  if (!tagGameCanvas(container) && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      if (tagGameCanvas(container)) {
        observer?.disconnect();
        observer = null;
      }
    });
    observer.observe(container, { childList: true, subtree: true });
  }

  return {
    updateSnapshot(snapshot: MatchSnapshot, muted: boolean): void {
      latestSnapshot = snapshot;
      tagGameCanvas(container);
      hud.update(snapshot, muted);
    },

    showQuip(
      speaker: 'rival' | 'announcer',
      title: string,
      text: string,
      avatarPalette?: RivalAvatarPalette,
      autoHideMs?: number,
    ): void {
      const isIntro = latestSnapshot?.phase === 'intro';
      comic.show({
        speaker,
        title,
        text,
        avatarPalette,
        rivalOrder: latestSnapshot?.rival?.order ?? 1,
        autoHideMs,
        showTapHint: isIntro,
      });
    },

    hideQuip(): void {
      comic.hide();
    },

    showMatchEnd(snapshot: MatchSnapshot, hasNextRival: boolean): void {
      latestSnapshot = snapshot;
      comic.hide();
      postMatch.show(snapshot, hasNextRival);
    },

    hideMatchEnd(): void {
      postMatch.hide();
    },

    openDailyShare(params): void {
      dailyShare.open(params);
    },

    destroy(): void {
      observer?.disconnect();
      observer = null;
      dailyShare.destroy();
      postMatch.destroy();
      comic.destroy();
      hud.destroy();
    },
  };
};
