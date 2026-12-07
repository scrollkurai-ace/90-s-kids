import './styles/main.css';
import { analytics, createPostHogForwarder } from './engine/analytics';
import { createAudioEngine } from './engine/audio';
import { JuiceManager } from './engine/juice';
import { livePulse } from './engine/livePulse';
import { storage } from './engine/storage';
import { themeManager } from './engine/theme';
import type { StreetGameId } from './engine/types';
import type { MountedGameSession } from './games/gameRegistry';
import { getDailyPuzzle, getLocalDateKey } from './games/goli/dailyChallenge';
import { RIVALS } from './games/goli/rivals';
import {
  getGameModuleById,
  getNextUnlockedRivalId,
  getWorkbenchGameById,
  WORKBENCH_GAMES,
} from './hub/gameCatalog';
import { HomeWorkbench, type LaunchSource } from './hub/HomeWorkbench';
import { createNostalgiaBackdrop } from './hub/NostalgiaBackdrop';
import { OpeningStoryModal } from './hub/OpeningStoryModal';
import { escapeHtml } from './ui/ComicDialogue';
import { CoffeePopupNudge } from './ui/CoffeePopupNudge';
import { CoffeeSupportModal, type CoffeeModalSource } from './ui/CoffeeSupportModal';
import { CommandPalette, type CommandPaletteAction } from './ui/CommandPalette';
import { MarbleLockerModal } from './ui/MarbleLockerModal';

const PLAY_STAGE_ERGONOMICS_STYLE_ID = 'gully-play-stage-ergonomics-styles';

const PLAY_STAGE_ERGONOMICS_CSS = `
.play-stage-topbar button,
.play-stage-btn {
  min-height: 36px;
  box-sizing: border-box;
  touch-action: manipulation;
}

.play-stage-topbar-left {
  flex: 1 1 auto;
  min-width: 0;
}

.play-stage-topbar-right {
  flex: 0 0 auto;
}

@media (hover: none), (pointer: coarse) {
  .play-stage-topbar .keycap-badge {
    display: none;
  }
}

@media (max-width: 440px) {
  .play-stage-topbar {
    gap: 6px;
    padding-left: max(8px, env(safe-area-inset-left, 0px));
    padding-right: max(8px, env(safe-area-inset-right, 0px));
  }

  .play-stage-topbar-left,
  .play-stage-topbar-right {
    gap: 6px;
  }

  .play-stage-topbar button,
  .play-stage-btn {
    min-height: 36px;
    padding: 4px 8px;
    font-size: 11px;
  }

  .play-stage-topbar .keycap-badge,
  .play-stage-topbar .wb-mute-text {
    display: none;
  }

  .play-stage-title {
    font-size: 12px;
  }
}
`;

function ensurePlayStageErgonomicsStyles(): void {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return;
  }
  if (document.getElementById(PLAY_STAGE_ERGONOMICS_STYLE_ID)) {
    return;
  }
  const styleEl = document.createElement('style');
  styleEl.id = PLAY_STAGE_ERGONOMICS_STYLE_ID;
  styleEl.textContent = PLAY_STAGE_ERGONOMICS_CSS;
  document.head?.appendChild(styleEl);
}

const SHORTCUT_GAME_MAP: Record<string, StreetGameId> = {
  '0': 'gully-protocol',
  '1': 'goli',
  '2': 'lagori',
  '3': 'gilli-danda',
  '4': 'bambaram',
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[contenteditable=""], [contenteditable="true"]'));
}

