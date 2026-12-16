import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { removeComments } from "./comments";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

const comment = (value: string): SvgNode => ({ type: "comment", value });
const text = (value: string): SvgNode => ({ type: "text", value });

describe("removeComments", () => {
  test("removes comments at every level", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "comment", value: " Generator: Sketch " },
        element("svg", {}, [
          comment(" a "),
          element("g", {}, [comment(" b "), element("path")]),
        ]),
      ],
    };
    removeComments(document);
    expect(document).toEqual({
      type: "document",
      children: [element("svg", {}, [element("g", {}, [element("path")])])],
    });
  });

  test("keeps comments that start with !", () => {
    const svg = element("svg", {}, [comment("! MIT License "), comment(" x ")]);
    removeComments(svg);
    expect(svg).toEqual(element("svg", {}, [comment("! MIT License ")]));
  });

  test("joins the texts a comment stood between", () => {
    const svg = element("svg", {}, [
      element("text", {}, [text("a"), comment("x"), text("b")]),
      text("\n"),
      comment("y"),
      { type: "cdata", value: "c" },
    ]);
    removeComments(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        element("text", {}, [text("ab")]),
        text("\n"),
        { type: "cdata", value: "c" },
      ]),
    );
  });

  test("does not join texts no comment stood between", () => {
    const svg = element("svg", {}, [text("a"), text("b")]);
    removeComments(svg);
    expect(svg.children).toHaveLength(2);
  });
});
