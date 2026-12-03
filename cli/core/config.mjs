import fs from 'node:fs';
import path from 'node:path';

const VALID_PROFILES = new Set(['spike', 'standard', 'strict']);

/**
 * Loads and validates `.shiprc.json` or `ship.config.json` from rootDir.
 * @param {string} rootDir
 * @returns {{ config: { maxDepth: number, profile: string, disabledRules: string[], ignore: string[] }, error: string | null }}
 */
export function loadConfig(rootDir) {
  const defaults = { maxDepth: 20, profile: 'standard', disabledRules: [], ignore: [] };
  const candidate = ['.shiprc.json', 'ship.config.json']
    .map((name) => path.join(rootDir, name))
    .find((p) => fs.existsSync(p));

  if (!candidate) return { config: defaults, error: null };

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
  } catch (err) {
    return { config: defaults, error: `Malformed ${path.basename(candidate)}: ${err.message}` };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { config: defaults, error: `${path.basename(candidate)} must be a JSON object` };
  }

  if (parsed.maxDepth !== undefined && (!Number.isInteger(parsed.maxDepth) || parsed.maxDepth < 1)) {
    return { config: defaults, error: 'Config "maxDepth" must be a positive integer' };
  }
  if (parsed.profile !== undefined && !VALID_PROFILES.has(parsed.profile)) {
    return { config: defaults, error: `Config "profile" must be one of: spike, standard, strict` };
  }
  if (parsed.disabledRules !== undefined && (!Array.isArray(parsed.disabledRules) || !parsed.disabledRules.every(v => typeof v === 'string' && v.length))) {
    return { config: defaults, error: 'Config "disabledRules" must be an array of non-empty rule IDs' };
  }
  if (parsed.ignore !== undefined && (!Array.isArray(parsed.ignore) || !parsed.ignore.every(v => typeof v === 'string' && v.length && !v.startsWith('/') && !v.split('/').includes('..')))) {
    return { config: defaults, error: 'Config "ignore" must be an array of relative path prefixes' };
  }

  return {
    config: {
      maxDepth: parsed.maxDepth ?? defaults.maxDepth,
      profile: parsed.profile ?? defaults.profile,
      disabledRules: parsed.disabledRules ?? defaults.disabledRules,
      ignore: parsed.ignore ?? defaults.ignore,
    },
    error: null,
  };
}
