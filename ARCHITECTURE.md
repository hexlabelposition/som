# Architecture

This document records the decisions behind svg-model and the rules that keep the codebase consistent. Decisions marked **Accepted** are settled; **Proposed** ones are still under discussion. When a decision changes, update it here rather than leaving it implicit in code.

## 1. Decision log

| #   | Decision                                                                                                                                                    | Status   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A1  | Single package `svg-model` (called som and published as `@hexlabelposition/som` until v0.7), MIT, TypeScript, ESM-only                                      | Accepted |
| A2  | Zero runtime dependencies                                                                                                                                   | Accepted |
| A3  | The parser, serializer and AST are part of svg-model itself, not a dependency on another SVG library                                                        | Accepted |
| A4  | The AST is made of plain objects, mutated in place and copied explicitly with `clone()`                                                                     | Accepted |
| A5  | Pure JavaScript, no DOM: Node.js ≥ 22, Bun, browsers                                                                                                        | Accepted |
| A6  | Round trips are lossless at the tree level; lexical details are normalized (§5)                                                                             | Accepted |
| A7  | Single entry point `svg-model`; modules are not split into subpath exports such as `/spec` or `/paths` (§4)                                                 | Accepted |
| A8  | Source organized as folders inside one package, not as workspace packages                                                                                   | Accepted |
| A9  | v0.1 scope: `parse`, `stringify` + `attributes`                                                                                                             | Accepted |
| A10 | `parse` is strict: only well-formed XML is accepted; `parseLenient` repairs other input into a tree `parse` reads back (§5)                                 | Accepted |
| A11 | Parsing never loads external entities and enforces fixed resource limits                                                                                    | Accepted |
| A12 | Parse errors are `SvgParseError` with stable `code` values and a source position                                                                            | Accepted |
| A13 | Dependency pinning policy (§8)                                                                                                                              | Accepted |
| A14 | Parsing and serialization are separate modules, `parse` and `stringify`, that do not depend on each other                                                   | Accepted |
| A15 | No options for now: functions take only their data (`parse(input)`, `stringify(document)`); options come later as an optional last argument                 | Accepted |
| A16 | v0.1 `attributes` helpers cover the `style` and `class` attributes; effective values and bulk operations are deferred (§6)                                  | Accepted |
| A17 | Mutating helpers return `void`; they return a value only when it tells the caller something new, like `toggleClass` (§2)                                    | Accepted |
| A18 | Spec data comes from pinned W3C sources; browser support from MDN BCD is a separate layer that never changes what is valid (§11)                            | Accepted |
| A19 | A namespace export `import { s } from "svg-model"`, as zod does with `z`, is deferred: esbuild keeps the whole library for it; named exports stay (§4, B57) | Deferred |
| A20 | Spec types take the SVG version as an optional last parameter; without it, a name is valid if any version defines it (§11)                                  | Accepted |
| A21 | Typed reads parse by syntax, without the spec data; a missing or invalid value is `undefined`, and units are kept as written (§6)                           | Accepted |
| A22 | Colors are read and replaced where they are written, in attributes, `style` and `<style>`; selectors, inheritance and `url(#…)` are not resolved (§12)      | Accepted |
| A23 | Path numbers are kept as exact doubles and written in their shortest form; rounding is never implicit, and absolute coordinates are summed exactly (§13)    | Accepted |
| A24 | Path bounds are exact, as `getBBox()` measures them: curves and arcs up to their extremes, only what is drawn; transforms and stroke are left out (§14)     | Accepted |
| A25 | Path length is the length of the true curves, to a relative error below 10⁻¹⁰; browsers measure arcs about 0.014% longer (§14)                              | Accepted |
| A26 | Transforms are 2D matrices `{ a, b, c, d, e, f }`, read in the SVG 1.1 syntax that browsers apply in the attributes, with plain numbers (§15)               | Accepted |
| A27 | A matrix applied to path data maps arcs to arcs exactly, `sweep` flipped by a reflection; the result is normalized (§15)                                    | Accepted |
| A28 | Bundle sizes are measured one way: `bun build --minify` of one entry per export of `dist/`, gzip level 6, in kB of 1000 bytes (§7)                          | Accepted |
| A29 | Optimization passes are separate functions; safe means the same picture of the file on its own; precision is always explicit (§16)                          | Accepted |
| A30 | Lenient parsing is a separate function, `parseLenient`, not an option of `parse`, so a bundle of `parse` alone does not grow (§5, B71)                      | Accepted |

## 2. Data model

The AST is the public contract of the whole library: every module reads and writes it.

```ts
interface SvgDocument {
  type: "document";
  declaration?: SvgXmlDeclaration; // <?xml version encoding standalone?>
  children: SvgDocumentChild[]; // exactly one SvgElement among them
}

interface SvgElement {
  type: "element";
  name: string; // qualified name as written: "svg", "sodipodi:namedview"
  attributes: Record<string, string>;
  children: SvgNode[];
}

interface SvgText {
  type: "text";
  value: string;
}
interface SvgCData {
  type: "cdata";
  value: string;
}
interface SvgComment {
  type: "comment";
  value: string;
}
interface SvgInstruction {
  type: "instruction";
  target: string;
  value: string;
}
interface SvgDoctype {
  type: "doctype";
  value: string;
}

type SvgNode = SvgElement | SvgText | SvgCData | SvgComment | SvgInstruction;

type SvgDocumentChild =
  SvgElement | SvgText | SvgComment | SvgInstruction | SvgDoctype;

interface SvgXmlDeclaration {
  version: string;
  encoding?: string;
  standalone?: "yes" | "no";
}
```

Rules:

- **Attribute values are strings** with character and entity references decoded, and tabs and line breaks replaced by spaces as XML requires. Typed parsing (numbers, lengths, colors, path data) lives in the modules that need it.
- **Attribute order is the object's insertion order**, kept by `stringify()`. This is reliable because XML names cannot start with a digit.
- **Namespaces are kept as written.** Prefixes stay in names; `xmlns` declarations are ordinary attributes. Namespace URIs are not resolved; undeclared prefixes are rejected by the parser.
- **The document is an ordinary parent.** Its `children` hold the root element and the nodes around it, as in DOM and unist, so traversal treats it like any element. `getRoot()` finds the root element; a dedicated `root` field would make every traversal special-case the document.
- **The XML declaration is a field, not a node.** Set or delete `declaration` to control whether `stringify()` writes it.
- **Doctype appears only at document level; CDATA only inside elements.** The two child unions encode this.
- **No parent pointers.** The tree is plain data: it can be stored as JSON or sent to a worker. Traversal helpers pass the parent to callbacks instead.
- **Mutation is the default.** Editing is plain object editing (`el.attributes.fill = "red"`, `delete el.attributes.style`, splicing `children`). Helper functions mutate too. `clone(node)` makes a deep copy.
- **Mutating helpers return `void` (A17).** Returning the node would suggest a new copy, as in immutable APIs, and invite `const b = addClass(a, "x")` with `b === a` as a surprise; nested calls are no shorter than two statements anyway. A helper returns a value only when it tells the caller something they could not see before the call, as DOM does: `toggleClass` returns whether the class is present afterwards.

New node fields may only be added as optional fields. Changing or removing an existing field is a major release.

## 3. Module structure

One package, organized by domain folders. Each folder is treated as an internal package with an explicit public surface. Unit tests sit next to the code they test.

```text
svg-model/
├── src/
│   ├── index.ts            # root entry: re-exports the public API of each module
│   ├── ast/                # node types, getRoot, clone, walk/find, type guards
│   │   ├── types.ts        #   node types
│   │   └── index.ts
│   ├── parse/              # parser: string → AST
│   │   ├── parse.ts        #   parse
│   │   ├── lenient.ts      #   parseLenient
│   │   ├── errors.ts       #   SvgParseError, SvgParseErrorCode
│   │   ├── scanner.ts      #   cursor and low-level reading shared by the files below
│   │   ├── markup.ts, entities.ts, doctype.ts, declaration.ts, namespaces.ts, limits.ts
│   │   ├── *.test.ts
│   │   └── index.ts
│   ├── stringify/          # serializer: AST → string
│   │   ├── stringify.ts    #   stringify
│   │   ├── escape.ts
│   │   ├── *.test.ts
│   │   └── index.ts
│   ├── attributes/            # attribute helpers (§6)
│   │   ├── style.ts           #   parseStyle, stringifyStyle (value level)
│   │   ├── style-property.ts  # get/set/removeStyleProperty
│   │   ├── class.ts           #   has/add/remove/toggleClass
│   │   └── index.ts
│   ├── spec/               # element and attribute data per SVG version
│   │   ├── generated/      # output of scripts/generate-spec, committed
│   │   └── index.ts
│   ├── colors/             # color values (§12)
│   │   ├── color.ts        #   parseColor, stringifyColor, color types
│   │   ├── named.ts        #   named color table
│   │   ├── normalize.ts    #   normalizeColor
│   │   ├── extract.ts      #   extractColors
│   │   ├── replace.ts      #   replaceColor
│   │   ├── minify.ts       #   minifyColor, minifyColors
│   │   ├── scan.ts         #   finds colors in a tree, SvgColorUse
│   │   └── index.ts
│   ├── paths/              # path data (§13)
│   │   ├── types.ts        #   SvgPathSegment and one type per command
│   │   ├── parse.ts        #   parsePath
│   │   ├── stringify.ts    #   stringifyPath
│   │   ├── normalize.ts    #   normalizePath
│   │   ├── round.ts        #   roundPath
│   │   ├── minify.ts       #   minifyPath
│   │   └── index.ts
│   ├── transforms/         # transform lists and matrices (§15)
│   │   ├── types.ts        #   SvgTransformFunction, one type per function, SvgMatrix, SvgPoint
│   │   ├── functions.ts    #   argument names and counts of each function
│   │   ├── parse.ts        #   parseTransform
│   │   ├── stringify.ts    #   stringifyTransform
│   │   ├── matrix.ts       #   getTransformMatrix, multiplyMatrix, invertMatrix, transformPoint
│   │   ├── minify.ts       #   minifyTransform
│   │   └── index.ts
│   ├── geometry/           # measuring path data (§14)
│   │   ├── bounds.ts       #   getPathBounds, SvgBounds
│   │   ├── length.ts       #   getPathLength
│   │   ├── transform.ts    #   transformPath
│   │   ├── arc.ts          #   arcs in center parameterization
│   │   ├── quadrature.ts   #   adaptive Gauss-Legendre quadrature
│   │   ├── polynomial.ts   #   roots of quadratics and cubics in (0, 1)
│   │   └── index.ts
│   ├── optimize/           # document passes (§16)
│   │   ├── comments.ts     #   removeComments
│   │   ├── paths.ts        #   minifyPaths
│   │   ├── transforms.ts   #   minifyTransforms
│   │   ├── precision.ts    #   getPathPrecision
│   │   ├── round.ts        #   roundPaths
│   │   ├── metadata.ts     #   removeMetadata
│   │   ├── editor.ts       #   removeEditorData
│   │   ├── ids.ts          #   removeUnusedIds
│   │   ├── namespaces.ts   #   removeUnusedNamespaces
│   │   ├── apply.ts        #   applyTransforms
│   │   ├── children.ts     #   removing children, prefixes of names
│   │   ├── tree.ts         #   containers, links, style sheets, declared values
│   │   └── index.ts
│   └── shared/             # helpers used by several modules (XML character rules, CSS tokenizer, number scanner, …), never exported
├── test/
│   ├── api-docs.test.ts    # every public export has TSDoc and a return type
│   ├── corpus.test.ts      # every fixture parses, round-trips, prints stably
│   ├── round-trip.test.ts  # property-based parse ↔ stringify tests (A6)
│   └── fixtures/           # Figma, Illustrator, Inkscape, SVGO inputs + licenses/
├── scripts/
│   ├── benchmarks/         # vitest bench suites for parse and stringify vs svgson and svg-parser
│   └── generate-spec/      # builds src/spec/generated from spec sources
├── .github/                # CI, docs, release workflows; Dependabot
├── README.md
├── ARCHITECTURE.md
└── BACKLOG.md
```

### Boundary rules

1. **A folder's `index.ts` is its public boundary.** Code outside a folder imports only from that folder's `index.ts`, never from its internal files. Enforced with `eslint-plugin-boundaries`, which also rejects any package or Node.js built-in imported from library code (A2).
2. **Dependencies flow one way** and never form cycles:

   ```text
   shared ← ast ← parse
                ← stringify
                ← attributes ← colors
                             ← spec
          ← paths ← geometry
          ← transforms ←┘
   ast, attributes, paths, transforms, geometry ← optimize
   ```

   `paths` works on strings only and uses `shared` for the CSS `<number>` scanner it shares with the typed reads (§6), and so does `transforms` (§15). `geometry` measures path segments and draws them through matrices (§15), so it uses `paths` and `transforms`, and `shared` for the exact decimal sums of normalization (§13), which a translation uses too. `optimize` holds the document passes over path data and transforms (§16), so it uses `ast`, `paths` and `transforms`, `geometry` for `transformPath`, and `attributes` for the `viewBox` and `style` of elements.

   `spec` uses `attributes` for the `style` attribute (B56); `attributes` never uses `spec`, so its helpers pull no spec data into a bundle (A21). `colors` also uses `ast` and `shared` directly: the CSS tokenizer that `attributes` uses for `style` lives in `shared`, so `colors` reads `style` attributes and `<style>` sheets with it (§12).

   `parse` and `stringify` never import each other (A14). They share only `ast` and `shared`, such as the XML character rules, so either one can be used, tested and tree-shaken on its own. Code that needs both, like the round-trip tests, lives outside them in `test/`.