function formatStageTitle(
  gameId: StreetGameId,
  mode: 'rival' | 'daily' | 'endless',
  rivalId?: string,
  startStage?: 1 | 2 | 3,
): string {
  if (gameId === 'goli') {
    if (mode === 'daily') {
      return 'Goli · Daily Trick-Shot';
    }
    if (mode === 'endless') {
      return 'Goli · Endless Streak';
    }
    const rival = RIVALS.find((r) => r.id === rivalId);
    return rival ? `Goli · #${rival.order} ${rival.name}` : 'Goli';
  }
  if (gameId === 'gully-protocol') {
    if (startStage === 2) {
      return 'Gully Protocol: 1998 · Ep 2: Bazaar Street';
    }
    if (startStage === 3) {
      return 'Gully Protocol: 1998 · Ep 3: Streetlight Curfew';
    }
    return 'Gully Protocol: 1998';
  }
  return getWorkbenchGameById(gameId).title;
}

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

  themeManager.init();

  const initialSave = storage.load();
  const audio = createAudioEngine(initialSave.muted);
  const juice = new JuiceManager();

  const unlockOnce = (): void => {
    audio.unlock();
    window.removeEventListener('pointerdown', unlockOnce, true);
    window.removeEventListener('keydown', unlockOnce, true);
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true, capture: true });
  window.addEventListener('keydown', unlockOnce, { once: true, capture: true });

  const lockerModal = new MarbleLockerModal(appRoot, storage, audio);
  let coffeeNudge: CoffeePopupNudge;
  const coffeeModal = new CoffeeSupportModal(appRoot, audio, {
    onSupportAction: () => coffeeNudge.markSupportedOrOpened(),
  });
  const backdrop = createNostalgiaBackdrop(document.body);
  let lockerOpen = false;
  let activeHome: HomeWorkbench | null = null;
  let activeSession: MountedGameSession | null = null;
  let playStageEl: HTMLDivElement | null = null;
  let gameStage: HTMLDivElement | null = null;
  let stageMuteBtn: HTMLButtonElement | null = null;
  let openingStoryModal: OpeningStoryModal;
  let isReturningFromGame = false;

  const closeOpeningStory = (): void => {
    if (openingStoryModal.isOpen()) {
      openingStoryModal.close(true);
    } else if (!storage.load().introStorySeen) {
      storage.markIntroStorySeen();
    }
    backdrop.setMood('6:15');
  };

  const isLockerOpen = (): boolean =>
    lockerOpen || appRoot.querySelector('[data-testid="marble-locker-modal"]') !== null;

  const closeLocker = (playSound = false): void => {
    if (!isLockerOpen()) return;
    if (playSound) {
      audio.playUiTap();
    }
    lockerModal.close();
    lockerOpen = false;
    activeHome?.refresh();
  };

  const syncStageMuteButton = (): void => {
    if (!stageMuteBtn) return;
    const muted = audio.isMuted();
    stageMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    stageMuteBtn.innerHTML = `
      <span>${muted ? '🔇' : '🔊'}</span>
      <span class="wb-mute-text">${muted ? 'Muted' : 'Sound'}</span>
    `;
  };

  const toggleMute = (): void => {
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    storage.setMuted(nextMuted);
    if (!nextMuted) {
      audio.unlock();
      audio.playUiTap();
    }
    syncStageMuteButton();
    activeHome?.refresh();
  };

  const toggleAmbience = (): void => {
    audio.unlock();
    const nextOn = audio.toggleEveningAmbience?.() ?? false;
    if (nextOn && audio.isMuted()) {
      storage.setMuted(false);
    }
    audio.playUiTap();
    syncStageMuteButton();
    activeHome?.refresh();
  };

  const openLocker = (): void => {
    lockerOpen = true;
    coffeeNudge.clearPendingTimer();
    coffeeNudge.hide();
    lockerModal.open(
      () => {
        activeHome?.refresh();
      },
      () => {
        lockerOpen = false;
        activeHome?.refresh();
        if (activeSession === null) {
          coffeeNudge.notifyHomeLanded();
        }
      },
    );
  };

  const unmountGame = (): void => {
    audio.stopProtocolTheme?.();
    if (activeSession) {
      try {
        activeSession.destroy();
      } finally {
        activeSession = null;
        audio.stopProtocolTheme?.();
      }
    }
    if (gameStage) {
      gameStage.remove();
      gameStage = null;
    }
    if (playStageEl) {
      playStageEl.remove();
      playStageEl = null;
    }
    stageMuteBtn = null;
    juice.reset();
    document.body.classList.remove('wb-scroll-locked');
  };

  const showHome = (): void => {
    unmountGame();
    closeLocker(false);
    document.body.classList.remove('wb-scroll-locked');
    backdrop.resume();
    audio.setEveningAmbiencePaused?.(false);
    if (!activeHome) {
      activeHome = new HomeWorkbench(appRoot, storage, audio, {
        onLaunchGame: (gameId, source, options) => {
          launchGame(gameId, source, options);
        },
        onOpenLocker: openLocker,
        onToggleMute: toggleMute,
        onToggleAmbience: toggleAmbience,
        onReplayIntro: () => openingStoryModal.open(0),
        onStoryMoodChange: (mood) => backdrop.setMood(mood.moodId, {
          id: mood.moodId,
          duskHue: mood.duskHue,
          lampIntensity: mood.lampIntensity,
        }),
        onOpenCommandPalette: () => commandPalette.open(),
        onOpenCoffeeSupport: (source: CoffeeModalSource) => openCoffeeModal(source),
      });
    } else {
      activeHome.refresh();
    }

    if (isReturningFromGame) {
      isReturningFromGame = false;
      coffeeNudge.notifyReturnedHomeFromGame();
    } else if (!isAnyModalOpen()) {
      coffeeNudge.notifyHomeLanded();
    }
  };

  const launchGame = (
    gameId: StreetGameId,
    source: LaunchSource = 'card',
    options?: {
      mode?: 'rival' | 'daily' | 'endless';
      rivalId?: string;
      startStage?: 1 | 2 | 3;
    },
  ): void => {
    const mode = options?.mode ?? 'rival';
    const rivalId =
      gameId === 'goli' && mode === 'rival'
        ? (options?.rivalId ?? getNextUnlockedRivalId(storage.load()))
        : options?.rivalId;

    const gameModule = getGameModuleById(gameId);
    if (!gameModule.mount) {
      showHome();
      return;
    }

    closeOpeningStory();
    closeLocker(false);
    isReturningFromGame = true;
    coffeeNudge.notifyGameLaunched();
    coffeeModal.close();
    if (activeHome) {
      activeHome.destroy();
      activeHome = null;
    }
    unmountGame();
    ensurePlayStageErgonomicsStyles();
    document.body.classList.add('wb-scroll-locked');
    backdrop.pause();
    audio.setEveningAmbiencePaused?.(true);

    const stageViewport = document.createElement('div');
    stageViewport.className = 'play-stage-viewport';
    stageViewport.setAttribute('data-testid', 'play-stage-viewport');

    const muted = audio.isMuted();
    const isGoli = gameId === 'goli';
    const isDailyLock = isGoli && mode === 'daily';
    const isLandscapeProtocol = gameId === 'gully-protocol';
    const stageTitle = formatStageTitle(gameId, mode, rivalId, options?.startStage);

    stageViewport.innerHTML = `
      <header class="play-stage-topbar">
        <div class="play-stage-topbar-left">
          <button
            type="button"
            class="play-stage-btn"
            data-testid="stage-home-btn"
            aria-label="Back to Home"
          >
            <span>← Home</span>
            <kbd class="keycap-badge">Esc</kbd>
          </button>
          <span class="play-stage-title" data-testid="stage-title">${escapeHtml(stageTitle)}</span>
        </div>
        <div class="play-stage-topbar-right">
          ${
            isGoli
              ? `<button type="button" class="play-stage-btn" data-testid="stage-locker-btn" ${
                  isDailyLock
                    ? 'disabled title="Classic Kanche locked for Daily fairness"'
                    : 'title="Open Marble Locker"'
                }>Marble Locker</button>`
              : ''
          }
          <button
            type="button"
            class="play-stage-btn"
            data-testid="stage-mute-btn"
            aria-label="Toggle Sound"
            aria-pressed="${muted ? 'true' : 'false'}"
          >
            <span>${muted ? '🔇' : '🔊'}</span>
            <span class="wb-mute-text">${muted ? 'Muted' : 'Sound'}</span>
          </button>
        </div>
      </header>
      <div class="play-stage-body">
        <div
          class="arcade-screen${isLandscapeProtocol ? ' arcade-screen--landscape' : ''}"
          id="arcade-screen"
          data-testid="arcade-screen"
        ></div>
      </div>
    `;

    appRoot.appendChild(stageViewport);
    playStageEl = stageViewport;

    const screen = stageViewport.querySelector<HTMLDivElement>('#arcade-screen');
    if (!screen) {
      showHome();
      return;
    }

    stageMuteBtn = stageViewport.querySelector<HTMLButtonElement>('[data-testid="stage-mute-btn"]');
    stageViewport
      .querySelector<HTMLButtonElement>('[data-testid="stage-home-btn"]')
      ?.addEventListener('click', () => {
        audio.playUiTap();
        showHome();
      });
    stageViewport
      .querySelector<HTMLButtonElement>('[data-testid="stage-locker-btn"]')
      ?.addEventListener('click', () => {
        audio.playUiTap();
        openLocker();
      });
    stageMuteBtn?.addEventListener('click', () => {
      toggleMute();
    });
    stageViewport.addEventListener('click', () => {
      queueMicrotask(syncStageMuteButton);
    });

    const stage = document.createElement('div');
    stage.className = 'game-stage';
    screen.appendChild(stage);
    gameStage = stage;

    try {
      activeSession = gameModule.mount({
        container: stage,
        audio,
        storage,
        juice,
        analytics,
        mode,
        rivalId,
        startStage: options?.startStage,
        onExitToMap: showHome,
        onExitToHub: showHome,
        onOpenLocker: openLocker,
        onStartEndless: () => launchGame('goli', 'card', { mode: 'endless' }),
        onRoundComplete: (completedGameId) => {
          void livePulse.recordRoundComplete(completedGameId);
          coffeeNudge.notifyRoundCompleted();
        },
      });
    } catch (err) {
      unmountGame();
      throw err;
    }

    const canvas = stage.querySelector('canvas');
    if (canvas && !canvas.getAttribute('data-testid')) {
      canvas.setAttribute('data-testid', 'game-canvas');
    }

    // Persist MRU separately without altering first-launch seenGameHints / tutorialSeen
    storage.recordRecentGame(gameId);
    analytics.trackEvent('home_game_launched', { gameId, source });
  };

  openingStoryModal = new OpeningStoryModal(appRoot, storage, audio, {
    onPlayStory: () => {
      closeOpeningStory();
      launchGame('gully-protocol', 'story', { startStage: 1 });
    },
    onExploreGames: () => {
      closeOpeningStory();
      showHome();
      const target = appRoot.querySelector<HTMLElement>('[data-testid="wb-section-title"]');
      if (target && typeof target.scrollIntoView === 'function') {
        const reduced =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({
          behavior: reduced ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    },
    onSkipToStreet: () => {
      closeOpeningStory();
      showHome();
    },
    onToggleAmbience: () => toggleAmbience(),
    onBeatChange: (beatIndex) => {
      const moodId = beatIndex === 0 ? '4:30' : beatIndex === 1 ? '5:30' : '6:15';
      backdrop.setMood(moodId);
    },
  });

  const buildPaletteActions = (): CommandPaletteAction[] => {
    const save = storage.load();
    const dateKey = getLocalDateKey();
    const dailyPuzzle = getDailyPuzzle(dateKey);
    const sortedRivals = [...RIVALS].sort((a, b) => a.order - b.order);

    const protocolActions: CommandPaletteAction[] = [
      {
        id: 'game-gully-protocol',
        title: 'GULLY PROTOCOL: 1998',
        subtitle:
          save.protocolCleared && save.protocolBestTimeMs !== null
            ? `3-Stage Story Side-Scroller · Best ${(save.protocolBestTimeMs / 1000).toFixed(1)}s`
            : '3-Stage Story Side-Scroller · 4:30 PM Back Lane to Curfew',
        category: 'Story Mode',
        shortcut: '0',
        keywords: [
          'gully-protocol',
          'gully',
          'protocol',
          '1998',
          'story',
          'side-scroller',
          'scroll',
          'bots',
          'ice-stick',
        ],
        run: () => launchGame('gully-protocol', 'command_palette', { startStage: 1 }),
      },
      {
        id: 'protocol-episode-1',
        title: 'Ep 1 · Every Game Needs a Hero',
        subtitle: 'Gully Protocol: 1998 · 4:30 PM Back Lane (Stage 1)',
        category: 'Story Episode',
        keywords: [
          'gully',
          'protocol',
          '1998',
          'episode',
          'ep 1',
          'ep1',
          'stage 1',
          '4:30',
          'back lane',
          'hero',
        ],
        run: () => launchGame('gully-protocol', 'command_palette', { startStage: 1 }),
      },
      {
        id: 'protocol-episode-2',
        title: 'Ep 2 · Every Hero Needs a Powerup',
        subtitle: 'Gully Protocol: 1998 · 5:30 PM Bazaar · Orange Ice-Stick (Stage 2)',
        category: 'Story Episode',
        keywords: [
          'gully',
          'protocol',
          '1998',
          'episode',
          'ep 2',
          'ep2',
          'stage 2',
          '5:30',
          'bazaar',
          'powerup',
          'ice-stick',
          'sugar rush',
        ],
        run: () => launchGame('gully-protocol', 'command_palette', { startStage: 2 }),
      },
      {
        id: 'protocol-episode-3',
        title: 'Ep 3 · Every Hero Needs a Theme',
        subtitle: 'Gully Protocol: 1998 · 6:15 PM Curfew · Notification Bell Boss (Stage 3)',
        category: 'Story Episode',
        keywords: [
          'gully',
          'protocol',
          '1998',
          'episode',
          'ep 3',
          'ep3',
          'stage 3',
          '6:15',
          'curfew',
          'boss',
          'notification',
          'theme',
        ],
        run: () => launchGame('gully-protocol', 'command_palette', { startStage: 3 }),
      },
      {
        id: 'replay-intro',
        title: 'Replay 90s Opening Story',
        subtitle: 'Revisit the 3-beat 1998 golden-hour village story curtain',
        category: 'Story Mode',
        keywords: [
          'replay',
          'intro',
          'opening',
          'story',
          'curtain',
          '1998',
          'village',
          '90s',
          'nostalgia',
        ],
        run: () => {
          if (activeSession !== null) {
            showHome();
          }
          openingStoryModal.open(0);
        },
      },
    ];

    const gameActions: CommandPaletteAction[] = WORKBENCH_GAMES.filter(
      (game) => game.id !== 'gully-protocol',
    ).map((game) => ({
      id: `game-${game.id}`,
      title: game.id === 'lagori' ? 'Seven Stones (Lagori)' : game.title,
      subtitle: `${game.localAlias} · ${game.categoryLabel}`,
      category: 'Game',
      shortcut: game.shortcutKey,
      keywords: [
        game.id,
        game.title,
        game.localAlias,
        game.categoryLabel,
        ...game.controlPills,
      ],
      run: () => {
        if (game.id === 'goli') {
          launchGame('goli', 'command_palette', {
            mode: 'rival',
            rivalId: getNextUnlockedRivalId(storage.load()),
          });
        } else {
          launchGame(game.id, 'command_palette');
        }
      },
    }));

    const modeActions: CommandPaletteAction[] = [
      {
        id: 'mode-daily',
        title: 'Daily Trick-Shot',
        subtitle: `Goli Daily #${dailyPuzzle.puzzleNumber} · ${dailyPuzzle.title}`,
        category: 'Mode',
        keywords: ['daily', 'trick', 'shot', 'challenge', 'puzzle', 'goli'],
        run: () => launchGame('goli', 'command_palette', { mode: 'daily' }),
      },
      {
        id: 'mode-endless',
        title: 'Endless Gully Streak',
        subtitle: `Goli survival ladder · Best ${save.bestEndlessStreak}`,
        category: 'Mode',
        keywords: ['endless', 'streak', 'survival', 'goli'],
        run: () => launchGame('goli', 'command_palette', { mode: 'endless' }),
      },
      {
        id: 'open-locker',
        title: 'Marble Locker',
        subtitle: `${save.strikers.unlockedIds.length}/6 strikers unlocked · ${save.coins} coins`,
        category: 'Locker',
        keywords: ['marble', 'locker', 'strikers', 'equip', 'unlock', 'shop'],
        run: () => openLocker(),
      },
    ];

    const rivalActions: CommandPaletteAction[] = sortedRivals.map((rival, idx) => {
      const prev = idx > 0 ? sortedRivals[idx - 1] : null;
      const prevProg = prev ? save.rivals[prev.id] : null;
      const unlocked =
        rival.order === 1 ||
        Boolean(prevProg && (prevProg.wins > 0 || prevProg.stars > 0));
      return {
        id: `rival-${rival.id}`,
        title: `Rival #${rival.order}: ${rival.name}`,
        subtitle: unlocked
          ? `${rival.nickname} · ${rival.title} (${rival.difficultyLabel})`
          : `Locked · Beat ${prev?.name ?? 'previous rival'} first`,
        category: 'Goli Rival',
        keywords: [
          'goli',
          'rival',
          String(rival.order),
          rival.name,
          rival.nickname,
          rival.title,
        ],
        run: () => {
          if (!unlocked) {
            audio.playScratchFoul();
            return;
          }
          launchGame('goli', 'command_palette', {
            mode: 'rival',
            rivalId: rival.id,
          });
        },
      };
    });

    const ambienceOn = audio.isEveningAmbienceOn?.() ?? false;
    const settingsActions: CommandPaletteAction[] = [
      {
        id: 'toggle-mute',
        title: audio.isMuted() ? 'Unmute Sound' : 'Mute Sound',
        subtitle: audio.isMuted()
          ? 'Turn 16-bit street arcade audio on'
          : 'Silence all game sound effects',
        category: 'Audio',
        keywords: ['sound', 'audio', 'mute', 'unmute', 'sfx'],
        run: () => toggleMute(),
      },
      {
        id: 'toggle-ambience',
        title: ambienceOn ? 'Turn Off 90s Dusk Audio' : 'Turn On 90s Dusk Audio',
        subtitle: ambienceOn
          ? 'Stop evening lane breeze and cricket ambience'
          : 'Play warm 6:15 PM evening breeze & cricket ambience',
        category: 'Audio',
        keywords: ['dusk', 'audio', 'ambience', 'evening', 'crickets', '90s', 'sound'],
        run: () => toggleAmbience(),
      },
    ];

    return [...protocolActions, ...gameActions, ...modeActions, ...rivalActions, ...settingsActions];
  };

  const commandPalette = new CommandPalette(appRoot, audio, buildPaletteActions);

  const isCoffeeModalOpen = (): boolean =>
    coffeeModal.isOpen() || appRoot.querySelector('[data-testid="coffee-support-modal"]') !== null;

  const isAnyModalOpen = (): boolean =>
    commandPalette.isOpen() ||
    isLockerOpen() ||
    openingStoryModal.isOpen() ||
    isCoffeeModalOpen() ||
    document.querySelector('[data-testid="daily-share-modal"], [data-testid="postmatch-modal"]') !==
      null;

  const openCoffeeModal = (source: CoffeeModalSource): void => {
    coffeeNudge.clearPendingTimer();
    coffeeNudge.hide();
    coffeeModal.open(source, () => {
      activeHome?.refresh();
      if (activeSession === null) {
        coffeeNudge.notifyHomeLanded();
      }
    });
  };

  coffeeNudge = new CoffeePopupNudge(appRoot, audio, {
    onOpenSupport: () => openCoffeeModal('nudge'),
    isGameplayActive: () => activeSession !== null,
    isModalOpen: isAnyModalOpen,
  });

  let prevModalOpenState = isAnyModalOpen();
  const modalObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver((mutations) => {
          const relevant = mutations.some((m) =>
            [...m.addedNodes, ...m.removedNodes].some(
              (n) =>
                !(n instanceof HTMLElement) ||
                n.getAttribute('data-testid') !== 'coffee-popup-nudge',
            ),
          );
          if (!relevant) return;
          const nowModalOpen = isAnyModalOpen();
          if (!prevModalOpenState && nowModalOpen) {
            coffeeNudge.clearPendingTimer();
            coffeeNudge.hide();
          } else if (prevModalOpenState && !nowModalOpen && activeSession === null && activeHome !== null) {
            coffeeNudge.notifyHomeLanded();
          }
          prevModalOpenState = nowModalOpen;
        })
      : null;
  modalObserver?.observe(appRoot, { childList: true, subtree: true });

  const handleGlobalKeyDown = (e: KeyboardEvent): void => {
    const key = e.key;
    const lowerKey = key.toLowerCase();
    const isCmdOrCtrlK = (e.ctrlKey || e.metaKey) && !e.altKey && lowerKey === 'k';

    if (isCmdOrCtrlK) {
      if (isCoffeeModalOpen()) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      commandPalette.toggle();
      return;
    }

    if (key === 'Escape') {
      if (isCoffeeModalOpen()) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        audio.playUiTap();
        coffeeModal.close();
        activeHome?.refresh();
        return;
      }
      if (commandPalette.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        audio.playUiTap();
        commandPalette.close();
        return;
      }
      if (isLockerOpen()) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeLocker(true);
        return;
      }
      if (openingStoryModal.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        audio.playUiTap();
        closeOpeningStory();
        showHome();
        return;
      }
      if (activeSession !== null) {
        e.preventDefault();
        e.stopPropagation();
        audio.playUiTap();
        showHome();
        return;
      }
      return;
    }

    if (isEditableTarget(e.target)) {
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    const onHome = activeHome !== null && activeSession === null;
    if (
      !onHome ||
      commandPalette.isOpen() ||
      isLockerOpen() ||
      openingStoryModal.isOpen() ||
      isCoffeeModalOpen()
    ) {
      return;
    }

    if (key === '/') {
      e.preventDefault();
      audio.playUiTap();
      commandPalette.open();
      return;
    }

    const shortcutGameId = SHORTCUT_GAME_MAP[key];
    if (shortcutGameId) {
      e.preventDefault();
      audio.playUiTap();
      if (shortcutGameId === 'goli') {
        launchGame('goli', 'shortcut', {
          mode: 'rival',
          rivalId: getNextUnlockedRivalId(storage.load()),
        });
      } else if (shortcutGameId === 'gully-protocol') {
        launchGame('gully-protocol', 'shortcut', { startStage: 1 });
      } else {
        launchGame(shortcutGameId, 'shortcut');
      }
    }
  };

  window.addEventListener('keydown', handleGlobalKeyDown, true);

  const stopPulseOnUnload = (): void => {
    modalObserver?.disconnect();
    livePulse.stopHeartbeat();
    audio.stopProtocolTheme?.();
    audio.stopEveningAmbience?.();
    coffeeNudge.destroy();
    coffeeModal.destroy();
    openingStoryModal.destroy();
    backdrop.destroy();
  };
  window.addEventListener('beforeunload', stopPulseOnUnload);
  window.addEventListener('pagehide', stopPulseOnUnload);

  // Default Home Landing: boot into HomeWorkbench and launch 3-beat Opening Story Curtain on first visit
  if (!storage.load().introStorySeen) {
    openingStoryModal.open(0);
    prevModalOpenState = isAnyModalOpen();
  }
  showHome();
  void livePulse.pingVisit();
  livePulse.startHeartbeat();
}

boot();
