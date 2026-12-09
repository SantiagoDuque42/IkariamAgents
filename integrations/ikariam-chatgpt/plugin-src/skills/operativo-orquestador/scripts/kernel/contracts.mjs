import schema from "../../references/contratos.schema.json" with { type: "json" };
export function fail(message) { throw new Error(message); }
export const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
export const has = (value, key) => Object.hasOwn(value, key);
export const nonempty = value => typeof value === "string" && !!value.trim();
export function instant(value) {
  if (typeof value !== "string")
    fail("invalid_datetime");
  if (!/(Z|[+-]\d\d:\d\d)$/i.test(value))
    fail("timezone_required");
  const parts = /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(value);
  const stamp = Date.parse(value);
  if (!parts || !Number.isFinite(stamp) || Number(parts[3]) < 1 ||
    Number(parts[3]) > new Date(Date.UTC(+parts[1], +parts[2], 0)).getUTCDate())
    fail("invalid_datetime");
  return stamp;
}
export function canonical(value) {
  if (Array.isArray(value))
    return "[" + value.map(canonical).join(",") + "]";
  if (record(value))
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function checkJson(value, depth = 0) {
  if (depth > 64)
    fail("invalid_contract: nesting_limit");
  if (typeof value === "number" && !Number.isFinite(value))
    fail("non_finite_number");
  if (value && typeof value === "object")
    for (const [key, child] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        fail("invalid_contract: unsafe_key");
      checkJson(child, depth + 1);
    }
}
// The bundled v1 contract uses this fixed vocabulary. No runtime code generation on Workers.
const typeChecks = {
  object: record, array: Array.isArray, string: x => typeof x === "string",
  integer: Number.isInteger, number: Number.isFinite, boolean: x => typeof x === "boolean", null: x => x === null,
};
function matches(value, rule) {
  if (rule.$ref)
    return matches(value, schema.$defs[rule.$ref.slice("#/$defs/".length)]);
  if (rule.type && ![rule.type].flat().some(type => typeChecks[type](value)))
    return false;
  if (has(rule, "const") && value !== rule.const)
    return false;
  if (rule.enum && !rule.enum.includes(value))
    return false;
  if (typeof value === "number" && (value < rule.minimum || value <= rule.exclusiveMinimum))
    return false;
  if (typeof value === "string") {
    if (value.length < rule.minLength || (rule.pattern && !new RegExp(rule.pattern).test(value)))
      return false;
    if (rule.format === "date-time") {
      try {
        instant(value);
      }
      catch {
        return false;
      }
    }
  }
  if (Array.isArray(value)) {
    if (value.length < rule.minItems || value.length > rule.maxItems)
      return false;
    if (rule.uniqueItems && new Set(value.map(canonical)).size !== value.length)
      return false;
    if (rule.items && !value.every(item => matches(item, rule.items)))
      return false;
  }
  if (record(value)) {
    const keys = Object.keys(value);
    if (keys.length < rule.minProperties || rule.required?.some(key => !has(value, key)))
      return false;
    for (const key of keys) {
      if (rule.propertyNames && !matches(key, rule.propertyNames))
        return false;
      const child = rule.properties?.[key] ?? rule.additionalProperties;
      if (child === false || (record(child) && !matches(value[key], child)))
        return false;
    }
  }
  if (rule.if && matches(value, rule.if) && !matches(value, rule.then))
    return false;
  if (rule.allOf && !rule.allOf.every(child => matches(value, child)))
    return false;
  if (rule.oneOf && rule.oneOf.filter(child => matches(value, child)).length !== 1)
    return false;
  return true;
}
export function validateDocument(doc) {
  checkJson(doc);
  if (!matches(doc, schema))
    fail("invalid_contract: " + String(doc?.kind ?? "envelope"));
  if (["debugger_state", "learning_case"].includes(doc.kind) && doc.producer !== doc.data.module_id)
    fail("upgrader_owner_mismatch");
  if (doc.kind === "observation_batch") {
    const ids = new Set(doc.data.sources.map(source => source.id));
    if (ids.size !== doc.data.sources.length)
      fail("duplicate_source_id");
    if (doc.data.fields.some(field => !ids.has(field.source_id)))
      fail("unknown_source_id");
  }
  return doc;
}
export function mapAmounts(...sources) {
  const sums = Object.create(null);
  for (const source of sources)
    for (const [resource, amount] of Object.entries(source)) {
      if (amount > 0)
        sums[resource] = (sums[resource] ?? 0) + amount;
    }
  return sums;
}
