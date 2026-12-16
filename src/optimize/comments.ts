import type { SvgChild, SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";

/** Whether a node stays: anything but a comment, or a `<!--! … -->` one. */
const keeps = (node: SvgChild): boolean =>
  node.type !== "comment" || node.value.startsWith("!");

/**
 * Removes the comments among some children and joins the texts a removed
 * comment stood between, as reading the output back would.
 */
function removeFrom<T extends SvgChild>(children: readonly T[]): T[] {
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
 * Removes the comments of a document or element and of all its
 * descendants.
 *
 * Comments that start with `!`, such as `<!--! license -->`, are kept, as
 * JavaScript and CSS minifiers keep them. Texts that a removed comment stood
 * between are joined into one, as `parse` would read the output. Comments
 * draw nothing, so the pass is safe in the sense of ARCHITECTURE §16; text
 * in `<style>` and `<script>` reads the same, since an XML comment is not
 * part of it.
 *
 * @example
 * ```ts
 * // <svg><!-- Generator: Sketch --><path/><!--! MIT License --></svg>
 * removeComments(document);
 * // <svg><path/><!--! MIT License --></svg>
 * ```
 */
export function removeComments(parent: SvgParent): void {
  if (parent.type === "document") {
    parent.children = removeFrom(parent.children);
  } else {
    parent.children = removeFrom(parent.children);
  }
  walk(parent, (node) => {
    if (node.type === "element") {
      const element: SvgElement = node;
      element.children = removeFrom(element.children);
    }
    return undefined;
  });
}