3. **Value-level utilities do not depend on `ast`.** Functions like `parsePath("M0 0 L10 10")` or `parseColor("#fff")` work on strings, so they are usable with framework props, DOM attributes or any other source. AST-level functions (`replaceColor(doc, …)`) are built on top of them.
4. **`shared/` is never exported**, directly or through re-exports.
5. **A future separate package** is extracted from a folder into a workspace only when it needs its own dependencies or release cycle.

## 4. Public API

- `svg-model` is the only entry point and exports the whole public API (A7).
- `package.json` `exports` lists exactly `.` and `./package.json`; tsdown builds one entry (`platform: "neutral"`, `target: "es2022"`, ESM, `.d.ts`).
- Core exports: `parse`, `parseLenient`, `stringify`, `getRoot`, `clone`, `SvgParseError` and all node types.
- No options for now (A15, B50). Each function takes only its data. When options are needed, they are added as an optional last argument, which is not a breaking change (§5).

### Single entry point

Modules are not published as subpath exports such as `svg-model/spec` or `svg-model/paths` (A7). Bundlers already drop what is not imported, so subpaths would not make bundles smaller; they would only add import paths to choose from and entries to keep stable, since removing or renaming a subpath is a breaking change. These rules keep the single entry point workable:

1. Export names are unique across the library, because the root entry point re-exports every module: `parsePath` and `parseColor`, not two functions named `parse`.
2. Modules have no side effects at import time and no shared state, so unused code is tree-shaken. Top-level values are built from literals only: `new Map([…])` and `new Set([…])` of literals are fine, but no other calls, such as `[…].map(…)`. Bundlers know the first kind has no side effects and drop it when unused; they cannot tell that of an arbitrary call, so they keep it, and everything it uses, in every bundle, even one that imports only `parse` (checked with Bun 1.4 and rolldown).

The one possible exception is a React integration, which is not planned yet. It would need `react` as a peer dependency, which the main entry point cannot have (A2), so it would be a separate entry point, `svg-model/react`, or a separate package (§3, rule 5). That choice is made if the integration is added.

### Namespace export (deferred)

A namespace export like zod's `z` was planned (A19, B57):

```ts
import { s } from "svg-model";

const document = s.parse(input);
```

It is deferred because it breaks tree-shaking. B57 measured gzipped bundles of one call, `parse` (5.0 kB alone) and `minifyPath` (2.3 kB alone), with Bun 1.4, esbuild 0.28, Rolldown 1.3 (used by Vite), Rollup 5 and webpack 5:

- **tsdown builds `s` as an object.** It turns `export * as s` into an object that holds all exports, with one file or with `--unbundle`, and no bundler drops unused properties of an object: `s.parse` gives 30 kB, the whole library, in Bun, esbuild, Rolldown and Rollup.
- **esbuild keeps a re-exported namespace whole.** With `export * as s` written by hand, as zod ships it, Bun, Rolldown, Rollup and webpack drop what is not used, but esbuild still bundles all 30 kB. The build cannot fix this: the application picks the bundler.
- **`import * as s from "svg-model"` already works.** A namespace that the application imports itself is tree-shaken by all five bundlers, with the same sizes as named imports, and gives the same `s.` completion. README shows it.

So named exports stay the only API. Adding `s` later is a new export, not a breaking change, so it can come in any 1.x release. It is reconsidered when esbuild drops unused members of a re-exported namespace; the JavaScript build would then emit `export * as s` as written, with `tsc` or a hand-written file, not through tsdown.

- Every exported function has an explicit return type and TSDoc comment.
- Every build is validated with publint and arethetypeswrong (`esm-only` profile, `error` level).

## 5. Parsing and serialization

### Parsing (`parse` module)

- Input is a string; streaming is out of scope.
- **Strict (A10).** Only well-formed XML is accepted. SVG embedded in HTML has to be extracted as well-formed XML first.
- **Any root element.** `parse()` checks that the input is well-formed XML, not that it is SVG: the root can be `<svg>`, a prefixed `<svg:svg>`, a fragment such as `<symbol>` or `<g>`, or any other element. Telling whether a document is SVG needs namespace and element data, so it belongs to `spec`.
- **Errors (A12).** `parse()` throws `SvgParseError` with `code`, `line`, `column` and `offset`. `line` and `column` start at 1; columns and offsets count UTF-16 code units, like string indexes. Codes: `MALFORMED_XML`, `MISSING_ROOT`, `UNDECLARED_PREFIX`, `UNDEFINED_ENTITY`, `EXTERNAL_ENTITY`, `UNSUPPORTED_ENTITY` and the limit codes `MAX_INPUT_LENGTH_EXCEEDED`, `MAX_DEPTH_EXCEEDED`, `MAX_ENTITY_EXPANSIONS_EXCEEDED`, `MAX_EXPANDED_LENGTH_EXCEEDED`. Existing codes change only in major releases; new codes may appear in minor ones; message text may change at any time.
- **Resource limits (A11).** External entities are never loaded. Input length (64 Mi chars), nesting depth (1,024), entity expansions (10,000, nested ones included) and expanded text length (1 Mi chars in total) are limited; predefined entities and character references do not count. The limits are fixed for now.
- **Entities.** Text entities declared in the internal DTD subset are expanded (Adobe Illustrator uses them). Entities containing markup throw `UNSUPPORTED_ENTITY`. The DTD is otherwise not interpreted: no parameter entities, no `<!ATTLIST>` defaults.
- **Whitespace** is kept as it is in the source, including whitespace-only text between elements.

### Lenient parsing (`parseLenient`)

`parseLenient(input)` reads markup that `parse` rejects, such as SVG written by hand or by tools that do not produce well-formed XML (A30, B71).

- **Guarantee.** The result is always a tree that `stringify` writes and `parse` reads back unchanged, and `parseLenient` reads that output back unchanged too. Well-formed input gives the same tree as `parse`; the corpus test checks this for every file and icon.
- **A separate function** (A30). Repairing needs code that `parse` does not: as an option of `parse`, it would be in every bundle that parses. `parseLenient` reuses the readers of `parse` for references, the doctype and the XML declaration, and a bundle of `parse` alone is unchanged. `parseLenient` alone is about 16.0 kB minified, 5.8 kB gzipped (§7).
- **Repairs:**
  - Prefixes used without a declaration are declared on the root element: `xlink` and `svg` with their namespaces, others with `urn:svg-model:undeclared:prefix`. Of two attributes with the same local name in the same namespace, the first is kept.
  - A reference to an unknown entity, such as `&nbsp;`, and a `&` that starts no reference are text. A character reference to a character not allowed in XML gives U+FFFD. There is no table of HTML entities: it has over 2,000 names.
  - Attribute values may be unquoted, up to whitespace or `>`, or left out, as `""`. A quoted value without its closing quote ends at the next `>`. `<` is allowed in values. Of repeated attributes the first is kept, as in HTML. Attribute names and namespace declarations that `parse` rejects are dropped.
  - Unclosed elements are closed. An end tag closes the innermost open element of its name and the elements inside it; an end tag that matches no open element is skipped. A `<` that starts no markup is text.
  - Unterminated comments and processing instructions run to the end of the input. `--` in a comment becomes `- -`, and a trailing `-` gets a space. An unterminated CDATA section becomes text, since written back as CDATA a value ending with `]` would read back shorter. Processing instructions with a target that is not a name without a colon, or `xml`, are dropped.
  - The root is the first element. Text other than whitespace, CDATA and elements outside it are dropped; comments, processing instructions and whitespace are kept. The XML declaration is read after leading whitespace; a malformed or later one is dropped. A doctype is read in any case; a malformed one, or one after the root, is dropped with its entities.
  - Characters not allowed in XML, lone surrogates included, become U+FFFD before parsing, so offsets in errors still point into the input. In a name, U+FFFD is a valid name character and stays in it.
- **Not relaxed.** External entities are never loaded and all resource limits apply (A11). Declared entities are expanded as `parse` expands them, so an entity that contains markup or a malformed reference still throws. Input without any element throws `MISSING_ROOT`.
- **Deferred.** A list of what was repaired, and extracting SVG from an HTML page. Both can be added later without breaking changes.

### Serialization (`stringify` module)

- Works on any tree that matches the AST types, whether it came from `parse()` or was built by hand. Takes a document or a single node, such as `getRoot(document)`.
- Writes the tree as it is: no indentation is added and no whitespace is removed.
- Attributes are written in double quotes; elements without children are written as `<name/>`.
- Text and attribute values are escaped as needed. Characters that `parse()` would normalize are written as character references: `\r` in text, and tab, `\n` and `\r` in attribute values.
- **Output always reads back.** Every character is checked to be allowed in XML, and anything that cannot be written so that `parse()` returns the same tree throws a `TypeError`: invalid names, `--` in a comment, `]]>` in CDATA, `?>` in a processing instruction, `\r` where it cannot be escaped, non-whitespace text outside the root element, or a document without exactly one root element. Namespace prefixes are not checked.

### Round-trip guarantee (A6)

- For any document from `parse()`, `parse(stringify(doc))` is deeply equal to `doc`.
- Kept: element order, text including whitespace, comments, CDATA, processing instructions, the XML declaration, DOCTYPE, namespaces, attribute order, unknown elements and attributes.
- Normalized: quote style, entity spelling and whitespace inside tags.

### Deferred options

v1.0 has no options (A15, B50). Adding one later is not a breaking change, and none is needed yet. The candidates, and what would bring each back:

- **Trimming whitespace-only text** (`parse`). Removing text changes the tree and can change rendering, so it is not a parse setting but an optimization pass of its own (A29), with the whitespace rules of §16. Returns with that pass.
- **Source positions on nodes** (`parse`). They add fields to every node that hand-built nodes lack, and slow parsing; parse errors already give `line`, `column` and `offset`. Returns when a linter or editor integration needs them.
- **Configurable limits** (`parse`). The fixed limits fit every corpus file and icon, and a lower input limit is a check of `input.length` before `parse`. Returns when real files exceed a limit.
- **Pretty printing** (`stringify`). Indentation is new whitespace text, which changes rendering inside `<text>`, under `xml:space="preserve"` and in mixed content, and a parsed tree already holds the source line breaks. It needs the same whitespace rules as trimming. Returns with them.

When an option is added, it has this form, for every function alike:

- One `options` object as the optional last argument: `parse(input, options?)`.
- Every field is optional, and `{}` gives the same result as no argument.
- Field names are camelCase, such as `maxDepth`, and mean the same in every function that takes them.

### Performance rules

- No regexes over the whole document, no intermediate token arrays where a single pass works, no repeated parsing within one operation chain.
- `parse` and `stringify` are benchmarked separately. Benchmarks measure the built `dist/`, the same entry point consumers use. Claims about speed in docs must come from the benchmark suite.

## 6. Attributes module

Because attributes are already a plain object, `attributes` must add behavior that plain access does not give, not wrap `el.attributes[name]` in functions. v0.1 contains helpers for the `style` and `class` attributes (A16). Mutating helpers return `void`, except `toggleClass` (A17).

### `style` attribute

- **Value level** (rule 3 in §3, no `ast` import): `parseStyle(text)` returns a property map, `stringifyStyle(properties)` writes one as `name: value; name: value`. Declarations are split with a small CSS tokenizer, so `;` and `:` inside strings, `url(…)` and comments do not break them. Values are trimmed and kept as written, including `!important` and comments inside them. Invalid declarations (no `:`, an invalid name, an empty value) are skipped, as CSS does.
- **Element level:** `getStyleProperty(el, name)`, `setStyleProperty(el, name, value)`, `removeStyleProperty(el, name)`. Only the affected declaration is rewritten; other declarations, their order, comments and spacing stay as they are.
- **Duplicates** follow CSS: `get` and `parseStyle` return the last declaration, or the last `!important` one if there is one, since it wins over any later declaration that is not. `set` writes into the last one and removes the earlier ones, so the new value is the only one left. `remove` removes all of them.
- **Names** are compared ASCII case-insensitively, except custom properties (`--name`), which are case-sensitive. `parseStyle` returns them lowercased.
- **Written declarations always read back.** `setStyleProperty` and `stringifyStyle` throw a `TypeError` for an empty value or one that does not close its strings, comments and brackets or contains a top-level `;`, so it cannot swallow the declarations after it.
- When the last declaration is removed, the `style` attribute is removed too.

### `class` attribute

- `hasClass(el, name)`, `addClass(el, name)`, `removeClass(el, name)`, `toggleClass(el, name)`.
- Semantics follow DOM `classList`: tokens are separated by ASCII whitespace, `add` appends a missing token at the end, existing tokens keep their order. An unchanged list is not rewritten; a changed one is written with single spaces and without duplicates.
- When the last token is removed, the `class` attribute is removed too.

### Typed reads

Typed reads parse attribute values that are numbers, lengths and similar simple kinds (B36, A21). Each kind has a value-level parser and an element-level reader that parses one attribute with it (§3, rule 3):

