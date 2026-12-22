// Load .env if there is one. Real environment variables take precedence.
try {
  process.loadEnvFile();
} catch {
  // No .env file: the defaults below apply.
}

export const HOST = process.env.HOST || '0.0.0.0';
export const PORT = Number(process.env.PORT) || 3000;
export const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN?.trim() || '';

export const GRID_SIZE = 10;
export const FLEET = Object.freeze([
  { id: 'carrier', name: 'Carrier', length: 5 },
  { id: 'battleship', name: 'Battleship', length: 4 },
  { id: 'cruiser', name: 'Cruiser', length: 3 },
  { id: 'submarine', name: 'Submarine', length: 3 },
  { id: 'destroyer', name: 'Destroyer', length: 2 },
].map(Object.freeze));

export const ROOM_CODE_LENGTH = 4;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no O/0 or I/1
export const NAME_MAX_LENGTH = 20;
export const MAX_ROOMS = 1_000;

export const RECONNECT_GRACE_MS = 30_000;
export const IDLE_ROOM_TTL_MS = 30 * 60_000;
export const FINISHED_ROOM_TTL_MS = 10 * 60_000;
export const SWEEP_INTERVAL_MS = 60_000;

// Per-socket limits, as { max, windowMs }.
export const EVENT_RATE = Object.freeze({ max: 40, windowMs: 5_000 });
export const JOIN_RATE = Object.freeze({ max: 10, windowMs: 30_000 }); // slows room code guessing
export const CHAT_RATE = Object.freeze({ max: 5, windowMs: 5_000 });
export const CHAT_MAX_LENGTH = 200;

export const BOT_DELAY_MIN_MS = 450;
export const BOT_DELAY_MAX_MS = 800;
