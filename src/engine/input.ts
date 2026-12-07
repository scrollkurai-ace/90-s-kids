import { clamp, dist, normalize, scale, sub } from './math';
import type { AimState, Vec2 } from './types';
import { MAX_SHOT_SPEED, VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './types';

export const MIN_PULL = 12;
export const MAX_PULL = 95;

const LAUNCH_ARC_HIT_HALF_HEIGHT = 24;
const LAUNCH_ARC_HIT_PAD_X = 24;
const STRIKER_HIT_RADIUS = 22;
const TAP_SKIP_MAX_DIST = 14;
const TAP_SKIP_MAX_MS = 450;

export interface InputCallbacks {
  getStrikerPos: () => Vec2 | null;
  canAim: () => boolean;
  canSlideBaseline: () => boolean;
  launchArc: { y: number; minX: number; maxX: number };
  onSlideStriker: (x: number) => void;
  onAimUpdate: (aim: AimState | null) => void;
  onFire: (velocity: Vec2) => void;
  onTapSkip: () => void;
  computePreview: (
    velocity: Vec2,
  ) => Pick<AimState, 'previewPoints' | 'impactPoint' | 'impactNormal' | 'firstHitKind'>;
}

type InteractionMode =
  | 'idle'
  | 'tap-skip'
  | 'pending-striker'
  | 'slide'
  | 'aim';

export function mapClientToVirtualCoords(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  objectFit?: string,
): Vec2 | null {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  if (
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return null;
  }

  let contentLeft = rect.left;
  let contentTop = rect.top;
  let contentWidth = rect.width;
  let contentHeight = rect.height;

  if (objectFit === 'contain' || objectFit === 'scale-down') {
    const scaleX = rect.width / VIRTUAL_WIDTH;
    const scaleY = rect.height / VIRTUAL_HEIGHT;
    const fitScale =
      objectFit === 'scale-down'
        ? Math.min(1, scaleX, scaleY)
        : Math.min(scaleX, scaleY);
    if (fitScale > 0) {
      contentWidth = VIRTUAL_WIDTH * fitScale;
      contentHeight = VIRTUAL_HEIGHT * fitScale;
      contentLeft += (rect.width - contentWidth) / 2;
      contentTop += (rect.height - contentHeight) / 2;
    }
  }

  const x = ((clientX - contentLeft) * VIRTUAL_WIDTH) / contentWidth;
  const y = ((clientY - contentTop) * VIRTUAL_HEIGHT) / contentHeight;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

export class InputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: InputCallbacks;
  private activePointerId: number | null = null;
  private mode: InteractionMode = 'idle';
  private downPos: Vec2 = { x: 0, y: 0 };
  private downTimeMs = 0;
  private aimAnchor: Vec2 = { x: 0, y: 0 };
  private currentAim: AimState | null = null;

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (this.activePointerId !== null) return;
    if (e.isPrimary === false) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    this.activePointerId = e.pointerId;
    this.downPos = pos;
    this.downTimeMs = performance.now();
    this.capturePointer(e.pointerId);

    if (!this.callbacks.canAim()) {
      this.mode = 'tap-skip';
      return;
    }

    const strikerPos = this.callbacks.getStrikerPos();
    const arc = this.callbacks.launchArc;
    const nearLaunchArc =
      this.callbacks.canSlideBaseline() &&
      Math.abs(pos.y - arc.y) <= LAUNCH_ARC_HIT_HALF_HEIGHT &&
      pos.x >= arc.minX - LAUNCH_ARC_HIT_PAD_X &&
      pos.x <= arc.maxX + LAUNCH_ARC_HIT_PAD_X;

    if (nearLaunchArc) {
      if (strikerPos && dist(pos, strikerPos) <= STRIKER_HIT_RADIUS) {
        this.mode = 'pending-striker';
        this.aimAnchor = { x: pos.x, y: pos.y };
        return;
      }

      this.mode = 'slide';
      const clampedX = clamp(pos.x, arc.minX, arc.maxX);
      this.callbacks.onSlideStriker(clampedX);
      return;
    }

    this.mode = 'aim';
    this.aimAnchor = { x: pos.x, y: pos.y };
    this.updateAimFromPointer(pos);
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;

    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    if (this.mode === 'pending-striker') {
      const arc = this.callbacks.launchArc;
      const dyFromArc = Math.abs(pos.y - arc.y);
      const dx = Math.abs(pos.x - this.downPos.x);
      const dy = Math.abs(pos.y - this.downPos.y);

      if (dyFromArc > 16 || (dy > 8 && dy >= dx)) {
        this.mode = 'aim';
        this.updateAimFromPointer(pos);
      } else if (dx > 5) {
        this.mode = 'slide';
        this.callbacks.onSlideStriker(clamp(pos.x, arc.minX, arc.maxX));
      }
      return;
    }

    if (this.mode === 'slide') {
      const arc = this.callbacks.launchArc;
      if (Math.abs(pos.y - arc.y) > LAUNCH_ARC_HIT_HALF_HEIGHT + 18) {
        // Player transitioned smoothly from baseline drag into slingshot pull
        this.mode = 'aim';
        this.aimAnchor = this.callbacks.getStrikerPos() ?? { x: pos.x, y: arc.y };
        this.updateAimFromPointer(pos);
        return;
      }
      this.callbacks.onSlideStriker(clamp(pos.x, arc.minX, arc.maxX));
      return;
    }

    if (this.mode === 'aim') {
      this.updateAimFromPointer(pos);
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;
    this.releasePointer(e.pointerId);

    const pos = this.toVirtualCoords(e) ?? this.downPos;
    const elapsedMs = performance.now() - this.downTimeMs;

    if (this.mode === 'tap-skip') {
      if (dist(pos, this.downPos) <= TAP_SKIP_MAX_DIST && elapsedMs <= TAP_SKIP_MAX_MS) {
        this.callbacks.onTapSkip();
      }
      this.resetInteraction();
      return;
    }

    if (this.mode === 'slide') {
      const arc = this.callbacks.launchArc;
      this.callbacks.onSlideStriker(clamp(pos.x, arc.minX, arc.maxX));
      this.resetInteraction();
      return;
    }

    if (this.mode === 'aim') {
      this.updateAimFromPointer(pos);
      const aim = this.currentAim;
      this.resetInteraction();
      this.callbacks.onAimUpdate(null);

      if (aim && !aim.isCancelled && aim.power > 0) {
        this.callbacks.onFire({ x: aim.velocity.x, y: aim.velocity.y });
      }
      return;
    }

    this.resetInteraction();
  };

  private readonly handlePointerCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;
    this.releasePointer(e.pointerId);
    const wasAiming = this.mode === 'aim';
    this.resetInteraction();
    if (wasAiming) {
      this.callbacks.onAimUpdate(null);
    }
  };

  constructor(canvas: HTMLCanvasElement, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    if (this.canvas.style && !this.canvas.style.touchAction) {
      this.canvas.style.touchAction = 'none';
    }

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
  }

  getAimState(): AimState | null {
    return this.currentAim;
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.resetInteraction();
  }

  private toVirtualCoords(e: PointerEvent): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    let objectFit: string | undefined;
    if (
      typeof window !== 'undefined' &&
      typeof window.getComputedStyle === 'function' &&
      typeof Element !== 'undefined' &&
      this.canvas instanceof Element
    ) {
      objectFit = window.getComputedStyle(this.canvas).objectFit;
    }
    return mapClientToVirtualCoords(e.clientX, e.clientY, rect, objectFit);
  }

  private updateAimFromPointer(pos: Vec2): void {
    const pullVec = sub(this.aimAnchor, pos);
    const pullDist = Math.hypot(pullVec.x, pullVec.y);

    if (pullDist < MIN_PULL) {
      const angle = pullDist > 1e-4 ? Math.atan2(pullVec.y, pullVec.x) : -Math.PI / 2;
      this.currentAim = {
        isDragging: true,
        isCancelled: true,
        launchAngle: angle,
        power: 0,
        velocity: { x: 0, y: 0 },
        previewPoints: [],
        impactPoint: null,
        impactNormal: null,
        firstHitKind: null,
      };
      this.callbacks.onAimUpdate(this.currentAim);
      return;
    }

    const clampedPull = clamp(pullDist, MIN_PULL, MAX_PULL);
    const power = clamp(clampedPull / MAX_PULL, 0, 1);
    const dir = normalize(pullVec);
    const velocity = scale(dir, power * MAX_SHOT_SPEED);
    const preview = this.callbacks.computePreview(velocity);

    this.currentAim = {
      isDragging: true,
      isCancelled: false,
      launchAngle: Math.atan2(dir.y, dir.x),
      power,
      velocity,
      previewPoints: preview.previewPoints,
      impactPoint: preview.impactPoint,
      impactNormal: preview.impactNormal,
      firstHitKind: preview.firstHitKind,
    };
    this.callbacks.onAimUpdate(this.currentAim);
  }

  private capturePointer(pointerId: number): void {
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic events without active browser pointer id
    }
  }

  private releasePointer(pointerId: number): void {
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore synthetic events
    }
  }

  private resetInteraction(): void {
    this.activePointerId = null;
    this.mode = 'idle';
    this.currentAim = null;
  }
}
