/**
 * Accessible text formatter honoring NO_COLOR and --plain (screen-reader safe).
 * Never relies on color alone; always prefixes [ERROR] / [WARN] / [INFO].
 */
export function formatText(findings, opts = {}) {
  const plain = Boolean(opts.plain);
  const noColor = plain || Boolean(opts.noColor) || Boolean(process.env.NO_COLOR);
  const red = (s) => (noColor ? s : `\x1b[31m${s}\x1b[0m`);
  const yellow = (s) => (noColor ? s : `\x1b[33m${s}\x1b[0m`);

  if (findings.length === 0) {
    return '[OK] 0 findings.';
  }

  const lines = [];
  for (const f of findings) {
    const tag = f.severity === 'fail' ? red('[ERROR]') : yellow('[WARN]');
    const loc = f.line ? `${f.file}:${f.line}` : f.file;
    lines.push(`${tag} ${f.ruleId} ${loc} - ${f.message}`);
    if (f.fixHint) {
      lines.push(`  Fix: ${f.fixHint}`);
    }
  }
  const fails = findings.filter((f) => f.severity === 'fail').length;
  const warns = findings.length - fails;
  lines.push(`Summary: ${fails} error(s), ${warns} warning(s).`);
  return lines.join('\n');
}

/**
 * Emits SARIF v2.1.0 JSON for GitHub Code Scanning and CI tools.
 */
export function formatSarif(findings, version = '0.6.0') {
  const ruleMap = new Map();
  for (const f of findings) {
    if (!ruleMap.has(f.ruleId)) {
      ruleMap.set(f.ruleId, {
        id: f.ruleId,
        shortDescription: { text: f.ruleId },
        help: { text: f.fixHint || f.message },
      });
    }
  }

  return JSON.stringify(
    {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: 'ship-without-me',
              version,
              rules: [...ruleMap.values()],
            },
          },
          results: findings.map((f) => ({
            ruleId: f.ruleId,
            level: f.severity === 'fail' ? 'error' : 'warning',
            message: { text: f.message },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: encodeURI(f.file) },
                  ...(f.line > 0 && { region: { startLine: f.line } }),
                },
              },
            ],
          })),
        },
      ],
    },
    null,
    2,
  );
}

/**
 * Emits GitHub Actions workflow annotations.
 */
export function formatGithub(findings) {
  const escapeText = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const escapeProperty = s => escapeText(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
  return findings
    .map((f) => {
      const level = f.severity === 'fail' ? 'error' : 'warning';
      const linePart = f.line ? `,line=${f.line}` : '';
      return `::${level} file=${escapeProperty(f.file)}${linePart},title=${escapeProperty(f.ruleId)}::${escapeText(f.message)}`;
    })
    .join('\n');
}