| Kind (B34)               | Value level                 | Element level                     | Result                   |
| ------------------------ | --------------------------- | --------------------------------- | ------------------------ |
| `number`                 | `parseNumber`               | `getNumber(el, name)`             | `number`                 |
| `integer`                | `parseInteger`              | `getInteger(el, name)`            | `number`                 |
| `number-list`            | `parseNumberList`           | `getNumberList(el, name)`         | `number[]`               |
| `number-optional-number` | `parseNumberPair`           | `getNumberPair(el, name)`         | `[number, number]`       |
| `number-or-percentage`   | `parseNumberOrPercentage`   | `getNumberOrPercentage(el, name)` | `SvgNumberOrPercentage`  |
| `length`                 | `parseLength`               | `getLength(el, name)`             | `SvgLength`              |
| `length-list`            | `parseLengthList`           | `getLengthList(el, name)`         | `SvgLength[]`            |
| `angle`                  | `parseAngle`                | `getAngle(el, name)`              | `SvgAngle`               |
| `view-box`               | `parseViewBox`              | `getViewBox(el)`                  | `SvgViewBox`             |
| `preserve-aspect-ratio`  | `parsePreserveAspectRatio`  | `getPreserveAspectRatio(el)`      | `SvgPreserveAspectRatio` |
| enumerations             | `parseKeyword(text, words)` | `getKeyword(el, name, words)`     | one of `words`           |

Colors, paint, path data and transforms have their own milestones (v0.3, v0.4, B48).

- **`undefined` for missing and invalid values.** A missing attribute and a value that does not parse both return `undefined`, like `getStyleProperty`, so reading a document from any source never throws, as browsers ignore an invalid attribute. Plain access (`el.attributes[name]`) tells the two apart.
- **By syntax, not by spec (A21).** The readers parse any attribute, including unknown ones and editor attributes such as `inkscape:*`, and do not check that the spec gives the attribute that kind: `getLength(el, "fill")` parses `fill` as a length. So `attributes` does not depend on `spec` and pulls no spec data into a bundle; the spec types (§11) tell which reader fits an attribute.
- **Grammar.** Numbers follow CSS `<number>`: `1`, `-.5`, `+2`, `1e3`, but not `5.`, `0x10` or `Infinity`, and a number too large to be finite is invalid. An `e` that no digits follow ends the number, so `1em` is a length. SVG whitespace (space, tab, line feed, form feed, carriage return) around a value is ignored. Lists are separated by whitespace, a comma, or both; an empty list, a leading or trailing comma and two commas in a row are invalid.
- **Units are kept, not converted.** `SvgLength` is `{ value, unit }` with `""` for user units, `"%"`, and the CSS length units, which SVG 2 allows; percentages and relative units need a viewport or font size the attribute does not have. Units are ASCII case-insensitive and returned in their canonical spelling (`mm`, `Q`). Angles work the same way with `deg`, `grad`, `rad` and `turn`; a plain number is in degrees.
- **Bundle size** (§7): the readers use no spec data: `getLength` alone is about 1.6 kB minified, 0.8 kB gzipped, and a bundle of `parse` alone does not change.
- **Spec rules that are part of the syntax** are applied: `number-optional-number` with one number is that number twice, a `viewBox` with a negative width or height is invalid, and `preserveAspectRatio` keywords are case-sensitive and may start with SVG 1.1's `defer`. Keywords in `parseKeyword` are compared case-sensitively, as SVG attributes define them.

### Presentation values

`getPresentationValue(el, name, version?)` returns the value a property has on the element itself (B56): `{ value, source, important }`, where `source` is `"style"` or `"attribute"`, or `undefined` if neither sets it. It lives in `spec`, because telling a presentation attribute from any other is spec data.

- **The cascade on the element.** A declaration in `style` wins over the presentation attribute, and among declarations the last one wins unless an earlier one is `!important`, as in `getStyleProperty`. `!important` is split off the value into `important`.
- **Only real presentation attributes count.** The attribute is used only if it is a presentation attribute on this element in the version, or in any version when it is left out (A20): in the presentation group, or one of the element's own, such as `cx` on `circle` in SVG 2. An attribute on an unknown or prefixed element does not count; a declaration in `style` always does, for any property.
- **Only the element.** `<style>` sheets, inheritance and initial values are not taken into account, and the colors module does not compute them either (§12). Values are not checked against the property's syntax, and `inherit` and other CSS-wide keywords are returned as written. `source` says where a value is written, so a caller can change it in the same place.

### Deferred

- **Bulk operations across a tree** (rename, remove or set an attribute on every matching element) are not added: with `findAll` (B17) they are a one-line loop over plain objects, so a helper would only wrap plain access.

## 7. Tooling

| Purpose                           | Tool                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| Package manager and script runner | Bun (`bun.lock`, `bun install --frozen-lockfile` in CI)                                         |
| Language                          | TypeScript 6 (three projects: library, tests, scripts)                                          |
| Build                             | tsdown with publint and attw validation                                                         |
| Unit, property and corpus tests   | Vitest 5, `node` project                                                                        |
| Browser tests                     | Vitest browser mode with Playwright: Chromium, Firefox, WebKit                                  |
| Property-based tests              | fast-check                                                                                      |
| Benchmarks                        | `vitest bench` (Tinybench), sequential, one worker, vs svgson and svg-parser                    |
| Optimization comparison           | `bun run optimize:compare`: sizes of the optimization passes vs SVGO on the corpus (§16)        |
| Bundle size                       | `bun run size`: `bun build --minify` and `node:zlib` gzip, one entry per export of `dist/`      |
| Lint                              | ESLint 10 + typescript-eslint, eslint-config-prettier, `eslint.config.ts` via jiti              |
| Format                            | Prettier, including a separate Markdown check                                                   |
| Icon corpus                       | Simple Icons, Bootstrap Icons, Tabler Icons                                                     |
| Editor corpus                     | Checked-in Figma, Illustrator, Inkscape exports and SVGO regression inputs, with their licenses |

**CI** (GitHub Actions, actions pinned to commit SHAs):

- Lint, format check, type check, spec data check (§11), build and `npm pack --dry-run` on Node.js 24.
- Tests on Node.js 22, 24 and 26 (minimum, active LTS, current).
- Tests on Bun 1.2.23 and latest.
- Tests in Chromium, Firefox and WebKit.
- Markdown formatting check. Changes to Markdown and `LICENSE` alone skip CI and run only this check, in the docs workflow.

**Release:** pushing a signed `vX.Y.Z` tag that matches `package.json` runs CI, builds the package in a job without publishing permissions, stages it on npm with trusted publishing (OIDC, no long-lived token, provenance attached) and creates a GitHub release with generated notes. A staged version becomes installable only after a maintainer approves it with 2FA; the trusted publisher may stage but not publish. Pre-release versions (`X.Y.Z-beta.N`) are staged under the `next` dist-tag. The workflow stops before building if the tag is lightweight or GitHub does not verify its signature. The tag and the approval are the only manual steps; `npm pack --dry-run` runs in regular CI so packaging problems show up before a tag.

**Bundle size** (A28): the size of an export is that of a bundle with only that export, as an application that imports nothing else gets it.

- **Bundler.** `bun build --minify` with the Bun version from `packageManager`, on an entry `export { name } from "dist/index.js"`. Bundles are made from the built `dist/`, the code consumers get, as for the benchmarks (§5). Rolldown, which Vite and tsdown use, gives sizes within 4% of Bun's for every export measured; one bundler keeps numbers comparable across releases.
- **Compression.** gzip at level 6, the default of `node:zlib` and of most servers. Level 9 changes no export by more than 0.03 kB.
- **Units.** 1 kB is 1000 bytes. Sizes are written with one decimal, rounded half up, as `0.55` → `0.6`; sizes of 10 kB and more may be written as whole kB.
- **Where.** Each module section records the sizes of its main exports, and release notes give the sizes of the new exports and whether a bundle of `parse` alone changes. Both come from `bun run size`, not from a one-off build. It builds the package and prints both sizes of every export; `bun run size --compare X.Y.Z` also measures that version from npm and prints the change in gzipped size of each export, `new` for an export it does not have, and whether a bundle of `parse` alone changes.

**Conventions:** Conventional Commits (`feat`, `fix`, `perf`, `docs`, `test`, `build`, `ci`, `chore`); release commits are `chore: release X.Y.Z`. Workflow changes are checked with actionlint.

**Testing rules:**

- Every change to `parse` or `stringify` keeps the round-trip property: `parse(stringify(parse(x)))` equals `parse(x)`.
- Every corpus file and every icon parses, round-trips and produces stable output.
- Third-party fixtures keep their licenses in `test/fixtures/licenses/` and are never shipped in the package.

## 8. Dependency policy

- **Runtime dependencies:** none.
- **GitHub Actions:** pinned to commit SHAs, updated weekly by Dependabot with a 7-day cooldown.
- **Tooling** (tsdown, vitest, eslint, …): caret ranges (`^`), `bun.lock` committed. Exception: TypeScript uses a tilde range (`~`), because typescript-eslint supports only specific TypeScript minor versions. Updated weekly by Dependabot as one grouped pull request with a 7-day cooldown; TypeScript minor and major updates are ignored and done by hand.
- **Anything that affects test or benchmark results or generated data** - benchmark and optimization competitors (svgson, svg-parser, SVGO), icon sets and spec sources (§11) - is pinned to **exact versions**, so snapshots and benchmark numbers change only when the code changes. Dependabot ignores these packages; they are updated by hand.
- **`@types/node`** follows the minimum supported Node.js version (§9), so its major updates are ignored by Dependabot and done by hand when the minimum changes.
- **Docker images** in workflows (actionlint, Playwright) are pinned to digests and updated by hand.
- **Runners** are pinned to an Ubuntu version, `ubuntu-24.04`, not `ubuntu-latest`, so a new image never changes CI unannounced. It is the version the Playwright image is built on (`noble`), and both are updated together by hand.
- **Playwright** is pinned to an exact version that matches the `mcr.microsoft.com/playwright` image the browser tests run in. The package, the image digest in `ci.yml` and the one in `scripts/test-webkit.sh` are updated together by hand.
- The package manager is declared in the `packageManager` field.

## 9. Compatibility

- svg-model works with SVG/XML markup. It does not parse JSX: JSX attributes can contain arbitrary JavaScript expressions.
- No DOM APIs are used in `src/`. Browser support means "runs in a browser", not "integrates with live DOM nodes".
- Node.js ≥ 22 is the minimum. Bun is tested from 1.2.23. Deno is expected to work but is not tested yet.

## 10. Non-goals

- Rendering, canvas or editor UI.
- Parsing JSX/TSX.
- Sanitizing SVG. Parsed documents keep scripts, event handlers and external references and must not be injected into a page as is.
- Interpreting the DTD beyond text entities, or resolving namespace URIs.
- Full SVGO-level optimization in early versions.
- Complete coverage of the SVG specification before v1.0.

## 11. Spec data

`src/spec/generated/` is built by `scripts/generate-spec` from pinned sources and committed (B32). The sources are chosen in A18.

### Versions

- **SVG 1.1** is SVG 1.1 Second Edition (2011). It keeps the elements SVG 2 dropped, such as the SVG fonts, `animateColor`, `tref`, `altGlyph`, `cursor` and `color-profile`.
- **SVG 2** is the editor's draft in [w3c/svgwg](https://github.com/w3c/svgwg) at a pinned commit, not the 2018 Candidate Recommendation: the draft is what the working group maintains and what MDN links to. It includes the modules SVG 2 relies on: Filter Effects, CSS Masking and SVG Animations. The animation elements (`animate`, `set`, `animateMotion`, `animateTransform`, `mpath`) are defined only in SVG Animations, not in the main definitions file.

### Sources

| Data                                    | SVG 1.1                                                                            | SVG 2                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Elements and their attributes           | Flat DTD `svg11-flat-20110816.dtd`                                                 | svgwg `master/definitions.xml`, `definitions-filters.xml`, `definitions-masking.xml`, `specs/animations/master/definitions.xml`             |
| Attribute groups (core, conditional, …) | DTD parameter entities such as `%SVG.Core.attrib;`                                 | `<attributecategory>` entries                                                                                                               |
| Presentation attributes                 | `%SVG.Presentation.attrib;`                                                        | `presentationattributes` of the `presentation` category, plus `geometryproperties` per element                                              |
| Value types (B34)                       | DTD datatype entities such as `%Length.datatype;` and enumerations in `<!ATTLIST>` | `@webref/css` value syntax for presentation attributes, `@webref/idl` reflected types for other attributes, then SVG 1.1 (§11, Value types) |
| Cross-check of element names            | -                                                                                  | `@webref/elements` (`SVG2`, `filter-effects-1`, `css-masking-1`, `svg-animations`)                                                          |
| Browser support (separate layer)        | -                                                                                  | `@mdn/browser-compat-data`: `svg.elements` and `svg.global_attributes`                                                                      |

### Rules

- **Validity comes from the specs only.** Whether an element or attribute exists in a version is decided by the W3C sources. Browser support never adds or removes anything: the browsers do not implement all of SVG 2, but a document that uses an unsupported feature is still valid SVG 2.
- **Browser support is separate data.** BCD's status (`deprecated`, `standard_track`) and the first supported version per engine are generated next to the spec data, for functions that ask for them explicitly. It does not narrow the v0.2 types.
- **webref is a check, not a source.** The generator fails when the element names it reads from svgwg differ from `@webref/elements`, which catches a moved or renamed definitions file.
- **Pinning (§8).** svgwg is pinned to a commit SHA, the DTD to its dated URL and a SHA-256 checksum, and the npm packages to exact versions ignored by Dependabot. Updating a source is a separate commit that regenerates the data.
- **Licenses.** The svgwg files are under the W3C Document License, the DTD under its W3C copyright notice, BCD under CC0, and webref and webidl2 under MIT. Only facts such as names, categories and types are generated, no spec text, and each generated file names its sources and their licenses in a header.

