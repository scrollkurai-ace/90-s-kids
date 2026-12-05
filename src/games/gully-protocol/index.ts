import type { GameLaunchContext, StreetGameModule } from '../gameRegistry';
import { GullyProtocolGame } from './GullyProtocolGame';

export const GULLY_PROTOCOL_MODULE: StreetGameModule = {
  id: 'gully-protocol',
  title: 'GULLY PROTOCOL: 1998',
  subtitle: '3-Stage Street Side-Scroller',
  badge: 'STORY',
  status: 'playable',
  accentColor: '#facc15',
  mount: (ctx: GameLaunchContext) => new GullyProtocolGame(ctx),
};

export const GULLY_PROTOCOL_GAME_MODULE = GULLY_PROTOCOL_MODULE;

export * from './types';
export * from './rules';
export { GullyProtocolGame, type GullyProtocolGameOptions } from './GullyProtocolGame';
export { GullyProtocolRenderer } from './renderer';
export {
  GullyProtocolOverlay,
  type GullyProtocolOverlayCallbacks,
  type IGullyProtocolOverlay,
  type ReportCardPayload,
} from './overlay';
export {
  PROTOCOL_SCOPED_CSS,
  PROTOCOL_STYLE_ID,
  mountProtocolStyles,
} from './styles';
