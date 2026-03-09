/**
 * logger.test.js — Test suite using Node's built-in test runner
 * Run: node --test logger.test.js
 */

const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { Logger, ConsoleTransport, FileTransport, MemoryTransport, LOG_LEVELS } = require('./logger');

// ─── MemoryTransport Tests ──────────────────────────────────────────────────

describe('MemoryTransport', () => {
  it('stores log entries', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ transports: [mem] });

    logger.info('hello', { user: 1 });
    const entries = mem.getEntries();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].message, 'hello');
    assert.equal(entries[0].level, 'INFO');
    assert.deepEqual(entries[0].metadata, { user: 1 });
  });

  it('respects maxEntries', () => {
    const mem = new MemoryTransport({ maxEntries: 3 });
    const logger = new Logger({ transports: [mem] });
    for (let i = 0; i < 5; i++) logger.info(`msg ${i}`);
    assert.equal(mem.getEntries().length, 3);
    assert.equal(mem.getEntries()[0].message, 'msg 2');
  });

  it('filters by level', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ transports: [mem] });
    logger.info('info msg');
    logger.warn('warn msg');
    logger.error('error msg');
    const warns = mem.getEntries({ level: 'WARN' });
    assert.equal(warns.length, 1);
    assert.equal(warns[0].message, 'warn msg');
  });

  it('clears entries', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ transports: [mem] });
    logger.info('a');
    logger.info('b');
    mem.clear();
    assert.equal(mem.getEntries().length, 0);
  });
});

// ─── Log Level Filtering ────────────────────────────────────────────────────

describe('Log level filtering', () => {
  it('blocks messages below minimum level', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ level: 'WARN', transports: [mem] });
    logger.debug('debug msg');
    logger.info('info msg');
    logger.warn('warn msg');
    logger.error('error msg');
    assert.equal(mem.getEntries().length, 2);
    assert.equal(mem.getEntries()[0].level, 'WARN');
    assert.equal(mem.getEntries()[1].level, 'ERROR');
  });

  it('setLevel changes filtering dynamically', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ level: 'ERROR', transports: [mem] });
    logger.info('before change');
    logger.setLevel('DEBUG');
    logger.info('after change');
    assert.equal(mem.getEntries().length, 1);
    assert.equal(mem.getEntries()[0].message, 'after change');
  });

  it('setLevel throws on invalid level', () => {
    const logger = new Logger();
    assert.throws(() => logger.setLevel('TRACE'), /Invalid log level/);
  });

  it('LOG_LEVELS has correct ordering', () => {
    assert.ok(LOG_LEVELS.DEBUG < LOG_LEVELS.INFO);
    assert.ok(LOG_LEVELS.INFO  < LOG_LEVELS.WARN);
    assert.ok(LOG_LEVELS.WARN  < LOG_LEVELS.ERROR);
  });
});

// ─── Entry Structure ────────────────────────────────────────────────────────

describe('Log entry structure', () => {
  it('includes timestamp, level, message, metadata', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ name: 'myapp', transports: [mem] });
    logger.error('DB error', { code: 500 });
    const [entry] = mem.getEntries();
    assert.ok(entry.timestamp);
    assert.ok(!isNaN(Date.parse(entry.timestamp)), 'timestamp is valid ISO date');
    assert.equal(entry.level, 'ERROR');
    assert.equal(entry.logger, 'myapp');
    assert.equal(entry.message, 'DB error');
    assert.deepEqual(entry.metadata, { code: 500 });
  });

  it('merges child context into metadata', () => {
    const mem = new MemoryTransport();
    const logger = new Logger({ transports: [mem] });
    const child = logger.child({ requestId: 'abc-123' });
    child.info('handled request', { status: 200 });
    const [entry] = mem.getEntries();
    assert.equal(entry.metadata.requestId, 'abc-123');
    assert.equal(entry.metadata.status, 200);
  });

  it('child does not mutate parent context', () => {
    const mem = new MemoryTransport();
    const parent = new Logger({ transports: [mem] });
    const child = parent.child({ childKey: 'val' });
    parent.info('parent msg');
    const entries = mem.getEntries();
    assert.equal(entries[0].metadata.childKey, undefined);
  });
});

// ─── Multiple Transports ────────────────────────────────────────────────────

describe('Multiple transports', () => {
  it('writes to all transports', () => {
    const mem1 = new MemoryTransport();
    const mem2 = new MemoryTransport();
    const logger = new Logger({ transports: [mem1, mem2] });
    logger.info('broadcast');
    assert.equal(mem1.getEntries().length, 1);
    assert.equal(mem2.getEntries().length, 1);
  });

  it('addTransport and removeTransport work', () => {
    const mem1 = new MemoryTransport();
    const mem2 = new MemoryTransport();
    const logger = new Logger({ transports: [mem1] });
    logger.addTransport(mem2);
    logger.info('both');
    assert.equal(mem2.getEntries().length, 1);
    logger.removeTransport(mem2);
    logger.info('only mem1');
    assert.equal(mem2.getEntries().length, 1); // unchanged
    assert.equal(mem1.getEntries().length, 2);
  });

  it('transport error is caught and does not crash logger', () => {
    const brokenTransport = { write: () => { throw new Error('disk full'); } };
    const mem = new MemoryTransport();
    const logger = new Logger({ transports: [brokenTransport, mem] });
    // Should not throw; mem should still receive the entry
    assert.doesNotThrow(() => logger.info('resilient'));
    assert.equal(mem.getEntries().length, 1);
  });
});

// ─── FileTransport ──────────────────────────────────────────────────────────

describe('FileTransport', () => {
  const testFile = path.join(__dirname, 'test-output.log');

  afterEach(() => {
    // Cleanup test files
    for (let i = 0; i <= 5; i++) {
      const f = i === 0 ? testFile : `${testFile}.${i}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('writes JSON lines to a file', () => {
    const file = new FileTransport({ filename: testFile, format: 'json' });
    const logger = new Logger({ transports: [file] });
    logger.info('file test', { x: 1 });
    const contents = fs.readFileSync(testFile, 'utf8').trim();
    const entry = JSON.parse(contents);
    assert.equal(entry.message, 'file test');
    assert.equal(entry.level, 'INFO');
  });

  it('rotates file when maxSize exceeded', () => {
    const file = new FileTransport({ filename: testFile, format: 'json', maxSize: 100 });
    const logger = new Logger({ transports: [file] });
    // Write enough to trigger rotation
    for (let i = 0; i < 20; i++) logger.info(`rotation test entry ${i}`);
    const rotated = fs.existsSync(`${testFile}.1`);
    assert.ok(rotated, 'rotated file should exist');
  });
});

console.log('\nAll tests defined. Run with: node --test logger.test.js\n');
