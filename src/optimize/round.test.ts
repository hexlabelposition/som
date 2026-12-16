import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { roundPaths } from "./round";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

const document = (root: SvgElement): SvgDocument => ({
  type: "document",
  children: [root],
});

const d = "M1.23456 2.34567 L3 4";

/** Rounds the paths of an `<svg>` and returns its root. */
function round(root: SvgElement): SvgElement {
  roundPaths(document(root));
  return root;
}

/** The `d` of every `<path>` under an element, in document order. */
function paths(node: SvgElement): (string | undefined)[] {
  return node.children.flatMap((child) =>
    child.type !== "element"
      ? []
      : child.name === "path"
        ? [child.attributes.d]
        : paths(child),
  );
}

const icon = (...children: SvgNode[]) =>
  element("svg", { viewBox: "0 0 24 24" }, children);

describe("roundPaths", () => {
  test("rounds to the places of the drawing and minifies", () => {
    expect(paths(round(icon(element("path", { d }))))).toEqual([
      "M1.235 2.346 3 4",
    ]);
  });

  test("uses width and height without a viewBox", () => {
    const root = element("svg", { width: "1000px", height: "500" }, [
      element("path", { d }),
    ]);
    expect(paths(round(root))).toEqual(["M1.23 2.35 3 4"]);
  });

  test("keeps more places inside a scale", () => {
    const root = icon(
      element("g", { transform: "scale(10)" }, [
        element("a", {}, [element("path", { d })]),
      ]),
      element("switch", {}, [element("path", { d, transform: "scale(0.1)" })]),
    );
    expect(paths(round(root))).toEqual([
      "M1.2346 2.3457 3 4",
      "M1.23 2.35 3 4",
    ]);
  });

  test("writes path data only where it is shorter", () => {
    const short = "M1 2 3 4";
    expect(paths(round(icon(element("path", { d: short }))))).toEqual([short]);
  });

  describe("leaves paths alone", () => {
    test.each([
      "defs",
      "symbol",
      "clipPath",
      "mask",
      "marker",
      "pattern",
      "svg",
    ])("inside <%s>", (name) => {
      const root = icon(element(name, {}, [element("path", { d })]));
      expect(paths(round(root))).toEqual([d]);
    });

    test.each(["href", "xlink:href"])(
      "that %s links to, or whose ancestor it links to",
      (link) => {
        const root = icon(
          element("path", { id: "a", d }),
          element("g", { id: "b" }, [element("path", { d })]),
          element("use", { [link]: "#a" }),
          element("use", { [link]: "#b" }),
        );
        expect(paths(round(root))).toEqual([d, d]);
      },
    );

    test.each([
      ["a transform that does not parse", { transform: "rotate(45deg)" }],
      ["a style that moves it", { style: "transform: scale(2)" }],
      ["a style that scales it", { style: "fill: red; scale: 2" }],
    ])("under %s", (_, attributes) => {
      const root = icon(element("g", attributes, [element("path", { d })]));
      expect(paths(round(root))).toEqual([d]);
    });

    test.each(["animateTransform", "animateMotion"])(
      "with an <%s> child",
      (name) => {
        const root = icon(element("path", { d }, [element(name)]));
        expect(paths(round(root))).toEqual([d]);
      },
    );

    test("under a matrix that draws nothing", () => {
      const root = icon(
        element("g", { transform: "scale(0)" }, [element("path", { d })]),
      );
      expect(paths(round(root))).toEqual([d]);
    });

    test("with path data that does not parse", () => {
      const invalid = "M1.23456 X";
      expect(paths(round(icon(element("path", { d: invalid }))))).toEqual([
        invalid,
      ]);
    });
  });

  describe("leaves documents alone", () => {
    test.each<[string, SvgElement]>([
      ["with a <script>", icon(element("script"), element("path", { d }))],
      [
        "with a <style> that moves elements",
        icon(
          element("style", {}, [{ type: "text", value: "g { rotate: 5deg }" }]),
          element("path", { d }),
        ),
      ],
      [
        "without a size",
        element("svg", { width: "100%" }, [element("path", { d })]),
      ],
      ["without an <svg> root", element("g", {}, [element("path", { d })])],
    ])("%s", (_, root) => {
      expect(paths(round(root))).toEqual([d]);
    });
  });

  test("rounds under a <style> that does not move elements", () => {
    const root = icon(
      element("style", {}, [{ type: "text", value: ".a { fill: red }" }]),
      element("path", { d }),
    );
    expect(paths(round(root))).toEqual(["M1.235 2.346 3 4"]);
  });
});
