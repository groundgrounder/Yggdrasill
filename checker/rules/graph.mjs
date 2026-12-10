import {analyzeEventTree} from '../../core/graph.mjs';

export function checkGraph(catalog, decl) {
  const analysis = analyzeEventTree(catalog, decl);
  const issues = [...analysis.issues];
  return {issues, analysis};
}
