'use strict';

/**
 * Converts a wildcard pattern to a RegExp.
 * Supports single-level (*) and multi-level (**) wildcards.
 * e.g.  "user.*"   → matches "user.created", "user.deleted"
 *       "user.**"  → matches "user.role.assigned"
 */
function patternToRegex(pattern) {
  let result = '';
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === '*' && pattern[i + 1] === '*') {
      result += '.+';
      i += 2;
    } else if (pattern[i] === '*') {
      result += '[^.]+';
      i += 1;
    } else if (pattern[i] === '.') {
      result += '\\.';
      i += 1;
    } else {
      result += pattern[i].replace(/[+^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  return new RegExp(`^${result}$`);
}

/**
 * Checks whether `eventName` is a wildcard pattern.
 */
function isWildcard(eventName) {
  return eventName.includes('*');
}

class EventEmitter {
  constructor(options = {}) {
    /**
     * Internal listener store:
     * Map<eventName, Set<ListenerDescriptor>>
     *
     * ListenerDescriptor: { fn, once, async }
     */
    this._listeners = new Map();

    /**
     * Maximum listeners per event before a warning is emitted.
     * Set to 0 to disable.
     */
    this._maxListeners = options.maxListeners ?? 10;

    /**
     * If true, errors thrown by handlers are re-thrown (default: false —
     * errors are emitted on the special 'error' event instead).
     */
    this._throwOnHandlerError = options.throwOnHandlerError ?? false;
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  _getListeners(eventName) {
    if (!this._listeners.has(eventName)) {
      this._listeners.set(eventName, new Set());
    }
    return this._listeners.get(eventName);
  }

  _addListener(eventName, fn, once) {
    if (typeof fn !== 'function') {
      throw new TypeError(`Listener must be a function, got ${typeof fn}`);
    }
    if (typeof eventName !== 'string' || eventName.trim() === '') {
      throw new TypeError('Event name must be a non-empty string');
    }

    const listeners = this._getListeners(eventName);

    // Warn if exceeding max listeners
    if (this._maxListeners > 0 && listeners.size >= this._maxListeners) {
      console.warn(
        `[EventEmitter] Possible memory leak detected. ` +
        `${listeners.size + 1} listeners added for event "${eventName}". ` +
        `Use setMaxListeners() to increase the limit.`
      );
    }

    const descriptor = { fn, once };
    listeners.add(descriptor);
    return descriptor; // returned so `once` can remove itself
  }

  /**
   * Finds all registered event names (exact) that match a given wildcard
   * pattern, plus the pattern itself if it has exact listeners.
   */
  _matchingEvents(emitPattern) {
    const regex = patternToRegex(emitPattern);
    const matched = [];
    for (const key of this._listeners.keys()) {
      // exact listeners stored under the pattern itself
      if (key === emitPattern) {
        matched.push(key);
        continue;
      }
      // exact event names that satisfy the pattern
      if (!isWildcard(key) && regex.test(key)) {
        matched.push(key);
      }
      // wildcard listeners whose pattern covers the emitted pattern
      if (isWildcard(key) && patternToRegex(key).test(emitPattern)) {
        matched.push(key);
      }
    }
    return [...new Set(matched)];
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Register a persistent listener.
   * @param {string} eventName - Exact name or wildcard pattern.
   * @param {Function} fn      - Sync or async handler.
   * @returns {this}
   */
  on(eventName, fn) {
    this._addListener(eventName, fn, false);
    return this;
  }

  /**
   * Register a one-time listener — removed after the first invocation.
   * @param {string} eventName
   * @param {Function} fn
   * @returns {this}
   */
  once(eventName, fn) {
    this._addListener(eventName, fn, true);
    return this;
  }

  /**
   * Remove a specific listener, or all listeners for an event.
   * @param {string} eventName
   * @param {Function} [fn]  - Omit to remove ALL listeners for this event.
   * @returns {this}
   */
  off(eventName, fn) {
    if (!this._listeners.has(eventName)) return this;

    if (fn === undefined) {
      this._listeners.delete(eventName);
      return this;
    }

    const listeners = this._listeners.get(eventName);
    for (const descriptor of listeners) {
      if (descriptor.fn === fn) {
        listeners.delete(descriptor);
        break;
      }
    }

    if (listeners.size === 0) {
      this._listeners.delete(eventName);
    }

    return this;
  }

  /**
   * Emit an event (or wildcard pattern) — invokes all matching listeners.
   *
   * Handlers are called in registration order.
   * Async handlers are awaited sequentially; use `emitParallel` for concurrent.
   *
   * @param {string} eventName - Exact event name OR wildcard pattern.
   * @param {...*} args        - Arguments forwarded to each handler.
   * @returns {Promise<boolean>} Resolves `true` if at least one listener fired.
   */
  async emit(eventName, ...args) {
    const keys = isWildcard(eventName)
      ? this._matchingEvents(eventName)
      : [eventName, ...this._matchingWildcardListeners(eventName)];

    const uniqueKeys = [...new Set(keys)];
    let handled = false;

    for (const key of uniqueKeys) {
      const listeners = this._listeners.get(key);
      if (!listeners || listeners.size === 0) continue;

      // Snapshot so that mutations inside handlers are safe
      for (const descriptor of [...listeners]) {
        handled = true;

        // Remove once-listeners BEFORE invoking (prevents duplicate removal)
        if (descriptor.once) {
          listeners.delete(descriptor);
          if (listeners.size === 0) this._listeners.delete(key);
        }

        try {
          await descriptor.fn(...args);
        } catch (err) {
          if (this._throwOnHandlerError) throw err;
          if (eventName !== 'error') {
            this.emit('error', err, eventName).catch(() => {});
          } else {
            // Unhandled error event — surface it
            throw err;
          }
        }
      }
    }

    return handled;
  }

  /**
   * Emit an event and invoke all matching async handlers **in parallel**.
   *
   * @param {string} eventName
   * @param {...*} args
   * @returns {Promise<boolean>}
   */
  async emitParallel(eventName, ...args) {
    const keys = isWildcard(eventName)
      ? this._matchingEvents(eventName)
      : [eventName, ...this._matchingWildcardListeners(eventName)];

    const uniqueKeys = [...new Set(keys)];
    let handled = false;
    const promises = [];

    for (const key of uniqueKeys) {
      const listeners = this._listeners.get(key);
      if (!listeners || listeners.size === 0) continue;

      for (const descriptor of [...listeners]) {
        handled = true;
        if (descriptor.once) {
          listeners.delete(descriptor);
          if (listeners.size === 0) this._listeners.delete(key);
        }
        promises.push(
          Promise.resolve()
            .then(() => descriptor.fn(...args))
            .catch((err) => {
              if (this._throwOnHandlerError) throw err;
              if (eventName !== 'error') {
                this.emit('error', err, eventName).catch(() => {});
              } else {
                throw err;
              }
            })
        );
      }
    }

    await Promise.all(promises);
    return handled;
  }

  /**
   * Returns all wildcard-pattern keys whose regex matches the given exact name.
   */
  _matchingWildcardListeners(exactName) {
    const matched = [];
    for (const key of this._listeners.keys()) {
      if (isWildcard(key) && patternToRegex(key).test(exactName)) {
        matched.push(key);
      }
    }
    return matched;
  }

  /**
   * Return the number of listeners for a given event.
   * @param {string} eventName
   * @returns {number}
   */
  listenerCount(eventName) {
    return this._listeners.get(eventName)?.size ?? 0;
  }

  /**
   * Return a copy of all listener functions for an event.
   * @param {string} eventName
   * @returns {Function[]}
   */
  listeners(eventName) {
    return [...(this._listeners.get(eventName) ?? [])].map((d) => d.fn);
  }

  /**
   * Return all registered event names.
   * @returns {string[]}
   */
  eventNames() {
    return [...this._listeners.keys()];
  }

  /**
   * Remove ALL listeners for ALL events.
   * @returns {this}
   */
  removeAllListeners(eventName) {
    if (eventName !== undefined) {
      this._listeners.delete(eventName);
    } else {
      this._listeners.clear();
    }
    return this;
  }

  /**
   * Set the max-listeners warning threshold.
   * @param {number} n  Pass 0 to disable warnings.
   * @returns {this}
   */
  setMaxListeners(n) {
    if (typeof n !== 'number' || n < 0) {
      throw new RangeError('maxListeners must be a non-negative number');
    }
    this._maxListeners = n;
    return this;
  }

  /**
   * Returns a Promise that resolves with the arguments of the next emission
   * of `eventName`.
   * @param {string} eventName
   * @returns {Promise<any[]>}
   */
  waitFor(eventName) {
    return new Promise((resolve) => {
      this.once(eventName, (...args) => resolve(args));
    });
  }
}

export { EventEmitter, patternToRegex, isWildcard };
