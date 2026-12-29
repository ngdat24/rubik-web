import postcss from 'postcss';
import ts from 'typescript';

const spec = path => /^apps\/web\/e2e\/.*\.spec\.ts$/.test(path);
const keyFor = (attribute, value = null) => JSON.stringify([attribute, value]);
const dataAttribute = name => /^data-[\w-]+$/.test(name);
const htmlTag = /<[a-z][\w:-]*(?:[^"'<>\x00]|"[^"]*"|'[^']*')*>/gi;
const htmlAttribute = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const singleIdSelector = /^#([a-zA-Z_\d][\w-]*)$/;
const templateHole = '\uFFFC';

function visitTs(path, text, visit) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  function walk(node) {
    visit(node, source);
    ts.forEachChild(node, walk);
  }
  walk(source);
}

function stringValue(node) {
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = stringValue(node.left);
    const right = stringValue(node.right);
    if (left !== undefined && right !== undefined) return left + right;
  }
  return undefined;
}

function templateValue(node) {
  return node.head.text + node.templateSpans.map(span =>
    (stringValue(span.expression) ?? templateHole) + span.literal.text).join('');
}

function memberName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) return stringValue(node.argumentExpression);
  return undefined;
}

function explicitlyAbsent(node) {
  for (let current = node.parent; current && !ts.isStatement(current); current = current.parent) {
    if (!ts.isCallExpression(current) || !ts.isPropertyAccessExpression(current.expression)) continue;
    const matcher = current.expression.name.text;
    if (matcher === 'toHaveCount' && current.arguments[0]?.kind === ts.SyntaxKind.NumericLiteral
        && current.arguments[0].text === '0') return memberName(current.expression.expression) !== 'not';
    if (matcher === 'toBeAttached' && memberName(current.expression.expression) === 'not') return true;
  }
  return false;
}

function directZeroIdAssertionKey(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  if (node.expression.name.text !== 'toHaveCount') return undefined;
  if (!node.arguments.length || node.arguments.length > 2) return undefined;
  const countArg = node.arguments[0];
  if (!ts.isNumericLiteral(countArg) || countArg.text !== '0') return undefined;
  if (!ts.isAwaitExpression(node.parent)) return undefined;
  const expectCall = node.expression.expression;
  if (!ts.isCallExpression(expectCall) || !ts.isIdentifier(expectCall.expression) || expectCall.expression.text !== 'expect') return undefined;
  if (expectCall.arguments.length !== 1) return undefined;
  const locatorCall = expectCall.arguments[0];
  if (!ts.isCallExpression(locatorCall) || !ts.isPropertyAccessExpression(locatorCall.expression)) return undefined;
  if (locatorCall.expression.name.text !== 'locator') return undefined;
  if (!ts.isIdentifier(locatorCall.expression.expression) || locatorCall.expression.expression.text !== 'page') return undefined;
  if (locatorCall.arguments.length !== 1) return undefined;
  const selector = stringValue(locatorCall.arguments[0]);
  const match = selector ? singleIdSelector.exec(selector) : null;
  return match ? keyFor('id', match[1]) : undefined;
}

function singleIdAbsenceAssertions(files) {
  const directZero = new Map();
  const anyAbsent = new Map();
  for (const [path, text] of files) {
    if (!spec(path)) continue;
    visitTs(path, text, (node, source) => {
      const directKey = directZeroIdAssertionKey(node);
      if (directKey) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const byFile = directZero.get(directKey) ?? new Map();
        const locs = byFile.get(path) ?? [];
        locs.push(path + ':' + line);
        byFile.set(path, locs);
        directZero.set(directKey, byFile);
      }
      if (ts.isCallExpression(node) && memberName(node.expression) === 'locator' && explicitlyAbsent(node)) {
        const selector = stringValue(node.arguments[0]);
        const match = selector ? singleIdSelector.exec(selector) : null;
        if (match) {
          const key = keyFor('id', match[1]);
          const filesSet = anyAbsent.get(key) ?? new Set();
          filesSet.add(path);
          anyAbsent.set(key, filesSet);
        }
      }
    });
  }
  return { directZero, anyAbsent };
}

