// Conservative source estimate; wide notation always retains its own scrollport.
export function isShortArticleFormula(latex: string) {
  return !/\\(?:begin|text|overbrace|underbrace)|[\r\n]|\([^)]*\(/.test(latex)
    && latex.replace(/\\(?:mathbb|mathrm|mathbf|mathit|left|right)\b|[{}\s]/g, "").length < 18;
}

const formulaRelation = /^(?:[=<>]|\\(?:to|rightarrow|longrightarrow|rightleftharpoons|leftrightarrow|Longrightarrow|Longleftarrow|Longleftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|implies|impliedby|iff|mapsto|approx|equiv|le|ge|leq|geq|neq)(?![a-zA-Z]))/;

/** Unwraps an equation split at its relation operator into one scrollable line. */
export function normalizeSingleStatementFormula(latex: string): string {
  const match = latex.trim().match(/^\\begin\{(aligned|align\*|gathered|split)\}([\s\S]+?)\\end\{\1\}$/);
  if (!match) return latex;
  const [, environment, body] = match;
  const rows: string[] = [];
  let rowStart = 0;
  let depth = 0;
  let firstRowHasRelation = false;
  const alignmentTabs: number[] = [];
  // Consume escaped characters as a unit, and look for row breaks outside groups.
  for (const { 0: token, index } of body.matchAll(/\\[a-zA-Z]+|\\[\s\S]|[{}&=<>%]/g)) {
    if (token === "\\begin" || token === "\\end" || token === "%") return latex;
    if (token === "{") depth++;
    else if (token === "}") {
      depth--;
      if (depth < 0) return latex;
    } else if (token === "&") alignmentTabs.push(index);
    else if (depth === 0 && token === "\\\\") {
      rows.push(body.slice(rowStart, index));
      rowStart = index + token.length;
    } else if (depth === 0 && rows.length === 0 && formulaRelation.test(token)) {
      firstRowHasRelation = true;
    }
  }
  if (depth !== 0) return latex;
  rows.push(body.slice(rowStart));
  const [first, second] = rows.map(row => row.trim());
  if (environment === "gathered" && rows.length === 3 && !alignmentTabs.length && first && rows[2].trim() && second.match(formulaRelation)?.[0] === second) {
    return `${first} ${second} ${rows[2].trim()}`;
  }
  if (rows.length !== 2 || !first || !second || firstRowHasRelation) return latex;

  const hasTrailingTab = alignmentTabs.includes(rows[0].trimEnd().length - 1);
  const left = hasTrailingTab ? first.slice(0, -1).trimEnd() : first;
  const right = second.replace(/^&\s*/, "");
  const allowedTabs = Number(hasTrailingTab) + Number(second.startsWith("&"));
  const operator = right.match(formulaRelation)?.[0];
  if (left && operator && right.slice(operator.length).trim() && alignmentTabs.length === allowedTabs) {
    return `${left} ${right}`;
  }
  return latex;
}