### Generator

`bun run spec:generate` downloads the DTD and the svgwg files, checks each against the SHA-256 in `scripts/generate-spec/sources.ts`, reads the npm packages (`@webref/elements`, `@webref/css`, `@webref/idl` with `webidl2`, BCD) from `node_modules` and writes three modules, formatted with Prettier. `bun run spec:check` builds the same output and fails if it differs from the committed files; CI runs it, so the data always matches its pins.

| File         | Exports                                                                        |
| ------------ | ------------------------------------------------------------------------------ |
| `svg11.ts`   | `svg11Elements`, `svg11Groups`, `svg11PresentationAttributes`                  |
| `svg2.ts`    | `svg2Elements`, `svg2Groups`, `svg2PresentationAttributes`                     |
| `support.ts` | `svgElementSupport`, `svgGlobalAttributeSupport` (BCD, separate from validity) |

- **Shape.** Each element has `groups` (attribute groups it takes as a whole), `attributes` (its other attributes, each with its value type) and `presentation` (those of its attributes that are presentation attributes on this element only, such as `cx` on `circle` in SVG 2). Each group maps its attributes to their value types; an attribute's type may differ between groups (`xlink:show` is fixed to `embed` or `other` in SVG 1.1). Groups keep the names their source uses: `Core` and `GraphicalEvents` in the DTD, `core` and `global event` in svgwg. Names are sorted by UTF-16 code units, and every export is `as const`, so B33 can derive types from it. The generated modules themselves are not exported: `spec/index.ts` exports the types and functions built on them (below), so the shape of the data can change without a breaking change.
- **SVG 1.1.** The DTD is read like an external subset: parameter entities are expanded, the first declaration wins, conditional sections are included or ignored, external entities are never loaded. Groups are the collection entities an `<!ATTLIST>` names directly, such as `%SVG.Core.attrib;`.
- **SVG 2.** Elements are resolved as the svgwg build tools do: an element takes its attribute categories, the shared attributes it names, the shared attributes that list it, its own `<attribute>` entries and its geometry properties; module files fall back to the main file. Unlike the build tools, which index one spec at a time, shared attributes apply across files (SVG Animations adds `timelinebegin` to `svg`), and the presentation attributes come only from the main file, because the copy in `definitions-filters.xml` is the SVG 1.1 list. The files refer to a few names they never define, left over from SVG 1.1 (`document element event`, `style`, `externalResourcesRequired`); these are skipped and listed in the generator, and any new unknown name fails it.
- **Support.** BCD entries are limited to elements and attributes that exist in the generated SVG 1.1 or SVG 2 data, so support never adds a name. For each engine (Blink, Gecko, WebKit, read from Chrome, Firefox and Safari) the version is the first one with full, unprefixed support that has not been removed since, or `false`.

### Value types

Every attribute has a value type (B34): a kind from a fixed list, or the keywords of an enumeration such as `["userSpaceOnUse", "objectBoundingBox"]`. The kinds are svg-model's own vocabulary, defined in `scripts/generate-spec/model.ts`, so B36 can map each to a typed read:

`string`, `number`, `integer`, `number-optional-number`, `number-or-percentage`, `number-list`, `length`, `length-list`, `angle`, `color`, `paint`, `url`, `path-data`, `points`, `transform-list`, `view-box`, `preserve-aspect-ratio`, `script`, `style`, `css`.

- **`length` includes percentages** and plain numbers (user units), as SVG lengths do. **`css`** is a CSS property value no other kind describes, such as `font-family` or `stroke-dasharray`; **`string`** is any other text, such as IDs, names, language tags and animation timing.
- **SVG 1.1** takes the kind from the datatype entity of each attribute (a table in `dtd.ts`; an unknown datatype fails the generator) and the keywords from enumerations, including `inherit` where the DTD lists it. Plain `CDATA` is `string`.
- **SVG 2** tries, in order: an override in `values.ts`; for presentation attributes, the CSS value syntax from `@webref/css` (a few syntaxes such as `<paint>` map to a kind, keyword-only syntaxes to an enumeration, anything else to `css`); for other attributes, the IDL attribute that reflects it in `@webref/idl` (`SVGAnimatedLength` is `length`); the same attribute in SVG 1.1; and finally the conventions `on*` (`script`) and `aria-*` (`string`). An attribute none of these covers fails the generator, and so does an override that is no longer used.
- **IDL and SVG 1.1 together.** IDL does not list enumeration keywords, so those come from SVG 1.1; an IDL string or number takes the more specific SVG 1.1 type when there is one (`url`, an enumeration, `number-or-percentage`). Pairs such as `stdDeviationX` and `stdDeviationY` reflect one `number-optional-number` attribute, and HTML-style camel case is matched case-insensitively (`crossOrigin` is `crossorigin`).
- **Overrides** cover what the data cannot give: attributes new in SVG 2 that no IDL attribute reflects (`side` on `textPath`, `playbackorder`), and enumerations whose keywords changed since SVG 1.1 (`mode` on `feBlend` takes every `<blend-mode>`, `operator` on `feComposite` gained `lighter`). Each override names the definition it comes from.

### Types

`spec` exports types derived from the generated data with `typeof`, so they add nothing to a bundle (B33):

| Type                     | Meaning                                                       |
| ------------------------ | ------------------------------------------------------------- |
| `SvgVersion`             | `"1.1" \| "2"`                                                |
| `SvgElementName<V>`      | Element names defined in version `V`                          |
| `SvgAttributeName<E, V>` | Attributes element `E` allows in version `V`, groups included |

```ts
type A = SvgAttributeName<"rect">; // SVG 1.1 or SVG 2: "rx" | "enable-background" | "paint-order" | …
type B = SvgAttributeName<"rect", "2">; // SVG 2 only: no "enable-background"
type C = SvgAttributeName<"altGlyph", "2">; // error: altGlyph is not in SVG 2
```

- **Version last and optional (A20).** Without a version, a name is valid if SVG 1.1 or SVG 2 defines it, which fits real files: editors still write SVG 1.1 attributes such as `enable-background`. Passing `"1.1"` or `"2"` narrows the type to one version. The types distribute over unions, so `SvgAttributeName<"rect" | "circle">` allows the attributes of either element.
- **Only what the specs list.** Names are case-sensitive and written as the specs write them: elements without a prefix (`linearGradient`, not `svg:linearGradient`), attributes with the prefixes the specs use (`xml:space`, `xlink:href`). `data-*` attributes and attributes in editor namespaces such as `inkscape:label` are not included. The AST is not narrowed by these types: attribute values and names in `SvgElement.attributes` stay `Record<string, string>` (A4), because a parsed document may contain anything.
- **Presentation attributes** are included through the presentation group; telling them apart is B56.

### Runtime checks

`isSvgElementName(name, version?)` and `isSvgAttributeName(element, attribute, version?)` answer the same questions as the types at run time (B35), with the same rules: the version is optional and means any version (A20), names are compared as the specs write them, and `data-*` or foreign-namespace attributes are not valid. They work on strings, not nodes (§3, rule 3): pass `element.name`, or the local name of a prefixed element.

- **Type guards.** `isSvgElementName` narrows its argument to `SvgElementName<V>`. `isSvgAttributeName` narrows `attribute` to `SvgAttributeName<E, V>` only when the element name is a literal known at compile time; an overload for an element name known only at run time returns a plain `boolean`, since a guard there would narrow to `never` or leave nothing for the `false` branch.
- **Lookups** use `Object.hasOwn` on the generated objects, so names such as `constructor` or `__proto__` never match `Object.prototype`. Nothing is computed or cached at import time (§4).
- **Bundle size** (§7): the data is only in a bundle that imports one of these functions: a bundle of `parse` alone does not change. `isSvgAttributeName` alone is about 38 kB minified, 6.1 kB gzipped, because the generated objects also carry the value types (B34) that B36 needs. Splitting names from value types is possible later without an API change.

## 12. Colors

The colors module finds, normalizes and replaces colors (v0.3). It works with colors where they are written in the document, not with the color an element is rendered in (A22): computing that needs the whole CSS cascade, which svg-model does not implement (§10).

### Color values

`parseColor(text)` reads one color and `stringifyColor(color)` writes it (B39). Both work on strings (§3, rule 3).

| Notation       | Examples                                                         | `SvgColor`                                           |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| Hex            | `#f00`, `#f008`, `#ff0000`, `#ff000080`                          | `{ type: "hex", red, green, blue, alpha }`           |
| `rgb()`        | `rgb(255, 0, 0)`, `rgba(100%, 0%, 0%, .5)`, `rgb(255 0 0 / 50%)` | `{ type: "rgb", red, green, blue, alpha }`           |
| `hsl()`        | `hsl(120, 100%, 25%)`, `hsl(0.5turn 100 25 / .5)`                | `{ type: "hsl", hue, saturation, lightness, alpha }` |
| Named          | `red`, `RebeccaPurple`, `transparent`                            | `{ type: "named", name }`                            |
| `currentColor` | `currentColor`, `currentcolor`                                   | `{ type: "currentColor" }`                           |

- **The notation is kept.** A color is parsed into the notation it is written in, so `stringifyColor` writes `#f00` back as hex and `red` as `red`. Converting between notations and comparing colors, so that `#f00` matches `red`, is a separate step, `normalizeColor`.
- **Values are converted only to one scale per field, not clamped.** `rgb()` channels are on the 0-255 scale (`50%` is `127.5`), hues in degrees (`0.5turn` is `180`), saturation and lightness in percent, alpha from 0 to 1 (`50%` is `0.5`, the hex `80` is `128 / 255`). Values outside the range, such as `rgb(300, 0, 0)`, are kept: CSS clamps them only when it renders the color.
- **Grammar.** The sRGB notations of CSS Color 4: the comma-separated syntax, where `rgb()` takes three numbers or three percentages, not a mix, and `hsl()` takes percentages; and the space-separated syntax with an optional `/` alpha, where numbers and percentages mix. `rgba()` and `hsla()` are the same functions. Numbers follow CSS `<number>` (§6). Keywords and function names are ASCII case-insensitive; SVG whitespace around the color is ignored.
- **Not read:** other color functions (`hwb()`, `lab()`, `oklch()`, `color()`, `color-mix()`), system colors such as `Canvas`, `none` channels, `calc()` and SVG 1.1 `icc-color(…)`. They return `undefined`, so B41 leaves them as they are. They can be added later without an API change.
- **Writing.** Hex is lowercase and as short as possible (`#f00`, alpha digits only when the alpha is not `1`), with the alpha rounded to one of its 256 steps. `rgb()` and `hsl()` use the comma-separated syntax, which SVG 1.1 renderers read too, as `rgba()` and `hsla()` when the alpha is not `1`. `stringifyColor` throws a `TypeError` for a value that would not read back: a non-finite number, a hex channel that is not an integer from 0 to 255, a hex alpha outside 0-1, or an unknown name.
- **Named colors** are a literal table in `named.ts` from name to hex digits (`transparent` is `00000000`). A test checks the names against `@webref/css` `<named-color>`, and a browser test checks the values against what a canvas makes of each name in Chromium, Firefox and WebKit.

### Normalization

`normalizeColor(color)` converts a color to one form, so that colors which look the same compare equal (B40): a hex color with integer channels from 0 to 255 and an alpha rounded to one of 256 steps, or `currentColor`. `stringifyColor` then writes it as a string, so `stringifyColor(normalizeColor(parseColor(text)))` is `#f00` for `red`, `#FF0000`, `rgb(100% 0% 0%)` and `hsl(0 100% 50%)` alike.

- **sRGB only.** Every notation `parseColor` reads is sRGB, so the result loses nothing a browser keeps: browsers store these colors with 8-bit channels too, and serialize `rgb(127.5, 0, 0)` as `rgb(128, 0, 0)`.
- **As CSS renders it.** Named colors take their CSS value, `hsl()` is converted with the algorithm in CSS Color 4, the hue wraps around, and values outside the range are clamped: `rgb(300, 0, 0)` is `#f00`, `hsl(0, 200%, 150%)` is `#fff`. A browser test compares the `hsl()` conversion with the browsers, allowing one step where engines round half-way channels differently.
- **`currentColor` stays.** Its value is the inherited `color` property, which the color alone does not tell (see "What is not resolved"). It equals only itself.
- **Idempotent.** A normalized color normalizes to itself and reads back from `stringifyColor` unchanged. `normalizeColor` returns a new object and throws a `TypeError` for a value that is not finite or an unknown name, as `stringifyColor` does.
- **Bundle size** (§7): `parseColor` alone is about 6.0 kB minified, 2.7 kB gzipped, `normalizeColor` about 4.1 kB and 2.0 kB; most of it is the named color table, which `stringifyColor` also uses to check names. A bundle of `parse` alone does not change.

### Where colors are read

