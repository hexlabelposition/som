import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { minifyPaths } from "./paths";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

describe("minifyPaths", () => {
  test("minifies the path data of paths and glyphs", () => {
    const svg = element("svg", {}, [
      element("path", { d: "M 10 20 L 10 30 L 15.5 30 Z" }),
      element("font", {}, [
        element("glyph", { d: "M 0 0 L 0.5 0.5" }),
        element("missing-glyph", { d: "M 0 0 L 0.5 0.5" }),
      ]),
    ]);
    minifyPaths(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        element("path", { d: "M10 20V30h5.5z" }),
        element("font", {}, [
          element("glyph", { d: "M0 0 .5.5" }),
          element("missing-glyph", { d: "M0 0 .5.5" }),
        ]),
      ]),
    );
  });

  test("minifies the element itself", () => {
    const path = element("path", { d: "M 1 2 L 3 4" });
    minifyPaths(path);
    expect(path.attributes.d).toBe("M1 2 3 4");
  });

  test.each<[string, SvgElement]>([
    ["invalid path data", element("path", { d: "M 1 2 X" })],
    ["path data that is as short", element("path", { d: "M1 2 3 4" })],
    ["a prefixed element", element("svg:path", { d: "M 1 2 L 3 4" })],
    ["another element", element("animateMotion", { d: "M 1 2 L 3 4" })],
  ])("leaves %s", (_, node) => {
    const before = structuredClone(node);
    minifyPaths(node);
    expect(node).toEqual(before);
  });
});
