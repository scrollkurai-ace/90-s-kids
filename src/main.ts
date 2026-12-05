import './styles/main.css';
import { analytics, createPostHogForwarder } from './engine/analytics';
import { createAudioEngine } from './engine/audio';
import { JuiceManager } from './engine/juice';
import { livePulse } from './engine/livePulse';
import { storage } from './engine/storage';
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
import { escapeHtml } from './ui/ComicDialogue';
import { CommandPalette, type CommandPaletteAction } from './ui/CommandPalette';
import { MarbleLockerModal } from './ui/MarbleLockerModal';

const SHORTCUT_GAME_MAP: Record<string, StreetGameId> = {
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
  const backdrop = createNostalgiaBackdrop(document.body);
  let lockerOpen = false;
  let activeHome: HomeWorkbench | null = null;
  let activeSession: MountedGameSession | null = null;
  let playStageEl: HTMLDivElement | null = null;
  let gameStage: HTMLDivElement | null = null;
  let stageMuteBtn: HTMLButtonElement | null = null;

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
    lockerModal.open(
      () => {
        activeHome?.refresh();
      },
      () => {
        lockerOpen = false;
        activeHome?.refresh();
      },
    );
  };

  const unmountGame = (): void => {
    if (activeSession) {
      try {
        activeSession.destroy();
      } finally {
        activeSession = null;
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
  };

  const showHome = (): void => {
    unmountGame();
    closeLocker(false);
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
        onStoryMoodChange: (mood) => backdrop.setMood(mood.moodId, {
          id: mood.moodId,
          duskHue: mood.duskHue,
          lampIntensity: mood.lampIntensity,
        }),
        onOpenCommandPalette: () => commandPalette.open(),
      });
    } else {
      activeHome.refresh();
    }
  };

  const launchGame = (
    gameId: StreetGameId,
    source: LaunchSource = 'card',
    options?: { mode?: 'rival' | 'daily' | 'endless'; rivalId?: string },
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

    closeLocker(false);
    if (activeHome) {
      activeHome.destroy();
      activeHome = null;
    }
    unmountGame();
    backdrop.pause();
    audio.setEveningAmbiencePaused?.(true);

    const stageViewport = document.createElement('div');
    stageViewport.className = 'play-stage-viewport';
    stageViewport.setAttribute('data-testid', 'play-stage-viewport');

    const muted = audio.isMuted();
    const isGoli = gameId === 'goli';
    const isDailyLock = isGoli && mode === 'daily';
    const stageTitle = formatStageTitle(gameId, mode, rivalId);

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
        <div class="arcade-screen" id="arcade-screen" data-testid="arcade-screen"></div>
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

    activeSession = gameModule.mount({
      container: stage,
      audio,
      storage,
      juice,
      analytics,
      mode,
      rivalId,
      onExitToMap: showHome,
      onExitToHub: showHome,
      onOpenLocker: openLocker,
      onStartEndless: () => launchGame('goli', 'card', { mode: 'endless' }),
      onRoundComplete: (completedGameId) => {
        void livePulse.recordRoundComplete(completedGameId);
      },
    });

    const canvas = stage.querySelector('canvas');
    if (canvas && !canvas.getAttribute('data-testid')) {
      canvas.setAttribute('data-testid', 'game-canvas');
    }

    // Persist MRU separately without altering first-launch seenGameHints / tutorialSeen
    storage.recordRecentGame(gameId);
    analytics.trackEvent('home_game_launched', { gameId, source });
  };

  const buildPaletteActions = (): CommandPaletteAction[] => {
    const save = storage.load();
    const dateKey = getLocalDateKey();
    const dailyPuzzle = getDailyPuzzle(dateKey);
    const sortedRivals = [...RIVALS].sort((a, b) => a.order - b.order);

    const gameActions: CommandPaletteAction[] = WORKBENCH_GAMES.map((game) => ({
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
    ];

    return [...gameActions, ...modeActions, ...rivalActions, ...settingsActions];
  };

  const commandPalette = new CommandPalette(appRoot, audio, buildPaletteActions);

  const handleGlobalKeyDown = (e: KeyboardEvent): void => {
    const key = e.key;
    const lowerKey = key.toLowerCase();
    const isCmdOrCtrlK = (e.ctrlKey || e.metaKey) && !e.altKey && lowerKey === 'k';

    if (isCmdOrCtrlK) {
      e.preventDefault();
      e.stopPropagation();
      commandPalette.toggle();
      return;
    }

    if (key === 'Escape') {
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
    if (!onHome || commandPalette.isOpen() || isLockerOpen()) {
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
      } else {
        launchGame(shortcutGameId, 'shortcut');
      }
    }
  };

  window.addEventListener('keydown', handleGlobalKeyDown, true);

  const stopPulseOnUnload = (): void => {
    livePulse.stopHeartbeat();
    audio.stopEveningAmbience?.();
    backdrop.destroy();
  };
  window.addEventListener('beforeunload', stopPulseOnUnload);
  window.addEventListener('pagehide', stopPulseOnUnload);

  // Default Home Landing: always boot into HomeWorkbench (keep !tutorialSeen active inside Goli)
  showHome();
  void livePulse.pingVisit();
  livePulse.startHeartbeat();
}

boot();