| Source                    | Example                       | Read and replaced                                       |
| ------------------------- | ----------------------------- | ------------------------------------------------------- |
| Presentation attribute    | `fill="#f00"`                 | Yes                                                     |
| `style` attribute         | `style="fill: #f00"`          | Yes, every declaration, including overridden duplicates |
| `<style>` element         | `.st0 { fill: #f00; }`        | Yes, in declaration values only, never in selectors     |
| Paint server reference    | `fill="url(#g)"`              | The reference is reported, not followed                 |
| Fallback after `url(…)`   | `fill="url(#g) #f00"`         | Yes, the fallback color                                 |
| Gradient stops            | `<stop stop-color="#f00"/>`   | Yes, as an attribute of the `stop` element              |
| Animation values          | `<animate to="#f00"/>`        | No, deferred                                            |
| Other attributes and text | `<text>#f00</text>`, `data-*` | No                                                      |

- **Color properties are a fixed list:** `color`, `fill`, `stroke`, `stop-color`, `flood-color` and `lighting-color`, the presentation attributes with the `color` or `paint` value type (§11) in both versions. A test checks the list against the spec data, so `colors` depends on `attributes` only and pulls no spec data into a bundle (§3, rule 2).
- **By syntax (A21).** A color property is read on any element, and a value that does not parse as a color or paint is skipped, not reported as an error: `fill="freeze"` on `<animate>` is an animation attribute, not a paint, and is left alone.
- **`style` attributes** are scanned with the same tokenizer as `parseStyle` (§6). Replacing a color rewrites only the value of that declaration; `!important`, other declarations, comments and spacing stay as they are.
- **`<style>` elements** are common in editor exports: Illustrator writes `.st0{fill:#D1DAE5;}` and applies it with `class`. Their text is split into rules with the same tokenizer, and colors are read and replaced in declaration values only, inside at-rules such as `@media` too. A selector like `#fff` is an ID, not a color, and is never touched. CDATA sections and text nodes are rewritten in place, so a round trip keeps them (A6). A `<style>` element whose `type` is set and is not `text/css` is skipped.

### What is not resolved

- **No selector matching.** Which elements a rule in `<style>` applies to is not computed: `extractColors` reports the color once, at the `<style>` element, not at every element it matches. `replaceColor` therefore recolors a document whichever way it is styled.
- **No inheritance or initial values.** `<g fill="red">` is one color on the `g`, not a color on each child. An element with no `fill` is not reported as black, the initial value.
- **`url(#…)` is not followed.** A paint server is a separate element whose stop colors are found where they are written. Replacing a stop color changes every shape that uses the gradient, as it would in an editor; recoloring one shape only means copying the gradient first.
- **`currentColor` is a value of its own.** It is parsed and reported as `currentColor`, not as the `color` it inherits, and is replaced only when it is the color being replaced. `normalizeColor` keeps it as it is.
- **CSS-wide keywords** (`inherit`, `initial`, `unset`, `revert`) and `none` are not colors; `none` is reported as a paint but never replaced by a color.

These rules keep `extractColors` and `replaceColor` consistent: every color `extractColors` reports is one `replaceColor` can change, in the place it reports it.

### Finding and replacing

`extractColors(parent)` lists the colors and paints written in a document or element, and `replaceColor(parent, from, to)` replaces one color everywhere it is written (B41). Both take a document or an element, and an element is scanned itself, not only its descendants, so `extractColors(getRoot(document))` includes `<svg fill="…">`.

```ts
// <svg><style>.a { fill: #F00 }</style><path fill="url(#g) red" stroke="none"/></svg>
extractColors(document);
// [
//   { element: style, property: "fill", source: "stylesheet", value: "#F00", color: { type: "hex", … } },
//   { element: path, property: "fill", source: "attribute", value: "url(#g) red", color: { type: "named", name: "red" }, url: "#g" },
//   { element: path, property: "stroke", source: "attribute", value: "none" },
// ]
replaceColor(document, "red", "#00f"); // 2
```

- **Uses, not distinct colors.** `extractColors` returns one `SvgColorUse` per place, in document order: `element`, `property`, `source` (`"attribute"`, `"style"` or `"stylesheet"`), `value` as written without `!important`, and `color` and `url` when the value has them. Distinct colors are `normalizeColor` and `stringifyColor` over the result; a helper for that would only wrap one line.
- **Paints without a color are reported.** `none`, `context-fill`, `context-stroke` and `url(…)` without a fallback color are uses without `color`, so the result also tells which shapes are unpainted or use a paint server. `color`, `stop-color`, `flood-color` and `lighting-color` take a color only, so `none` there is skipped as invalid.
- **Matching is by normalized color.** `replaceColor` compares `stringifyColor(normalizeColor(…))`, so `#f00`, `red`, `rgb(100% 0% 0%)` and `hsl(0 100% 50%)` match each other, but not `#f008`, which has another alpha. `from` and `to` are `SvgColor` values or strings; a string that does not parse as a color throws a `TypeError`, so `none` or a value with `;` can never be written. A string `to` is written as given, trimmed, an `SvgColor` with `stringifyColor`.
- **Only the color is rewritten.** In an attribute, the whitespace around it stays; in a declaration, `!important`, other declarations, comments and spacing stay; after `url(…)`, only the fallback changes. A declaration value with a comment inside, such as `fill: red /* x */`, is not a color and is left alone.
- **The count is returned.** `replaceColor` returns how many colors it replaced, which the caller cannot see otherwise (A17).
- **`<style>` elements** are recognized by the unprefixed name `style`, as `getPresentationValue` ignores prefixed elements; color attributes are read on any element (A21). The text is split into rules by `scanStylesheet` in `shared`: at-rules that hold rules (`@media`, `@supports`, `@container`, `@layer`, `@scope`, `@starting-style`, `@document`, `@keyframes`, with or without a vendor prefix) are read recursively, the block of any other at-rule is read as declarations, and nested CSS rules inside a declaration block are skipped. Each text and CDATA child is read on its own, so a rule split by an XML comment is not read.
- **Corpus.** For every fixture and icon, replacing each color the document has with one it does not have changes exactly the uses `extractColors` reports for it, nothing else moves, and the result still round-trips (§7).
- **Bundle size** (§7): `extractColors` alone is about 11.6 kB minified, 4.6 kB gzipped, `replaceColor` about 13.9 kB and 5.5 kB, most of it `parseColor` with the named color table. A bundle of `parse` alone does not change.

## 13. Paths

The paths module reads, writes and normalizes path data, the value of `d` (v0.4). `parsePath(text)` and `stringifyPath(path)` work on strings (§3, rule 3; B44); normalization converts relative commands to absolute and shorthand commands to full ones (B45). This section records the data model and parsing (B44), how numbers are kept and how path data is written (B43, A23), and normalization (B45).

### Data model

`parsePath(text)` returns an array of `SvgPathSegment`, one plain object per command, discriminated by `type`, the command letter as written:

```ts
parsePath("M10,20l5-5 10 0a5 5 0 015 5Z");
// [
//   { type: "M", x: 10, y: 20 },
//   { type: "l", x: 5, y: -5 },
//   { type: "l", x: 10, y: 0 },
//   { type: "a", rx: 5, ry: 5, rotation: 0, largeArc: false, sweep: true, x: 5, y: 5 },
//   { type: "Z" },
// ]
```

- **Named fields, not value arrays.** The SVG 2 `getPathData()` draft uses `{ type, values: [...] }`; named fields (`x1`, `y1`, `x2`, `y2`, `x`, `y`, `rx`, `ry`, `rotation`) let TypeScript check each command and read like the colors (§12). Each command has its own type, such as `SvgCubicCurveTo` or `SvgArcTo`, with both letters: `"C" | "c"`.
- **Arc flags are booleans**, `largeArc` and `sweep`, written as `0` and `1`. Arc radii are kept as written, including a negative sign, which renderers ignore.
- **One segment per set of arguments.** A letter followed by several sets is the command repeated, and the sets after `M` or `m` are `L` or `l` (see Output format). `Z` and `z` mean the same and keep their case.
- **The path is a plain array.** No wrapper object, so it can be edited, mapped and stored as JSON like the AST (§2).

### Parsing

- **Grammar.** SVG 1.1 and SVG 2 path data: the first command is `M` or `m`; arguments are separated by SVG whitespace, a comma, or both, or by nothing when the next number starts with a sign or `.` (`M0-1`, `l.5.5`); a comma may stand between sets of arguments but not before the first one or after the last one; `Z` takes no arguments; an arc flag is one `0` or `1`, so `a5 5 0 015 5` reads. Numbers follow CSS `<number>` with the scanner of the typed reads (§6): `.5` and `1e3`, but not `5.`, which SVG 1.1 allowed and browsers reject; a number too large to be finite is invalid. The SVG 2 draft's bearing command `B` is not read, as no browser implements it.
- **Empty is valid.** Empty text or whitespace only is an empty path, `[]`, which SVG defines as rendering nothing.
- **Invalid is `undefined`, as a whole.** Browsers draw the commands before an error, but a path cut at the error would lose the rest when written back, so `parsePath` returns `undefined`, as the typed reads do (A21). A function that reads the valid prefix can be added for geometry (B47) if it needs one.
- **Corpus.** Every one of the 35,317 `d` attributes in the fixtures and icon sets parses, reads back from `stringifyPath` unchanged, and is written the same way again (§7). Property-based tests check the same for random paths, and that any valid spelling of a random path, with or without repeated letters, separators and exponents, reads as that path.
- **Bundle size** (§7): `parsePath` alone is about 1.5 kB minified, 0.7 kB gzipped, `stringifyPath` 1.0 kB and 0.5 kB. A bundle of `parse` alone does not change.

### Numbers

- **Read exactly.** Each number is parsed into the JavaScript number nearest to the text, as `Number()` does, and nothing is rounded: `0.1` is read as the double nearest 0.1. Browsers keep path coordinates as 32-bit floats, so a double keeps more than any renderer uses.
- **Written in the shortest form that reads back.** `stringifyPath` writes each number as ECMAScript `Number.prototype.toString` does: the shortest decimal that parses to the same double, such as `0.1`, `-3.5`, `1e-7` or `1e+21`. The exponent forms are valid in the SVG 1.1 and SVG 2 path grammars. `-0` is written as `0`, and `NaN` or an infinity throws a `TypeError`, as in `stringifyColor` (§12). So writing never changes a value, and a path that is read and written again has exactly the numbers it had. Of about 1.55 million numbers in the `d` attributes of the icon corpus, every one is written back with the same value; only the spelling of 3 numbers changes, from `10e-4` to `0.001` and similar.
- **No implicit rounding.** Rounding loses data, and how much is acceptable depends on the use: 2-3 decimal places are enough for a 24×24 icon, not for a map. A precision is therefore never applied by default. Rounding is an explicit step, done with optimization (B49) or as an option of `stringifyPath` when one is needed (A15, B50).
- **Exact sums.** Converting a relative command to an absolute one adds coordinates, and reflecting a control point for a shorthand command computes `2 × current − control`. In doubles this shows binary noise, such as `0.1 + 0.2 = 0.30000000000000004`, for about one sum in five of random decimals. Normalization removes the noise without rounding away data: a result is rounded to the larger number of decimal places of its operands, counted from their shortest form, which is exactly the decimal result. `M0.1 0 l0.2 0` becomes `M0.1 0 L0.3 0`. Doubling does not add decimal places. The tests check the sums against integer arithmetic.

### Output format

`stringifyPath` writes one readable form, whichever way the path was written:

```text
M10,20l5-5 10 0h10 .5Z   →   M10 20 l5 -5 l10 0 h10 h0.5 Z
```

- **Commands are kept as written.** Absolute and relative letters, shorthand commands (`H`, `V`, `S`, `T`) and the case of `Z` stay as they are; converting them is normalization (B45), as converting color notations is (§12).
- **Every segment has its letter.** A command letter followed by several sets of arguments is the same command repeated, and numbers after `M` or `m` are an implicit `L` or `l`. Each set is written with its own letter, which is what it means: `M0 0 10 10` is written `M0 0 L10 10`. Repeated letters are a lexical detail, like quote style in XML, so the tree-level round trip (A6) holds: `parsePath(stringifyPath(path))` equals `path` for any path from `parsePath`, and writing it again gives the same text.
- **One separator.** The letter is followed directly by its first number, numbers are separated by one space, segments by one space, and there is no space at the start or the end: `M10 20 L30 40 A5 5 0 0 1 50 60 Z`. A negative number or one that starts with `.` is still separated by a space, leading zeros are written (`0.5`), and arc flags are written as `0` and `1`. An empty path is `""`.
- **Compact output is optimization.** The shortest form, without spaces before `-` or `.`, without repeated letters, with joined arc flags (`a5 5 0 0150 60`), and choosing relative or absolute per segment, saves bytes but is harder to read and to compare in a diff. `minifyPath` writes it, and `roundPath` rounds, with the optimization passes (§16).

Most paths in the icon corpus are already close to this form: Tabler Icons writes `M6 8l5 8`, which becomes `M6 8 l5 8`. Over the whole corpus the output is about 25% longer than the input, mostly from the separators and repeated letters that minified icons such as Simple Icons leave out.

### Normalization

`normalizePath(path)` converts segments to one form, so that paths drawn the same way are written the same way (B45), as `normalizeColor` does for colors (§12):

```ts
stringifyPath(normalizePath(parsePath("M10 20 h5 v5 s5 5 10 0 t10 0 z")!));
// "M10 20 L15 20 L15 25 C15 25 20 30 25 25 Q25 25 35 25 Z"
```

