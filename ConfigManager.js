'use strict';

const fs = require('fs');
const path = require('path');

/**
 * ConfigManager - A robust JSON configuration manager with:
 *  - Dot-notation nested access (get/set)
 *  - Environment variable interpolation (${VAR_NAME})
 *  - JSON Schema validation (subset: type, required, properties, minimum/maximum, minLength/maxLength, enum, pattern)
 *  - File loading with optional watch mode
 */
class ConfigManager {
  constructor(options = {}) {
    /** @type {Record<string, any>} Raw (un-interpolated) config store */
    this._raw = {};
    /** @type {boolean} Whether to interpolate env vars on get() */
    this._interpolate = options.interpolate !== false;
    /** @type {Map<string, fs.FSWatcher>} Active file watchers */
    this._watchers = new Map();
  }

  // ─────────────────────────────────────────
  // FILE I/O
  // ─────────────────────────────────────────

  /**
   * Load a JSON config file and deep-merge it into the current config.
   * @param {string} filePath  Absolute or relative path to a .json file.
   * @param {object} [opts]
   * @param {boolean} [opts.watch=false]  Re-load automatically when the file changes.
   * @param {boolean} [opts.override=true]  Merged keys override existing keys (deep).
   * @returns {ConfigManager} this (chainable)
   */
  load(filePath, opts = {}) {
    const resolved = path.resolve(filePath);
    const { watch = false, override = true } = opts;

    const parsed = this._readFile(resolved);
    this._merge(this._raw, parsed, override);

    if (watch && !this._watchers.has(resolved)) {
      const watcher = fs.watch(resolved, { persistent: false }, (event) => {
        if (event === 'change') {
          try {
            const updated = this._readFile(resolved);
            this._merge(this._raw, updated, override);
          } catch (err) {
            // Swallow parse errors during watch – keep last good config
          }
        }
      });
      this._watchers.set(resolved, watcher);
    }

    return this;
  }

  /** Stop all active file watchers. */
  unwatch() {
    for (const watcher of this._watchers.values()) watcher.close();
    this._watchers.clear();
    return this;
  }

  // ─────────────────────────────────────────
  // READ / WRITE
  // ─────────────────────────────────────────

  /**
   * Get a config value by dot-notation key.
   * @param {string} keyPath  e.g. 'database.host'
   * @param {*}      [defaultValue]  Returned when the key is absent.
   * @returns {*}
   */
  get(keyPath, defaultValue = undefined) {
    const raw = this._traverse(this._raw, keyPath);
    if (raw === undefined) return defaultValue;
    return this._interpolate ? this._interpolateValue(raw) : raw;
  }

  /**
   * Set a config value by dot-notation key (creates intermediate objects).
   * @param {string} keyPath
   * @param {*}      value
   * @returns {ConfigManager} this (chainable)
   */
  set(keyPath, value) {
    this._setDeep(this._raw, keyPath, value);
    return this;
  }

  /**
   * Check if a key exists (not undefined).
   * @param {string} keyPath
   * @returns {boolean}
   */
  has(keyPath) {
    return this._traverse(this._raw, keyPath) !== undefined;
  }

  /**
   * Delete a key.
   * @param {string} keyPath
   * @returns {boolean} true if the key existed
   */
  delete(keyPath) {
    const parts = keyPath.split('.');
    const last = parts.pop();
    const parent = parts.length ? this._traverse(this._raw, parts.join('.')) : this._raw;
    if (parent && typeof parent === 'object' && last in parent) {
      delete parent[last];
      return true;
    }
    return false;
  }

  /**
   * Return the fully-interpolated config as a plain object.
   * @returns {Record<string, any>}
   */
  toObject() {
    return this._interpolateDeep(this._raw);
  }

  // ─────────────────────────────────────────
  // VALIDATION
  // ─────────────────────────────────────────

  /**
   * Validate the current (interpolated) config against a JSON-Schema-like object.
   *
   * Supported keywords: type, required, properties, items, minimum, maximum,
   *                     minLength, maxLength, enum, pattern, additionalProperties
   *
   * @param {object} schema
   * @returns {{ valid: boolean, errors: string[] }}
   */
  validate(schema) {
    const data = this.toObject();
    const errors = [];
    this._validateNode(data, schema, 'root', errors);
    return { valid: errors.length === 0, errors };
  }

  // ─────────────────────────────────────────
  // PRIVATE HELPERS
  // ─────────────────────────────────────────

  _readFile(resolved) {
    if (!fs.existsSync(resolved)) {
      throw new Error(`Config file not found: ${resolved}`);
    }
    const content = fs.readFileSync(resolved, 'utf8');
    try {
      return JSON.parse(content);
    } catch (err) {
      throw new Error(`Invalid JSON in ${resolved}: ${err.message}`);
    }
  }

  /** Deep-merge src into dst (mutates dst). */
  _merge(dst, src, override = true) {
    for (const key of Object.keys(src)) {
      if (
        override === false && key in dst
      ) continue;

      if (
        typeof src[key] === 'object' &&
        src[key] !== null &&
        !Array.isArray(src[key]) &&
        typeof dst[key] === 'object' &&
        dst[key] !== null &&
        !Array.isArray(dst[key])
      ) {
        this._merge(dst[key], src[key], override);
      } else {
        dst[key] = src[key];
      }
    }
  }

