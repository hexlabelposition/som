import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { getRoot } from "../ast";
import { getLength, getViewBox, type SvgViewBox } from "../attributes";
import { minifyPath, parsePath, roundPath } from "../paths";
import {
  getTransformMatrix,
  multiplyMatrix,
  parseTransform,
  type SvgMatrix,
} from "../transforms";
import { getPathPrecision } from "./precision";
import {
  containers,
  isLinked,
  isStyledToMove,
  linkedIds,
  mentions,
  movingAnimations,
  movingProperties,
  styleSheets,
} from "./tree";

/**
 * Returns the drawing a path is rounded against: the `viewBox` of the root,
 * or a box of its `width` and `height` in pixels, or `undefined` when its
 * size is unknown.
 */
function drawingOf(root: SvgElement): SvgViewBox | undefined {
  const viewBox = getViewBox(root);
  if (viewBox !== undefined) return viewBox;
  const width = getLength(root, "width");
  const height = getLength(root, "height");
  const pixels = (length: typeof width): number | undefined =>
    length !== undefined && (length.unit === "" || length.unit === "px")
      ? length.value
      : undefined;
  const x = pixels(width);
  const y = pixels(height);
  return x === undefined || y === undefined
    ? undefined
    : { x: 0, y: 0, width: x, height: y };
}

/**
 * Returns the matrix of an element in the coordinates of its parent, or
 * `undefined` when it may be drawn elsewhere or at another scale than its
 * place in the tree tells.
 */
function ownMatrix(
  element: SvgElement,
  linked: ReadonlySet<string>,
): SvgMatrix | undefined {
  if (isLinked(element, linked) || isStyledToMove(element)) return undefined;
  const animated = element.children.some(
    (node) => node.type === "element" && movingAnimations.has(node.name),
  );
  if (animated) return undefined;
  const { transform } = element.attributes;
  if (transform === undefined) return getTransformMatrix([]);
  const functions = parseTransform(transform);
  return functions && getTransformMatrix(functions);
}

function roundIn(
  children: readonly SvgNode[],
  matrix: SvgMatrix,
  drawing: SvgViewBox,
  linked: ReadonlySet<string>,
): void {
  for (const element of children) {
    if (element.type !== "element") continue;
    const isPath = element.name === "path";
    if (!isPath && !containers.has(element.name)) continue;
    const own = ownMatrix(element, linked);
    if (own === undefined) continue;
    const combined = multiplyMatrix(matrix, own);
    if (!isPath) {
      roundIn(element.children, combined, drawing, linked);
      continue;
    }
    const { d } = element.attributes;
    const path = d === undefined ? undefined : parsePath(d);
    const decimals = getPathPrecision(drawing, combined);
    if (d === undefined || path === undefined || decimals === undefined) {
      continue;
    }
    const rounded = minifyPath(roundPath(path, decimals));
    if (rounded.length < d.length) element.attributes.d = rounded;
  }
}

/**
 * Rounds the path data of every `<path>` in a document to the places
 * `getPathPrecision` gives for it, so that no point moves by more than
 * 10⁻⁴ of the larger side of the drawing, and writes it with `minifyPath`
 * where that is shorter.
 *
 * The drawing is the `viewBox` of the root `<svg>`, or its `width` and
 * `height` in pixels; without either, nothing is rounded. The places of a
 * path follow the transforms of its ancestors and its own, so a path inside
 * `scale(10)` keeps one more. The pass is safe in the sense of ARCHITECTURE
 * §16 only where that matrix is known, so it leaves alone, rather than
 * guess:
 *
 * - every path when the document has a `<script>`, or a `<style>` that
 *   mentions a property that moves elements, such as `transform` or `scale`;
 * - paths inside any element but `<g>`, `<a>` and `<switch>`, such as
 *   `<defs>`, `<symbol>`, `<clipPath>`, `<mask>`, `<marker>`, `<pattern>` or
 *   a nested `<svg>`, which may draw them elsewhere or at another scale;
 * - paths that an `href` links to, or whose ancestors one links to, since
 *   `<use>` may draw them again at another scale;
 * - paths in or under an element with a `transform` that does not parse, a
 *   `style` that sets such a property, or an `<animateTransform>` or
 *   `<animateMotion>` child;
 * - paths a singular matrix draws nothing of, and path data that does not
 *   parse.
 *
 * @example
 * ```ts
 * // <svg viewBox="0 0 24 24"><path d="M1.23456 2 L3 4"/><g transform="scale(10)"><path d="M1.23456 2"/></g></svg>
 * roundPaths(document);
 * // <svg viewBox="0 0 24 24"><path d="M1.235 2 3 4"/><g transform="scale(10)"><path d="M1.2346 2"/></g></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root
 *   element, as in `getRoot`.
 */
export function roundPaths(document: SvgDocument): void {
  const root = getRoot(document);
  if (root.name !== "svg") return;
  const sheets = styleSheets(root);
  if (sheets === undefined || mentions(sheets, movingProperties)) return;
  const drawing = drawingOf(root);
  if (drawing === undefined) return;
  roundIn(root.children, getTransformMatrix([]), drawing, linkedIds(root));
}
