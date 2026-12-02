import ts from "typescript";

export type CopyFinding = {
  path: string;
  line: number;
  column: number;
  sink: string;
  text: string;
};

const copyProps = new Set([
  "actionLabel", "alt", "cancelLabel", "confirmLabel", "description", "emptyDescription",
  "emptyLabel", "emptyMessage", "emptyTitle", "errorMessage", "heading", "helperText",
  "hint", "label", "loadingLabel", "message", "placeholder", "searchPlaceholder",
  "submitLabel", "subtitle", "title", "tooltip",
]);
const ignoredTags = new Set(["code", "kbd", "math", "pre", "script", "style", "svg"]);
const validationMethods = new Set([
  "min", "max", "length", "gt", "gte", "lt", "lte", "multipleOf", "nonempty",
  "regex", "refine", "includes", "startsWith", "endsWith",
]);
const formatMethods = new Set([
  "cuid", "cuid2", "email", "emoji", "ip", "isoDate", "isoDatetime", "url", "uuid",
]);
const schemaMethods = new Set(["array", "enum", "literal", "object", "record", "tuple", "union"]);
const scalarMethods = new Set(["bigint", "boolean", "date", "number", "string"]);
const metadataKeys = /^(?:title|description|openGraph|twitter|default|template|images|alt)$/;
const optionKeys = /^(?:label|children|text|description)$/;

function propertyName(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined;
}

function readableCopy(raw: string): string | undefined {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!/\p{L}/u.test(text)
    || /^(?:\s|&(?:[a-z]+|#\d+|#x[a-f\d]+);)+$/i.test(text)
    || /^(?:https?:|mailto:|tel:|data:|\/|#)/i.test(text) && !/\s/.test(text)
    || /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(text)
    || /^(?:[a-z]|2D|3D|AI|API|CSV|CSS|HTML|HTTP|ID|JSON|PDF|PIN|PKA|QR|SHA-256|SVG|URL|UTF|XP|ZIP)(?: *[·:])?$/.test(text)
    || /^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(text)
    || /^[a-z\d]+(?:\.[a-z\d]+)+$/i.test(text)
    || /^(?:\{…\}|[0-9 ])+ *(?:ms|s|px|MB|GB|KB|%|×)$/i.test(text)
    || /^(?:\{…\} )?(?:[·•] )?(?:Zyx|Zyx Academy|Zyra|Google|GitHub|YouTube|Markdown|stdin|stdout|stderr)$/i.test(text)) return;
  return text;
}

function unwrap(expression: ts.Expression): ts.Expression {
  while (ts.isAsExpression(expression) || ts.isParenthesizedExpression(expression)
    || ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)
    || ts.isTypeAssertionExpression(expression) || ts.isAwaitExpression(expression)) {
    expression = expression.expression;
  }
  return expression;
}

function localeTest(condition: ts.Expression): boolean {
  condition = unwrap(condition);
  function isLocaleValue(node: ts.Expression | undefined): boolean {
    if (!node) return false;
    node = unwrap(node);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return isLocaleValue(node.left);
    const name = ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : "";
    if (/^(?:lang(?:uage)?|locale)$|(?:Lang(?:uage)?|Locale)$/.test(name)) return true;
    if (!ts.isCallExpression(node)) return false;
    const callee = node.expression;
    return ts.isIdentifier(callee) && /^(?:nativeFormatLocale|normalizeLocale)$/.test(callee.text) && isLocaleValue(node.arguments[0])
      || ts.isPropertyAccessExpression(callee) && callee.name.text === "toLowerCase" && isLocaleValue(callee.expression);
  }
  const supported = (node: ts.Expression | undefined) =>
    node && ts.isStringLiteralLike(node) && /^(?:id|en)(?:-(?:ID|GB|US))?$/.test(node.text);
  if (ts.isCallExpression(condition)) {
    const callee = condition.expression;
    return ts.isPropertyAccessExpression(callee) && callee.name.text === "startsWith"
      && isLocaleValue(callee.expression) && Boolean(supported(condition.arguments[0]))
      || ts.isIdentifier(callee) && callee.text === "english" && isLocaleValue(condition.arguments[0]);
  }
  if (!ts.isBinaryExpression(condition)
    || ![ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(condition.operatorToken.kind)) return false;
  return Boolean(isLocaleValue(condition.left) && supported(condition.right) || isLocaleValue(condition.right) && supported(condition.left));
}

function isZodChain(node: ts.Expression, roots: Set<string>): boolean {
  while (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) node = node.expression;
  return ts.isIdentifier(node) && roots.has(node.text);
}

function isServerAction(node: ts.Node, fileServerDirective: boolean): boolean {
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if ((ts.isFunctionDeclaration(ancestor) || ts.isFunctionExpression(ancestor) || ts.isArrowFunction(ancestor))
      && ancestor.body && ts.isBlock(ancestor.body) && hasDirective(ancestor.body.statements, "use server")) return true;
    if (fileServerDirective && (ts.isFunctionDeclaration(ancestor) || ts.isVariableStatement(ancestor))
      && ts.canHaveModifiers(ancestor) && ts.getModifiers(ancestor)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) return true;
  }
  return false;
}

function hasDirective(statements: ts.NodeArray<ts.Statement>, value: string) {
  for (const statement of statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === value) return true;
  }
  return false;
}

