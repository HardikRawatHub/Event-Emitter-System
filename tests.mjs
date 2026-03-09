'use strict';

import { EventEmitter, patternToRegex, isWildcard } from './src/EventEmitter.mjs';

// ─── Tiny test harness ────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];

async function test(label, fn) {
  try {
    await fn();
    console.log(`  ✓  ${label}`);
    passed++;
  } catch (err) {
    console.error(`  ✗  ${label}`);
    console.error(`       ${err.message}`);
    failures.push({ label, err });
    failed++;
  }
}

function assert(condition, msg = 'Assertion failed') {
  if (!condition) throw new Error(msg);
}

function assertEqual(a, b, msg) {
  if (a !== b) {
    throw new Error(msg ?? `Expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  }
}

function assertDeepEqual(a, b, msg) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) {
    throw new Error(msg ?? `Expected ${sb}, got ${sa}`);
  }
}

// ─── Helper ───────────────────────────────────────────────────────────────────
function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. patternToRegex / isWildcard utilities
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── Utility: patternToRegex / isWildcard ──');

await test('isWildcard returns false for exact names', () => {
  assert(!isWildcard('user.created'));
  assert(!isWildcard('order'));
});

await test('isWildcard returns true for patterns with *', () => {
  assert(isWildcard('user.*'));
  assert(isWildcard('**.created'));
  assert(isWildcard('*'));
});

await test('* matches single segment', () => {
  const re = patternToRegex('user.*');
  assert(re.test('user.created'));
  assert(re.test('user.deleted'));
  assert(!re.test('user.role.assigned')); // two extra segments
  assert(!re.test('order.created'));
});

await test('** matches multiple segments', () => {
  const re = patternToRegex('user.**');
  assert(re.test('user.role.assigned'));
  assert(re.test('user.a.b.c'));
  assert(!re.test('order.created'));
});

await test('exact pattern matches only itself', () => {
  const re = patternToRegex('user.created');
  assert(re.test('user.created'));
  assert(!re.test('user.deleted'));
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. on / emit — basic
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── on / emit ──');

await test('handler is called when event is emitted', async () => {
  const ee = new EventEmitter();
  let called = false;
  ee.on('ping', () => { called = true; });
  await ee.emit('ping');
  assert(called, 'handler was not called');
});

await test('emit returns true when at least one listener exists', async () => {
  const ee = new EventEmitter();
  ee.on('ping', () => {});
  const result = await ee.emit('ping');
  assert(result === true);
});

await test('emit returns false when no listeners exist', async () => {
  const ee = new EventEmitter();
  const result = await ee.emit('ping');
  assert(result === false);
});

await test('multiple listeners on the same event are all called', async () => {
  const ee = new EventEmitter();
  let count = 0;
  ee.on('ping', () => count++);
  ee.on('ping', () => count++);
  ee.on('ping', () => count++);
  await ee.emit('ping');
  assertEqual(count, 3);
});

await test('listeners receive forwarded arguments', async () => {
  const ee = new EventEmitter();
  let received;
  ee.on('data', (a, b) => { received = [a, b]; });
  await ee.emit('data', 42, 'hello');
  assertDeepEqual(received, [42, 'hello']);
});

await test('on() is chainable', () => {
  const ee = new EventEmitter();
  const result = ee.on('a', () => {}).on('b', () => {});
  assert(result === ee);
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. once
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── once ──');

await test('once handler is called exactly once', async () => {
  const ee = new EventEmitter();
  let count = 0;
  ee.once('ping', () => count++);
  await ee.emit('ping');
  await ee.emit('ping');
  await ee.emit('ping');
  assertEqual(count, 1);
});

await test('once listener is removed after firing', async () => {
  const ee = new EventEmitter();
  ee.once('ping', () => {});
  await ee.emit('ping');
  assertEqual(ee.listenerCount('ping'), 0);
});

await test('once is chainable', () => {
  const ee = new EventEmitter();
  const result = ee.once('a', () => {}).once('b', () => {});
  assert(result === ee);
});

await test('once receives forwarded arguments', async () => {
  const ee = new EventEmitter();
  let received;
  ee.once('greet', (msg) => { received = msg; });
  await ee.emit('greet', 'hello');
  assertEqual(received, 'hello');
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. off
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── off ──');

await test('off removes a specific listener', async () => {
  const ee = new EventEmitter();
  let count = 0;
  const handler = () => count++;
  ee.on('ping', handler);
  ee.off('ping', handler);
  await ee.emit('ping');
  assertEqual(count, 0);
});

await test('off without fn removes all listeners for event', async () => {
  const ee = new EventEmitter();
  let count = 0;
  ee.on('ping', () => count++);
  ee.on('ping', () => count++);
  ee.off('ping');
  await ee.emit('ping');
  assertEqual(count, 0);
});

await test('off on non-existent event is a no-op', () => {
  const ee = new EventEmitter();
  // should not throw
  ee.off('ghost');
  ee.off('ghost', () => {});
});

await test('off only removes matched listener, keeps others', async () => {
  const ee = new EventEmitter();
  let a = 0, b = 0;
  const ha = () => a++;
  const hb = () => b++;
  ee.on('ping', ha);
  ee.on('ping', hb);
  ee.off('ping', ha);
  await ee.emit('ping');
  assertEqual(a, 0);
  assertEqual(b, 1);
});

await test('off is chainable', () => {
  const ee = new EventEmitter();
  const h = () => {};
  ee.on('a', h);
  const result = ee.off('a', h).on('b', h);
  assert(result === ee);
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. Wildcard emit
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── Wildcard emit ──');

await test('emit("user.*") triggers user.created and user.deleted listeners', async () => {
  const ee = new EventEmitter();
  const hits = [];
  ee.on('user.created', () => hits.push('created'));
  ee.on('user.deleted', () => hits.push('deleted'));
  ee.on('order.created', () => hits.push('order'));
  await ee.emit('user.*');
  assert(hits.includes('created'), 'user.created not hit');
  assert(hits.includes('deleted'), 'user.deleted not hit');
  assert(!hits.includes('order'), 'order.created should NOT be hit');
});

await test('on("user.*") catches user.created emit', async () => {
  const ee = new EventEmitter();
  let called = false;
  ee.on('user.*', () => { called = true; });
  await ee.emit('user.created');
  assert(called, 'wildcard listener not triggered by exact emit');
});

await test('on("**") catches any event', async () => {
  const ee = new EventEmitter();
  const hits = [];
  ee.on('**', (e) => hits.push(e));
  await ee.emit('user.created', 'payload');
  await ee.emit('order.shipped', 'payload');
  // ** listener should have fired twice
  assertEqual(hits.length, 2);
});

await test('emit wildcard only matches registered events', async () => {
  const ee = new EventEmitter();
  let count = 0;
  ee.on('a.x', () => count++);
  await ee.emit('b.*'); // should not match a.x
  assertEqual(count, 0);
});

// ═════════════════════════════════════════════════════════════════════════════
// 6. Async handlers
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── Async handlers ──');

await test('async handlers are awaited (sequential emit)', async () => {
  const ee = new EventEmitter();
  const order = [];
  ee.on('step', async () => {
    await delay(10);
    order.push(1);
  });
  ee.on('step', async () => {
    await delay(5);
    order.push(2);
  });
  await ee.emit('step');
  assertDeepEqual(order, [1, 2], 'handlers should be awaited in order');
});

await test('emitParallel fires all handlers concurrently', async () => {
  const ee = new EventEmitter();
  const order = [];
  ee.on('step', async () => {
    await delay(30);
    order.push('slow');
  });
  ee.on('step', async () => {
    await delay(5);
    order.push('fast');
  });
  await ee.emitParallel('step');
  // fast completes before slow
  assertDeepEqual(order, ['fast', 'slow']);
});

await test('async once handler is removed after resolving', async () => {
  const ee = new EventEmitter();
  let count = 0;
  ee.once('tick', async () => {
    await delay(5);
    count++;
  });
  await ee.emit('tick');
  await ee.emit('tick');
  assertEqual(count, 1);
});

// ═════════════════════════════════════════════════════════════════════════════
// 7. Error handling
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── Error handling ──');

await test('errors in handlers emit on "error" event (default)', async () => {
  const ee = new EventEmitter();
  let errorCaught = null;
  ee.on('error', (err) => { errorCaught = err; });
  ee.on('boom', () => { throw new Error('kaboom'); });
  await ee.emit('boom');
  assert(errorCaught instanceof Error);
  assertEqual(errorCaught.message, 'kaboom');
});

await test('throwOnHandlerError=true re-throws sync errors', async () => {
  const ee = new EventEmitter({ throwOnHandlerError: true });
  ee.on('boom', () => { throw new Error('rethrown'); });
  let threw = false;
  try {
    await ee.emit('boom');
  } catch (e) {
    threw = true;
    assertEqual(e.message, 'rethrown');
  }
  assert(threw, 'error should have been re-thrown');
});

await test('throwOnHandlerError=true re-throws async errors', async () => {
  const ee = new EventEmitter({ throwOnHandlerError: true });
  ee.on('boom', async () => { throw new Error('async-rethrown'); });
  let threw = false;
  try {
    await ee.emit('boom');
  } catch (e) {
    threw = true;
    assertEqual(e.message, 'async-rethrown');
  }
  assert(threw);
});

await test('on() throws TypeError for non-function listener', () => {
  const ee = new EventEmitter();
  let threw = false;
  try {
    ee.on('ping', 'not-a-function');
  } catch (e) {
    threw = true;
    assert(e instanceof TypeError);
  }
  assert(threw);
});

await test('on() throws TypeError for empty event name', () => {
  const ee = new EventEmitter();
  let threw = false;
  try {
    ee.on('', () => {});
  } catch (e) {
    threw = true;
    assert(e instanceof TypeError);
  }
  assert(threw);
});

// ═════════════════════════════════════════════════════════════════════════════
// 8. Utility methods
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── Utility methods ──');

await test('listenerCount returns correct count', () => {
  const ee = new EventEmitter();
  assertEqual(ee.listenerCount('ping'), 0);
  ee.on('ping', () => {});
  ee.on('ping', () => {});
  assertEqual(ee.listenerCount('ping'), 2);
});

await test('listeners() returns array of handler functions', () => {
  const ee = new EventEmitter();
  const h1 = () => {};
  const h2 = () => {};
  ee.on('ping', h1);
  ee.on('ping', h2);
  const ls = ee.listeners('ping');
  assert(ls.includes(h1) && ls.includes(h2));
  assertEqual(ls.length, 2);
});

await test('eventNames() returns all registered events', () => {
  const ee = new EventEmitter();
  ee.on('a', () => {});
  ee.on('b', () => {});
  const names = ee.eventNames();
  assert(names.includes('a') && names.includes('b'));
});

await test('removeAllListeners() clears everything', async () => {
  const ee = new EventEmitter();
  let count = 0;
  ee.on('a', () => count++);
  ee.on('b', () => count++);
  ee.removeAllListeners();
  await ee.emit('a');
  await ee.emit('b');
  assertEqual(count, 0);
  assertEqual(ee.eventNames().length, 0);
});

await test('removeAllListeners(event) only clears that event', async () => {
  const ee = new EventEmitter();
  let a = 0, b = 0;
  ee.on('a', () => a++);
  ee.on('b', () => b++);
  ee.removeAllListeners('a');
  await ee.emit('a');
  await ee.emit('b');
  assertEqual(a, 0);
  assertEqual(b, 1);
});

await test('setMaxListeners validates input', () => {
  const ee = new EventEmitter();
  let threw = false;
  try {
    ee.setMaxListeners(-1);
  } catch (e) {
    threw = true;
    assert(e instanceof RangeError);
  }
  assert(threw);
});

await test('waitFor resolves with next emission args', async () => {
  const ee = new EventEmitter();
  setTimeout(() => ee.emit('tick', 42, 'hello'), 10);
  const args = await ee.waitFor('tick');
  assertDeepEqual(args, [42, 'hello']);
});

// ═════════════════════════════════════════════════════════════════════════════
// 9. Edge cases
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── Edge cases ──');

await test('handler added during emit is not called in same emit', async () => {
  const ee = new EventEmitter();
  let lateCount = 0;
  ee.on('ping', () => {
    ee.on('ping', () => lateCount++); // added mid-emit
  });
  await ee.emit('ping');
  assertEqual(lateCount, 0, 'late handler should not fire in same emit cycle');
});

await test('removing listener inside handler is safe', async () => {
  const ee = new EventEmitter();
  let count = 0;
  const h = () => {
    count++;
    ee.off('ping', h);
  };
  ee.on('ping', h);
  await ee.emit('ping');
  await ee.emit('ping');
  assertEqual(count, 1);
});

await test('same function registered twice fires twice', async () => {
  const ee = new EventEmitter();
  // Note: Set deduplicates — same *descriptor object* won't be added twice,
  // but each call to on() creates a new descriptor.
  let count = 0;
  const h = () => count++;
  ee.on('ping', h);
  ee.on('ping', h);
  await ee.emit('ping');
  assertEqual(count, 2);
});

await test('emitting with no args works', async () => {
  const ee = new EventEmitter();
  let called = false;
  ee.on('ping', () => { called = true; });
  await ee.emit('ping');
  assert(called);
});

// ═════════════════════════════════════════════════════════════════════════════
// Results
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n' + '═'.repeat(50));
console.log(`  Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
console.log('═'.repeat(50));

if (failed > 0) {
  console.error('\nFailed tests:');
  for (const { label, err } of failures) {
    console.error(`  ✗ ${label}: ${err.message}`);
  }
  process.exit(1);
} else {
  console.log('\n  All tests passed! 🎉\n');
}