- **Absolute full commands only.** The result has `M`, `L`, `C`, `Q`, `A` and `Z`, typed as `SvgNormalizedPathSegment`. Relative commands are made absolute from the current point; a first `m` starts at the origin, and after `Z` the current point is the start of the subpath. `H` and `V` become `L`; `S` and `T` become `C` and `Q` with the control point reflected from the previous `C` or `S`, or `Q` or `T`, and the current point after any other command, as SVG defines it. `z` is written `Z`.
- **Arcs are kept as arcs.** Radii, rotation and flags stay as written, including a negative radius or a zero one, which draws a line. Converting arcs to curves changes the geometry and is not normalization.
- **Numbers.** Absolute numbers are copied as they are, and computed ones are exact decimal sums (see Numbers): over the corpus, plain double sums show noise in 8,954 of the 35,317 paths, and the exact sums differ from them by at most 5 × 10⁻¹⁴ of the value. Numbers are not checked; `stringifyPath` throws for one that is not finite.
- **Idempotent and new.** A normalized path normalizes to itself, and the result is a new array of new segments. The first segment must be `M` or `m` and every type known, or a `TypeError` is thrown, as in `stringifyPath`. Every path in the corpus normalizes, and the result reads back from `stringifyPath` unchanged.
- **Values only, for now.** `normalizePath` works on segments (§3, rule 3). Normalizing every `d` in a document is `parsePath`, `normalizePath` and `stringifyPath` over the elements; a helper for that can come with the optimization passes (B49).
- **Bundle size** (§7): `normalizePath` alone is about 1.7 kB minified, 0.7 kB gzipped.

## 14. Geometry

The geometry module measures path data (v0.5). It works on path segments, not on elements (§3, rule 3): `getPathBounds(parsePath(d)!)`. This section records how bounds are measured (B58, A24; B47) and how length is measured (B59, A25).

### Bounds

`getPathBounds(path)` returns an `SvgBounds`, `{ x, y, width, height }` like `SvgViewBox` (§6), or `undefined` for an empty path:

```ts
getPathBounds(parsePath("M0 0 C0 -10 10 -10 10 0")!);
// { x: 0, y: -7.5, width: 10, height: 7.5 }
```

- **Exact, not the control points.** A curve counts up to the points where it turns on each axis, the roots of its derivative, and an arc up to the extremes of its ellipse that lie on it. This is what `getBBox()` returns in browsers, and what layout needs; the box of the control points is larger for most curves.
- **Arcs as SVG draws them.** An arc is converted to its center form as SVG 2 appendix B.2.4 defines it: negative radii are used as positive, radii too small to reach the end point are scaled up, and an arc with a zero radius is a straight line. An extreme counts only strictly inside the arc, since an end point is already known exactly.
- **Only what is drawn.** A moveto that no command follows draws nothing and is left out; a path that draws nothing, such as `M10 20`, has zero-size bounds at its last point, as in browsers. Segments of zero length count: the path passes through their point.
- **Browsers differ on degenerate paths.** In Chromium and Firefox, `getBBox()` leaves a moveto at the end of a path out of a path of lines but counts it in a path with curves, and counts segments of zero length in Chromium for lines only and in Firefox not at all. svg-model follows the geometry rather than these engine details, and the browser tests leave such paths out.
- **Not included:** the stroke, markers and `transform`. A stroke depends on width, joins, caps and the miter limit. Bounds of a transformed path are the bounds of `transformPath`'s result (§15), not the transformed box.
- **The center is the middle of the bounds.** `{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }`; a function for it would only wrap one line, as for distinct colors (§12).
- **Numbers are not rounded.** End points come from `normalizePath` and are exact decimals (§13); extremes are computed in doubles and keep their rounding error, about 10⁻¹⁵ of the value. Rounding is left to the caller, as everywhere (A23).
- **Tests.** Unit tests cover each command and the cases above; property tests compare 500 random paths per run with `getBBox()` in Chromium, Firefox and WebKit to within 0.5% of the path's size, which allows for 32-bit floats and for browsers drawing arcs as cubic curves: Chromium is off by up to about 0.1% on thin ellipses, where svg-model matches 10⁶ points sampled along the arc, while a missed extreme is off by far more. Arcs in these paths have radii within a factor of 10. Every path in the corpus has finite bounds that contain the end point of each segment.
- **Bundle size** (§7): `getPathBounds` alone is about 4.1 kB minified, 1.8 kB gzipped, including `normalizePath`.

### Length

`getPathLength(path)` returns the length of path data, the sum of the lengths of the segments it draws, as `getTotalLength()` measures it:

```ts
getPathLength(parsePath("M0 0 L3 4 Z")!); // 10
```

- **The true curves.** Lines and circular arcs are measured exactly. Curves and elliptical arcs have no closed form, so their speed, the length of the derivative, is integrated with an adaptive 8-point Gauss-Legendre rule to a relative error below 10⁻¹⁰; on the cases with a known length, a parabola and an ellipse, the result is within 10⁻¹⁵. Arcs follow SVG as for bounds: radii scaled up when too small, a zero radius as a line, an arc to its start as nothing.
- **Narrow dips.** Where a curve nearly stops and turns back, its speed dips to almost zero over a tiny parameter range, and the halving quadrature can agree with itself while missing the dip; property tests found such a curve off by 4 × 10⁻⁹. The parameter of the smallest speed is found in closed form for a quadratic curve and as a root of a cubic for a cubic one, and the interval is split around it on a grid that grows by a factor of 4 from the width of the dip. Every interval is then far from the dip on its own scale, and the quadrature converges.
- **What counts.** A moveto adds nothing, `Z` adds the line back to the start of the subpath, and an empty path or one of movetos only has length 0, as in browsers. The `pathLength` attribute scales dash offsets and does not change the length, as it does not change `getTotalLength()`.
- **Browsers are less exact.** Chromium and Firefox draw arcs as cubic curves and measure them about 0.014% longer for a circle and up to about 0.04% for a thin ellipse, and measure small curves with a fixed tolerance, such as 2.5 × 10⁻⁵ relative for a curve of length 1.5 in Firefox. Lines are exact in both. Firefox measures a curve whose control points lie on the line through its end points as that line, so `M0 0 C0 10 0 0 0 1` has length 1 and `M0 0 Q0 10 0 0` length 0, and a curve whose control points are off that line by less than about 0.03, whatever its size, up to a third too short: `M0 0 Q-1000 0.001 1000 0` has length 1130 instead of 1667. svg-model follows the geometry.
- **No precision option and no rounding.** The tolerance is fixed: a length is cheap at this precision, so a lower one would not save enough to need an option (A15), and the result is not rounded (A23).
- **Tests.** Unit tests compare with known lengths and with polylines of 2 × 10⁷ pieces near cusps; property tests compare random paths with polylines of 20,000 pieces per segment, which are shorter than the curve, and 500 random paths per run with `getTotalLength()` in Chromium, Firefox and WebKit to within 0.1%, leaving out paths with a curve whose control points are within 0.05 of a line. 30,000 random paths found no further error. In the corpus, every length lies between the polyline through the end points and, for paths without arcs, the control polygons.
- **Bundle size** (§7): `getPathLength` alone is about 5.0 kB minified, 2.3 kB gzipped, including `normalizePath`.

## 15. Transforms

The transforms module reads, writes and composes the values of `transform`, `gradientTransform` and `patternTransform` (v0.6). Like the paths module, it works on strings and plain objects, not on elements (§3, rule 3): `parseTransform(el.attributes.transform)`. This section records the matrix model and the grammar (B61, A26; B48), and how path data, arcs included, is transformed (B61, A27; B62).

### Matrix model

`SvgMatrix` is a plain object `{ a, b, c, d, e, f }`, the six values of `matrix(a b c d e f)` under the names `DOMMatrix` and `SVGMatrix` use. It maps a point `(x, y)` to `(a·x + c·y + e, b·x + d·y + f)`:

```ts
getTransformMatrix(parseTransform("translate(10 20) scale(2)")!);
// { a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }
```

- **2D only.** SVG transforms are 2D affine maps, and six numbers are all such a map needs. `DOMMatrix` is not a plain object (A4) and does not exist in Node.js (A5).
- **Written left to right, applied right to left.** A list is the product of its functions in the order written, so the last one applies to a point first, as SVG defines it: `translate(10 20) scale(2)` scales, then translates. `multiplyMatrix(m, n)` returns `m × n`, which applies `n` first, as `DOMMatrix.multiply` does.
- **Functions.** `getTransformMatrix(list)`, `multiplyMatrix(m, n)`, `invertMatrix(m)`, which returns `undefined` when the determinant is 0 or not finite, and `transformPoint(m, point)` with an `SvgPoint`, `{ x, y }`. There is no exported identity: an exported object can be mutated by any caller, which is shared state (§4), and `getTransformMatrix([])` returns a new one. Writing a matrix is `stringifyTransform([{ type: "matrix", ...m }])`; a function for it would only wrap one line, as for the center of bounds (§14).
- **Exact right angles.** Angles are reduced to one turn in degrees, where `%` is exact, before they are converted to radians, and multiples of 90° give exact sines and cosines, 0 and ±1; for skews, multiples of 45° give exact tangents. Otherwise `rotate(90)` would leave noise, since `Math.cos(Math.PI / 2)` is 6 × 10⁻¹⁷. A skew by 90° keeps the tangent of the double nearest π/2, about 1.6 × 10¹⁶, as browsers compute it, rather than an infinity. Other values are computed in doubles and not rounded (A23), and `-0` is written as `0`.
- **Only the list.** `transform-origin`, `transform-box`, the transforms of ancestors, `viewBox` and nested `svg` elements move an element too, but they are not part of the value, so they are not applied, as the colors module does not resolve inheritance (§12). The matrix from the root to an element (the CTM) can be built later on top of these functions.

### Grammar

`parseTransform(text)` returns an array of `SvgTransformFunction`, one plain object per function, discriminated by `type`, the function name, or `undefined` if the text is not a transform list:

```ts
parseTransform("translate(10,20) rotate(45 5 5)");
// [
//   { type: "translate", x: 10, y: 20 },
//   { type: "rotate", angle: 45, cx: 5, cy: 5 },
// ]
```

- **SVG 1.1, as browsers apply it.** SVG 2 gives the `transform` attribute the syntax of the CSS `transform` property, extended by the SVG 1.1 one, but Chromium, Firefox and WebKit apply only the SVG 1.1 syntax in the attributes: `rotate(45deg)`, `translate(10px)`, `translateX(10)`, `skew(10)`, `none` and `ROTATE(45)` are ignored there as a whole, and work only in `style`. `parseTransform` reads what browsers draw, so a list it reads is never a transform browsers leave out, and baking one into path data (B62) never changes the picture.
- **Functions.** `matrix(a b c d e f)`, `translate(x [y])`, `scale(x [y])`, `rotate(angle [cx cy])`, `skewX(angle)` and `skewY(angle)`, each its own type (`SvgTranslateFunction`, …). Names are case-sensitive. Every argument is a plain number: lengths in user units, angles in degrees.
- **Separators.** Arguments are separated by whitespace, a comma, or both, or by nothing when the next number starts with a sign or `.` (`translate(-10-20)`, `translate(1.5.5)`); functions by whitespace, one comma, or nothing (`translate(10)scale(2)`). Whitespace may stand before `(` and inside the parentheses. A comma must stand between two arguments or two functions, not at the start or the end. The SVG 1.1 grammar allows several commas between functions, which only Firefox reads; Chromium and WebKit do not, and neither does svg-model.
- **Numbers** follow CSS `<number>`, with the scanner of the typed reads and of path data (§6, §13): `.5` and `1e3`, but not `5.`, which browsers reject too; a number too large to be finite is invalid.
- **Optional arguments are kept as written.** `translate(10)` has no `y` and `rotate(45)` no center, so a list writes back as it was read. The defaults, a `y` of 0 for `translate`, `y = x` for `scale` and the origin for `rotate`, are applied when composing.
- **Empty and invalid.** Empty text or whitespace only is an empty list, the identity, as SVG 1.1 defines it. An invalid list is `undefined` as a whole, as for path data (A21); browsers ignore an invalid `transform` as a whole too.
- **The CSS property is not read.** `transform` in `style` uses the CSS syntax, with units, more functions and `none`, and percentages that need the reference box of `transform-box`. Reading it is a separate function with its own types, added when it is needed.

### Output format

`stringifyTransform(list)` writes functions separated by one space and their arguments separated by one space:

```text
translate(10,20)rotate(45,5,5)   →   translate(10 20) rotate(45 5 5)
```

- **One separator.** As in path data (§13), one space separates arguments and functions, with no space at the start, the end or around the parentheses. Optional arguments are written when they are given; `rotate` with only one of `cx` and `cy` throws a `TypeError`.
- **Numbers** are written in their shortest form, `-0` as `0`, and `NaN` or an infinity throws a `TypeError`, as in `stringifyPath` (§13). An unknown `type` or a missing argument throws too.
- **Round trip.** `parseTransform(stringifyTransform(list))` equals `list` for any list from `parseTransform`, and writing it again gives the same text. An empty list is `""`.
- **No decomposition.** Writing a matrix as shorter functions, such as `translate(10)` for `matrix(1 0 0 1 10 0)`, is optimization: `minifyTransform` does it (§16).

### Tests and size

