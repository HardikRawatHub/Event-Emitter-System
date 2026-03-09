'use strict';

/**
 * In-memory cache with TTL (time-to-live) support.
 * Thread-safety note: JavaScript is single-threaded, so operations are
 * inherently atomic within the event loop — no locks needed.
 */
class Cache {
  constructor() {
    /** @type {Map<string, { value: any, expiresAt: number | null }>} */
    this._store = new Map();

    this._hits = 0;
    this._misses = 0;

    // Lazy expiration sweep: run every 60 s to evict stale keys
    this._sweepInterval = setInterval(() => this._sweep(), 60_000);
    this._sweepInterval.unref?.(); // Don't block process exit in Node
  }

  // ─── Core API ────────────────────────────────────────────────────────────

  /**
   * Store a value.
   * @param {string} key
   * @param {*}      value  – any serialisable type
   * @param {number} [ttlSeconds=0]  – 0 / falsy = no expiry
   */
  set(key, value, ttlSeconds = 0) {
    const expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    this._store.set(key, { value, expiresAt });
    return this;
  }

  /**
   * Retrieve a value (returns undefined on miss / expired entry).
   */
  get(key) {
    const entry = this._store.get(key);
    if (!entry) { this._misses++; return undefined; }

    if (this._isExpired(entry)) {
      this._store.delete(key);
      this._misses++;
      return undefined;
    }

    this._hits++;
    return entry.value;
  }

  /** Delete a key. Returns true if the key existed. */
  del(key) {
    return this._store.delete(key);
  }

  /** Remove all entries. */
  clear() {
    this._store.clear();
  }

  /**
   * Check whether a key exists and has not expired.
   */
  has(key) {
    const entry = this._store.get(key);
    if (!entry) return false;
    if (this._isExpired(entry)) { this._store.delete(key); return false; }
    return true;
  }

  /**
   * Update (or set) the TTL for an existing key.
   * Returns false if the key doesn't exist or has already expired.
   * @param {string} key
   * @param {number} ttlSeconds  – 0 = remove TTL (persist forever)
   */
  ttl(key, ttlSeconds) {
    const entry = this._store.get(key);
    if (!entry || this._isExpired(entry)) {
      if (entry) this._store.delete(key);
      return false;
    }
    entry.expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    return true;
  }

  /**
   * Remaining TTL in seconds for a key.
   * Returns null if no TTL is set, -1 if missing/expired.
   */
  remainingTtl(key) {
    const entry = this._store.get(key);
    if (!entry || this._isExpired(entry)) return -1;
    if (entry.expiresAt === null) return null;
    return Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 1000));
  }

  // ─── Statistics ───────────────────────────────────────────────────────────

  stats() {
    // Count only live entries
    let liveCount = 0;
    for (const [key, entry] of this._store) {
      if (!this._isExpired(entry)) liveCount++;
      else this._store.delete(key); // piggyback cleanup
    }

    const total = this._hits + this._misses;
    return {
      entries: liveCount,
      hits: this._hits,
      misses: this._misses,
      hitRate: total === 0 ? 0 : parseFloat((this._hits / total).toFixed(4)),
    };
  }

  /** Reset hit/miss counters. */
  resetStats() {
    this._hits = 0;
    this._misses = 0;
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  /** Stop the background sweep and release resources. */
  destroy() {
    clearInterval(this._sweepInterval);
    this._store.clear();
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  _isExpired(entry) {
    return entry.expiresAt !== null && Date.now() >= entry.expiresAt;
  }

  _sweep() {
    for (const [key, entry] of this._store) {
      if (this._isExpired(entry)) this._store.delete(key);
    }
  }
}

module.exports = { Cache };
