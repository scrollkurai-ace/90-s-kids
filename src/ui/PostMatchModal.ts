import { trackEvent } from '../engine/analytics';
import {
  computeDailyLeaderboardScore,
  leaderboard,
  type LeaderboardBoardId,
  type LeaderboardEntry,
} from '../engine/leaderboard';
import type { IAudioEngine, IStorageService } from '../engine/types';
import type { MatchSnapshot } from '../games/goli/types';
import type { GoliOverlayCallbacks } from './contracts';
import { escapeHtml, renderRivalAvatarSvg } from './ComicDialogue';
import { ensureTactileOverlayStyles } from './HudOverlay';
import { ensureModalSheetStyles, syncBodyScrollLock } from './MarbleLockerModal';

export interface PostMatchExtraHandlers {
  onShareDaily: (snapshot: MatchSnapshot) => void;
}

export class PostMatchModal {
  private readonly root: HTMLElement;
  private readonly callbacks: GoliOverlayCallbacks;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly extra: PostMatchExtraHandlers;
  private backdrop: HTMLDivElement | null = null;

  constructor(
    root: HTMLElement,
    callbacks: GoliOverlayCallbacks,
    audio: IAudioEngine,
    storage: IStorageService,
    extra: PostMatchExtraHandlers,
  ) {
    this.root = root;
    this.callbacks = callbacks;
    this.audio = audio;
    this.storage = storage;
    this.extra = extra;
  }

