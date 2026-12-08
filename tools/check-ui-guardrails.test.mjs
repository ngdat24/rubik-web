import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const checker = fileURLToPath(new URL('./check-ui-guardrails.mjs', import.meta.url));

function fixture(t, initial = {}) {
  const temp = resolve(tmpdir());
  const cwd = mkdtempSync(join(temp, 'rubik-ui-guard-'));
  t.after(() => {
    assert.equal(dirname(cwd), temp);
    rmSync(cwd, { recursive: true, force: true });
  });
  function git(...args) {
    return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  }
  function write(path, text) {
    const absolute = join(cwd, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, text);
  }
  function run(...args) {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [checker, '--base', 'main', ...args], {
      cwd,
      encoding: 'utf8',
    });
    if (error) throw error;
    return { status, output: stdout + stderr };
  }
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Guardrail Fixture');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'core.autocrlf', 'false');
  git('config', 'commit.gpgsign', 'false');
  write('.gitignore', 'ignored/\n');
  for (const [path, text] of Object.entries(initial)) write(path, text);
  git('add', '.');
  git('commit', '-qm', 'base');
  return { cwd, git, write, run };
}

test('UI branch blocks committed, staged, unstaged, new and renamed protected files', t => {
  const { cwd, git, write, run } = fixture(t, {
    'packages/renderer/test.mjs': 'baseline',
    'api/old endpoint.mjs': 'baseline',
    'server/deleted.mjs': 'baseline',
    'apps/web/src/shop.ts': 'export {};',
  });
  git('switch', '-qc', 'ui/fixture');
  write('packages/renderer/test.mjs', 'committed');
  git('commit', '-qam', 'committed change');
  renameSync(join(cwd, 'api/old endpoint.mjs'), join(cwd, 'renamed.mjs'));
  git('add', '-A');
  write('apps/web/src/shop.ts', 'export const staged = 1;');
  git('add', 'apps/web/src/shop.ts');
  write('apps/web/src/shop.ts', 'export {};');
  rmSync(join(cwd, 'server/deleted.mjs'));
  write('supabase/new migration.sql', 'select 1;');
  write('apps/web/skin-preview.html', '<main></main>');
  write('apps/web/skin-preview-extra.html', '<main></main>');
  write('packages-docs/allowed.md', 'allowed');
  write('ignored/local.txt', 'ignored');
  const result = run('--branch', 'chore/fixture');
  assert.equal(result.status, 1, result.output);
  for (const path of [
    'packages/renderer/test.mjs', 'api/old endpoint.mjs', 'apps/web/src/shop.ts',
    'server/deleted.mjs', 'supabase/new migration.sql', 'apps/web/skin-preview.html',
  ]) assert.ok(result.output.includes('Protected path on a UI branch: ' + path), result.output);
  assert.doesNotMatch(result.output, /skin-preview-extra|packages-docs|ignored/);
});

test('explicit UI mode works off UI branches, and CI can inspect a detached committed snapshot', t => {
  const { git, write, run } = fixture(t);
  git('switch', '-qc', 'chore/fixture');
  write('server/new.mjs', 'export {};');
  assert.equal(run().status, 0);
  assert.equal(run('--ui-only').status, 1);
  const cleanHead = git('rev-parse', 'HEAD');
  assert.equal(run('--head', cleanHead, '--branch', 'ui/ci').status, 0);
  git('add', '.');
  git('commit', '-qm', 'add server');
  git('switch', '-q', '--detach');
  const result = run('--head', git('rev-parse', 'HEAD'), '--branch', 'ui/ci');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Protected path.*server\/new\.mjs/);
});

