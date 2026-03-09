# logcraft

A lightweight, zero-dependency Node.js logging library with multiple log levels, pluggable transports, and flexible output formatting.

---

## Installation

No npm package needed — copy `logger.js` into your project and require it directly.

```js
const { createLogger, ConsoleTransport, FileTransport, MemoryTransport } = require('./logger');
```

---

## Quick Start

```js
const { createLogger, ConsoleTransport } = require('./logger');

const logger = createLogger({ name: 'myapp' });

logger.setLevel('INFO');

logger.info('User logged in', { userId: 123 });
logger.error('Database error', { error: err.message, code: err.code });
logger.debug('Query', { sql: 'SELECT *' }); // filtered out — below INFO
```

---

## Log Levels

Levels are ordered by severity. When a minimum level is set, anything below it is silently dropped.

| Level   | Value | Use for |
|---------|-------|---------|
| `DEBUG` | 0     | Verbose internals, queries, traces |
| `INFO`  | 1     | Normal application events |
| `WARN`  | 2     | Recoverable issues, degraded state |
| `ERROR` | 3     | Failures that need attention |

```js
logger.setLevel('WARN'); // only WARN and ERROR will be written
logger.debug('this is dropped');
logger.warn('this gets through');
```

`setLevel()` returns the logger instance so it can be chained.

---

## Logger Options

```js
const logger = createLogger({
  name: 'api',            // appears in every log entry
  level: 'DEBUG',         // minimum level (default: 'DEBUG')
  transports: [...],      // array of transport instances
});
```

---

## Transports

### ConsoleTransport

Writes to `console.log` (DEBUG/INFO) and `console.error`/`console.warn` (ERROR/WARN).

```js
const { ConsoleTransport } = require('./logger');

// pretty-printed with ANSI colors (default)
new ConsoleTransport({ format: 'pretty' });

// newline-delimited JSON
new ConsoleTransport({ format: 'json' });
```

### FileTransport

Appends log lines to a file with optional size-based rotation.

```js
const { FileTransport } = require('./logger');

new FileTransport({
  filename: 'logs/app.log',   // default: 'app.log'
  format: 'json',             // 'json' | 'pretty' (default: 'json')
  maxSize: 10 * 1024 * 1024,  // rotate at 10MB (default)
  maxFiles: 5,                // keep up to 5 rotated files (default)
});
```

Rotated files are named `app.log.1`, `app.log.2`, etc. The oldest file beyond `maxFiles` is deleted automatically.

### MemoryTransport

Stores entries in an in-memory ring buffer. Primarily useful for testing and for building query interfaces.

```js
const { MemoryTransport } = require('./logger');

const mem = new MemoryTransport({ maxEntries: 500 }); // default: 1000

// retrieve all entries
mem.getEntries();

// filter by level
mem.getEntries({ level: 'ERROR' });

// filter by time
mem.getEntries({ since: '2024-01-01T00:00:00Z' });

// clear the buffer
mem.clear();
```

### Multiple Transports

Pass any number of transports — every log entry is written to all of them. A failure in one transport does not prevent others from receiving the entry.

```js
const logger = createLogger({
  transports: [
    new ConsoleTransport({ format: 'pretty' }),
    new FileTransport({ filename: 'logs/app.log' }),
  ],
});

// add / remove transports at runtime
logger.addTransport(new MemoryTransport());
logger.removeTransport(someTransport);
```

---

## Child Loggers

`child()` creates a new logger that inherits level and transports but carries extra context merged into every entry's metadata. The parent is not mutated.

```js
const requestLogger = logger.child({ requestId: 'abc-123', userId: 42 });

requestLogger.info('Request received', { method: 'GET', path: '/api/users' });
// metadata: { requestId: 'abc-123', userId: 42, method: 'GET', path: '/api/users' }
```

---

## Output Formats

### Pretty (default)

Human-readable, ANSI-colored output for terminals:

```
2024-01-15T10:23:41.042Z INFO  User logged in
  {
    "userId": 123
  }
```

### JSON

Newline-delimited JSON for log aggregators (Datadog, Loki, CloudWatch, etc.):

```json
{"timestamp":"2024-01-15T10:23:41.042Z","level":"INFO","logger":"api","message":"User logged in","metadata":{"userId":123}}
```

---

## Entry Schema

Every log entry has the following shape:

```ts
{
  timestamp: string;   // ISO 8601
  level:     string;   // 'DEBUG' | 'INFO' | 'WARN' | 'ERROR'
  logger:    string;   // logger name
  message:   string;
  metadata:  object;   // merged child context + call-site metadata
}
```

---

## Notes

**Serializing Error objects** — native `Error` instances are not enumerable, so `JSON.stringify({ error: err })` produces `{}`. Pass the fields you need explicitly:

```js
logger.error('Database error', {
  message: err.message,
  code: err.code,
  stack: err.stack,
});
```

**Synchronous I/O** — `FileTransport` uses `fs.appendFileSync`. This is fine for most applications but will block the event loop on very high write volumes. For high-throughput production use, buffer writes or use a dedicated log shipper.

---

## Running Tests

Requires Node.js 18+ (uses the built-in test runner).

```bash
node --test logger.test.js
```

Expected output: **16 tests, 0 failures** across 5 suites covering level filtering, entry structure, child loggers, multi-transport fanout, transport isolation, and file rotation.

---

## File Structure

```
logger/
├── src/
│   └── logger.js          # Logger class + all transports
├── tests/
│   └── logger.test.js     # 16-test suite
└── demo/
    └── LoggerDemo.jsx     # Interactive React playground
```
