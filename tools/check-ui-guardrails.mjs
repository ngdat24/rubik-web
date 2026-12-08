import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkMotion, checkSelectors } from './ui-guardrails.mjs';

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input, maxBuffer: 64 * 1024 * 1024 });
}

function paths(output) {
  return output.toString('utf8').split('\0').filter(Boolean);
}

function protectedPath(path) {
  return /^(packages|api|server|supabase)\//.test(path)
    || /^apps\/web\/skin-preview\.[^/]+$/.test(path)
    || path === 'apps/web/src/shop.ts';
}

function webSource(path) {
  return /^apps\/web\/.*\.(html|ts)$/.test(path);
}

// Read blob IDs instead of passing filenames to cat-file's line-based input.
function committedFiles(cwd, ref, include) {
  const entries = paths(git(cwd, ['ls-tree', '-rz', ref])).flatMap(entry => {
    const tab = entry.indexOf('\t');
    const [mode, type, oid] = entry.slice(0, tab).split(' ');
    const path = entry.slice(tab + 1);
    return mode.startsWith('100') && type === 'blob' && include(path) ? [[path, oid]] : [];
  });
  if (!entries.length) return new Map();

  const batch = git(cwd, ['cat-file', '--batch'], entries.map(([, oid]) => oid).join('\n') + '\n');
  let offset = 0;
  return new Map(entries.map(([path, oid]) => {
    const lineEnd = batch.indexOf(10, offset);
    const [actual, type, length] = batch.toString('ascii', offset, lineEnd).split(' ');
    const size = Number(length);
    if (lineEnd < 0 || actual !== oid || type !== 'blob' || !Number.isSafeInteger(size)) {
      throw new Error('Could not read Git blob for ' + path);
    }
    const start = lineEnd + 1;
    offset = start + size + 1;
    return [path, batch.toString('utf8', start, start + size)];
  }));
}

function workingFiles(cwd, include) {
  const listed = paths(git(cwd, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']));
  const files = new Map();
  for (const path of listed) {
    if (!include(path) || files.has(path)) continue;
    const absolute = resolve(cwd, path);
    if (lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) {
      files.set(path, readFileSync(absolute, 'utf8'));
    }
  }
  return files;
}

function run() {
  const { values } = parseArgs({ options: {
    'ui-only': { type: 'boolean' },
    base: { type: 'string' },
    head: { type: 'string' },
    branch: { type: 'string' },
  } });
  const cwd = git(process.cwd(), ['rev-parse', '--show-toplevel']).toString().trim();
  const localBranch = git(cwd, ['branch', '--show-current']).toString().trim();
  const uiOnly = values['ui-only'] || [values.branch, localBranch].some(branch => branch?.startsWith('ui/'));
  const commit = ref => git(cwd, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']).toString().trim();
  const head = commit(values.head ?? 'HEAD');
  const base = git(cwd, ['merge-base', commit(values.base ?? 'origin/main'), head]).toString().trim();
  const diff = (...args) => paths(git(cwd, ['diff', '--name-only', '--no-renames', '-z', ...args, '--']));
  const changed = new Set(diff(base, head));
  if (!values.head) {
    for (const path of [
      ...diff('--cached', head),
      ...diff(),
      ...paths(git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'])),
    ]) changed.add(path);
  }

  const errors = [];
  const warnings = [];
  if (uiOnly) {
    for (const path of [...changed].sort()) {
      if (protectedPath(path)) errors.push('Protected path on a UI branch: ' + path);
    }
  }

  const scanSelectors = [...changed].some(webSource);
  const css = [...changed].filter(path => path.endsWith('.css')).sort();
  if (scanSelectors || css.length) {
    const cssPaths = new Set(css);
    const include = path => (scanSelectors && webSource(path)) || cssPaths.has(path);
    const before = committedFiles(cwd, base, include);
    const after = values.head ? committedFiles(cwd, head, include) : workingFiles(cwd, include);
    if (scanSelectors) checkSelectors(before, after, changed, errors, warnings);
    for (const path of css) {
      if (after.has(path)) checkMotion(path, before.get(path) ?? '', after.get(path), errors, warnings);
    }
  }

  for (const warning of warnings) console.warn('WARNING ' + warning);
  for (const error of errors) console.error('ERROR ' + error);
  if (errors.length) process.exitCode = 1;
  else console.log('UI guardrails passed (' + changed.size + ' paths checked; ' + warnings.length + ' warnings).');
}

try {
  run();
} catch (error) {
  console.error('UI guardrails could not run: ' + error.message);
  process.exitCode = 1;
}
