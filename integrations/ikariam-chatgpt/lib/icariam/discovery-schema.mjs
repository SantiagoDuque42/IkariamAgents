// Reuse identical sub-schemas within one tool. Each definition travels with the tool
// so clients that fetch a subset of the catalog can resolve every local reference.
export function compactSchema(root) {
  const count = new Map();
  function visit(node, transform) {
    const next = {...node};
    if (node.properties) next.properties = Object.fromEntries(
      Object.entries(node.properties).map(([key, child]) => [key, transform(child)]));
    for (const key of ['items','additionalProperties']) {
      if (node[key] && typeof node[key] === 'object') next[key] = transform(node[key]);
    }
    for (const key of ['anyOf','oneOf']) if (node[key]) next[key] = node[key].map(transform);
    return next;
  }
  function measure(node) {
    const key = JSON.stringify(node);
    count.set(key, (count.get(key) ?? 0) + 1);
    visit(node, measure);
  }
  measure(root);
  const defs = {};
  const paths = new Map();
  function compact(node) {
    const key = JSON.stringify(node);
    const reference = paths.get(key);
    if (reference) return {$ref:reference};
    const reduced = visit(node, compact);
    const occurrences = count.get(key);
    if (occurrences < 2 || (occurrences - 1) * JSON.stringify(reduced).length < occurrences * 28 + 28) return reduced;
    const name = 's' + (paths.size + 1);
    defs[name] = reduced;
    const path = '#/$defs/' + name;
    paths.set(key, path);
    return {$ref:path};
  }
  const compacted = compact(root);
  return paths.size ? {...compacted,$defs:defs} : compacted;
}
