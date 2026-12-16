import type { SvgChild } from "../ast";

/**
 * Returns the children that pass a test, joining the texts that a removed
 * child stood between, as `parse` would read the output: `a<!--x-->b`
 * becomes one text, `ab`.
 */
export function keepChildren<T extends SvgChild>(
  children: readonly T[],
  keeps: (node: T) => boolean,
): T[] {
  const result: T[] = [];
  let removed = false;
  for (const node of children) {
    if (!keeps(node)) {
      removed = true;
      continue;
    }
    const last = result.at(-1);
    if (removed && last?.type === "text" && node.type === "text") {
      result[result.length - 1] = { ...last, value: last.value + node.value };
    } else {
      result.push(node);
    }
    removed = false;
  }
  return result;
}

/**
 * Returns the prefix of a qualified name, such as `inkscape` for
 * `inkscape:label`, or `undefined` for a name without one.
 */
export function prefixOf(name: string): string | undefined {
  const colon = name.indexOf(":");
  return colon === -1 ? undefined : name.slice(0, colon);
}
