// A small JSON Schema checker: enough for flat tool inputs (type, enum, pattern, length, range, required, no extra keys).
export type Prop = { type: 'string' | 'integer' | 'number' | 'boolean'; description?: string; enum?: (string | number)[]; pattern?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number };
export type Schema = { type: 'object'; properties: Record<string, Prop>; required?: string[]; additionalProperties?: false };

export function validate(value: unknown, schema: Schema): string[] {
  const problems: string[] = [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ['The arguments must be an object'];
  const obj = value as Record<string, unknown>;
  for (const key of schema.required ?? []) if (!(key in obj)) problems.push(`${key} is required`);
  for (const [key, v] of Object.entries(obj)) {
    const p = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
    if (!p) {
      if (schema.additionalProperties === false) problems.push(`${key} is not a known argument`);
      continue;
    }
    const kind = typeof v;
    if (p.type === 'integer' ? !Number.isInteger(v) : p.type === 'number' ? !(kind === 'number' && Number.isFinite(v)) : kind !== p.type) {
      problems.push(`${key} must be ${p.type === 'integer' ? 'a whole number' : `a ${p.type}`}`);
      continue;
    }
    if (p.enum && !p.enum.includes(v as string | number)) problems.push(`${key} must be one of ${p.enum.join(', ')}`);
    if (typeof v === 'string') {
      if (p.minLength !== undefined && v.length < p.minLength) problems.push(`${key} must be at least ${p.minLength} characters`);
      if (p.maxLength !== undefined && v.length > p.maxLength) problems.push(`${key} must be at most ${p.maxLength} characters`);
      if (p.pattern !== undefined && !new RegExp(p.pattern).test(v)) problems.push(`${key} must match ${p.pattern}`);
    }
    if (typeof v === 'number') {
      if (p.minimum !== undefined && v < p.minimum) problems.push(`${key} must be at least ${p.minimum}`);
      if (p.maximum !== undefined && v > p.maximum) problems.push(`${key} must be at most ${p.maximum}`);
    }
  }
  return problems;
}
