# ConfigManager

A zero-dependency JSON configuration manager for Node.js with dot-notation access, environment variable interpolation, and schema validation.

---

## Features

| Feature | Details |
|---|---|
| **Dot-notation API** | `config.get('database.host')`, `config.set('database.port', 3306)` |
| **Default values** | `config.get('missing.key', 5432)` |
| **Env interpolation** | `"${DB_HOST}"` → resolved from `process.env` at read-time |
| **Deep merge** | Multiple `.load()` calls merge configs non-destructively |
| **File watching** | `config.load(path, { watch: true })` reloads on change |
| **Schema validation** | JSON-Schema-like rules: `type`, `required`, `properties`, `enum`, `pattern`, `minimum/maximum`, `minLength/maxLength`, `additionalProperties`, `items` |

---

## Quick Start

```js
const ConfigManager = require('./ConfigManager');

const config = new ConfigManager();
config.load('./config.json');

// Get with optional default
config.get('database.host');           // resolves ${DB_HOST}
config.get('database.port', 5432);     // falls back to 5432

// Set programmatically (creates intermediate keys)
config.set('database.port', 3306);

// Export the fully-interpolated config
const obj = config.toObject();
```

---

## config.json example

```json
{
  "database": {
    "host": "${DB_HOST}",
    "port": "${DB_PORT}",
    "name": "myapp_${NODE_ENV}"
  },
  "server": {
    "port": "${PORT}",
    "cors": true
  }
}
```

Run your app with:

```bash
DB_HOST=localhost DB_PORT=5432 NODE_ENV=production PORT=3000 node app.js
```

---

## API Reference

### `new ConfigManager(options?)`

| Option | Type | Default | Description |
|---|---|---|---|
| `interpolate` | `boolean` | `true` | Resolve `${VAR}` placeholders on `get()` / `toObject()` |

---

### `config.load(filePath, opts?)`

Load and deep-merge a JSON file.

```js
config.load('./config.json');
config.load('./config.local.json', { watch: true });   // re-loads on change
config.load('./defaults.json', { override: false });   // don't clobber existing keys
```

| Option | Type | Default | Description |
|---|---|---|---|
| `watch` | `boolean` | `false` | Reload config when the file changes |
| `override` | `boolean` | `true` | Merged keys override existing ones |

Throws if the file is missing or contains invalid JSON.

---

### `config.get(keyPath, defaultValue?)`

Retrieve a value using dot-notation. Returns `defaultValue` (or `undefined`) when the key is absent.

```js
config.get('server.port');          // number | string
config.get('server.port', 8080);    // with fallback
config.get('server');               // whole sub-object
```

---

### `config.set(keyPath, value)`

Set a value using dot-notation. Creates intermediate objects as needed. Chainable.

```js
config.set('feature.flags.darkMode', true);
```

---

### `config.has(keyPath)`

Returns `true` if the key exists (even if its value is `null`).

---

### `config.delete(keyPath)`

Removes a key. Returns `true` if the key existed.

---

### `config.toObject()`

Returns a plain, fully-interpolated copy of the entire config.

---

### `config.validate(schema)`

Validate the current config against a schema. Returns `{ valid: boolean, errors: string[] }`.

```js
const schema = {
  type: 'object',
  required: ['database', 'server'],
  properties: {
    database: {
      type: 'object',
      required: ['host', 'port'],
      properties: {
        host: { type: 'string' },
        port: { type: 'string' },      // env vars are strings until parsed
        name: { type: 'string', minLength: 3 }
      }
    },
    server: {
      type: 'object',
      properties: {
        port: { type: 'string' },
        cors: { type: 'boolean' }
      }
    }
  }
};

const { valid, errors } = config.validate(schema);
if (!valid) {
  console.error('Config is invalid:', errors);
  process.exit(1);
}
```

#### Supported schema keywords

| Keyword | Applies to | Description |
|---|---|---|
| `type` | all | `"string"`, `"number"`, `"integer"`, `"boolean"`, `"null"`, `"array"`, `"object"` (or an array of types) |
| `required` | object | Array of required property names |
| `properties` | object | Per-property sub-schemas |
| `additionalProperties` | object | `false` forbids keys not listed in `properties` |
| `items` | array | Schema applied to every array element |
| `minItems` / `maxItems` | array | Array length constraints |
| `minimum` / `maximum` | number | Numeric range |
| `minLength` / `maxLength` | string | String length |
| `enum` | all | Value must be one of the listed values |
| `pattern` | string | Value must match the RegExp string |

---

### `config.unwatch()`

Close all active file watchers.

---

## Environment Variable Interpolation

Any string value containing `${VAR_NAME}` is resolved from `process.env` when the value is read via `get()` or `toObject()`. If the variable is **not set**, the placeholder is left verbatim.

```json
{ "dsn": "postgres://${DB_USER}:${DB_PASS}@${DB_HOST}/${DB_NAME}" }
```

Multiple placeholders per string and nested structures (objects, arrays) are all supported.

To disable interpolation globally, construct with `{ interpolate: false }`.

---

## Running Tests

```bash
node config.test.js
```

No external dependencies required. All 37 tests run in under 100 ms.

---

## File Structure

```
config-manager/
├── src/
│   └── ConfigManager.js   # Main class
├── test/
│   └── config.test.js     # 37-test suite (no external deps)
├── config.json            # Example config with env placeholders
└── README.md
```

