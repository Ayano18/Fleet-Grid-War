import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, validateChatText } from '../src/chat.js';

describe('validateChatText', () => {
  it('trims surrounding whitespace', () => {
    assert.deepEqual(validateChatText('  good game \n'), { ok: true, text: 'good game' });
  });

  it('rejects empty, blank and non-text messages', () => {
    for (const bad of ['', '   \n\t', undefined, null, 42, {}, ['hi']]) {
      assert.equal(validateChatText(bad).ok, false);
    }
  });

  it('allows 200 characters after trimming, and no more', () => {
    assert.ok(validateChatText(` ${'x'.repeat(200)} `).ok);
    assert.equal(validateChatText('x'.repeat(201)).code, 'CHAT_TOO_LONG');
  });

  it('passes markup through untouched, because the client renders plain text', () => {
    const text = '<img src=x onerror=alert(1)>';
    assert.equal(validateChatText(text).text, text);
  });
});

describe('createRateLimiter', () => {
  it('blocks a burst, then recovers as the window slides', () => {
    let time = 0;
    const allow = createRateLimiter({ max: 2, windowMs: 1000, now: () => time });
    assert.equal(allow(), true);
    time = 500;
    assert.equal(allow(), true);
    assert.equal(allow(), false);
    time = 1000; // the first message has aged out, the second has not
    assert.equal(allow(), true);
    assert.equal(allow(), false);
  });

  it('keeps each limiter separate', () => {
    const options = { max: 1, windowMs: 1000, now: () => 0 };
    const [a, b] = [createRateLimiter(options), createRateLimiter(options)];
    assert.ok(a());
    assert.equal(a(), false);
    assert.ok(b());
  });
});
