const FAILURE_OUTPUT_RE = /\b(?:FAIL(?:ED|URES?)?|AssertionError|TypeError|ReferenceError|ERR!|exit(?:\s+code)?\s*[:=]?\s*[1-9]\d*)\b/i;
const ZERO_FAILURE_COUNT_RE = /\b0\s+(?:failed|failures?)\b|(?:^|[#ℹ,;])\s*fail(?:ed|ures?)?\s*[:=]?\s*0\b/gi;
const UNVERIFIED_LABEL_RE = /\b(?:not verified|unverified)\b/i;

/**
 * Lints `.ship/CLAIMS.md` and `.ship/ROADMAP.md` for selected inconsistencies.
 * It does not execute commands or authenticate their purported output.
 * @param {string} claimsMarkdown
 * @param {string} [roadmapMarkdown]
 */
export function verifyClaimsMarkdown(claimsMarkdown, roadmapMarkdown = '') {
  const issues = [];
  const rows = [];
  const lines = claimsMarkdown.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('|') || !line.endsWith('|')) continue;
    const cells = line
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    if (cells.length < 3) continue;
    // Skip header and separator rows
    if (/^claim$/i.test(cells[0]) || /^-+$/.test(cells[0].replace(/[:\s]/g, ''))) continue;

    const [claim, command, actualOutput] = cells;
    rows.push({ line: i + 1, claim, command, actualOutput });

    const explicitlyUnverified = UNVERIFIED_LABEL_RE.test(claim) || UNVERIFIED_LABEL_RE.test(actualOutput);

    if (!command || command === '-' || command.toLowerCase() === 'none') {
      if (!explicitlyUnverified) {
        issues.push({
          ruleId: 'claim-missing-command',
          severity: 'fail',
          file: '.ship/CLAIMS.md',
          line: i + 1,
          message: `Claim "${claim}" has no verification command and is not marked "not verified"`,
          fixHint: 'Run a concrete verification command or explicitly mark the row "not verified".',
        });
      }
    }

    if (!actualOutput || actualOutput === '-' || actualOutput.toLowerCase() === 'n/a') {
      if (!explicitlyUnverified) {
        issues.push({
          ruleId: 'claim-missing-output',
          severity: 'fail',
          file: '.ship/CLAIMS.md',
          line: i + 1,
          message: `Claim "${claim}" is missing actual command output`,
          fixHint: 'Paste the verbatim command output or mark the claim "not verified".',
        });
      }
    } else if (FAILURE_OUTPUT_RE.test(actualOutput.replace(ZERO_FAILURE_COUNT_RE, ' ')) && !explicitlyUnverified) {
      issues.push({
        ruleId: 'claim-contradicts-output',
        severity: 'fail',
        file: '.ship/CLAIMS.md',
        line: i + 1,
        message: `Claim "${claim}" cites failing command output without marking "not verified"`,
        fixHint: 'Fix the underlying failure and re-run, or mark the claim "not verified".',
      });
    }
  }

  if (rows.length === 0) {
    issues.push({
      ruleId: 'claims-table-empty',
      severity: 'fail',
      file: '.ship/CLAIMS.md',
      line: 1,
      message: '.ship/CLAIMS.md contains no valid | Claim | Command run | Actual output | rows',
      fixHint: 'Record every verification claim as a Markdown table row with command and actual output.',
    });
  }

  if (roadmapMarkdown) {
    const rLines = roadmapMarkdown.split(/\r?\n/);
    for (let i = 0; i < rLines.length; i++) {
      if (/\b(?:must-not-break|named-critical|critical gap)\b/i.test(rLines[i])) {
        issues.push({
          ruleId: 'critical-gap-in-roadmap',
          severity: 'fail',
          file: '.ship/ROADMAP.md',
          line: i + 1,
          message: 'Named-critical / must-not-break gap appears in .ship/ROADMAP.md',
          fixHint: 'Surface critical gaps as the final report headline and cap completion at "done, gaps logged".',
        });
      }
    }
  }

  return { rowsChecked: rows.length, issues, ok: issues.length === 0 };
}
