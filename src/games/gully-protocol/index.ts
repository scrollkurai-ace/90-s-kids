import type { StreetGameModule } from '../gameRegistry';

/**
 * Placeholder module replaced cleanly by Worker 1 (gully-protocol-game).
 */
export const GULLY_PROTOCOL_MODULE: StreetGameModule = {
  id: 'gully-protocol',
  title: 'GULLY PROTOCOL: 1998',
  subtitle: '3-Stage Street Side-Scroller',
  badge: 'STORY',
  status: 'playable',
  accentColor: '#facc15',
  mount: (ctx) => {
    const el = document.createElement('div');
    el.className = 'gully-protocol-loading';
    ctx.container.appendChild(el);
    return {
      destroy: () => {
        el.remove();
      },
    };
  },
};

export const GULLY_PROTOCOL_GAME_MODULE = GULLY_PROTOCOL_MODULE;
