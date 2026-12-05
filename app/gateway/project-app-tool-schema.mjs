const record = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const bounded = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const text = (value, max) => typeof value === "string" && value.trim() && value.length <= max;
const exact = (value, keys) => record(value) && Object.keys(value).every((key) => keys.includes(key));
const fieldName = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const actionName = /^[a-z][a-z0-9_]{0,23}$/;
const recordId = /^[a-zA-Z0-9_-]{1,100}$/;

function validSchema(schema, depth = 0) {
  if (!record(schema) || depth > 4) return false;
  switch (schema.type) {
    case "object": {
      if (!exact(schema, ["type", "properties", "required", "additionalProperties"]) ||
          !record(schema.properties) || !Array.isArray(schema.required) ||
          schema.additionalProperties !== false) return false;
      const entries = Object.entries(schema.properties);
      return entries.length <= 24 && new Set(schema.required).size === schema.required.length &&
        schema.required.every((key) => typeof key === "string" && Object.hasOwn(schema.properties, key)) &&
        entries.every(([key, child]) => fieldName.test(key) && key !== "constructor" &&
          validSchema(child, depth + 1));
    }
    case "array":
      return exact(schema, ["type", "maxItems", "items"]) && bounded(schema.maxItems, 1, 100) &&
        validSchema(schema.items, depth + 1);
    case "string":
      return exact(schema, ["type", "maxLength", "minLength", "enum", "description"]) &&
        bounded(schema.maxLength, 1, 4000) && bounded(schema.minLength ?? 0, 0, schema.maxLength) &&
        (schema.description === undefined || text(schema.description, 300)) &&
        (schema.enum === undefined || (Array.isArray(schema.enum) && schema.enum.length > 0 &&
          schema.enum.length <= 24 && schema.enum.every((item) => typeof item === "string" &&
            item.length >= (schema.minLength ?? 0) && item.length <= schema.maxLength)));
    case "integer":
      return exact(schema, ["type", "minimum", "maximum"]) &&
        bounded(schema.minimum, -1_000_000, 1_000_000) && bounded(schema.maximum, schema.minimum, 1_000_000);
    case "boolean":
      return exact(schema, ["type"]);
    default:
      return false;
  }
}

export function matchesToolSchema(schema, value) {
  switch (schema.type) {
    case "object":
      return record(value) && schema.required.every((key) => Object.hasOwn(value, key)) &&
        Object.entries(value).every(([key, child]) => Object.hasOwn(schema.properties, key) &&
          matchesToolSchema(schema.properties[key], child));
    case "array":
      return Array.isArray(value) && value.length <= schema.maxItems &&
        value.every((item) => matchesToolSchema(schema.items, item));
    case "string":
      return typeof value === "string" && value.length <= schema.maxLength &&
        value.length >= (schema.minLength ?? 0) && (!schema.enum || schema.enum.includes(value));
    case "integer":
      return bounded(value, schema.minimum, schema.maximum);
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}

export function projectToolDeclarations(appId, value) {
  if (value === undefined) return [];
  const names = new Set();
  if (!Array.isArray(value) || value.length > 12) throw Error("Invalid application tools.");
  return value.map((tool) => {
    const write = tool?.access === "write";
    const name = `app_${appId}_${tool?.name}`;
    if (!exact(tool, ["name", "description", "access", "input", "output", ...(write ? ["draft"] : [])]) ||
        typeof tool.name !== "string" || !actionName.test(tool.name) || name.length > 64 ||
        names.has(name) || !text(tool.description, 500) ||
        !(write || tool.access === "read") ||
        ![tool.input, tool.output, ...(write ? [tool.draft] : [])].every((schema) =>
          schema?.type === "object" && validSchema(schema))) {
      throw Error("Invalid application tool declaration.");
    }
    names.add(name);
    return { ...tool, qualifiedName: name };
  });
}

// A sandbox can return record IDs, never destinations. The host builds the route from scope.
export function toolLinks(projectId, appId, ids) {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || ids.length > 50 || ids.some((item) => !exact(item, ["id", "label"]) ||
    typeof item.id !== "string" || !recordId.test(item.id) || !text(item.label, 200)))
    throw Error("Invalid application record links.");
  const path = `/project-apps/${encodeURIComponent(projectId)}/${encodeURIComponent(appId)}`;
  return [...new Map(ids.map(({ id, label }) => [id, { id, label, href: `${path}?record=${encodeURIComponent(id)}` }])).values()];
}
