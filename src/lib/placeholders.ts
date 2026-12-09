// `{key}` placeholders shared by Graylog query overrides and views. A key is
// letters, digits, `_` and `-`, optionally followed by `:<arg>` (e.g.
// `{mount:scratch}`). Shell `${var}` would look like one, so commands use `$var`.

/** A `{key}` or `{key:arg}` placeholder; group 1 is the key with its arg. */
export const PLACEHOLDER = /\{([\w-]+(?::[\w.-]+)?)\}/g;

/** Compile a config regex that must match the whole name, e.g. a Graylog
 *  override's `match` or a view's `target.workload`. Throws on a bad regex. */
export function wholeNameRegex(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern})$`);
}

/** Replace every `{key}` with `resolve(key)`. Keys it returns undefined for are
 *  left in place and listed in `missing`. */
export function fillPlaceholders(
  template: string,
  resolve: (key: string) => string | undefined,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = template.replace(PLACEHOLDER, (p, key: string) => {
    const v = resolve(key);
    if (v === undefined) missing.push(key);
    return v ?? p;
  });
  return { text, missing };
}

/** `{key}` placeholders filled from a plain map, unknown keys left in place. */
export function fillFromMap(template: string, values: Record<string, string | undefined>): string {
  return fillPlaceholders(template, (k) => (Object.hasOwn(values, k) ? values[k] : undefined)).text;
}
