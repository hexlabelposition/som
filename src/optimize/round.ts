import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { findAll, getRoot, isElement } from "../ast";
import {
  getLength,
  getViewBox,
  parseStyle,
  type SvgViewBox,
} from "../attributes";
import { minifyPath, parsePath, roundPath } from "../paths";
import {
  getTransformMatrix,
  multiplyMatrix,
  parseTransform,
  type SvgMatrix,
} from "../transforms";
import { getPathPrecision } from "./precision";

/**
 * Elements whose children are drawn in their own coordinates, through their
 * `transform` only. Any other element, such as `<defs>`, `<symbol>`,
 * `<marker>`, `<pattern>`, `<clipPath>`, `<mask>` or a nested `<svg>`, may
 * draw its children elsewhere or at another scale, so paths inside it are
 * left as they are.
 */
const containers: ReadonlySet<string> = new Set(["g", "a", "switch"]);

/**
 * CSS properties that move or scale an element besides its `transform`
 * attribute.
 */
const movingProperties: ReadonlySet<string> = new Set([
  "transform",
  "translate",
  "rotate",
  "scale",
  "zoom",
  "offset",
  "offset-path",
  "offset-distance",
  "offset-anchor",
  "offset-position",
  "offset-rotate",
]);

/** Animations that move or scale the element they are in. */
const movingAnimations: ReadonlySet<string> = new Set([
  "animateTransform",
  "animateMotion",
]);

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
 * Whether a document may be styled or scripted in a way that moves or
 * scales its elements: a `<script>`, or a `<style>` that mentions a
 * property that does.
 */
function isMoved(root: SvgElement): boolean {
  for (const element of findAll(root, isElement)) {
    if (element.name === "script") return true;
    if (element.name !== "style") continue;
    const text = element.children
      .map((node) => ("value" in node ? node.value : ""))
      .join("")
      .toLowerCase();
    for (const name of movingProperties) {
      if (text.includes(name)) return true;
    }
  }
  return false;
}

/** The ids that `href` and `xlink:href` attributes link to. */
function linkedIds(root: SvgElement): Set<string> {
  const ids = new Set<string>();
  for (const { attributes } of [root, ...findAll(root, isElement)]) {
    for (const link of [attributes.href, attributes["xlink:href"]]) {
      if (link?.startsWith("#")) ids.add(link.slice(1));
    }
  }
  return ids;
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
  const { attributes } = element;
  if (attributes.id !== undefined && linked.has(attributes.id)) {
    return undefined;
  }
  if (attributes.style !== undefined) {
    const declarations = Object.keys(parseStyle(attributes.style));
    if (declarations.some((name) => movingProperties.has(name))) {
      return undefined;
    }
  }
  const animated = element.children.some(
    (node) => node.type === "element" && movingAnimations.has(node.name),
  );
  if (animated) return undefined;
  if (attributes.transform === undefined) return getTransformMatrix([]);
  const functions = parseTransform(attributes.transform);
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
  if (root.name !== "svg" || isMoved(root)) return;
  const drawing = drawingOf(root);
  if (drawing === undefined) return;
  roundIn(root.children, getTransformMatrix([]), drawing, linkedIds(root));
}