- **Browsers.** The tests check in Chromium, Firefox and WebKit that browsers ignore every list `parseTransform` rejects, that 300 random lists per run, written with random separators and spacing, have as many functions in `transform.baseVal` as `parseTransform` reads, and that `getCTM()` gives the matrix of `getTransformMatrix` for 500 random lists per run, to within 10⁻⁴ of the largest value of the matrix or the arguments, angles included, as browsers compute in 32-bit floats in places, plus four times the change that rounding the arguments to 32-bit floats makes to the matrix: WebKit keeps them so, and the error of an angle grows with the center of the rotation and the matrices before it, to 0.21 in `e` for `matrix(-0.15 782.27 772.49 999.97 -337.67 -999.89) rotate(-719.9 -627.48 0.16)`; and plus four times 2⁻²⁴ of the product of the absolute matrices, with a rotation about a center as three matrices, which bounds the rounding of a product in 32-bit floats: Firefox is off by 0.2 in `e` for `translate(-999.86 999.97) matrix(-381.07 248.08 -977.23 746.64 -72.72 476.44) skewY(44.6) rotate(-0.4 999.84 986.53)`. The tolerance is as tight as without these two terms for nearly all lists. Lists with a function without an inverse are left out of that comparison: Firefox gives the identity for them, since an element with such a transform is not rendered.
- **Properties.** Any valid spelling of a random list reads as that list; the matrix of a list maps a point as its functions do one by one; a matrix times its inverse is the identity.
- **Corpus.** Every transform list in the fixtures and icon sets parses, reads back from `stringifyTransform` unchanged and has a finite matrix. The corpus has only 6 of them, all `matrix`, from Inkscape and Illustrator, so the browser tests carry the grammar.
- **Bundle size** (§7): `parseTransform` alone is about 1.4 kB minified, 0.7 kB gzipped, `stringifyTransform` 1.0 kB and 0.5 kB, `getTransformMatrix` 1.0 kB and 0.6 kB.

### Transforming path data

`transformPath(path, matrix)` returns the path data drawn through the matrix, as if the path had it as its `transform` (B62):

```ts
stringifyPath(
  transformPath(parsePath("M0 0 h10 a5 5 0 0 1 0 10")!, {
    a: 0,
    b: 1,
    c: -1,
    d: 0,
    e: 0,
    f: 0,
  }),
);
// "M0 0 L0 10 A5 5 0 0 1 -10 10"
```

- **Normalized.** Relative commands and `H` and `V` cannot keep their form under a rotation, so the path is normalized first (§13) and the result is `SvgNormalizedPathSegment[]`. Lines and Bézier curves map exactly by mapping their end and control points.
- **Arcs stay arcs (A27).** An affine map turns an ellipse into an ellipse, so an arc maps to an arc exactly; converting it to curves would change the geometry (§13). The new radii and rotation are the singular values and the direction of the matrix's linear part applied to the axes of the ellipse. `largeArc` is kept, since the map keeps the share of the ellipse an arc covers, and `sweep` flips when the determinant is negative, since a reflection reverses the direction.
- **Exact for similarities.** When the linear part is a rotation with a uniform scale (`a = d, b = −c`), the radii are multiplied by the scale and its angle is added to the rotation; mirrored (`a = −d, b = c`), the axes are reflected, so the rotation becomes the angle minus the rotation. The angle is that of `(a, b)`, exact for right angles, and the rotation is reduced to one turn. A translation keeps radii, rotation and flags as written, a zero or negative radius too.
- **Other matrices.** When the images of the two semi-axes are still perpendicular, as for a scale of an ellipse aligned with the axes, they are the new semi-axes: each radius stays with its axis, and the rotation is the direction of the image of the x axis, so `scale(3 1)` turns `A10 5 90` into `A10 15 90`. Otherwise a closed-form 2×2 singular value decomposition in doubles gives the larger radius as `rx`, the smaller one as `|det| / rx`, which keeps its precision on thin ellipses, and the rotation in degrees in [0, 180). Equal radii get a rotation of 0, whatever the matrix.
- **Radii are not corrected.** SVG scales radii too small to reach the end point up uniformly until the ellipse passes through both ends (SVG 2 appendix B.2.5). An affine map keeps midpoints and ratios along a line, so a renderer scales the transformed radii up to the image of the corrected ellipse, and the radii are transformed as written, made positive. An arc with a zero radius is a line and becomes `L`.
- **Singular matrices.** With a determinant of 0, the path collapses onto a line or a point. Lines and curves map as above, and an arc becomes `L` segments to its extremes along that line and to its end point, which is its exact image. Browsers do not render an element whose transform is singular, so the result drawn without the transform is a different picture; baking transforms into paths (v0.7) has to skip such matrices.
- **Numbers.** Points are mapped in doubles and not rounded (A23). A translation alone adds coordinates with the exact decimal sums of normalization (§13), so `translate(0.1)` moves `M0.2 0` to `M0.3 0`.
- **Measuring.** Bounds and length of a transformed path are those of the result (§14).
- **Tests.** Unit tests cover each command, similarities, scales, the general case and singular matrices. Property tests draw random paths through random matrices that squeeze shapes by at most a factor of 10: points sampled along the path and mapped lie on the result, on the curve at the same parameter or on the arc's ellipse between its ends; the result has the bounds of the mapped points; a similarity scales the length by its scale; and the inverse matrix gives the path back. In Chromium, Firefox and WebKit, `isPointInStroke()` finds the mapped points on the result drawn with a stroke of 2% of its largest coordinate, for 300 random paths per run: Firefox and WebKit test a point against a curve drawn as a few lines, off by 0.23% of that coordinate on a path the tests found, while a wrongly mapped point is off by far more. Every path in the corpus, drawn through a matrix that skews, has the mapped end points and finite bounds that contain them, and the inverse gives them back.
- **Bundle size** (§7): `transformPath` alone is about 5.6 kB minified, 2.5 kB gzipped, including `normalizePath` and `getTransformMatrix`.

### Module

The `transforms` folder holds `parseTransform`, `stringifyTransform`, the transform types and the matrix functions, and uses only `shared`, for the number scanner. `transformPath` lives in `geometry`, next to the center form of arcs it needs, so `geometry` uses `transforms` too (§3).

## 16. Optimization

The optimization passes make path data and documents smaller without changing how they render (v0.7). This section records which passes exist, what counts as safe and how precision is chosen (B64, A29); path data (B49) and the document passes (B65) follow it.

### Separate functions

Each pass is its own exported function; there is no `optimize(document, options)` and no plugin list (A29):

```ts
const path = parsePath(element.attributes.d)!;
element.attributes.d = minifyPath(roundPath(path, 2));
removeComments(document);
```

- **Tree-shaking.** A bundle gets only the passes it imports (§4). A single `optimize` with flags would pull in every pass, as a preset does.
- **No options (A15).** Each function takes only its data. The number of decimal places of `roundPath` is data: there is no default it could fall back to (A23).
- **Values and documents.** Passes on path data and transform lists work on values, not on elements (§3, rule 3), and return new values, as `normalizePath` does. Passes on documents mutate the tree in place and return `void` (A17).
- **No preset yet.** Which passes are safe to run together by default is a decision of its own, made after the comparison with SVGO on the corpus (B65). A function that runs such a preset can be added on top of the passes later without a breaking change.

### What is safe

A pass is **safe** when the file, shown on its own, as in `<img>` or a CSS `background-image`, draws the same picture before and after it, except for the rounding the caller asked for. Showing a file on its own is what optimization is for; the stricter rule, that nothing changes in any context, would leave almost nothing to remove, because a page can style the inline SVG by class, script it, or link to its elements by `id`.

- **Context passes are separate.** Passes that are safe on their own but can break a page that uses the file, such as removing `<metadata>`, editor data or unused `id` attributes, are named for what they remove and say in their TSDoc what they can break. They will never be part of a default preset.
- **When unsure, do nothing.** A pass that cannot tell whether a change is safe leaves the element alone rather than guess, as the colors module leaves selectors unresolved (A22). In particular, a pass that depends on which styles apply skips any document with a `<style>` element that may set them, since selectors are not matched (§12), and passes that change the tree skip `<script>`, event handler attributes and `xml:space="preserve"` content.
- **Checked by pixels.** Browser tests draw documents before and after the passes as images to a 128×128 canvas in Chromium, Firefox and WebKit and compare the pixels (see Checked by pixels below). Unit and property tests check each pass as for the other modules.

### Precision

Rounding stays explicit (A23): the caller gives the number of decimal places, as `floatPrecision` does in SVGO.

- **Decimal places, not significant digits.** Coordinates in one drawing share one scale, so the same absolute error is what matters everywhere in it; significant digits would keep `0.5` to a millionth and move `1000.5` by a unit.
- **No accumulated error.** `roundPath` rounds the absolute position of every point, end and control points alike, and writes relative commands as exact decimal differences of the rounded positions (§13). Rounding relative numbers on their own would add up: a hundred `l0.004` rounded to two decimals move the end of the path by 0.4.
- **Arcs.** Radii are rounded to the same places, except where that would change the shape: a radius that would become 0, which draws a line, and radii too small to reach the end point, which renderers scale up so that only their ratio counts, are kept as written. The rotation is kept, since an error in degrees moves a point by the radius times that error, not by a fixed amount, and the flags are not numbers. An arc whose end point would round onto its start, which draws nothing, ends one unit away instead.
- **Shortest form.** A rounded number is written in its shortest form, as everywhere (§13), so `1.50` is `1.5`.
- **Precision from the drawing.** `getPathPrecision(viewBox, matrix)` returns the fewest decimal places that keep every point of a path within 10⁻⁴ of the larger side of the `viewBox`, as seen through `matrix`, the map from the coordinates of the element to those of the root: one and a half units of the last place, the most `roundPath` moves a point, times the largest stretch of the matrix, its larger singular value, must not exceed that. This gives 3 places for a 24×24 icon at scale 1, where 2 would move a reflected control point by up to 0.015, and 4 inside `scale(10)`; a drawing shown 2000 px wide moves by at most 0.2 px. A matrix that stretches nothing, such as `scale(0)`, draws nothing and gives `undefined`. The caller still passes the result to `roundPath`, so rounding is never implicit.

### Passes in v0.7

**Path data** (B49): `roundPath` and `minifyPath`, described below.

**Documents** (B65), safe:

- `removeComments`, `minifyColors`, `minifyPaths` and `minifyTransforms`, described under Documents below.
- `applyTransforms`, applying the `transform` of a `<path>` to its path data, described under Documents below.

- `roundPaths`, described under Documents below too.

- `removeUnusedNamespaces`, described under Context passes below, since it is the step after them.

**Documents**, context passes: `removeMetadata`, `removeEditorData` and `removeUnusedIds`, described under Context passes below.

### Path data

`roundPath(path, decimals)` and `minifyPath(path)` are the path passes (B49). They work on segments, as `normalizePath` does (§13), and are meant to run one after the other:

```ts
minifyPath(roundPath(parsePath("M10.004 20 L10.004 30.5 L20 30.5")!, 2));
// "m10 20v10.5h10"
```

- **`roundPath`** returns a new path with the same commands, rounded as described under Precision: every point a segment writes is within half a unit of the last place of where it was. The control point that `S` or `T` reflects is computed from two rounded points and is within one and a half units, and an arc kept from collapsing ends one unit away. A rounded path rounds to itself. Places are an integer from 0 to 100, as `toFixed` takes, or a `RangeError` is thrown.
- **`minifyPath`** writes the shortest path data of the same path. Each segment may be written absolute or relative, `L` as `H` or `V` along an axis, and `C` or `Q` as `S` or `T` where its first control point is exactly the one they imply. A letter is left out where the previous one implies it, `L` after `M` and `l` after `m` included. Numbers lose a leading zero (`.5`) and take an exponent where that is shorter (`1e-5`), unless the plain form saves a space: `1.5.0002` rather than `1.5 2e-4`. There is no space before `-`, before a second `.` after a number with a point, or after an arc flag, as both grammars allow (§13): `a5 5 0 0110 0`. Of two forms that are as long, the relative one is chosen, the first `m` included: the bytes are the same, and relative numbers repeat more, so gzip makes them shorter, by 0.3 to 1.2 percentage points over the absolute ones on the corpora.
- **The whole path, not segment by segment.** The choice of one segment changes the next one only through the letter it can leave out and through what it ends with, a letter, a flag, a number with a point or another number. `minifyPath` keeps the shortest text for each of these states, segment by segment, so the result is the shortest these forms allow; choosing each segment on its own leaves letters in that a relative moveto would have implied.
- **No number changes.** A relative form is used only where adding its numbers back to the current point gives exactly the same numbers, with the exact sums of normalization (§13), and `S` and `T` only where the implied control point is exactly the written one. So `parsePath` of the result normalizes to what the path normalizes to, for decimals and for any double; the tests check both, and that a minified path minifies to itself. `-0` is written as `0`.
- **Not removed:** segments of zero length, which draw a dot with a round or square line cap, and a line back to the start before `Z`, which changes the line join there.
- **Corpus.** Over the 35,317 `d` attributes of the fixtures and icon sets, 6.88 million characters as written, `stringifyPath` writes 8.57 million, `minifyPath` 6.58 million, 4.4% less than as written, since most icons were already minified by SVGO, and no path is longer than it was written. After `roundPath` to 3 places they are 6.42 million, and to 2 places 5.48 million, 20% less. Every path, minified as it is and after rounding to 2 places, reads back as the same path.
- **Bundle size** (§7): `roundPath` alone is about 2.1 kB minified, 1.1 kB gzipped, `minifyPath` 4.4 kB and 1.8 kB, including `normalizePath`. A bundle of `parse` alone does not change.

