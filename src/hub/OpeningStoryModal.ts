import type { IAudioEngine, IStorageService } from '../engine/types';

export interface OpeningStoryModalCallbacks {
  onPlayStory: () => void;
  onExploreGames: () => void;
  onSkipToStreet: () => void;
  onToggleAmbience?: () => void;
  onBeatChange?: (beatIndex: number) => void;
}

/**
 * Placeholder modal replaced cleanly by Worker 1 (village-backdrop-intro).
 */
export class OpeningStoryModal {
  constructor(
    _root: HTMLElement,
    _storage: IStorageService,
    _audio: IAudioEngine,
    _callbacks: OpeningStoryModalCallbacks,
  ) {}

  open(_initialBeat = 0): void {}
  close(_markSeen = true): void {}
  isOpen(): boolean {
    return false;
  }
  destroy(): void {}
}
