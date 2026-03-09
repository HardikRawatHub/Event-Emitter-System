# in-memory-cache

A lightweight, zero-dependency in-memory cache with TTL support, auto-expiration, and statistics — built for Node.js.

---

## Installation

Just drop `cache.js` into your project and require it:

```js
const { Cache } = require('./cache');
const cache = new Cache();
```

---

## API

### `set(key, value, [ttlSeconds])`
Store any value under a key. Optionally set a TTL in seconds (omit or pass `0` for no expiry).
```js
cache.set('user:42', { name: 'Hardik' }, 300); // expires in 5 min
cache.set('config', { debug: true });           // no expiry
```

### `get(key)`
Retrieve a value. Returns `undefined` on miss or if the entry has expired.
```js
cache.get('user:42'); // → { name: 'Hardik' }
cache.get('ghost');   // → undefined
```

### `has(key)`
Check if a key exists and hasn't expired.
```js
cache.has('user:42'); // → true
```

### `del(key)`
Delete a key. Returns `true` if it existed, `false` otherwise.
```js
cache.del('user:42'); // → true
```

### `clear()`
Remove all entries.
```js
cache.clear();
```

### `ttl(key, ttlSeconds)`
Update the TTL for an existing key. Pass `0` to remove the expiry (make it persist forever). Returns `false` if the key doesn't exist or has already expired.
```js
cache.ttl('user:42', 600); // extend to 10 min
cache.ttl('user:42', 0);   // remove expiry
```

### `remainingTtl(key)`
Get the seconds remaining before a key expires. Returns `null` if no TTL is set, `-1` if the key is missing or expired.
```js
cache.remainingTtl('user:42'); // → 287
cache.remainingTtl('config');  // → null  (no TTL)
cache.remainingTtl('ghost');   // → -1
```

### `stats()`
Get cache statistics. Only counts live (non-expired) entries.
```js
cache.stats();
// → { entries: 3, hits: 10, misses: 2, hitRate: 0.8333 }
```

### `resetStats()`
Reset hit/miss counters without clearing the cache.

### `destroy()`
Stop the background sweep timer and clear all entries. Call this when you're done with the cache instance (e.g. in tests or on shutdown).

---

## TTL & Expiration

Expiration is **lazy** — entries are evicted on the next `get`, `has`, or `stats` call. A background sweep also runs every **60 seconds** to clean up entries that were never accessed after expiring, preventing unbounded memory growth.

---

## Statistics

| Field | Description |
|---|---|
| `entries` | Number of live (non-expired) keys |
| `hits` | Total successful `get` calls |
| `misses` | Total failed `get` calls (absent or expired) |
| `hitRate` | `hits / (hits + misses)`, between `0` and `1` |

---

## Thread Safety

JavaScript is single-threaded. All `Map` operations are atomic within the event loop, so no locking is required.

---

## Running Tests

```bash
node cache.test.js
```

30 tests covering set/get, TTL expiry, `ttl()` extension, statistics accuracy, and edge cases.

---

## Example

```js
const { Cache } = require('./cache');
const cache = new Cache();

// Store values with different TTLs
cache.set('session:abc', { userId: 1 }, 1800); // 30 min
cache.set('rate:192.168.1.1', 5, 60);          // 1 min
cache.set('flags', { betaEnabled: true });      // no expiry

// Read
cache.get('session:abc'); // → { userId: 1 }

// Extend a TTL
cache.ttl('session:abc', 3600); // bump to 1 hr

// Check stats
cache.stats();
// → { entries: 3, hits: 1, misses: 0, hitRate: 1 }

// Cleanup
cache.destroy();
```
