import './styles/main.css';
import { analytics, createPostHogForwarder } from './engine/analytics';
import { createAudioEngine } from './engine/audio';
import { storage } from './engine/storage';
import type { MountedGameSession } from './games/gameRegistry';
import { GOLI_GAME_MODULE } from './games/goli/index';
import { NeighborhoodMap } from './hub/NeighborhoodMap';
import { MarbleLockerModal } from './ui/MarbleLockerModal';

function boot(): void {
  const appRoot = document.getElementById('app');
  if (!appRoot) return;

  analytics.resetSessionClock();
  const rawPosthogKey = import.meta.env?.VITE_POSTHOG_KEY;
  const posthogKey = typeof rawPosthogKey === 'string' ? rawPosthogKey.trim() : '';
  if (posthogKey) {
    const rawPosthogHost = import.meta.env?.VITE_POSTHOG_HOST;
    const posthogHost =
      typeof rawPosthogHost === 'string' && rawPosthogHost.trim()
        ? rawPosthogHost.trim()
        : undefined;
    analytics.registerForwarder(createPostHogForwarder(posthogKey, posthogHost));
  }
  const initialSave = storage.load();
  const audio = createAudioEngine(initialSave.muted);

  const unlockOnce = (): void => {
    audio.unlock();
    window.removeEventListener('pointerdown', unlockOnce, true);
    window.removeEventListener('keydown', unlockOnce, true);
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true, capture: true });
  window.addEventListener('keydown', unlockOnce, { once: true, capture: true });

  appRoot.innerHTML = `
    <div class="arcade-viewport">
      <div class="arcade-shell">
        <div class="arcade-marquee" aria-hidden="true">
          <span>GULLY LEGENDS // 16-BIT STREET ARCADE</span>
          <span class="arcade-marquee-dots">
            <span class="arcade-marquee-dot"></span>
            <span class="arcade-marquee-dot arcade-marquee-dot--amber"></span>
            <span class="arcade-marquee-dot arcade-marquee-dot--green"></span>
          </span>
        </div>
        <div class="arcade-screen" id="arcade-screen"></div>
      </div>
    </div>
  `;

  const screen = document.getElementById('arcade-screen');
  if (!screen) return;

  const lockerModal = new MarbleLockerModal(screen, storage, audio);
  let activeHub: NeighborhoodMap | null = null;
  let activeSession: MountedGameSession | null = null;
  let gameStage: HTMLDivElement | null = null;

  const toggleMute = (): void => {
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    storage.setMuted(nextMuted);
    if (!nextMuted) {
      audio.unlock();
      audio.playUiTap();
    }
    activeHub?.refresh();
  };

  const openLocker = (): void => {
    lockerModal.open(
      () => {
        activeHub?.refresh();
      },
      () => {
        activeHub?.refresh();
      },
    );
  };

  const unmountGame = (): void => {
    if (activeSession) {
      activeSession.destroy();
      activeSession = null;
    }
    if (gameStage) {
      gameStage.remove();
      gameStage = null;
    }
  };

  const showHub = (): void => {
    unmountGame();
    lockerModal.close();
    if (!activeHub) {
      activeHub = new NeighborhoodMap(screen, storage, audio, {
        onStartRival: (rivalId) => launchGoli('rival', rivalId),
        onStartDaily: () => launchGoli('daily'),
        onStartEndless: () => launchGoli('endless'),
        onOpenLocker: openLocker,
        onToggleMute: toggleMute,
      });
    } else {
      activeHub.refresh();
    }
  };

  const launchGoli = (
    mode: 'rival' | 'daily' | 'endless',
    rivalId?: string,
  ): void => {
    lockerModal.close();
    if (activeHub) {
      activeHub.destroy();
      activeHub = null;
    }
    unmountGame();

    const stage = document.createElement('div');
    stage.className = 'game-stage';
    screen.appendChild(stage);
    gameStage = stage;

    if (!GOLI_GAME_MODULE.mount) {
      showHub();
      return;
    }

    activeSession = GOLI_GAME_MODULE.mount({
      container: stage,
      audio,
      storage,
      mode,
      rivalId,
      onExitToHub: showHub,
      onOpenLocker: openLocker,
      onStartEndless: () => launchGoli('endless'),
    });

    const canvas = stage.querySelector('canvas');
    if (canvas && !canvas.getAttribute('data-testid')) {
      canvas.setAttribute('data-testid', 'game-canvas');
    }
  };

  // Zero-friction first visit: drop straight onto Rival #1 with ghost-hand tutorial
  if (!initialSave.tutorialSeen) {
    launchGoli('rival', 'bunty');
  } else {
    showHub();
  }
}

boot();
