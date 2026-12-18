import type { SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";
import { minifyPath, parsePath } from "../paths";

/**
 * The elements whose `d` attribute is path data: `<path>`, and the SVG 1.1
 * font elements `<glyph>` and `<missing-glyph>`.
 */
const pathElements: ReadonlySet<string> = new Set([
  "path",
  "glyph",
  "missing-glyph",
]);

function minifyElement(element: SvgElement): void {
  const { d } = element.attributes;
  if (d === undefined || !pathElements.has(element.name)) return;
  const path = parsePath(d);
  if (path === undefined) return;
  const minified = minifyPath(path);
  if (minified.length < d.length) element.attributes.d = minified;
}

/**
 * Writes the path data of every `<path>`, `<glyph>` and `<missing-glyph>`
 * in a document or element, the element itself included, with
 * `minifyPath`, where that is shorter than it is written.
 *
 * No number is rounded, so every path draws exactly as it did and the pass
 * is safe in the sense of docs/OPTIMIZE.md; round first, with `roundPath`,
 * to make paths shorter still. Path data that does not parse is left as it
 * is, and so are prefixed elements such as `<svg:path>`.
 *
 * @example
 * ```ts
 * // <svg><path d="M 10 20 L 10 30 L 15.5 30 Z"/></svg>
 * minifyPaths(document);
 * // <svg><path d="m10 20v10h5.5z"/></svg>
 * ```
 */
export function minifyPaths(parent: SvgParent): void {
  if (parent.type === "element") minifyElement(parent);
  walk(parent, (node) => {
    if (node.type === "element") minifyElement(node);
    return undefined;
  });
}
