'use strict';

const { Cache } = require('./cache');

const tests = [];
let passed = 0;
let failed = 0;

function test(description, fn) {
  tests.push({ description, fn });
}

function assert(condition, msg = 'Assertion failed') {
  if (!condition) throw new Error(msg);
}

function assertEqual(a, b) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) throw new Error(`Expected ${sb} but got ${sa}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

console.log('\n-- set / get -------------------------------------------------');

test('stores and retrieves a string', () => {
  const c = new Cache();
  c.set('greeting', 'hello');
  assertEqual(c.get('greeting'), 'hello');
  c.destroy();
});

test('stores and retrieves a number', () => {
  const c = new Cache();
  c.set('n', 42);
  assertEqual(c.get('n'), 42);
  c.destroy();
});

test('stores and retrieves an object', () => {
  const c = new Cache();
  c.set('obj', { x: 1, y: [2, 3] });
  assertEqual(c.get('obj'), { x: 1, y: [2, 3] });
  c.destroy();
});

test('stores and retrieves null', () => {
  const c = new Cache();
  c.set('nil', null);
  assertEqual(c.get('nil'), null);
  c.destroy();
});

test('returns undefined for missing keys', () => {
  const c = new Cache();
  assertEqual(c.get('nope'), undefined);
  c.destroy();
});

test('overwrites an existing key', () => {
  const c = new Cache();
  c.set('k', 'old').set('k', 'new');
  assertEqual(c.get('k'), 'new');
  c.destroy();
});

console.log('\n-- del / clear ----------------------------------------------');

test('del removes a key', () => {
  const c = new Cache();
  c.set('a', 1);
  assert(c.del('a'), 'del should return true');
  assertEqual(c.get('a'), undefined);
  c.destroy();
});

test('del returns false for absent key', () => {
  const c = new Cache();
  assert(!c.del('ghost'), 'del should return false');
  c.destroy();
});

test('clear removes all entries', () => {
  const c = new Cache();
  c.set('x', 1).set('y', 2).set('z', 3);
  c.clear();
  assertEqual(c.stats().entries, 0);
  c.destroy();
});

console.log('\n-- has -------------------------------------------------------');

test('has returns true for live key', () => {
  const c = new Cache();
  c.set('k', 'v');
  assert(c.has('k'));
  c.destroy();
});

test('has returns false for absent key', () => {
  const c = new Cache();
  assert(!c.has('nope'));
  c.destroy();
});

console.log('\n-- TTL expiration -------------------------------------------');

test('get returns value before TTL expires', async () => {
  const c = new Cache();
  c.set('k', 'alive', 1);
  assertEqual(c.get('k'), 'alive');
  c.destroy();
});

test('get returns undefined after TTL expires', async () => {
  const c = new Cache();
  c.set('k', 'gone', 0.05);
  await sleep(100);
  assertEqual(c.get('k'), undefined);
  c.destroy();
});

test('has returns false after TTL expires', async () => {
  const c = new Cache();
  c.set('k', 'poof', 0.05);
  await sleep(100);
  assert(!c.has('k'));
  c.destroy();
});

test('no TTL means entry persists', async () => {
  const c = new Cache();
  c.set('forever', 42);
  await sleep(50);
  assertEqual(c.get('forever'), 42);
  c.destroy();
});

console.log('\n-- ttl() / remainingTtl() -----------------------------------');

test('ttl() extends expiry on existing key', async () => {
  const c = new Cache();
  c.set('k', 'v', 0.05);
  c.ttl('k', 1);
  await sleep(100);
  assert(c.has('k'), 'key should still be alive after extension');
  c.destroy();
});

test('ttl() returns false for absent key', () => {
  const c = new Cache();
  assert(!c.ttl('ghost', 10));
  c.destroy();
});

test('ttl(key, 0) removes expiry', async () => {
  const c = new Cache();
  c.set('k', 'v', 0.05);
  c.ttl('k', 0);
  await sleep(100);
  assert(c.has('k'));
  c.destroy();
});

test('remainingTtl returns approx seconds left', () => {
  const c = new Cache();
  c.set('k', 'v', 10);
  const r = c.remainingTtl('k');
  assert(r >= 9 && r <= 10, `Expected ~10, got ${r}`);
  c.destroy();
});

test('remainingTtl returns null for key with no TTL', () => {
  const c = new Cache();
  c.set('k', 'v');
  assertEqual(c.remainingTtl('k'), null);
  c.destroy();
});

test('remainingTtl returns -1 for missing key', () => {
  const c = new Cache();
  assertEqual(c.remainingTtl('nope'), -1);
  c.destroy();
});

console.log('\n-- stats -----------------------------------------------------');

test('stats.entries counts live keys', () => {
  const c = new Cache();
  c.set('a', 1).set('b', 2).set('c', 3);
  assertEqual(c.stats().entries, 3);
  c.del('b');
  assertEqual(c.stats().entries, 2);
  c.destroy();
});

test('stats.hits increments on successful get', () => {
  const c = new Cache();
  c.set('k', 'v');
  c.get('k');
  c.get('k');
  assertEqual(c.stats().hits, 2);
  c.destroy();
});

test('stats.misses increments on absent key', () => {
  const c = new Cache();
  c.get('x');
  c.get('y');
  assertEqual(c.stats().misses, 2);
  c.destroy();
});

test('stats.hitRate is correct', () => {
  const c = new Cache();
  c.set('k', 'v');
  c.get('k');
  c.get('no');
  assertEqual(c.stats().hitRate, 0.5);
  c.destroy();
});

test('stats.hitRate is 0 when no lookups performed', () => {
  const c = new Cache();
  assertEqual(c.stats().hitRate, 0);
  c.destroy();
});

test('expired entries are excluded from stats.entries', async () => {
  const c = new Cache();
  c.set('live', 1, 1);
  c.set('dead', 2, 0.05);
  await sleep(100);
  assertEqual(c.stats().entries, 1);
  c.destroy();
});

test('resetStats resets hits and misses', () => {
  const c = new Cache();
  c.set('k', 'v');
  c.get('k');
  c.get('nope');
  c.resetStats();
  const s = c.stats();
  assertEqual(s.hits, 0);
  assertEqual(s.misses, 0);
  c.destroy();
});

console.log('\n-- edge cases ------------------------------------------------');

test('large number of keys', () => {
  const c = new Cache();
  for (let i = 0; i < 10000; i++) c.set(`key:${i}`, i);
  assertEqual(c.stats().entries, 10000);
  assertEqual(c.get('key:9999'), 9999);
  c.destroy();
});

test('key can be any non-empty string including spaces', () => {
  const c = new Cache();
  c.set('hello world!@#', 'special');
  assertEqual(c.get('hello world!@#'), 'special');
  c.destroy();
});

async function run() {
  for (const { description, fn } of tests) {
    try {
      await fn();
      console.log(`  PASS ${description}`);
      passed++;
    } catch (err) {
      console.error(`  FAIL ${description}`);
      console.error(`     -> ${err.message}`);
      failed++;
    }
  }

  console.log('\n------------------------------------------------------------');
  console.log(`  Results: ${passed} passed, ${failed} failed\n`);

  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});