test('removing selector and assertion together still fails with spec and definition locations', t => {
  const { write, run } = fixture(t, {
    'apps/web/index.html': '<main id="old"><button data-tl-mode="fullSolve"></button></main>',
    'apps/web/src/navigation.ts': "const toggle = document.createElement('button'); toggle.id='toggle'; toggle.dataset.testid='menu';",
    'apps/web/e2e/ui.spec.ts': "page.locator('#old [data-tl-mode=\"fullSolve\"]'); page.locator('#toggle'); page.getByTestId('menu');",
  });
  write('apps/web/index.html', '<main><!-- <div id="old"></div> --><button data-tl-mode="oneFace"></button></main>');
  write('apps/web/src/navigation.ts', "const ignored = '#toggle'; document.querySelector('#toggle');");
  write('apps/web/e2e/ui.spec.ts', "page.locator('main');");
  const result = run();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /apps\/web\/e2e\/ui\.spec\.ts:1: \[id="old"\].*apps\/web\/index\.html/);
  assert.match(result.output, /\[data-tl-mode="fullSolve"\]/);
  assert.match(result.output, /\[id="toggle"\]/);
  assert.match(result.output, /\[data-testid="menu"\]/);
});

test('runtime definitions count and dynamic or synthetic selectors stay advisory', t => {
  const { write, run } = fixture(t, {
    'apps/web/index.html': '<button id="keep"></button><span id="conditional"></span><span id="gone"></span>',
    'apps/web/e2e/ui.spec.ts': [
      "page.locator('#keep'); page.locator('#conditional');",
      "expect(page.locator('#gone')).toHaveCount(0);",
      "page.locator('#fixture-only');",
    ].join('\n'),
  });
  write('apps/web/index.html', '<main></main>');
  write('apps/web/src/navigation.ts', [
    "const el = document.createElement('button');",
    "el.setAttribute('id', 'keep');",
    "el.id = nameFromData;",
  ].join('\n'));
  write('apps/web/e2e/ui.spec.ts', "page.locator(dynamicSelector); page.locator('#keep');");
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /WARNING .*dynamic or complex Playwright selector/);
  assert.match(result.output, /\[id="conditional"\].*dynamic definition/);
  assert.doesNotMatch(result.output, /\[id="keep"\]|\[id="gone"\]|fixture-only/);
});

test('a new bare animation and removing a prior reduced-motion override both fail', t => {
  const { write, run } = fixture(t, {
    'apps/web/src/theme.css': '.old{animation:pulse 1s} @media(prefers-reduced-motion:reduce){.old{animation:none}}',
  });
  write('apps/web/src/theme.css', '.old{animation:pulse 1s} .new{animation:pulse 2s} @keyframes pulse{to{opacity:0}}');
  const result = run();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /ERROR .*theme\.css:1: animation needs reduced-motion coverage for \.old/);
  assert.match(result.output, /ERROR .*theme\.css:1: animation needs reduced-motion coverage for \.new/);
});

test('honors no-preference and same-selector overrides, warns on ambiguous CSS, ignores baseline debt', t => {
  const { write, run } = fixture(t, {
    'apps/web/src/old.css': '.old{animation:pulse 1s}',
  });
  write('apps/web/src/old.css', '.old{animation:pulse 1s} .normal{color:red}');
  write('apps/web/src/safe.css', [
    '@media (prefers-reduced-motion: no-preference){.open{animation:reveal 1s}@keyframes reveal {to{opacity:0}}}',
    '.turn{animation:spin 1s} @keyframes spin{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion: reduce){.turn{animation-name:none}}',
  ].join('\n'));
  write('apps/web/src/complex.css', '.panel{animation:var(--motion)} @media(prefers-reduced-motion:reduce){.elsewhere{animation:none}}');
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /WARNING .*complex\.css.*Verify the cascade/);
  assert.doesNotMatch(result.output, /WARNING .*(?:old|safe)\.css/);
});

test('keyframes with non-static or cross-file usage get a warning', t => {
  const { write, run } = fixture(t);
  write('apps/web/src/frames.css', '@keyframes pulse{to{opacity:0}}');
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /WARNING .*frames\.css:1: @keyframes pulse/);
});
