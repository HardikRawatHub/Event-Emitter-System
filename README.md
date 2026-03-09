# EventEmitter

A zero-dependency, production-grade publish-subscribe event system for Node.js.

Supports **wildcards**, **one-time listeners**, **async handlers** (sequential and parallel), and robust **error handling**.

---

## Features

| Feature | Details |
|---|---|
| `on` / `once` / `off` | Standard listener management |
| Wildcard patterns | `user.*` (single segment) and `user.**` (multi-segment) |
| Async handlers | Awaited sequentially with `emit`, concurrently with `emitParallel` |
| Error handling | Errors route to the `'error'` event; optionally re-throw |
| `waitFor` | Promise-based — await the next emission of an event |
| Max-listener warning | Configurable threshold to catch memory leaks |
| Fluent / chainable API | `ee.on(...).once(...).off(...)` |

---

## Installation

Copy `src/EventEmitter.mjs` into your project. No dependencies required.

```bash
cp src/EventEmitter.mjs ./your-project/
```

---

## Quick start

```js
import { EventEmitter } from './EventEmitter.mjs';

const ee = new EventEmitter();

// Register a persistent listener
ee.on('user.created', (user) => {
  console.log('New user:', user.name);
});

// Register a one-time listener
ee.once('user.created', (user) => {
  console.log('First user ever:', user.name);  // fires only once
});

// Emit — async, all handlers are awaited
await ee.emit('user.created', { name: 'Hardik', id: 1 });

// Remove a specific listener
const handler = (data) => console.log(data);
ee.on('ping', handler);
ee.off('ping', handler);
```

---

## API

### `new EventEmitter(options?)`

| Option | Type | Default | Description |
|---|---|---|---|
| `maxListeners` | `number` | `10` | Warn when this many listeners are added to one event. Set `0` to disable. |
| `throwOnHandlerError` | `boolean` | `false` | Re-throw errors from handlers instead of routing them to `'error'`. |

---

### `ee.on(eventName, handler) → this`

Register a persistent listener. `eventName` may be an exact name **or** a wildcard pattern.

```js
ee.on('order.shipped', (order) => sendEmail(order));
ee.on('order.*', (order) => logEvent(order));  // wildcard
```

---

### `ee.once(eventName, handler) → this`

Register a listener that fires exactly once, then removes itself.

```js
ee.once('db.ready', () => runMigrations());
```

---

### `ee.off(eventName, handler?) → this`

Remove a specific listener. Omit `handler` to remove **all** listeners for that event.

```js
ee.off('ping', myHandler);  // remove one
ee.off('ping');             // remove all
```

---

### `await ee.emit(eventName, ...args) → Promise<boolean>`

Emit an event. All matching handlers are called **sequentially** (each `await`ed before the next).

- `eventName` may be an exact name **or** a wildcard pattern.
- Returns `true` if at least one listener was invoked.

```js
await ee.emit('user.created', { id: 42 });
await ee.emit('user.*', payload);   // wildcard emit
```

---

### `await ee.emitParallel(eventName, ...args) → Promise<boolean>`

Same as `emit` but all handlers fire **concurrently** (`Promise.all`).

```js
await ee.emitParallel('log.flush', buffer);
```

---

### `ee.waitFor(eventName) → Promise<args[]>`

Returns a Promise that resolves with the arguments of the **next** emission. Useful for async coordination.

```js
const [user] = await ee.waitFor('user.created');
console.log(user.name);
```

---

### `ee.listenerCount(eventName) → number`

```js
ee.listenerCount('ping'); // 2
```

### `ee.listeners(eventName) → Function[]`

Returns a copy of all listener functions for an event.

### `ee.eventNames() → string[]`

Returns all event names with registered listeners.

### `ee.removeAllListeners(eventName?) → this`

Remove listeners for one event, or all events if `eventName` is omitted.

### `ee.setMaxListeners(n) → this`

Update the max-listeners warning threshold. Pass `0` to disable.

---

## Wildcard Patterns

Wildcards work both when **registering** (`on`/`once`) and when **emitting**.

| Pattern | Matches | Does NOT match |
|---|---|---|
| `user.*` | `user.created`, `user.deleted` | `user.role.assigned` |
| `user.**` | `user.created`, `user.role.assigned` | `order.created` |
| `**` | Everything | — |

```js
// Register with wildcard — catches any user event
ee.on('user.*', (data) => auditLog(data));

// Emit with wildcard — fires all user.* listeners
await ee.emit('user.*', payload);
```

---

## Error Handling

By default, errors thrown inside handlers are caught and re-emitted on the special `'error'` event:

```js
ee.on('error', (err, sourceEvent) => {
  console.error(`Error in handler for "${sourceEvent}":`, err.message);
});

ee.on('boom', () => { throw new Error('oops'); });
await ee.emit('boom'); // → triggers 'error' handler
```

To re-throw instead:

```js
const ee = new EventEmitter({ throwOnHandlerError: true });

try {
  await ee.emit('boom');
} catch (err) {
  console.error(err.message);
}
```

---

## Running Tests

```bash
node tests.mjs
```

Expected output:

```
── Utility: patternToRegex / isWildcard ──
  ✓  isWildcard returns false for exact names
  ...

══════════════════════════════════════════════════
  Passed: 43   Failed: 0   Total: 43
══════════════════════════════════════════════════

  All tests passed! 🎉
```

---

## File Structure

```
event-emitter/
├── src/
│   └── EventEmitter.mjs   # Core implementation
├── tests.mjs              # Test suite (43 tests, no external deps)
└── README.md
```

---

## Design Notes

- **Listener storage** uses `Map<eventName, Set<descriptor>>`. Each descriptor is `{ fn, once }`, so the same function can be registered multiple times and be independently removed.
- **Snapshot-before-iterate**: When emitting, the listener set is snapshotted so that handlers added or removed during emission don't affect the current cycle.
- **`once` removal** happens *before* invocation to prevent duplicate removal in recursive emit scenarios.
- **Wildcard matching** is bidirectional: a wildcard **listener** fires on exact emits that match its pattern, and a wildcard **emit** fires on all exact listeners whose names match the pattern.
