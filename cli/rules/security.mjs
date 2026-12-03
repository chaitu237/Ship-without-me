import path from 'node:path';

const MAX_LINE_LENGTH = 10_000;
const CODE_FILE_RE = /\.(?:[cm]?[jt]sx?|py|rb|go|java|php|rs|cs)$/i;

export function isEnvTemplateFile(relFile) {
  const base = path.basename(relFile).toLowerCase();
  return (
    base === '.env.example' ||
    base === '.env.sample' ||
    base === '.env.template' ||
    base.endsWith('.env.example') ||
    base.endsWith('.env.sample')
  );
}

const SYNTHETIC_PLACEHOLDER_RE =
  /^(?:your[-_]?|example[-_]?|changeme|placeholder|dummy|fake|test[-_]?|xxx+|replace[-_]?me|<[^>]+>|\$\{[^}]+\})/i;

const SECRET_REGEXES = [
  { label: 'Fine-grained GitHub PAT', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { label: 'GitHub token (ghp/gho/ghu/ghs/ghr)', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: 'npm access token', re: /\bnpm_[A-Za-z0-9]{20,}\b/ },
  { label: 'OpenAI / Stripe / Anthropic key', re: /\b(?:sk-[A-Za-z0-9_-]{20,}|sk_(?:live|test)_[A-Za-z0-9]{16,})\b/ },
  { label: 'AWS Access Key ID', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/ },
];

const UNQUOTED_DOTENV_SECRET_RE =
  /^\s*(?:[A-Z0-9_]*(?:PASSWORD|SECRET|API_KEY|ACCESS_TOKEN|PRIVATE_KEY|AUTH_TOKEN)[A-Z0-9_]*|password|secret|api_key|token)\s*=\s*([^\s#"'`][^\r\n#]*)/i;

export function checkSecretsInFile(text, relFile) {
  const findings = [];
  const envTemplate = isEnvTemplateFile(relFile);
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > MAX_LINE_LENGTH) continue;
    let matchedSpecific = false;

    for (const { label, re } of SECRET_REGEXES) {
      if (re.test(line)) {
        matchedSpecific = true;
        findings.push({
          ruleId: envTemplate ? 'env-example-real-value' : 'secret-in-repo',
          severity: 'fail',
          file: relFile,
          line: i + 1,
          message: `${label} detected in ${relFile}`,
          fixHint: 'Remove the secret, rotate the credential immediately, and load via environment variables.',
        });
      }
    }

    if (/^\.env(?:\.|$)/i.test(path.basename(relFile)) && !matchedSpecific) {
      const envMatch = UNQUOTED_DOTENV_SECRET_RE.exec(line);
      if (envMatch) {
        const val = envMatch[1].trim();
        if (val.length >= 8 && !SYNTHETIC_PLACEHOLDER_RE.test(val)) {
          findings.push({
            ruleId: envTemplate ? 'env-example-real-value' : 'secret-in-repo',
            severity: 'fail',
            file: relFile,
            line: i + 1,
            message: `Unquoted secret assignment detected in ${relFile}`,
            fixHint: 'Move real credentials out of tracked files into ignored runtime environment variables.',
          });
        }
      }
    }
  }
  return findings;
}

const TENANT_REQUEST_PATTERNS = [
  { label: 'req.query tenant', re: /\breq\.query(?:\.[a-zA-Z0-9_]*tenant[a-zA-Z0-9_]*|\[['"][^'"]*tenant[^'"]*['"]\])/i },
  { label: 'req.body tenant', re: /\breq\.body(?:\.[a-zA-Z0-9_]*tenant[a-zA-Z0-9_]*|\[['"][^'"]*tenant[^'"]*['"]\])/i },
  { label: 'req.headers tenant', re: /\breq\.headers(?:\[['"]x-tenant[^'"]*['"]\]|\.x_tenant)/i },
  { label: 'req.cookies tenant', re: /\breq\.cookies(?:\.[a-zA-Z0-9_]*tenant[a-zA-Z0-9_]*|\[['"][^'"]*tenant[^'"]*['"]\])/i },
  { label: 'unverified jwt.decode tenant', re: /\bjwt\.decode\s*\([^)]*\)[^;\n]*tenant/i },
  { label: 'custom getTenant(req) helper', re: /\bgetTenant(?:Id)?\s*\(\s*req\b/ },
];

export function checkTenantFromRequest(text, relFile) {
  if (!CODE_FILE_RE.test(relFile)) return [];
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > MAX_LINE_LENGTH) continue;
    for (const { label, re } of TENANT_REQUEST_PATTERNS) {
      if (re.test(line)) {
        findings.push({
          ruleId: 'tenant-from-request',
          severity: 'fail',
          file: relFile,
          line: i + 1,
          message: `Tenant identifier derived from untrusted request surface (${label})`,
          fixHint: 'Derive tenant_id strictly from verified server-side session or verified auth context.',
        });
      }
    }
  }
  return findings;
}

export function checkSecurityHeaders(rawHeaders, targetUrl) {
  const headers = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    headers[k.toLowerCase()] = typeof v === 'string' ? v.trim() : '';
  }

  const findings = [];

  const hsts = headers['strict-transport-security'] || '';
  const maxAgeMatches = [...hsts.matchAll(/(?:^|;)\s*max-age\s*=\s*(\d+)\s*(?=;|$)/gi)];
  const maxAge = maxAgeMatches.length === 1 ? Number(maxAgeMatches[0][1]) : 0;
  if (!hsts || maxAge < 15552000) {
    findings.push({
      ruleId: 'hsts',
      severity: 'fail',
      file: targetUrl,
      line: 0,
      message: !hsts
        ? 'Missing Strict-Transport-Security header'
        : `Weak Strict-Transport-Security header (${hsts}); requires max-age >= 15552000`,
      fixHint: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains',
    });
  }

  const xcto = (headers['x-content-type-options'] || '').toLowerCase();
  if (xcto !== 'nosniff') {
    findings.push({
      ruleId: 'no-nosniff',
      severity: 'fail',
      file: targetUrl,
      line: 0,
      message: !xcto
        ? 'Missing X-Content-Type-Options header'
        : `Invalid X-Content-Type-Options value "${xcto}" (must be "nosniff")`,
      fixHint: 'Set X-Content-Type-Options: nosniff',
    });
  }

  const csp = headers['content-security-policy'] || '';
  const directives = csp.split(';').map(s => s.trim()).filter(Boolean);
  const defaultSrc = directives.find(s => /^default-src(?:\s|$)/i.test(s));
  if (!csp || (defaultSrc && /(?:^|\s)\*(?:\s|$)/.test(defaultSrc)) || /'unsafe-eval'/i.test(csp)) {
    findings.push({
      ruleId: 'no-csp',
      severity: 'warn',
      file: targetUrl,
      line: 0,
      message: !csp
        ? 'Missing Content-Security-Policy header'
        : 'Weak Content-Security-Policy (contains wildcard default-src or unsafe-eval)',
      fixHint: "Define a strict Content-Security-Policy without default-src * or 'unsafe-eval'.",
    });
  }

  const refPol = (headers['referrer-policy'] || '').toLowerCase();
  const validReferrerPolicies = new Set(['no-referrer', 'same-origin', 'strict-origin', 'strict-origin-when-cross-origin']);
  if (!validReferrerPolicies.has(refPol)) {
    findings.push({
      ruleId: 'no-referrer-policy',
      severity: 'warn',
      file: targetUrl,
      line: 0,
      message: !refPol ? 'Missing Referrer-Policy header' : `Unsupported or permissive Referrer-Policy: ${refPol}`,
      fixHint: 'Set Referrer-Policy: strict-origin-when-cross-origin',
    });
  }

  const xfo = (headers['x-frame-options'] || '').toUpperCase();
  const frameAncestors = directives.find(s => /^frame-ancestors(?:\s|$)/i.test(s));
  const frameSources = frameAncestors?.split(/\s+/).slice(1) || [];
  const hasFrameAncestors = frameSources.length > 0 && !frameSources.includes('*');
  if (!hasFrameAncestors && xfo !== 'DENY' && xfo !== 'SAMEORIGIN') {
    findings.push({
      ruleId: 'no-frame-protection',
      severity: 'warn',
      file: targetUrl,
      line: 0,
      message: !xfo
        ? 'Missing clickjacking protection (X-Frame-Options or CSP frame-ancestors)'
        : `Invalid X-Frame-Options value "${xfo}"`,
      fixHint: "Set X-Frame-Options: DENY (or CSP frame-ancestors 'none').",
    });
  }

  return findings;
}