function selectorKeys(selector) {
  const keys = new Set();
  const withoutAttributes = selector.replace(/\[([^\]]*)\]/g, (_, attribute) => {
    const match = /^\s*(id|data-[\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?\s*$/.exec(attribute);
    if (match) keys.add(keyFor(match[1], match[2] ?? match[3] ?? match[4]));
    return '';
  });
  for (const match of withoutAttributes.matchAll(/#([a-zA-Z_\d][\w-]*)/g)) keys.add(keyFor('id', match[1]));
  return keys;
}

function testSelectors(files, changed, warnings) {
  const found = new Map();
  for (const [path, text] of files) {
    if (!spec(path)) continue;
    const uncertain = [];
    visitTs(path, text, (node, source) => {
      if (!ts.isCallExpression(node)) return;
      const method = memberName(node.expression);
      if (method !== 'locator' && method !== 'getByTestId') return;
      if (explicitlyAbsent(node)) return;
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const selector = stringValue(node.arguments[0]);
      if (selector === undefined || (method === 'locator' && /^(?:xpath=|text=|role=|internal:)|:not\(|\\|\[(?:id|data-[\w-]+)[^\]]*(?:[~|^$*]=|\s[is]\s*\])/i.test(selector))) {
        uncertain.push(line);
        return;
      }
      const keys = method === 'getByTestId' ? [keyFor('data-testid', selector)] : selectorKeys(selector);
      for (const key of keys) {
        const locations = found.get(key) ?? [];
        locations.push(path + ':' + line);
        found.set(key, locations);
      }
    });
    if (warnings && changed.has(path) && uncertain.length) {
      warnings.push(path + ':' + [...new Set(uncertain)].join(',') + ': dynamic or complex Playwright selector; verify in Playwright.');
    }
  }
  return found;
}

function definitions(files) {
  const found = new Map();
  const uncertain = new Map();
  for (const [path, text] of files) {
    if (spec(path) || path.startsWith('apps/web/e2e/') || !/\.(html|ts)$/.test(path)) continue;
    const record = (name, value) => {
      if (name !== 'id' && !dataAttribute(name)) return;
      function add(map, key) {
        const locations = map.get(key) ?? new Set();
        locations.add(path);
        map.set(key, locations);
      }
      add(found, keyFor(name));
      if (value === undefined || value.includes(templateHole)) add(uncertain, name);
      else add(found, keyFor(name, value));
    };
    const scanMarkup = markup => {
      for (const tag of markup.matchAll(htmlTag)) {
        const attributes = tag[0].replace(/^<[a-z][\w:-]*/i, '').slice(0, -1);
        for (const match of attributes.matchAll(htmlAttribute)) {
          record(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '');
        }
      }
    };
    if (path.endsWith('.html')) {
      scanMarkup(text.replace(/<!--[\s\S]*?-->/g, '')
        .replace(/(<(?:script|style)\b[^>]*>)[\s\S]*?<\/(?:script|style)\s*>/gi, '$1'));
      continue;
    }
    visitTs(path, text, node => {
      if (ts.isStringLiteralLike(node)) scanMarkup(node.text);
      else if (ts.isTemplateExpression(node)) scanMarkup(templateValue(node));
      else if (ts.isCallExpression(node) && memberName(node.expression) === 'setAttribute') {
        const name = stringValue(node.arguments[0]);
        if (name) record(name, stringValue(node.arguments[1]));
      } else if (
        ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && (ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left))
      ) {
        const name = memberName(node.left);
        if (name === 'id') record(name, stringValue(node.right));
        else if (name && memberName(node.left.expression) === 'dataset') {
          record('data-' + name.replace(/[A-Z]/g, char => '-' + char.toLowerCase()), stringValue(node.right));
        }
      }
    });
  }
  return { found, uncertain };
}

function displaySelector([attribute, value]) {
  return value === null ? '[' + attribute + ']' : '[' + attribute + '=' + JSON.stringify(value) + ']';
}

export function checkSelectors(before, after, changed, errors, warnings) {
  const usedOnBase = testSelectors(before, changed);
  const usedNow = testSelectors(after, changed, warnings);
  const absentOnBase = singleIdAbsenceAssertions(before).anyAbsent;
  const directZeroNow = singleIdAbsenceAssertions(after).directZero;
  const previous = definitions(before).found;
  const current = definitions(after);
  for (const [key, locations] of usedOnBase) {
    if (!previous.has(key) || current.found.has(key)) continue;
    const selector = JSON.parse(key);
    const sources = [...previous.get(key)];
    const message = locations.join(', ') + ': ' + displaySelector(selector)
      + ' no longer has a static definition (base: ' + sources.join(', ') + ').';
    const baseSpecFiles = [...new Set(locations.map(location => location.slice(0, location.lastIndexOf(':'))))];
    const removalLocations = selector[0] === 'id' && !usedNow.has(key)
      ? baseSpecFiles.flatMap(path =>
        absentOnBase.get(key)?.has(path) ? [] : (directZeroNow.get(key)?.get(path) ?? []))
      : [];
    const possibleDynamicReplacement = [...(current.uncertain.get(selector[0]) ?? [])]
      .some(path => sources.includes(path) || changed.has(path));
    if (removalLocations.length) {
      warnings.push(
        message + ' Intentional removal asserted via toHaveCount(0) at '
        + removalLocations.join(', ') + '; verify in Playwright.',
      );
    } else if (possibleDynamicReplacement) {
      warnings.push(message + ' A dynamic definition may provide it.');
    } else {
      errors.push(message);
    }
  }
  for (const [key, locations] of usedNow) {
    if (usedOnBase.has(key) || current.found.has(key)) continue;
    warnings.push(locations.join(', ') + ': no static definition found for new selector ' + displaySelector(JSON.parse(key)) + '; verify in Playwright.');
  }
}

const motionProperty = /^(?:-\w+-)?animation(?:-name)?$/i;
const keyframesRule = /^(?:-\w+-)?keyframes$/i;
const mediaFeature = (params, value) => {
  const query = new RegExp('\\(\\s*prefers-reduced-motion\\s*:\\s*' + value + '\\s*\\)', 'i');
  return params.split(',').every(part => !/\b(?:not|or)\b/i.test(part) && query.test(part));
};

function context(node) {
  const parents = [];
  for (let parent = node.parent; parent; parent = parent.parent) parents.unshift(parent);
  return parents;
}

function cssSignature(node, label) {
  return JSON.stringify([
    ...context(node).map(parent => [parent.type, parent.selector, parent.name, parent.params]),
    label, node.important ?? false,
  ]);
}

function motionDeclarations(root) {
  const results = [];
  root.walkDecls(decl => {
    if (motionProperty.test(decl.prop) && !/^none$/i.test(decl.value.trim())) results.push(decl);
  });
  return results;
}

function signature(decl) {
  return cssSignature(decl, [decl.prop, decl.value]);
}

function protectMotion(decl, disabled) {
  if (context(decl).some(parent => parent.name === 'media' && mediaFeature(parent.params, 'no-preference'))) return true;
  if (decl.parent?.type !== 'rule') return false;
  const selector = decl.parent.selector;
  const wrappers = context(decl.parent).filter(parent => parent.type !== 'root');
  return disabled.some(override => {
    const media = override.parent?.parent;
    return override.parent?.type === 'rule' && override.parent.selector === selector
      && override.prop.replace(/-name$/i, '') === decl.prop.replace(/-name$/i, '')
      && (!decl.important || override.important) && override.source.start.offset > decl.source.start.offset
      && media?.name === 'media' && /^\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/i.test(media.params.trim())
      && media.parent === decl.root() && wrappers.length === 0;
  });
}

function motionOverrides(root) {
  let hasReduce = false;
  const disabled = [];
  root.walkAtRules('media', rule => {
    if (/\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i.test(rule.params)) hasReduce = true;
  });
  root.walkDecls(decl => {
    if (motionProperty.test(decl.prop) && /^none$/i.test(decl.value.trim())) disabled.push(decl);
  });
  return { hasReduce, disabled };
}

export function checkMotion(path, before, after, errors, warnings) {
  let next;
  let previous;
  try {
    next = postcss.parse(after, { from: path });
    previous = postcss.parse(before, { from: path });
  } catch (error) {
    warnings.push(path + ': CSS motion needs manual verification (' + error.reason + ').');
    return;
  }
  const declarations = motionDeclarations(next);
  const { hasReduce, disabled } = motionOverrides(next);
  const oldOverrides = motionOverrides(previous).disabled;
  const prior = new Map(motionDeclarations(previous).map(decl => [signature(decl), protectMotion(decl, oldOverrides)]));
  for (const decl of declarations) {
    if (prior.get(signature(decl)) === false || protectMotion(decl, disabled)) continue;
    const message = path + ':' + decl.source.start.line + ': ' + decl.prop + ' needs reduced-motion coverage for '
      + (decl.parent?.selector ?? 'this rule') + '.';
    if (hasReduce || /\bvar\(/i.test(decl.value) || decl.parent?.type !== 'rule') warnings.push(message + ' Verify the cascade.');
    else errors.push(message);
  }

  const previousFrames = new Set();
  previous.walkAtRules(keyframesRule, rule => previousFrames.add(cssSignature(rule, rule.params)));
  next.walkAtRules(keyframesRule, rule => {
    if (previousFrames.has(cssSignature(rule, rule.params))) return;
    if (declarations.some(decl => decl.value.split(/[\s,]+/).includes(rule.params.trim()))) return;
    warnings.push(path + ':' + rule.source.start.line + ': @keyframes ' + rule.params
      + ' has no static animation use in this file; verify reduced motion where it is used.');
  });
}
