import fs from 'node:fs';
import path from 'node:path';

const STATE_SCHEMA = JSON.parse(fs.readFileSync(new URL('../../schemas/state.schema.json', import.meta.url), 'utf8'));
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[Tt](?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?(?:[Zz]|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function isDateTime(value) {
  const parts = DATE_TIME.exec(value);
  if (!parts) return false;
  const [, year, month, day] = parts;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === `${year}-${month}-${day}`;
}

/** Check run state against the types and constraints used by the bundled schema. */
export function stateIssues(state) {
  const issues = [];

  function check(value, schema, field) {
    const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (schema.type === 'integer' ? !Number.isInteger(value) : schema.type !== type) {
      issues.push(`${field} must be ${schema.type}`);
      return;
    }
    if (schema.enum && !schema.enum.includes(value)) issues.push(`${field} must be one of ${schema.enum.join(', ')}`);
    if (schema.const !== undefined && value !== schema.const) issues.push(`${field} must be ${schema.const}`);
    if (schema.minLength !== undefined && [...value].length < schema.minLength) issues.push(`${field} must contain at least ${schema.minLength} character(s)`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) issues.push(`${field} must match ${schema.pattern}`);
    if (schema.minimum !== undefined && value < schema.minimum) issues.push(`${field} must be at least ${schema.minimum}`);
    if (schema.format === 'date-time' && !isDateTime(value)) issues.push(`${field} must be a date-time with a timezone`);

    if (type === 'array') {
      value.forEach((item, index) => check(item, schema.items, `${field}[${index}]`));
    }
    if (type === 'object') {
      for (const key of schema.required || []) {
        if (!Object.hasOwn(value, key)) issues.push(`${field}.${key} is required`);
      }
      for (const [key, item] of Object.entries(value)) {
        if (Object.hasOwn(schema.properties, key)) check(item, schema.properties[key], `${field}.${key}`);
        else if (schema.additionalProperties === false) issues.push(`${field} contains unknown field ${JSON.stringify(key)}`);
      }
    }
  }

  check(state, STATE_SCHEMA, 'state');
  return issues;
}

/**
 * Safely reads `.ship/state.json`. Returns `{ state, error }`.
 * Never throws on malformed JSON so CLI exits cleanly with code 2.
 * @param {string} rootDir
 */
export function readStateSafe(rootDir) {
  const file = path.join(rootDir, '.ship', 'state.json');
  if (!fs.existsSync(file)) return { state: null, error: null };
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('expected a state object');
    return { state, error: null };
  } catch (err) {
    return { state: null, error: `Malformed .ship/state.json: ${err.message}` };
  }
}

/**
 * Backwards-compatible reader returning state object or null.
 * @param {string} rootDir
 */
export function readState(rootDir) {
  return readStateSafe(rootDir).state;
}

/**
 * Writes `.ship/state.json` atomically via temp file + rename.
 * @param {string} rootDir
 * @param {Record<string, unknown>} state
 */
export function writeState(rootDir, state, { createOnly = false } = {}) {
  const dir = path.join(rootDir, '.ship');
  fs.mkdirSync(dir, { recursive: true });
  const payload = {
    schema_version: '1.0.0',
    ...state,
    updated_at: new Date().toISOString(),
  };
  const target = path.join(dir, 'state.json');
  const tmp = path.join(dir, `.state.${process.pid}.tmp`);
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  if (createOnly) {
    try {
      fs.linkSync(tmp, target);
    } catch (error) {
      if (error.code === 'EEXIST') return null;
      throw error;
    } finally {
      fs.unlinkSync(tmp);
    }
  } else {
    fs.renameSync(tmp, target);
  }
  return payload;
}

/**
 * Appends a structured JSON event line to `.ship/events.jsonl` (zero cloud telemetry).
 * @param {string} rootDir
 * @param {Record<string, unknown>} event
 */
export function appendEvent(rootDir, event) {
  const dir = path.join(rootDir, '.ship');
  fs.mkdirSync(dir, { recursive: true });
  const entry = {
    timestamp: new Date().toISOString(),
    ...event,
  };
  fs.appendFileSync(path.join(dir, 'events.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}

/**
 * Reads valid events from `.ship/events.jsonl`, skipping corrupted lines gracefully.
 * @param {string} rootDir
 */
export function readEvents(rootDir) {
  const file = path.join(rootDir, '.ship', 'events.jsonl');
  if (!fs.existsSync(file)) return [];
  const events = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // Skip malformed partial line from an interrupted write
    }
  }
  return events;
}
