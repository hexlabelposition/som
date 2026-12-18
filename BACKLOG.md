# Backlog

Milestones in the order they are planned. Not tied to dates. A-numbers refer to decisions in [ARCHITECTURE.md](./ARCHITECTURE.md).

Items are numbered so early commits can point to them, for example `feat(parse): strict parsing (B18)`. Numbers are not reused.

## Project setup

An empty project that builds, lints and tests.

- [x] **B1** Check that the `som` name is available on npm and GitHub: taken on npm, published as `@hexlabelposition/som`
- [x] **B53** Reserve the name on npm by hand so the trusted publisher (B9) can be configured: `npm stage publish` makes npm create its `0.0.0-stage` placeholder; the staged version is never approved; no Git tag or GitHub release
- [x] **B2** Set up tooling: Bun, tsdown, TypeScript 6, Vitest 5 (node + browser), fast-check, ESLint, Prettier, publint, attw
- [x] **B3** `package.json`: ESM, `sideEffects: false`, Node >= 22, `exports`, `packageManager`
- [x] **B4** tsdown: entry `src/index.ts`, `platform: "neutral"`, `target: "es2022"`
- [x] **B5** Folder structure from ARCHITECTURE §3
- [x] **B6** ESLint rules: imports only through folder `index.ts`, no cycles, `shared/` not exported, `parse` and `stringify` don't import each other (A14)
- [x] **B7** CI: lint, format, Markdown check (`docs:check`), typecheck, build and `npm pack --dry-run` on Node 24; tests on Node 22/24/26, Bun 1.2.23 + latest, Chromium/Firefox/WebKit
- [x] **B8** actionlint for workflow changes
- [x] **B10** Dependabot for GitHub Actions: SHA pins, weekly, 7-day cooldown (A13)
- [x] **B11** Dependabot for npm tooling: one grouped PR, weekly, 7-day cooldown, TypeScript minor/major ignored (A13)
- [x] **B12** `build`, `lint`, `format:check`, `docs:check`, `typecheck` and `test` pass locally and in CI
- [x] **B9** Release workflow on `vX.Y.Z` tags: version check, CI, build without publishing permissions, `npm stage publish` with trusted publishing (OIDC, provenance), GitHub release with generated notes
- [x] **B52** Deno in CI: the `node` test project runs on Deno

## v0.1 - parse, stringify, ast, attributes

Parse SVG into a plain-object tree, edit it, write it back without losing anything.

- [x] **B14** Decide which `attributes` helpers go into v0.1 (ARCHITECTURE §6): `style` and `class` (A16)
- [x] **B15** Decide whether mutating helpers return `void` or the node: `void`, except `toggleClass` returns `boolean` (A17)
- [x] **B16** Node types (A4), `getRoot`, type guards (`isElement`, `isText`, …)
- [x] **B17** `clone`, `walk` (with parent, skip, stop), `find` / `findAll`
- [x] **B18** `parse`: strict, keeps whitespace (A10)
- [x] **B19** `SvgParseError` with stable codes and position (A12)
- [x] **B20** Resource limits (A11): input length, nesting depth, entity expansions, expanded text length (`MAX_*_EXCEEDED` codes)
- [x] **B21** `stringify`: writes the tree as is, with escaping and XML character checks
- [x] **B22** `attributes` helpers (A16): `parseStyle`, `stringifyStyle`, `get`/`set`/`removeStyleProperty`, `has`/`add`/`remove`/`toggleClass`
- [x] **B23** Round-trip tests from ARCHITECTURE §5 (A6), including property-based
- [x] **B24** Test corpus: icon sets and editor exports (Figma, Illustrator, Inkscape, SVGO), with licenses
- [x] **B25** Every corpus file parses, round-trips and produces stable output
- [x] **B26** Benchmarks for `parse` and `stringify` vs svgson and svg-parser
- [x] **B27** Speed claims in README come only from the benchmarks
- [x] **B28** Every public export has TSDoc and an explicit return type
- [x] **B29** publint and attw pass
- [x] **B54** Right before v0.1.0: create the `npm` GitHub environment (only `v*` tags) and the trusted publisher with `npm trust github … --allow-stage-publish`; the first publish has to follow within 2 days
- [x] **B30** Release v0.1.0

## v0.2 - Spec types

Know which elements and attributes exist in each SVG version.

