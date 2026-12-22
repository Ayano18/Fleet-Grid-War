import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_DIFFICULTIES, BotAI } from '../src/botAI.js';
import {
  createDefenderState, generateRandomFleet, inBounds, resolveShot,
} from '../src/gameLogic.js';

const names = (cells) => cells.map((c) => `${c.row},${c.col}`).sort();
const hit = (row, col) => ({ row, col, outcome: 'hit' });
const miss = (row, col) => ({ row, col, outcome: 'miss' });

/** Plays a bot against a random fleet and returns its shots in order. */
function play(difficulty) {
  const bot = new BotAI({ difficulty });
  const board = createDefenderState(generateRandomFleet());
  const shots = [];
  for (;;) {
    const shot = bot.nextShot();
    const outcome = resolveShot(board, shot.row, shot.col);
    assert.ok(outcome.ok, `illegal shot ${JSON.stringify(shot)}: ${outcome.code}`);
    shots.push(shot);
    bot.recordResult({ ...shot, ...outcome });
    if (outcome.allSunk) return shots;
  }
}

for (const difficulty of BOT_DIFFICULTIES) {
  describe(`${difficulty} bot`, () => {
    it('covers the grid without repeats or shots out of bounds, then stops', () => {
      const bot = new BotAI({ difficulty });
      const seen = new Set();
      for (let i = 0; i < 100; i += 1) {
        const shot = bot.nextShot();
        assert.ok(inBounds(shot.row, shot.col));
        seen.add(`${shot.row},${shot.col}`);
        bot.recordResult(miss(shot.row, shot.col));
      }
      assert.equal(seen.size, 100);
      assert.equal(bot.nextShot(), null);
    });

    it('finishes 50 random games using only legal shots', () => {
      for (let i = 0; i < 50; i += 1) assert.ok(play(difficulty).length <= 100);
    });
  });
}

describe('normal and hard: chasing a ship', () => {
  it('hunts on one checkerboard colour while it has no hits', () => {
    const bot = new BotAI();
    const colours = new Set();
    for (let i = 0; i < 50; i += 1) {
      const { row, col } = bot.nextShot();
      bot.recordResult(miss(row, col));
      colours.add((row + col) % 2);
    }
    assert.equal(colours.size, 1);
  });

  it('targets the four neighbours after a hit', () => {
    const bot = new BotAI();
    bot.recordResult(hit(5, 5));
    assert.deepEqual(names(bot.queue), ['4,5', '5,4', '5,6', '6,5']);
    const { row, col } = bot.nextShot();
    assert.equal(Math.abs(row - 5) + Math.abs(col - 5), 1);
  });

  it('skips neighbours that are off the grid or already tried', () => {
    const bot = new BotAI();
    bot.recordResult(miss(0, 1));
    bot.recordResult(hit(0, 0));
    assert.deepEqual(names(bot.queue), ['1,0']);
  });

  it('keeps targeting after a miss next to a hit', () => {
    const bot = new BotAI();
    bot.recordResult(hit(5, 5));
    bot.recordResult(miss(4, 5));
    assert.deepEqual(names(bot.queue), ['5,4', '5,6', '6,5']);
  });

  it('locks onto the axis after two hits in a line', () => {
    const across = new BotAI();
    across.recordResult(hit(5, 5));
    across.recordResult(hit(5, 6));
    assert.deepEqual(names(across.queue), ['5,4', '5,7']);

    const down = new BotAI();
    down.recordResult(hit(5, 5));
    down.recordResult(hit(6, 5));
    down.recordResult(miss(7, 5));
    assert.deepEqual(names(down.queue), ['4,5']);
  });

  it('tries the sides when a line is blocked at both ends', () => {
    const bot = new BotAI();
    bot.recordResult(hit(5, 5));
    bot.recordResult(hit(5, 6));
    bot.recordResult(miss(5, 4));
    bot.recordResult(miss(5, 7));
    assert.deepEqual(names(bot.queue), ['4,5', '4,6', '6,5', '6,6']);
  });

  it('clears the queue when a ship sinks', () => {
    const bot = new BotAI();
    bot.recordResult(hit(5, 5));
    bot.recordResult({
      row: 5, col: 6, outcome: 'sunk', sunkShip: { id: 'destroyer', cells: [{ row: 5, col: 5 }, { row: 5, col: 6 }] },
    });
    assert.deepEqual(bot.queue, []);
    assert.deepEqual(bot.openHits, []);
  });

  it('still chases a touching ship it hit along the way', () => {
    const bot = new BotAI();
    bot.recordResult(hit(4, 5)); // a different ship
    bot.recordResult(hit(5, 5));
    bot.recordResult({
      row: 5, col: 6, outcome: 'sunk', sunkShip: { id: 'destroyer', cells: [{ row: 5, col: 5 }, { row: 5, col: 6 }] },
    });
    assert.deepEqual(names(bot.queue), ['3,5', '4,4', '4,6']);
  });

  it('chases on normal too, but searches the whole grid', () => {
    const bot = new BotAI({ difficulty: 'normal' });
    const colours = new Set();
    for (let i = 0; i < 40; i += 1) {
      const { row, col } = bot.nextShot();
      bot.recordResult(miss(row, col));
      colours.add((row + col) % 2);
    }
    assert.equal(colours.size, 2);
    bot.recordResult(hit(5, 5));
    assert.ok(bot.queue.every(({ row, col }) => Math.abs(row - 5) + Math.abs(col - 5) === 1));
  });

  it('does not chase on easy', () => {
    const bot = new BotAI({ difficulty: 'easy' });
    bot.recordResult(hit(5, 5));
    assert.deepEqual(bot.queue, []);
  });
});