  /** Traverse an object using a dot-notation path. Returns undefined if missing. */
  _traverse(obj, keyPath) {
    if (!keyPath) return obj;
    const parts = keyPath.split('.');
    let current = obj;
    for (const part of parts) {
      if (current == null || typeof current !== 'object') return undefined;
      current = current[part];
    }
    return current;
  }

  /** Set a nested value, creating intermediary objects as needed. */
  _setDeep(obj, keyPath, value) {
    const parts = keyPath.split('.');
    let current = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (current[part] == null || typeof current[part] !== 'object') {
        current[part] = {};
      }
      current = current[part];
    }
    current[parts[parts.length - 1]] = value;
  }

  /**
   * Interpolate ${VAR} placeholders in a single string value.
   * @param {string} str
   * @returns {string}
   */
  _interpolateString(str) {
    return str.replace(/\$\{([^}]+)\}/g, (match, varName) => {
      return process.env[varName] !== undefined ? process.env[varName] : match;
    });
  }

  /** Recursively interpolate a value (string | object | array | primitive). */
  _interpolateValue(value) {
    if (typeof value === 'string') return this._interpolateString(value);
    if (Array.isArray(value)) return value.map((v) => this._interpolateValue(v));
    if (typeof value === 'object' && value !== null) {
      return this._interpolateDeep(value);
    }
    return value;
  }

  _interpolateDeep(obj) {
    const result = {};
    for (const key of Object.keys(obj)) {
      result[key] = this._interpolateValue(obj[key]);
    }
    return result;
  }

  // ─── Schema validation ───────────────────

  _validateNode(data, schema, path, errors) {
    if (!schema || typeof schema !== 'object') return;

    // type
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((t) => this._checkType(data, t))) {
        errors.push(`[${path}] Expected type "${types.join('|')}", got "${this._typeOf(data)}"`);
        return; // further checks on wrong type are noise
      }
    }

    // enum
    if (schema.enum) {
      const serialized = JSON.stringify(data);
      if (!schema.enum.some((e) => JSON.stringify(e) === serialized)) {
        errors.push(`[${path}] Value ${JSON.stringify(data)} is not one of ${JSON.stringify(schema.enum)}`);
      }
    }

    // string-specific
    if (typeof data === 'string') {
      if (schema.minLength !== undefined && data.length < schema.minLength) {
        errors.push(`[${path}] String length ${data.length} < minLength ${schema.minLength}`);
      }
      if (schema.maxLength !== undefined && data.length > schema.maxLength) {
        errors.push(`[${path}] String length ${data.length} > maxLength ${schema.maxLength}`);
      }
      if (schema.pattern) {
        const re = new RegExp(schema.pattern);
        if (!re.test(data)) {
          errors.push(`[${path}] String "${data}" does not match pattern "${schema.pattern}"`);
        }
      }
    }

    // number-specific
    if (typeof data === 'number') {
      if (schema.minimum !== undefined && data < schema.minimum) {
        errors.push(`[${path}] Value ${data} < minimum ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && data > schema.maximum) {
        errors.push(`[${path}] Value ${data} > maximum ${schema.maximum}`);
      }
    }

    // object-specific
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      if (schema.required) {
        for (const req of schema.required) {
          if (!(req in data)) {
            errors.push(`[${path}] Missing required property "${req}"`);
          }
        }
      }

      if (schema.properties) {
        for (const [key, subSchema] of Object.entries(schema.properties)) {
          if (key in data) {
            this._validateNode(data[key], subSchema, `${path}.${key}`, errors);
          }
        }
      }

      if (schema.additionalProperties === false && schema.properties) {
        const allowed = new Set(Object.keys(schema.properties));
        for (const key of Object.keys(data)) {
          if (!allowed.has(key)) {
            errors.push(`[${path}] Additional property "${key}" is not allowed`);
          }
        }
      }
    }

    // array-specific
    if (Array.isArray(data) && schema.items) {
      data.forEach((item, i) => {
        this._validateNode(item, schema.items, `${path}[${i}]`, errors);
      });
      if (schema.minItems !== undefined && data.length < schema.minItems) {
        errors.push(`[${path}] Array length ${data.length} < minItems ${schema.minItems}`);
      }
      if (schema.maxItems !== undefined && data.length > schema.maxItems) {
        errors.push(`[${path}] Array length ${data.length} > maxItems ${schema.maxItems}`);
      }
    }
  }

  _checkType(value, type) {
    switch (type) {
      case 'string':  return typeof value === 'string';
      case 'number':  return typeof value === 'number';
      case 'integer': return Number.isInteger(value);
      case 'boolean': return typeof value === 'boolean';
      case 'null':    return value === null;
      case 'array':   return Array.isArray(value);
      case 'object':  return typeof value === 'object' && value !== null && !Array.isArray(value);
      default:        return false;
    }
  }

  _typeOf(value) {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    return typeof value;
  }
}

module.exports = ConfigManager;
