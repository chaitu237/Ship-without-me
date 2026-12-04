import fs from 'node:fs';
import path from 'node:path';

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