### Documents

The first document passes rewrite values in place and never add, remove or move an element. Each takes a document or an element, the element itself included, mutates it and returns `void` (A17):

```ts
removeComments(document);
minifyColors(document);
minifyPaths(document);
minifyTransforms(document);
```

- **`removeComments`** removes every comment except those that start with `!`, such as `<!--! license -->`, which JavaScript and CSS minifiers keep too. Texts that a removed comment stood between are joined into one, as `parse` would read the output, so the result round-trips. Text in `<style>` and `<script>` reads the same, since an XML comment is not part of it.
- **`minifyColors`** writes each color where `extractColors` finds it (§12), `<style>` declarations included, since only the value changes, as `minifyColor(color)` gives it, when that is shorter than the color as written. `minifyColor` returns the shorter of the hex form of the normalized color and a named color with that value, such as `red` for `#ff0000` and `#000` for `black`, or `undefined` for `currentColor` and a color with an alpha other than 1: `#rgba`, `#rrggbbaa`, `transparent` and `rebeccapurple` are CSS Color 3 and 4, which SVG 1.1 renderers do not read, so they are never written either. Channels are rounded as CSS renders them (§12), so `rgb(127.5, 0, 0)` becomes `maroon`; an `hsl()` color whose channel falls half-way may be one step off in one engine, which normalization allows for.
- **`minifyPaths`** writes the `d` of every `<path>`, `<glyph>` and `<missing-glyph>` with `minifyPath` when that is shorter, so every path draws exactly as it did. Path data that does not parse, prefixed elements such as `<svg:path>` and other attributes with path data, such as `path` on `<animateMotion>`, are left as they are.
- **`minifyTransforms`** writes every `transform`, `gradientTransform` and `patternTransform` with `minifyTransform(functions)` when that is shorter, and removes a list that does nothing. `minifyTransform` drops functions that do nothing and optional arguments with their default value, then writes whichever is shortest of that list, one function, a translation and a scale, or `matrix(…)`, among those whose matrix is exactly the same: `translate(10-5)` for `matrix(1, 0, 0, 1, 10, -5)`, `scale(2)` for `translate(0, 0) scale(2, 2)`. Functions are written without a space between them, and numbers without a leading zero, with an exponent where that is shorter, and without a space before `-` or a second `.`.
- **`roundPaths(document)`** rounds the `d` of every `<path>` to the places `getPathPrecision` gives for it and writes it with `minifyPath` when that is shorter. The drawing is the `viewBox` of the root `<svg>`, or its `width` and `height` in pixels; without either, nothing is rounded. The matrix of a path is the product of the `transform` of its ancestors and its own, built while walking down from the root, which is all the matrix from the root to an element (§15) needs where nothing else moves it.
- **Where the matrix is unknown, nothing is rounded.** A path is left alone inside any element but `<g>`, `<a>` and `<switch>`: `<defs>`, `<symbol>`, `<marker>`, `<pattern>`, `<clipPath>` and `<mask>` draw their children elsewhere or at another scale, `objectBoundingBox` units among them, and a nested `<svg>` has a `viewBox` of its own. So is a path that an `href` links to, or whose ancestor one links to, since `<use>` may draw it again at any scale; a path in or under an element with a `transform` that does not parse, a `style` that sets `transform`, `scale`, `rotate`, `translate`, `zoom` or an `offset-*` property, or an `<animateTransform>` or `<animateMotion>` child; and every path of a document with a `<script>` or a `<style>` whose text mentions one of these properties.
- **`applyTransforms(document)`** draws the path data of each `<path>` with a `transform` through its matrix with `transformPath` (§15), writes it with `minifyPath` and removes the attribute, when that is shorter than the two were: usually for a translation or a scale, rarely for a rotation, whose sines are long. A transform scales the stroke and places paint servers, markers, clips, masks and filters in the coordinates of the path, so a path is left alone when anything depends on them: a stroke or markers, set on it or inherited, a fill with `url(…)`, set or inherited, `clip-path`, `mask`, `filter` or `vector-effect` on it, a child other than `<title>`, `<desc>` and `<metadata>`, such as an animation, a `style` that moves it, an `href` that links to it or an ancestor, since `<use>` may give it a stroke, or an ancestor other than `<g>`, `<a>` and `<switch>`. So is a path with a matrix without an inverse, which draws nothing while the collapsed path would draw a line, and every path of a document with a `<script>`, or a `<style>` that mentions any of these properties or `url(`. Inherited values are read from the `style` attribute and the presentation attributes of the path and its ancestors, the nearest first, skipping `inherit`.
- **Linked gradients and patterns.** A gradient or pattern with `href` or `xlink:href` takes the `gradientTransform` or `patternTransform` of the element it links to when it has none of its own, so an identity there is kept, written `scale(1)`, rather than removed.
- **Corpus.** No path in the fixtures and icon sets has a `transform` of its own, so `applyTransforms` changes nothing there and is checked by its unit tests and the pixel comparison in browsers. Every fixture and icon, after `roundPaths`, round-trips, and in a document without transforms, no point of a path moves by more than 10⁻⁴ of the larger side of the `viewBox`. With it, the fixtures are 9.1% shorter and Simple Icons, written with 4 places in a 24×24 `viewBox`, 4.7%; Bootstrap Icons and Tabler Icons already have the places it keeps. Every fixture and icon, after the four other passes, is no longer than it was, round-trips, keeps only `<!--! … -->` comments and has the same elements with the same normalized paths, transform matrices and colors. Most of the saving is path data, since the icon sets are already minified: the passes make the fixtures 6.1% shorter, Tabler Icons 5.2%, Bootstrap Icons 3.4% and Simple Icons 1.5%.
- **Bundle size** (§7): `removeComments` alone is about 0.6 kB minified, 0.3 kB gzipped, `minifyPaths` 6.4 kB and 2.6 kB, `minifyTransforms` 5.1 kB and 2.2 kB, `minifyColor` 5.4 kB and 2.5 kB, `minifyColors` 14.1 kB and 5.5 kB, most of it the color scanner and the named color table, `getPathPrecision` 0.3 kB and 0.3 kB, `applyTransforms` 15.7 kB and 6.1 kB, most of it `transformPath` and `minifyPath`, and `roundPaths` 15.9 kB and 6.1 kB, the sum of the path functions, the transform functions, `parseStyle` and the reads of `viewBox` and lengths it uses. A bundle of `parse` alone does not change.

### Context passes

Three passes remove data that draws nothing but that someone else may read: a page that styles or scripts the file by id, a link to `file.svg#id`, or an editor that opens the file again. They take a document or an element and mutate it like the other document passes; pass the document, since a reference or namespace declaration outside an element passed in is not seen.

```ts
removeMetadata(document);
removeEditorData(document);
removeUnusedIds(document);
removeUnusedNamespaces(document);
```

- **`removeMetadata`** removes every `<metadata>` element, where editors write the license, author and title as RDF. `<title>` and `<desc>` stay: screen readers use them.
- **`removeEditorData`** removes the elements and attributes in the namespaces of Inkscape, Sodipodi, Adobe Illustrator and its extensions, Sketch and Serif (Affinity), and their declarations. A namespace is recognized by its URI, whatever its prefix, following the declarations in scope, so a prefix declared again for another URI below is kept. A prefix that a `<style>` may select by, as `[inkscape\:label]` or `inkscape|label`, is kept. Reopening the file in the editor then loses layers, guides and the like.
- **`removeUnusedIds`** removes the `id` attributes nothing in the document refers to. An id counts as used when an `href` or `xlink:href` links to it, a `url(#…)` in any attribute or `<style>` names it, a `<style>` contains it as `#id`, as a selector or anything else, an animation's `begin` or `end` waits for it, or an ARIA relation, or an HTML attribute such as `for` inside `<foreignObject>`, lists it. It keeps the ids of `<view>` and `<symbol>`, which are only there for links from outside, and ids with anything but ASCII letters, digits, `_` and `-`, which a reference may write escaped or encoded, such as `#a\.b` in CSS. A document with a `<script>`, an event handler attribute, or a style sheet it imports with `@import` or links with `<?xml-stylesheet?>` keeps every id, since those may refer to any of them.
- **`removeUnusedNamespaces`** is not a context pass: it removes the `xmlns:prefix` declarations that no element or attribute name in their scope uses, such as the `xmlns:rdf` and `xmlns:dc` that `removeMetadata` leaves behind, and an unused `xmlns:svg`. A declaration nobody uses draws nothing and changes nothing anyone reads. The default namespace, `xmlns`, stays.
- **Texts are joined** where a removed element stood between two, as for comments, so the output round-trips.
- **Corpus.** Every fixture and icon, after the context passes and `removeUnusedNamespaces`, round-trips, and every `href` and `url(#…)` that found an element still finds it. The icon sets have no metadata, editor data or unused ids; the fixtures are 28.2% shorter after all passes, against 10.4% after the safe ones, mostly from the metadata and editor data of the Inkscape files.
- **Bundle size** (§7): `removeMetadata` alone is about 0.6 kB minified, 0.3 kB gzipped, `removeEditorData` 2.1 kB and 0.9 kB, `removeUnusedIds` 1.7 kB and 0.8 kB, `removeUnusedNamespaces` 0.7 kB and 0.4 kB.

### Checked by pixels

`test/render.test.ts` runs in the browser projects only. It draws each document as an image, from a `Blob` URL, to a 128×128 canvas, before and after every pass, safe and context ones, and compares the two (B65):

- **The measure.** The largest difference of one channel, averaged over blocks of 4×4 pixels, must stay within 32 of 255, an eighth of the range. Single pixels are a poor measure: browsers compute the coverage of a pixel from a few rows of samples, so an edge that moves by a hundredth of a pixel across a row of samples changes a line of pixels by up to a quarter, as rounding to `getPathPrecision` does. Averaged over a block, that stays below 16 on the corpus; rounding ten times coarser goes over 32 in one file of twenty, and a hundred times coarser in one of six, up to 236.
- **The corpus.** Every fixture and every 20th icon of each set, about 600 files, drawn in up to 7 seconds per browser. The passes that change no number, such as `minifyPaths`, draw exactly the same pixels; all the difference comes from rounding. Files with `<foreignObject>` are left out: Chromium does not let a canvas be read after drawing such an image.
- **Random documents.** No path in the corpus has a `transform` of its own, so 100 random closed shapes of lines, curves and arcs per run, with random translations, scales and rotations on the path and on its group, are drawn the same way. They exercise `applyTransforms`, `minifyTransforms` and `roundPaths` under a matrix.

### Compared with SVGO

`bun run optimize:compare` builds the package and writes every corpus file as it is, after the passes that draw the same, after all passes, and after SVGO 4.1.0 with its default preset, pinned like the benchmark competitors (§8):

| Corpus (files)         | As written | svg-model, safe passes | svg-model, all passes | SVGO 4, default preset |
| ---------------------- | ---------- | ---------------------- | --------------------- | ---------------------- |
| Fixtures (11)          | 14.2 kB    | −18.0%                 | −34.3%                | −53.7%                 |
| Simple Icons (3466)    | 4993 kB    | −4.7%                  | −4.7%                 | −10.3%                 |
| Bootstrap Icons (2078) | 1245 kB    | −3.4%                  | −3.4%                 | −0.9%                  |
| Tabler Icons (6238)    | 3649 kB    | −9.1%                  | −9.1%                 | −17.6%                 |

Gzipped, svg-model saves 12.0%, 3.6%, 0.4% and 2.3%, all passes 28.0% of the fixtures, and SVGO 40.7%, 9.7%, 1.3% and 5.9%. SVGO is ahead mostly through what svg-model defers: it removes whitespace between elements, the XML declaration and attributes with their default value, such as `fill="none"` on a path in a group with `fill="none"`, converts shapes to paths and merges paths. Some of its default passes are context passes in the sense above that its preset runs anyway: it removes `role="img"` from every Simple Icons file. On Bootstrap Icons, whose numbers already have few places, `minifyPath` writes fewer bytes than SVGO.

### Deferred

- **Default values.** Removing an attribute set to its initial value needs initial values and whether each property is inherited, which the spec data does not have yet (§11). It is safe only where no ancestor sets the same property, since `fill="black"` on a child overrides a parent's `fill`.
- **Tree changes.** Collapsing `<g>` elements, removing empty containers and whitespace-only text need rules for `<text>`, `xml:space`, filters, masks and the attributes a group passes on; they are a later pass of their own. Whitespace between elements is most of what SVGO saves over svg-model on the fixtures.
- **Whitespace rules.** Where whitespace text can be removed or added without changing rendering: not inside `<text>` and its children, not under `xml:space="preserve"`, not in mixed content. One set of rules serves a pass that removes whitespace-only text and pretty printing in `stringify` (§5, B50).
- **Shapes and merging.** Writing `<rect>`, `<circle>` and the other shapes as `<path>` and merging paths with the same attributes save bytes too, but change the elements a page may style or script.

### Module

Passes on values live in the module of the value: `roundPath` and `minifyPath` in `paths`, next to `parsePath` and `stringifyPath`, and `minifyTransform` in `transforms`. `minifyColor` and `minifyColors` live in `colors`, since rewriting a color where it is written needs the color scanner that `replaceColor` uses. The other document passes and `getPathPrecision` live in the `optimize` folder, which uses `ast`, `attributes`, `paths`, `transforms` and `geometry`, and which nothing else uses (§3).