  public show(snapshot: MatchSnapshot, hasNextRival: boolean): void {
    this.hide();
    ensureTactileOverlayStyles();
    ensureModalSheetStyles();

    const isWin = snapshot.winner === 'player';
    const isDaily = snapshot.mode === 'daily';
    const isEndless = snapshot.mode === 'endless';
    const rival = snapshot.rival;
    const save = this.storage.load();

    let headline: string;
    let subline: string;
    if (isEndless) {
      const streak = snapshot.endlessStreak ?? 0;
      const best = snapshot.bestEndlessStreak ?? save.bestEndlessStreak;
      headline =
        streak > 0 && streak >= best
          ? 'NEW STREAK RECORD!'
          : 'ENDLESS RUN ENDED';
      subline = `Cleared ${streak} ${streak === 1 ? 'Board' : 'Boards'} • Best ${best}`;
    } else if (isDaily) {
      headline = isWin ? 'DAILY CHALLENGE SOLVED!' : 'OUT OF SHOTS!';
      subline = snapshot.dailyTitle ?? 'Daily Street Trick Shot';
    } else if (isWin) {
      headline = snapshot.aiScore === 0 ? 'CLEAN SWEEP!' : 'CHALLENGER BEATEN!';
      subline = rival ? `${rival.name} (${rival.nickname})` : 'Gully Victory';
    } else {
      headline = 'GULLY UPSET!';
      subline = rival ? `${rival.name} took the chowk!` : 'Try another angle!';
    }

    let starsHtml = '';
    if (isEndless) {
      const streak = snapshot.endlessStreak ?? 0;
      const best = snapshot.bestEndlessStreak ?? save.bestEndlessStreak;
      starsHtml = `
        <div class="postmatch-rewards">
          <span class="reward-chip">🔥 STREAK ${streak}</span>
          <span class="reward-chip">🏆 BEST ${best}</span>
        </div>
      `;
    } else if (!isDaily) {
      const earned = isWin ? Math.max(0, Math.min(3, snapshot.starsEarned)) : 0;
      const icons = [0, 1, 2]
        .map((idx) => {
          const lit = idx < earned;
          return `<span class="star-stamp ${lit ? 'star-stamp--earned' : ''}" style="--star-delay:${idx * 100}ms">★</span>`;
        })
        .join('');
      starsHtml = `<div class="postmatch-stars" data-testid="postmatch-stars">${icons}</div>`;
    } else {
      const dailySave = save.daily;
      starsHtml = `
        <div class="postmatch-rewards">
          <span class="reward-chip">🔥 STREAK ${dailySave.streak}</span>
          <span class="reward-chip">🎯 ${snapshot.playerShots}/${snapshot.dailyMaxShots ?? 3} SHOTS</span>
        </div>
      `;
    }

    const coinsChip =
      snapshot.coinsEarned > 0
        ? `<span class="reward-chip" data-testid="postmatch-coins">+${snapshot.coinsEarned} COINS 🪙</span>`
        : `<span class="reward-chip" data-testid="postmatch-coins">🪙 ${save.coins} COINS</span>`;

    const quipText = rival ? (isWin ? rival.winQuip : rival.loseQuip) : null;
    const quipBlock =
      rival && quipText
        ? `
        <div class="comic-bubble" style="box-shadow: 0 3px 0 var(--ink-shadow);">
          <div class="comic-avatar">${renderRivalAvatarSvg(rival.avatarPalette, rival.order)}</div>
          <div class="comic-copy">
            <span class="comic-speaker">${escapeHtml(rival.name)}</span>
            <span class="comic-text">${escapeHtml(quipText)}</span>
          </div>
        </div>
      `
        : '';

    const statsGrid = isEndless
      ? `
        <div class="postmatch-stats-grid">
          <div class="stat-cell">
            <div class="stat-cell-label">STREAK</div>
            <div class="stat-cell-val">${snapshot.endlessStreak ?? 0}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">COMBO</div>
            <div class="stat-cell-val">x${Math.max(1, snapshot.maxComboThisMatch)}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">BANKS</div>
            <div class="stat-cell-val">${snapshot.bankShotsThisMatch}</div>
          </div>
        </div>
      `
      : isDaily
        ? `
        <div class="postmatch-stats-grid">
          <div class="stat-cell">
            <div class="stat-cell-label">SHOTS</div>
            <div class="stat-cell-val">${snapshot.playerShots}/${snapshot.dailyMaxShots ?? 3}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">COMBO</div>
            <div class="stat-cell-val">x${Math.max(1, snapshot.maxComboThisMatch)}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">BANKS</div>
            <div class="stat-cell-val">${snapshot.bankShotsThisMatch}</div>
          </div>
        </div>
      `
        : `
        <div class="postmatch-stats-grid">
          <div class="stat-cell">
            <div class="stat-cell-label">SCORE</div>
            <div class="stat-cell-val">${snapshot.playerScore} - ${snapshot.aiScore}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">SHOTS</div>
            <div class="stat-cell-val">${snapshot.playerShots}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">BANKS</div>
            <div class="stat-cell-val">${snapshot.bankShotsThisMatch}</div>
          </div>
        </div>
      `;

    const nextRivalBtn =
      !isDaily && !isEndless && isWin && hasNextRival
        ? `<button type="button" class="pixel-btn pixel-btn--green" data-testid="postmatch-next-btn">NEXT RIVAL ▶</button>`
        : !isDaily && !isEndless && isWin && !hasNextRival
          ? `<button type="button" class="pixel-btn pixel-btn--green" data-testid="postmatch-endless-btn">PLAY ENDLESS GULLY STREAK ▶</button>`
          : '';

    const shareBtn =
      (isDaily && isWin) || isEndless
        ? `<button type="button" class="pixel-btn pixel-btn--amber" data-testid="postmatch-share-btn">${isEndless ? 'SHARE STREAK 📤' : 'SHARE RESULT 📤'}</button>`
        : '';

    const rematchLabel = isEndless ? 'PLAY AGAIN' : isDaily ? 'RETRY PUZZLE' : 'REMATCH';
    const bannerWinClass =
      isEndless
        ? (snapshot.endlessStreak ?? 0) > 0
          ? 'postmatch-banner--win'
          : 'postmatch-banner--lose'
        : isWin
          ? 'postmatch-banner--win'
          : 'postmatch-banner--lose';

    const showLeaderboard = isEndless || (isDaily && isWin);
    const lbBoard: LeaderboardBoardId = isEndless ? 'endless' : 'daily';
    const lbScore = isEndless
      ? (snapshot.endlessStreak ?? 0)
      : computeDailyLeaderboardScore({
          shotsUsed: snapshot.playerShots,
          maxShots: snapshot.dailyMaxShots ?? 3,
          bankShots: snapshot.bankShotsThisMatch,
          streak: save.daily.streak,
        });
    const leaderboardHtml = showLeaderboard
      ? `
        <div class="leaderboard-panel" data-testid="leaderboard-panel">
          <div class="lb-head">
            <span>${isEndless ? 'ENDLESS LEADERBOARD' : 'DAILY LEADERBOARD'}</span>
            <span class="lb-your-score">SCORE: ${lbScore}</span>
          </div>
          <div class="lb-submit-row">
            <input
              type="text"
              class="lb-input"
              maxlength="12"
              value="${escapeHtml(save.nickname)}"
              placeholder="NICKNAME"
              aria-label="Arcade Nickname"
              data-testid="lb-nickname-input"
            />
            <button type="button" class="pixel-btn pixel-btn--green pixel-btn--sm" data-testid="lb-submit-btn">
              SUBMIT
            </button>
          </div>
          <div class="lb-list" data-testid="lb-list">
            <div class="lb-loading">LOADING SCORES...</div>
          </div>
        </div>
      `
      : '';

    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop';
    backdrop.setAttribute('data-testid', 'postmatch-modal');
    backdrop.setAttribute('data-scroll-lock', 'true');

    backdrop.innerHTML = `
      <div class="arcade-modal arcade-modal--sheet" role="dialog" aria-modal="true" aria-label="Match Result">
        <div class="modal-header">
          <span class="modal-title">${isEndless ? 'ENDLESS STREAK' : isDaily ? 'DAILY RESULT' : 'MATCH COMPLETE'}</span>
          <span style="font-size:10px;font-weight:900;color:#facc15;letter-spacing:0.06em;">
            ${isEndless ? '3 HEARTS RUN' : snapshot.isSuddenDeath ? '⚡ RAJA DECIDER' : isDaily ? escapeHtml(snapshot.dailyDateKey ?? '') : `PAR ${snapshot.parShots}`}
          </span>
        </div>
        <div class="modal-body">
          <div class="postmatch-banner ${bannerWinClass}">
            <div class="postmatch-headline" data-testid="postmatch-headline">${escapeHtml(headline)}</div>
            <div class="postmatch-sub">${escapeHtml(subline)}</div>
          </div>

          ${starsHtml}

          <div class="postmatch-rewards">
            ${coinsChip}
          </div>

          ${quipBlock}
          ${statsGrid}
          ${leaderboardHtml}

          <div class="postmatch-actions">
            ${nextRivalBtn}
            ${shareBtn}
            <div class="postmatch-actions-row">
              <button type="button" class="pixel-btn pixel-btn--amber" data-testid="postmatch-rematch-btn">
                ${rematchLabel}
              </button>
              <button type="button" class="pixel-btn pixel-btn--dark" data-testid="postmatch-map-btn">
                MAP
              </button>
            </div>
            <button type="button" class="pixel-btn pixel-btn--terracotta pixel-btn--sm" data-testid="postmatch-locker-btn">
              MARBLE LOCKER
            </button>
          </div>
        </div>
      </div>
    `;

    backdrop.querySelector('[data-testid="postmatch-next-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onNextRival();
    });
    backdrop.querySelector('[data-testid="postmatch-endless-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onStartEndless();
    });
    backdrop.querySelector('[data-testid="postmatch-share-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      if (isDaily) {
        trackEvent('daily_share_clicked', { streak: this.storage.load().daily.streak });
      }
      this.extra.onShareDaily(snapshot);
    });
    backdrop.querySelector('[data-testid="postmatch-rematch-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      trackEvent('rematch_clicked', {
        mode: snapshot.mode,
        rivalId: snapshot.rival?.id ?? null,
      });
      this.callbacks.onRestart();
    });
    backdrop.querySelector('[data-testid="postmatch-map-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onBackToMap();
    });
    backdrop.querySelector('[data-testid="postmatch-locker-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onOpenLocker();
    });

    this.root.appendChild(backdrop);
    this.backdrop = backdrop;
    syncBodyScrollLock();

    if (showLeaderboard) {
      const lbListEl = backdrop.querySelector<HTMLDivElement>('[data-testid="lb-list"]');
      const nickInput = backdrop.querySelector<HTMLInputElement>('[data-testid="lb-nickname-input"]');
      const submitBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="lb-submit-btn"]');

      const renderEntries = (entries: LeaderboardEntry[]) => {
        if (!lbListEl || !this.backdrop) return;
        lbListEl.innerHTML = entries
          .map(
            (entry, idx) => `
            <div class="lb-row ${entry.isPlayer ? 'lb-row--player' : ''}">
              <span class="lb-rank">#${idx + 1}</span>
              <span class="lb-nick">${escapeHtml(entry.nickname)}</span>
              <span class="lb-val">${entry.score}${isEndless ? '🔥' : ''}</span>
            </div>
          `,
          )
          .join('');
      };

      void leaderboard
        .getTopScores(lbBoard, snapshot.dailyDateKey, 5)
        .then(renderEntries);

      submitBtn?.addEventListener('click', () => {
        this.audio.playUiTap();
        const rawNick = nickInput?.value ?? save.nickname;
        const updatedSave = this.storage.setNickname(rawNick);
        if (nickInput) nickInput.value = updatedSave.nickname;
        submitBtn.disabled = true;
        submitBtn.textContent = 'POSTED ✓';
        void leaderboard
          .submitScore(lbBoard, {
            nickname: updatedSave.nickname,
            score: lbScore,
            dateKey: snapshot.dailyDateKey,
          })
          .then(renderEntries);
      });
    }
  }

  public hide(): void {
    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
    syncBodyScrollLock();
  }

  public destroy(): void {
    this.hide();
  }
}
