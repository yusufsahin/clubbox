import { readFileSync } from 'node:fs';
import { URL, pathToFileURL } from 'node:url';

// Keep the project policy in package.json; the supported range grammar here
// is deliberately limited to caret and >= ranges of stable, complete versions.
const { engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function supportsNode(version, range = engines.node) {
  const actual = parseVersion(version);
  if (!actual) return false;
  const clauses = range.split('||').map((clause) => clause.trim());
  // Fail closed on an unsupported policy rather than silently accepting it.
  const ranges = clauses.map((clause) => {
    const match = /^(\^|>=)(.+)$/.exec(clause);
    const minimum = match ? parseVersion(match[2]) : null;
    if (!minimum || minimum[0] === 0) throw new Error('Unsupported Node engine policy; update runtime check.');
    return { minimum, open: match[1] === '>=' };
  });
  return ranges.some(({ minimum: [major, minor, patch], open }) =>
    (open && actual[0] > major)
    || (actual[0] === major && (actual[1] > minor || (actual[1] === minor && actual[2] >= patch))));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`[runtime] Node ${process.version} (${process.platform}/${process.arch})`);
  console.log(`[runtime] Required: ${engines.node}`);
  if (supportsNode(process.versions.node)) {
    console.log('[runtime] PASS — supported development Node version');
  } else {
    console.error('[runtime] FAIL — select a supported Node version before npm ci.');
    process.exitCode = 1;
  }
}
