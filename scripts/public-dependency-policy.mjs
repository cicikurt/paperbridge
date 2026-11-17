import ts from "typescript";

// Dependency graphs can resolve literal imports, but not runtime-built paths.
export function computedModuleLoads(source, filename) {
  const file = ts.createSourceFile(
    filename,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const violations = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require")) &&
      (node.arguments.length !== 1 || !ts.isStringLiteral(node.arguments[0]))
    ) {
      violations.push(
        file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
      );
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return violations;
}