- [x] **B31** Decide the data sources for SVG 1.1 and SVG 2 (W3C, MDN BCD, webref), given browsers don't implement all of SVG 2
- [x] **B32** `scripts/generate-spec` → `src/spec/generated` (committed, reproducible)
- [x] **B33** Types: allowed attributes per element and SVG version
- [x] **B34** Value types per attribute (length, color, path data, enums, …)
- [x] **B35** Runtime check: is an attribute valid for an element
- [x] **B36** Typed reads: `getNumber`, `getLength`, …
- [x] **B56** Effective value of a presentation attribute versus the same property in `style` (ARCHITECTURE §6)
- [x] **B37** Release v0.2.0

## v0.3 - Colors

Find, normalize and replace colors in a document.

- [x] **B38** Decide how to handle `style`, `<style>`, `url(#gradient)` and inheritance
- [x] **B39** `parseColor`, `formatColor`
- [x] **B40** Normalize hex, rgb, hsl, named colors, `currentColor`
- [x] **B41** `extractColors`, `replaceColor`, tested on the corpus
- [x] **B42** Release v0.3.0

## v0.4 - Paths

Read, write and normalize path data (`d`).

- [x] **B43** Decide numeric precision and output format
- [x] **B44** `parsePath`, `stringifyPath`; every corpus path round-trips
- [x] **B45** Normalize: relative → absolute, shorthand → full commands
- [x] **B46** Release v0.4.0

## v0.5 - Geometry

Measure path data: bounds, center and length.

- [x] **B58** Decide exact or approximate bounds, how arcs are measured and the result for empty paths
- [x] **B47** Bounds and center of path data, tested against browsers
- [x] **B59** Path length and its precision, tested against browsers
- [x] **B60** Release v0.5.0

## v0.6 - Transforms

Read, compose and apply `transform`.

- [x] **B61** Decide the matrix model, the `transform` grammar (SVG 1.1 and CSS transforms) and how arcs are transformed
- [x] **B48** Parse, compose and write transforms as matrices
- [x] **B62** Apply a matrix to path data
- [x] **B63** Release v0.6.0

## v0.7 - Optimization

Make documents and path data smaller without changing how they render.

- [x] **B64** Decide which passes exist, what counts as safe and how precision is chosen
- [x] **B49** Path data: rounding and compact output (ARCHITECTURE §13)
- [x] **B65** Document passes, compared with SVGO on the corpus
- [x] **B69** Bundle sizes: the method is decided (A28, ARCHITECTURE §7); add `bun run size`, which prints minified and gzipped sizes of every export and checks that a bundle of `parse` alone does not change, and the release step in CONTRIBUTING
- [x] **B66** Release v0.7.0

## v1.0 - Stable API

Settle the API before it is frozen.

- [x] **B70** Rename the package to `svg-model` before the freeze: the code and docs, the GitHub repository, the `npm` trusted publisher, the first release under the new name; remove `@hexlabelposition/som` from npm. Released as v0.7.1, the code of v0.7.0, published by hand; the trusted publisher was configured after it
- [x] **B57** Namespace export like zod's `z`: `import { s } from "svg-model"` (A19, ARCHITECTURE §4); decide named exports, types and the name, and check tree-shaking first. Deferred: tsdown builds `s` as an object and esbuild keeps a re-exported namespace whole, so `s.parse` bundles the whole library; named exports stay, and README shows `import * as s`
- [x] **B50** Options, only when really needed (A15): trim whitespace, source positions, custom limits, pretty print. None in v1.0: each is deferred with what would bring it back, and the form of future options is fixed (ARCHITECTURE §5); trimming and pretty printing wait for whitespace rules (§16)
- [x] **B67** Review the API and the open questions below before the freeze: `formatColor` is renamed `stringifyColor` and `XmlDeclaration` `SvgXmlDeclaration`, for the same names as the other modules; the `walk` callback may be declared to return `void`. The open questions can all be answered in 1.x without breaking changes
- [x] **B71** Lenient parsing: `parseLenient` repairs markup that `parse` rejects into a tree that `parse` reads back, as a separate function so a bundle of `parse` alone does not grow (A30, ARCHITECTURE §5)
- [ ] **B68** Release v1.0.0

## Open questions

- A namespace export `s` may be added in 1.x, when esbuild drops unused members of a re-exported namespace (A19, ARCHITECTURE §4).
- JSX/React integration may be added later, as `svg-model/react` or a separate package; modules are not split into subpath exports otherwise (A7).