export function scanCopy(path: string, contents: string): CopyFinding[] {
  const source = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true);
  const findings: CopyFinding[] = [];
  const seen = new Set<string>();
  const zodRoots = new Set<string>();
  const fileServerDirective = hasDirective(source.statements, "use server");
  const serverSchema = fileServerDirective || path.startsWith("app/api/")
    || /^(?:lib|packages|workers|jobs)\//.test(path) && !/\.tsx$/.test(path);
  type Binding = { value?: ts.Expression; setter?: ts.Identifier };
  const scopes = new WeakMap<ts.Node, Map<string, Binding>>();
  const displayedSetters = new Set<Binding>();
  const setters: ts.CallExpression[] = [];

  function scopeBoundary(node: ts.Node): boolean {
    return ts.isBlock(node) || ts.isFunctionLike(node) || ts.isSourceFile(node)
      || ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node) || ts.isCatchClause(node);
  }

  function bindNames(node: ts.BindingName, scope: ts.Node, binding: Binding = {}) {
    let bindings = scopes.get(scope);
    if (!bindings) scopes.set(scope, bindings = new Map());
    if (ts.isIdentifier(node)) {
      bindings.set(node.text, bindings.has(node.text) ? {} : binding);
    } else {
      for (const element of node.elements) {
        if (ts.isBindingElement(element)) bindNames(element.name, scope);
      }
    }
  }

  function bind(node: ts.Node) {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node)) {
      let scope: ts.Node = node.parent;
      while (!scopeBoundary(scope)) scope = scope.parent;
      const immutable = ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const) !== 0;
      const initializer = immutable && node.initializer ? unwrap(node.initializer) : undefined;
      if (initializer && ts.isArrayBindingPattern(node.name) && ts.isCallExpression(initializer)
        && /^(?:React\.)?useState$/.test(initializer.expression.getText(source))) {
        const [value, setter] = node.name.elements;
        if (value && setter && ts.isBindingElement(value) && ts.isBindingElement(setter) && ts.isIdentifier(setter.name)) {
          bindNames(value.name, scope, { value: initializer.arguments[0], setter: setter.name });
          bindNames(setter.name, scope);
        } else bindNames(node.name, scope);
      } else {
        bindNames(node.name, scope, { value: initializer });
      }
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
      && /^(?:zod(?:\/.*)?|npm:zod(?:@.*)?)$/.test(node.moduleSpecifier.text)) {
      const clause = node.importClause;
      if (clause?.name) zodRoots.add(clause.name.text);
      if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) zodRoots.add(clause.namedBindings.name.text);
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const binding of clause.namedBindings.elements) {
          if ((binding.propertyName ?? binding.name).text === "z") zodRoots.add(binding.name.text);
        }
      }
    }
    ts.forEachChild(node, bind);
  }
  bind(source);

  function resolveBinding(node: ts.Identifier): Binding | undefined {
    for (let ancestor: ts.Node | undefined = node.parent; ancestor; ancestor = ancestor.parent) {
      const bindings = scopes.get(ancestor);
      if (bindings?.has(node.text)) return bindings.get(node.text);
    }
  }

  function bilingualCondition(condition: ts.Expression) {
    condition = unwrap(condition);
    if (ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken) {
      condition = unwrap(condition.operand);
    }
    const alias = ts.isIdentifier(condition) ? resolveBinding(condition)?.value : undefined;
    return localeTest(alias ?? condition);
  }

  // Follow local constants and branches feeding a known display site. Dynamic text,
  // translator calls, object fields from records, and control conditions stay opaque.
  function emit(sink: string, node: ts.Node, raw: string) {
    const text = readableCopy(raw);
    if (!text) return;
    const start = node.getStart(source);
    const key = `${start}:${sink}:${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    const { line, character } = source.getLineAndCharacterOfPosition(start);
    findings.push({ path, line: line + 1, column: character + 1, sink, text });
  }

  function output(node: ts.Expression | undefined, sink: string, refs = new Set<ts.Node>()) {
    if (!node) return;
    node = unwrap(node);
    if (ts.isStringLiteralLike(node)) {
      emit(sink, node, node.text);
    } else if (ts.isTemplateExpression(node)) {
      const spans = node.templateSpans.map(span => `{…}${span.literal.text}`);
      emit(sink, node, node.head.text + spans.join(""));
    } else if (ts.isConditionalExpression(node) && !bilingualCondition(node.condition)) {
      output(node.whenTrue, sink, refs);
      output(node.whenFalse, sink, refs);
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.PlusToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken
        || node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) output(node.left, sink, refs);
      if ([ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.AmpersandAmpersandToken].includes(node.operatorToken.kind)) output(node.right, sink, refs);
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const item of node.elements) output(item, sink, refs);
    } else if (ts.isIdentifier(node)) {
      const binding = resolveBinding(node);
      const value = binding?.value;
      if (binding?.setter) {
        const setter = resolveBinding(binding.setter);
        if (setter) displayedSetters.add(setter);
      }
      if (value && !refs.has(value)) output(value, sink, new Set(refs).add(value));
    }
    if (sink === "select:option") mappedOption(node, refs);
  }

  function mappedOption(node: ts.Expression, refs: Set<ts.Node>) {
    if (!ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
      && optionKeys.test(node.name.text))) return;
    let callback = node.parent;
    while (callback && !ts.isFunctionLike(callback)) callback = callback.parent;
    if (!callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) return;
    const call = callback.parent;
    const parameter = callback.parameters[0]?.name;
    if (!parameter || !ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)
      || call.expression.name.text !== "map") return;
    let field: string | undefined;
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(parameter) && parameter.text === node.expression.getText(source)) {
      field = node.name.text;
    } else if (ts.isIdentifier(node) && ts.isObjectBindingPattern(parameter)) {
      const binding = parameter.elements.find(element => ts.isIdentifier(element.name) && element.name.text === node.text);
      field = binding ? propertyName(binding.propertyName ?? binding.name as ts.Identifier) : undefined;
    }
    if (!field || !optionKeys.test(field)) return;
    let items = unwrap(call.expression.expression);
    const values = new Set<ts.Node>();
    while (ts.isIdentifier(items)) {
      const value = resolveBinding(items)?.value;
      if (!value || values.has(value)) return;
      values.add(value);
      items = unwrap(value);
    }
    if (!ts.isArrayLiteralExpression(items)) return;
    for (const option of items.elements) {
      if (!ts.isObjectLiteralExpression(option)) continue;
      for (const prop of option.properties) {
        if (ts.isPropertyAssignment(prop) && propertyName(prop.name) === field && !refs.has(prop.initializer)) {
          output(prop.initializer, "select:option", new Set(refs).add(prop.initializer));
        }
      }
    }
  }

  function objectFields(node: ts.Expression | undefined, keys: RegExp, sink: string, depth = 0) {
    if (!node || depth >= 3) return;
    const value = unwrap(node);
    if (sink === "metadata" && ts.isArrayLiteralExpression(value)) {
      for (const item of value.elements) objectFields(item, keys, sink, depth + 1);
    }
    if (!ts.isObjectLiteralExpression(value)) return;
    for (const property of value.properties) {
      if (ts.isPropertyAssignment(property) && keys.test(propertyName(property.name) ?? "")) {
        output(property.initializer, sink);
        if (sink === "metadata") objectFields(property.initializer, keys, sink, depth + 1);
      }
      if (ts.isShorthandPropertyAssignment(property) && keys.test(property.name.text)) {
        output(property.name, sink);
      }
    }
  }

  function options(node: ts.Expression, tag: string, refs = new Set<ts.Expression>()) {
    node = unwrap(node);
    if (ts.isIdentifier(node)) {
      const value = resolveBinding(node)?.value;
      if (value && !refs.has(value)) options(value, tag, new Set(refs).add(value));
    } else if (ts.isConditionalExpression(node) && !bilingualCondition(node.condition)) {
      options(node.whenTrue, tag, refs);
      options(node.whenFalse, tag, refs);
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const item of node.elements) {
        if (ts.isArrayLiteralExpression(item) && /^(?:Choices|Picker)$/.test(tag)) output(item.elements[1], "select:option");
        else objectFields(item, optionKeys, "select:option");
      }
    }
  }

  function visit(node: ts.Node) {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement.tagName.getText(source).split(".").at(-1)! : "";
      if (ignoredTags.has(tag)) return;
      const localeOption = ts.isJsxElement(node) && /^(?:SelectItem|TabsTrigger|ToggleGroupItem|option)$/.test(tag)
        ? node.openingElement.attributes.properties.find(attr => ts.isJsxAttribute(attr) && attr.name.getText(source) === "value")
        : undefined;
      const localeValue = localeOption && ts.isJsxAttribute(localeOption) && localeOption.initializer
        && ts.isStringLiteral(localeOption.initializer) ? localeOption.initializer.text : undefined;
      const sink = /(?:^option$|SelectItem$|^CommandItem$)/.test(tag) ? "select:option" : /button$/i.test(tag) ? "button:child" : "jsx:child";
      for (const child of node.children) {
        if (ts.isJsxText(child) && !(localeValue === "id" && child.text.trim() === "Bahasa Indonesia"
          || (localeValue === "en" || tag === "TabsTrigger" && localeValue === "english") && child.text.trim() === "English")) {
          emit(sink, child, child.text);
        }
        if (ts.isJsxExpression(child)) output(child.expression, sink);
      }
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const prop = node.name.getText(source);
      const tag = node.parent.parent.tagName.getText(source).split(".").at(-1)!;
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression
        : ts.isStringLiteral(node.initializer) ? node.initializer : undefined;
      if (value && /^(aria-label|aria-description|aria-valuetext|accessibilityLabel|accessibilityHint|accessibilityValueText)$/.test(prop)) {
        output(value, `accessibility:${prop}`);
      } else if (value && prop === "options" && /(?:Select|Picker|Choices|Combobox|RadioGroup|SegmentedControl)$/.test(tag)) {
        options(value, tag);
      } else if (value && (copyProps.has(prop) || prop === "value" && /^(?:input|Button)$/.test(tag)
        && node.parent.properties.some(attr => ts.isJsxAttribute(attr) && attr.name.getText(source) === "type"
          && attr.initializer && ts.isStringLiteral(attr.initializer) && /^(?:button|reset|submit)$/.test(attr.initializer.text)))) {
        output(value, /(?:Select|Picker|Choices|Combobox)/.test(tag) ? `select:${prop}`
          : /button$/i.test(tag) || prop === "value" ? `button:${prop}` : `jsx:${prop}`);
      }
    }
    if (ts.isCallExpression(node)) {
      const call = node.expression.getText(source);
      const args = node.arguments;
      if (/^toast(?:\.(?:error|info|success|warning|message|loading))?$/.test(call)) {
        output(args[0], "feedback:toast");
        objectFields(args[1], /^(?:description)$/, "feedback:toast");
      } else if (/^(?:Alert\.alert|window\.(?:alert|confirm))$/.test(call)) {
        output(args[0], "feedback:alert");
        output(args[1], "feedback:alert");
        if (args[2] && ts.isArrayLiteralExpression(args[2])) {
          for (const button of args[2].elements) objectFields(button, /^text$/, "feedback:alert");
        }
      } else if (/\.setCustomValidity$/.test(call)) {
        output(args[0], "validation:custom");
      } else if (/\.setAttribute$/.test(call) && args[0] && ts.isStringLiteralLike(args[0])
        && /^(?:alt|aria-(?:label|description|valuetext)|placeholder|title)$/.test(args[0].text)) {
        output(args[1], args[0].text.startsWith("aria-") ? `accessibility:${args[0].text}` : `dom:${args[0].text}`);
      } else if (/^(?:[\w$]+\.)?setError$/.test(call)) {
        objectFields(args[1], /^message$/, "validation:custom");
      } else if (/^(?:NextResponse|Response)\.json$/.test(call) && !path.startsWith("app/api/mcp/")) {
        // API error prose needs consumption review. A legacy error string can itself be a stable value.
        objectFields(args[0], /^(?:error|message|detail)$/, "review:api-prose");
      } else if (/^(?:sendNotification|sendPushNotification|sendUserNotification|sendBroadcast|sendEmail|sendLocalizedEmail|resend\.emails\.send)$/.test(call)) {
        objectFields(args[0], /^(?:subject|title|body|html)$/, "delivery:copy");
      } else if (/^(?:sendPushToUser|sendPushToUserNow)$/.test(call)) {
        objectFields(args[1], /^(?:title|body)$/, "delivery:copy");
      } else if (ts.isPropertyAccessExpression(node.expression)) {
        const { name, expression } = node.expression;
        const method = name.text;
        const sink = serverSchema ? "review:schema-message" : "validation:schema-message";
        if (method === "addIssue") objectFields(args[0], /^message$/, sink);
        if (isZodChain(expression, zodRoots)) {
          const params = validationMethods.has(method) || schemaMethods.has(method) ? args[1]
            : formatMethods.has(method) || scalarMethods.has(method) ? args[0] : undefined;
          output(params, sink);
          objectFields(params, /^(?:message|error)$/, sink);
        }
      }
      if (ts.isIdentifier(node.expression)) setters.push(node);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left) && /^(?:innerText|textContent)$/.test(node.left.name.text)) {
      output(node.right, "dom:text");
    }
    if (ts.isReturnStatement(node) && node.expression) {
      if (isServerAction(node, fileServerDirective)) objectFields(node.expression, /^(?:error|message|detail)$/, "review:action-prose");
      if (nearestFunctionName(node) === "generateMetadata") objectFields(node.expression, metadataKeys, "metadata");
      if (/(?:-email-template|\/email-templates)\.[jt]s$/.test(path)) objectFields(node.expression, /^(?:subject|html)$/, "delivery:copy");
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "metadata" && path.startsWith("app/")) {
      objectFields(node.initializer, metadataKeys, "metadata");
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const call of setters) {
    const setter = resolveBinding(call.expression as ts.Identifier);
    if (setter && displayedSetters.has(setter)) output(call.arguments[0], "feedback:state");
  }
  return findings.sort((left, right) => left.line - right.line || left.column - right.column || left.sink.localeCompare(right.sink));
}

function nearestFunctionName(node: ts.Node) {
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (ts.isFunctionDeclaration(ancestor)) return ancestor.name?.text;
    if (ts.isArrowFunction(ancestor) || ts.isFunctionExpression(ancestor)) {
      const parent = ancestor.parent;
      return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name.text : undefined;
    }
  }
}

export function copyFingerprint(finding: CopyFinding) {
  return `${finding.sink} ${finding.text}`;
}

export type CopyBaseline = Record<string, Record<string, number>>;

export function countCopy(findings: readonly CopyFinding[]): CopyBaseline {
  const counts: CopyBaseline = {};
  for (const finding of findings) {
    if (finding.sink.startsWith("review:")) continue;
    const entries = counts[finding.path] ??= {};
    const key = copyFingerprint(finding);
    entries[key] = (entries[key] ?? 0) + 1;
  }
  return counts;
}

export function regressions(findings: readonly CopyFinding[], baseline: CopyBaseline): CopyFinding[] {
  const counts: CopyBaseline = {};
  return findings.filter(finding => {
    if (finding.sink.startsWith("review:")) return false;
    const entries = counts[finding.path] ??= {};
    const key = copyFingerprint(finding);
    entries[key] = (entries[key] ?? 0) + 1;
    return entries[key] > (baseline[finding.path]?.[key] ?? 0);
  });
}

export function scanShell(path: string, html: string): CopyFinding[] {
  // Preserve the line and column of inline JavaScript shipped in a recovery shell.
  const scripts = html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi);
  const blank = (value: string) => value.replace(/[^\r\n]/g, " ");
  let code = "";
  let end = 0;
  for (const script of scripts) {
    const start = script.index + script[0].indexOf(">") + 1;
    code += blank(html.slice(end, start)) + script[1];
    end = start + script[1].length;
  }
  const findings = scanCopy(path, code);
  // Default markup may be translated by the shell as soon as its locale resolves.
  const markup = html.replace(/<(?:(script|style)\b)[^>]*>[\s\S]*?<\/\1>/gi, blank);
  for (const match of markup.matchAll(/\b(?:aria-label|placeholder|title|alt)=["']([^"']+)["']|>([^<>]+)</gi)) {
    const raw = match[1] ?? match[2];
    const copy = readableCopy(raw);
    if (!copy) continue;
    const offset = match.index + match[0].indexOf(raw);
    const prefix = html.slice(0, offset);
    const line = prefix.split("\n").length;
    const column = offset - prefix.lastIndexOf("\n");
    findings.push({ path, line, column, sink: "review:platform-markup", text: copy });
  }
  return findings;
}
