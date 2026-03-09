'use strict';

/**
 * Test suite for ConfigManager
 * Run with:  node test/config.test.js
 * No external test framework required – uses a tiny built-in harness.
 */

const path = require('path');
const fs   = require('fs');
const os   = require('os');

// ── Import the module under test ──────────────────────────────────────────────
const ConfigManager = require('./ConfigManager');

// ── Minimal test harness ──────────────────────────────────────────────────────
let passed = 0, failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌  ${name}`);
    console.error(`       ${err.message}`);
    failed++;
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(
      msg || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertDeepEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(msg || `Expected ${e}, got ${a}`);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Write a temp JSON file and return its path. */
function tmpJson(obj) {
  const p = path.join(os.tmpdir(), `cfg_test_${Date.now()}_${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(p, JSON.stringify(obj));
  return p;
}

// ── Test sections ─────────────────────────────────────────────────────────────

console.log('\n📦  ConfigManager – Test Suite\n');

// ─── 1. get / set / has / delete ─────────────────────────────────────────────
console.log('1. Core API (get / set / has / delete)');

test('get returns undefined for missing key', () => {
  const c = new ConfigManager();
  assertEqual(c.get('foo'), undefined);
});

test('get returns defaultValue for missing key', () => {
  const c = new ConfigManager();
  assertEqual(c.get('foo', 42), 42);
});

test('set + get flat key', () => {
  const c = new ConfigManager();
  c.set('name', 'Alice');
  assertEqual(c.get('name'), 'Alice');
});

test('set + get nested key', () => {
  const c = new ConfigManager();
  c.set('db.host', 'localhost');
  assertEqual(c.get('db.host'), 'localhost');
});

test('set creates intermediate objects', () => {
  const c = new ConfigManager();
  c.set('a.b.c.d', 99);
  assertEqual(c.get('a.b.c.d'), 99);
});

test('has returns true for existing key', () => {
  const c = new ConfigManager();
  c.set('x', 1);
  assert(c.has('x'));
});

test('has returns false for absent key', () => {
  const c = new ConfigManager();
  assert(!c.has('missing'));
});

test('delete removes a key and returns true', () => {
  const c = new ConfigManager();
  c.set('k', 'v');
  const removed = c.delete('k');
  assert(removed);
  assert(!c.has('k'));
});

test('delete returns false for absent key', () => {
  const c = new ConfigManager();
  assert(!c.delete('nope'));
});

test('get returns whole subtree when path points to object', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('db.host', 'h');
  c.set('db.port', 5432);
  assertDeepEqual(c.get('db'), { host: 'h', port: 5432 });
});

// ─── 2. File loading ──────────────────────────────────────────────────────────
console.log('\n2. File loading');

test('load reads a JSON file', () => {
  const p = tmpJson({ app: { name: 'test' } });
  const c = new ConfigManager({ interpolate: false });
  c.load(p);
  assertEqual(c.get('app.name'), 'test');
  fs.unlinkSync(p);
});

test('load deep-merges into existing config', () => {
  const p = tmpJson({ b: 2 });
  const c = new ConfigManager({ interpolate: false });
  c.set('a', 1);
  c.load(p);
  assertEqual(c.get('a'), 1);
  assertEqual(c.get('b'), 2);
  fs.unlinkSync(p);
});

test('load is chainable', () => {
  const p = tmpJson({ x: 10 });
  const c = new ConfigManager({ interpolate: false });
  const ret = c.load(p);
  assert(ret === c);
  fs.unlinkSync(p);
});

test('load throws for non-existent file', () => {
  const c = new ConfigManager();
  let threw = false;
  try { c.load('/tmp/_no_such_file_ever_.json'); } catch { threw = true; }
  assert(threw, 'Should throw for missing file');
});

test('load throws for malformed JSON', () => {
  const p = path.join(os.tmpdir(), 'bad.json');
  fs.writeFileSync(p, '{ bad json }');
  const c = new ConfigManager();
  let threw = false;
  try { c.load(p); } catch { threw = true; }
  assert(threw, 'Should throw for invalid JSON');
  fs.unlinkSync(p);
});

// ─── 3. Environment variable interpolation ────────────────────────────────────
console.log('\n3. Environment variable interpolation');

test('interpolates ${VAR} placeholders', () => {
  process.env._TEST_HOST = 'db.example.com';
  const c = new ConfigManager();
  c.set('host', '${_TEST_HOST}');
  assertEqual(c.get('host'), 'db.example.com');
  delete process.env._TEST_HOST;
});

test('leaves ${VAR} intact when env var is absent', () => {
  delete process.env._TEST_MISSING;
  const c = new ConfigManager();
  c.set('host', '${_TEST_MISSING}');
  assertEqual(c.get('host'), '${_TEST_MISSING}');
});

test('interpolates a value with multiple placeholders', () => {
  process.env._T_USER = 'admin';
  process.env._T_PASS = 'secret';
  const c = new ConfigManager();
  c.set('dsn', 'postgres://${_T_USER}:${_T_PASS}@localhost');
  assertEqual(c.get('dsn'), 'postgres://admin:secret@localhost');
  delete process.env._T_USER;
  delete process.env._T_PASS;
});

test('interpolation disabled when interpolate:false', () => {
  process.env._T_RAW = 'SHOULD_NOT_APPEAR';
  const c = new ConfigManager({ interpolate: false });
  c.set('v', '${_T_RAW}');
  assertEqual(c.get('v'), '${_T_RAW}');
  delete process.env._T_RAW;
});

