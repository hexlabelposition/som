import type { SvgElement, SvgParent } from "../ast";
import { findAll, isElement } from "../ast";

/**
 * Ids the pass may remove: an ASCII letter or `_`, then letters, digits,
 * `_` and `-`. Other ids may be referenced in an escaped or encoded form,
 * such as `#a\.b` in CSS or `#a%20b` in a URL, which the pass does not
 * read, so they are kept.
 */
const plainId = /^[A-Za-z_][\w-]*$/;

/**
 * Elements whose id is for links from outside the document: `<view>` is
 * only ever used as `file.svg#view`, and an unused `<symbol>` draws nothing
 * except through `<use href="sprite.svg#symbol">`.
 */
const externalTargets: ReadonlySet<string> = new Set(["view", "symbol"]);

/**
 * Attributes that hold an id or a list of ids, separated by whitespace:
 * ARIA relations, and HTML ones inside `<foreignObject>`.
 */
const idLists: ReadonlySet<string> = new Set([
  "for",
  "form",
  "headers",
  "itemref",
  "list",
  "popovertarget",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
]);

/** Adds the ids an attribute value refers to. */
function addReferences(name: string, value: string, ids: Set<string>): void {
  for (const match of value.matchAll(/url\(\s*["']?#([^"')\s]+)/g)) {
    if (match[1] !== undefined) ids.add(match[1]);
  }
  if ((name === "href" || name.endsWith(":href")) && value.startsWith("#")) {
    ids.add(value.slice(1));
  }
  if (name === "begin" || name === "end") {
    // Animation timing: `a.click`, `b.end+1s; c.begin`.
    for (const match of value.matchAll(/([A-Za-z_][\w-]*)\./g)) {
      if (match[1] !== undefined) ids.add(match[1]);
    }
  }
  if (idLists.has(name)) {
    for (const id of value.trim().split(/\s+/)) ids.add(id);
  }
}

/**
 * Returns the ids something in the document refers to, or `undefined` when
 * a script may refer to any of them.
 */
function referencedIds(
  elements: readonly SvgElement[],
): Set<string> | undefined {
  const ids = new Set<string>();
  for (const element of elements) {
    if (element.name === "script") return undefined;
    for (const [name, value] of Object.entries(element.attributes)) {
      // An event handler may look up any element by its id.
      if (name.startsWith("on")) return undefined;
      addReferences(name, value, ids);
    }
    if (element.name === "style") {
      // An imported style sheet may select by any id.
      const text = element.children
        .map((node) => ("value" in node ? node.value : ""))
        .join("");
      if (/@import/i.test(text)) return undefined;
      // Selectors such as `#a` and `url(#a)` in declarations. Colors such
      // as `#fff` count too, which only keeps an id named so.
      for (const node of element.children) {
        if (!("value" in node)) continue;
        for (const match of node.value.matchAll(/#([A-Za-z_][\w-]*)/g)) {
          if (match[1] !== undefined) ids.add(match[1]);
        }
      }
    }
  }
  return ids;
}

/** Whether a document links a style sheet with `<?xml-stylesheet?>`. */
function linksStyleSheet(parent: SvgParent): boolean {
  if (parent.type !== "document") return false;
  return parent.children.some(
    (node) => node.type === "instruction" && node.target === "xml-stylesheet",
  );
}

/**
 * Removes the `id` attributes that nothing in a document or element refers
 * to, from it and all its descendants.
 *
 * An id counts as used when an `href` or `xlink:href` links to it, a
 * `url(#…)` in any attribute or `<style>` names it, a `<style>` selects by
 * it, an animation's `begin` or `end` waits for it, or an `aria-*`
 * attribute lists it. Ids are kept on `<view>` and `<symbol>`, which are
 * there for links from outside, and ids that may be written escaped or
 * encoded, anything but letters, digits, `_` and `-`. A document with a
 * `<script>`, an event handler attribute, or a style sheet it imports or
 * links with `<?xml-stylesheet?>`, which may select by any id, keeps every
 * id.
 *
 * The picture stays the same, but a page that styles or scripts the file
 * by id, or links to `file.svg#id`, no longer finds it: the pass is a
 * context pass in the sense of ARCHITECTURE §16. Pass the document, since
 * references from outside an element passed in are not seen.
 *
 * @example
 * ```ts
 * // <svg><linearGradient id="a"/><path id="path12" fill="url(#a)"/></svg>
 * removeUnusedIds(document);
 * // <svg><linearGradient id="a"/><path fill="url(#a)"/></svg>
 * ```
 */
export function removeUnusedIds(parent: SvgParent): void {
  const elements = findAll(parent, isElement);
  if (parent.type === "element") elements.unshift(parent);
  if (linksStyleSheet(parent)) return;
  const referenced = referencedIds(elements);
  if (referenced === undefined) return;
  for (const element of elements) {
    const { id } = element.attributes;
    if (
      id === undefined ||
      referenced.has(id) ||
      !plainId.test(id) ||
      externalTargets.has(element.name)
    ) {
      continue;
    }
    // `delete` keeps the order of the other attributes.
    delete element.attributes.id;
  }
}
