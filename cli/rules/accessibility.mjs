/**
 * Static WCAG accessibility checks for web app markup and stylesheets.
 * @param {string} text
 * @param {string} relFile
 */
export function checkAccessibility(text, relFile) {
  const findings = [];
  const lower = relFile.toLowerCase();
  const isMarkup = /\.(html?|jsx|tsx|vue|svelte)$/.test(lower);
  const isCss = /\.(css|scss|less)$/.test(lower);
  const lines = text.split(/\r?\n/);

  if (isMarkup) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // <img> missing alt attribute
      if (/<img\b(?![^>]*\balt\s*=)[^>]*>/i.test(line)) {
        findings.push({
          ruleId: 'img-missing-alt',
          severity: 'fail',
          file: relFile,
          line: i + 1,
          message: '<img> element is missing an alt attribute',
          fixHint: 'Add descriptive alt="..." text, or alt="" for purely decorative images.',
        });
      }

      // Clickable <div> or <span> lacking role or keyboard handler
      if (/<(?:div|span)\b[^>]*\bonClick\s*=/i.test(line)) {
        const hasRole = /\brole\s*=/i.test(line);
        const hasKey = /\bonKey(?:Down|Up|Press)\s*=/i.test(line);
        if (!hasRole || !hasKey) {
          findings.push({
            ruleId: 'clickable-non-interactive',
            severity: 'warn',
            file: relFile,
            line: i + 1,
            message: 'Clickable <div>/<span> lacks keyboard handler or ARIA role',
            fixHint: 'Use a native <button type="button"> or add role="button", tabIndex={0}, and onKeyDown.',
          });
        }
      }
    }
  }

  if (isCss && /outline\s*:\s*(?:none|0)\b/i.test(text) && !/:focus-visible\b/i.test(text)) {
    const lineIdx = lines.findIndex((l) => /outline\s*:\s*(?:none|0)\b/i.test(l));
    findings.push({
      ruleId: 'outline-none-no-focus',
      severity: 'warn',
      file: relFile,
      line: lineIdx >= 0 ? lineIdx + 1 : 1,
      message: 'CSS removes focus outline without providing a :focus-visible style',
      fixHint: 'Preserve keyboard focus visibility using :focus-visible { outline: 2px solid ... }.',
    });
  }

  return findings;
}