test('toObject returns fully interpolated config', () => {
  process.env._T_ENV = 'production';
  const c = new ConfigManager();
  c.set('env', '${_T_ENV}');
  c.set('static', 'hello');
  const obj = c.toObject();
  assertEqual(obj.env, 'production');
  assertEqual(obj.static, 'hello');
  delete process.env._T_ENV;
});

test('interpolates nested object values', () => {
  process.env._T_DB = 'mydb';
  const c = new ConfigManager();
  c.set('db.name', 'app_${_T_DB}');
  assertEqual(c.get('db.name'), 'app_mydb');
  delete process.env._T_DB;
});

test('interpolates array items', () => {
  process.env._T_ITEM = 'bar';
  const c = new ConfigManager();
  c.set('list', ['foo', '${_T_ITEM}', 'baz']);
  const list = c.get('list');
  assertDeepEqual(list, ['foo', 'bar', 'baz']);
  delete process.env._T_ITEM;
});

// ─── 4. Schema validation ─────────────────────────────────────────────────────
console.log('\n4. Schema validation');

test('validates a correct config – no errors', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('port', 3000);
  const { valid, errors } = c.validate({
    type: 'object',
    properties: { port: { type: 'integer', minimum: 1, maximum: 65535 } }
  });
  assert(valid, errors.join('; '));
});

test('catches wrong type', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('port', 'three-thousand');
  const { valid } = c.validate({
    type: 'object',
    properties: { port: { type: 'integer' } }
  });
  assert(!valid);
});

test('catches missing required field', () => {
  const c = new ConfigManager({ interpolate: false });
  const { valid, errors } = c.validate({
    type: 'object',
    required: ['host', 'port']
  });
  assert(!valid);
  assert(errors.some(e => e.includes('host')));
  assert(errors.some(e => e.includes('port')));
});

test('catches minimum violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('port', 0);
  const { valid } = c.validate({
    type: 'object',
    properties: { port: { type: 'integer', minimum: 1 } }
  });
  assert(!valid);
});

test('catches maximum violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('timeout', 99999);
  const { valid } = c.validate({
    type: 'object',
    properties: { timeout: { type: 'number', maximum: 30000 } }
  });
  assert(!valid);
});

test('catches minLength violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('key', 'ab');
  const { valid } = c.validate({
    type: 'object',
    properties: { key: { type: 'string', minLength: 5 } }
  });
  assert(!valid);
});

test('catches maxLength violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('name', 'waytoolong');
  const { valid } = c.validate({
    type: 'object',
    properties: { name: { type: 'string', maxLength: 4 } }
  });
  assert(!valid);
});

test('catches enum violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('level', 'trace');
  const { valid } = c.validate({
    type: 'object',
    properties: { level: { type: 'string', enum: ['info', 'warn', 'error'] } }
  });
  assert(!valid);
});

test('passes enum when value matches', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('level', 'warn');
  const { valid, errors } = c.validate({
    type: 'object',
    properties: { level: { type: 'string', enum: ['info', 'warn', 'error'] } }
  });
  assert(valid, errors.join('; '));
});

test('catches pattern violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('semver', 'not-a-version');
  const { valid } = c.validate({
    type: 'object',
    properties: { semver: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' } }
  });
  assert(!valid);
});

test('passes pattern when value matches', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('semver', '1.2.3');
  const { valid, errors } = c.validate({
    type: 'object',
    properties: { semver: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' } }
  });
  assert(valid, errors.join('; '));
});

test('catches additionalProperties violation', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('allowed', 'yes');
  c.set('secret', 'nope');
  const { valid } = c.validate({
    type: 'object',
    properties: { allowed: { type: 'string' } },
    additionalProperties: false
  });
  assert(!valid);
});

test('validates nested objects', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('db.port', 'not-a-number');
  const { valid } = c.validate({
    type: 'object',
    properties: {
      db: {
        type: 'object',
        properties: { port: { type: 'integer' } }
      }
    }
  });
  assert(!valid);
});

test('validates array items', () => {
  const c = new ConfigManager({ interpolate: false });
  c.set('ports', [80, 'oops', 443]);
  const { valid } = c.validate({
    type: 'object',
    properties: { ports: { type: 'array', items: { type: 'integer' } } }
  });
  assert(!valid);
});

// ─── 5. Integration ───────────────────────────────────────────────────────────
console.log('\n5. Integration');

test('full round-trip: load → env interpolation → validate', () => {
  process.env._T_INT_HOST = 'prod-db';
  process.env._T_INT_PORT = '5432';
  process.env._T_INT_ENV  = 'production';

  const p = tmpJson({
    database: {
      host: '${_T_INT_HOST}',
      port: '${_T_INT_PORT}',
      name: 'app_${_T_INT_ENV}'
    }
  });

  const c = new ConfigManager();
  c.load(p);

  assertEqual(c.get('database.host'), 'prod-db');
  assertEqual(c.get('database.name'), 'app_production');

  const { valid, errors } = c.validate({
    type: 'object',
    required: ['database'],
    properties: {
      database: {
        type: 'object',
        required: ['host', 'port', 'name'],
        properties: {
          host: { type: 'string' },
          port: { type: 'string' },   // env vars are always strings
          name: { type: 'string' }
        }
      }
    }
  });
  assert(valid, errors.join('; '));

  delete process.env._T_INT_HOST;
  delete process.env._T_INT_PORT;
  delete process.env._T_INT_ENV;
  fs.unlinkSync(p);
});

// ─── Summary ──────────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`  Total: ${passed + failed}  |  ✅ Passed: ${passed}  |  ❌ Failed: ${failed}`);
console.log(`${'─'.repeat(50)}\n`);

if (failed > 0) process.exit(1);

