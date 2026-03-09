/**
 * logger.js — Multi-level logging library with transport support
 */

const LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };

// ─── Formatters ────────────────────────────────────────────────────────────

function prettyFormat(entry) {
  const levelColors = { DEBUG: '\x1b[36m', INFO: '\x1b[32m', WARN: '\x1b[33m', ERROR: '\x1b[31m' };
  const reset = '\x1b[0m';
  const dim = '\x1b[2m';
  const bold = '\x1b[1m';

  const color = levelColors[entry.level] || '';
  const ts = dim + entry.timestamp + reset;
  const lvl = bold + color + entry.level.padEnd(5) + reset;
  const msg = entry.message;

  let meta = '';
  if (entry.metadata && Object.keys(entry.metadata).length > 0) {
    meta = '\n  ' + dim + JSON.stringify(entry.metadata, null, 2).replace(/\n/g, '\n  ') + reset;
  }

  return `${ts} ${lvl} ${msg}${meta}`;
}

function jsonFormat(entry) {
  return JSON.stringify(entry);
}

// ─── Transports ────────────────────────────────────────────────────────────

class ConsoleTransport {
  constructor(options = {}) {
    this.format = options.format || 'pretty'; // 'pretty' | 'json'
    this.formatter = this.format === 'json' ? jsonFormat : prettyFormat;
  }

  write(entry) {
    const line = this.formatter(entry);
    if (entry.level === 'ERROR') {
      console.error(line);
    } else if (entry.level === 'WARN') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }
}

class FileTransport {
  constructor(options = {}) {
    const fs = require('fs');
    const path = require('path');

    this.fs = fs;
    this.path = path;
    this.filename = options.filename || 'app.log';
    this.format = options.format || 'json';
    this.formatter = this.format === 'json' ? jsonFormat : prettyFormat;

    // Rotation options
    this.maxSize = options.maxSize || 10 * 1024 * 1024; // 10MB default
    this.maxFiles = options.maxFiles || 5;

    const dir = this.path.dirname(this.filename);
    if (dir && dir !== '.' && !this.fs.existsSync(dir)) {
      this.fs.mkdirSync(dir, { recursive: true });
    }

    this._currentSize = this._getFileSize();
  }

  _getFileSize() {
    try {
      return this.fs.statSync(this.filename).size;
    } catch {
      return 0;
    }
  }

  _rotate() {
    for (let i = this.maxFiles - 1; i >= 1; i--) {
      const from = `${this.filename}.${i}`;
      const to = `${this.filename}.${i + 1}`;
      if (this.fs.existsSync(from)) {
        // Windows rename can fail if destination exists; remove it first.
        if (this.fs.existsSync(to)) this.fs.unlinkSync(to);
        this.fs.renameSync(from, to);
      }
    }
    if (this.fs.existsSync(this.filename)) {
      const first = `${this.filename}.1`;
      if (this.fs.existsSync(first)) this.fs.unlinkSync(first);
      this.fs.renameSync(this.filename, `${this.filename}.1`);
    }
    this._currentSize = 0;
  }

  write(entry) {
    const line = this.formatter(entry) + '\n';
    const byteLen = Buffer.byteLength(line);

    if (this._currentSize + byteLen > this.maxSize) {
      this._rotate();
    }

    this.fs.appendFileSync(this.filename, line, 'utf8');
    this._currentSize += byteLen;
  }
}

class MemoryTransport {
  constructor(options = {}) {
    this.maxEntries = options.maxEntries || 1000;
    this.entries = [];
  }

  write(entry) {
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
  }

  getEntries(filter = {}) {
    return this.entries.filter(e => {
      if (filter.level && e.level !== filter.level) return false;
      if (filter.since && new Date(e.timestamp) < new Date(filter.since)) return false;
      return true;
    });
  }

  clear() {
    this.entries = [];
  }
}

// ─── Logger ────────────────────────────────────────────────────────────────

class Logger {
  constructor(options = {}) {
    this.name = options.name || 'app';
    this.level = options.level || 'DEBUG';
    this.transports = options.transports || [new ConsoleTransport()];
    this._context = options.context || {};
  }

  setLevel(level) {
    if (typeof level !== 'string') {
      throw new Error(`Invalid log level: ${String(level)}. Must be one of: ${Object.keys(LOG_LEVELS).join(', ')}`);
    }
    const upper = level.toUpperCase();
    if (!(upper in LOG_LEVELS)) {
      throw new Error(`Invalid log level: ${level}. Must be one of: ${Object.keys(LOG_LEVELS).join(', ')}`);
    }
    this.level = upper;
    return this;
  }

  addTransport(transport) {
    this.transports.push(transport);
    return this;
  }

  removeTransport(transport) {
    this.transports = this.transports.filter(t => t !== transport);
    return this;
  }

  /** Create a child logger with inherited settings + extra context */
  child(context = {}) {
    return new Logger({
      name: this.name,
      level: this.level,
      transports: this.transports,
      context: { ...this._context, ...context },
    });
  }

  _shouldLog(level) {
    return LOG_LEVELS[level] >= LOG_LEVELS[this.level];
  }

  _buildEntry(level, message, metadata = {}) {
    return {
      timestamp: new Date().toISOString(),
      level,
      logger: this.name,
      message,
      metadata: { ...this._context, ...metadata },
    };
  }

  _log(level, message, metadata) {
    if (!this._shouldLog(level)) return;
    const entry = this._buildEntry(level, message, metadata);
    for (const t of this.transports) {
      try {
        t.write(entry);
      } catch (err) {
        // Don't let transport errors crash the app
        console.error('[Logger] Transport write failed:', err.message);
      }
    }
  }

  debug(message, metadata) { this._log('DEBUG', message, metadata); }
  info(message, metadata)  { this._log('INFO',  message, metadata); }
  warn(message, metadata)  { this._log('WARN',  message, metadata); }
  error(message, metadata) { this._log('ERROR', message, metadata); }
}

// ─── Exports ───────────────────────────────────────────────────────────────

module.exports = {
  Logger,
  ConsoleTransport,
  FileTransport,
  MemoryTransport,
  LOG_LEVELS,
  // Convenience factory
  createLogger: (options) => new Logger(options),
};