describe('brutal and insane: working out what fits', () => {
  for (const difficulty of ['brutal', 'insane']) {
    it(`${difficulty} opens near the middle, where most ships fit`, () => {
      for (let i = 0; i < 20; i += 1) {
        const { row, col } = new BotAI({ difficulty }).nextShot();
        assert.ok(row >= 3 && row <= 6 && col >= 3 && col <= 6, `${row},${col}`);
      }
    });

    it(`${difficulty} fires next to a hit, then along the line`, () => {
      const bot = new BotAI({ difficulty });
      bot.recordResult(hit(5, 5));
      const { row, col } = bot.nextShot();
      assert.equal(Math.abs(row - 5) + Math.abs(col - 5), 1);
      const line = new BotAI({ difficulty });
      line.recordResult(hit(5, 5));
      line.recordResult(hit(5, 6));
      const next = line.nextShot();
      assert.equal(next.row, 5);
      assert.ok(next.col === 4 || next.col === 7);
    });
  }

  it('skips gaps that no remaining ship fits in', () => {
    const bot = new BotAI({ difficulty: 'brutal' });
    for (const [row, col] of [[0, 1], [1, 0]]) bot.recordResult(miss(row, col));
    // At least 48 misses are needed before nothing fits anywhere and it has to guess.
    const shots = Array.from({ length: 40 }, () => {
      const shot = bot.nextShot();
      bot.recordResult(miss(shot.row, shot.col));
      return `${shot.row},${shot.col}`;
    });
    assert.equal(shots.includes('0,0'), false);
  });

  it('fires again after a hit on insane only', () => {
    const again = BOT_DIFFICULTIES.filter((difficulty) => new BotAI({ difficulty }).firesAgainAfterHit);
    assert.deepEqual(again, ['insane']);
  });
});

describe('difficulty order', () => {
  it('needs fewer shots at each step up to brutal', () => {
    const average = (difficulty) => {
      let total = 0;
      for (let i = 0; i < 150; i += 1) total += play(difficulty).length;
      return total / 150;
    };
    const [easy, normal, hard, brutal] = ['easy', 'normal', 'hard', 'brutal'].map(average);
    assert.ok(easy > normal && normal > hard && hard > brutal, `${easy} ${normal} ${hard} ${brutal}`);
  });
});
