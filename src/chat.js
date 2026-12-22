import { CHAT_MAX_LENGTH } from './config.js';
import { fail } from './gameLogic.js';

export function validateChatText(input) {
  if (typeof input !== 'string') return fail('CHAT_INVALID', 'Messages must be text.');
  const text = input.trim();
  if (!text) return fail('CHAT_EMPTY', 'Type a message first.');
  if (text.length > CHAT_MAX_LENGTH) {
    return fail('CHAT_TOO_LONG', `Keep messages to ${CHAT_MAX_LENGTH} characters or fewer.`);
  }
  return { ok: true, text };
}

/** Sliding window limiter. Returns a function that says whether to allow one more. */
export function createRateLimiter({ max, windowMs, now = Date.now }) {
  let recent = [];
  return () => {
    const time = now();
    recent = recent.filter((t) => time - t < windowMs);
    if (recent.length >= max) return false;
    recent.push(time);
    return true;
  };
}
