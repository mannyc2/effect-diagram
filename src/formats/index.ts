/**
 * `effect-diagram/formats`: the data formats, which read and write any type through its model's Schema, each
 * language a module of its own made by `Data.make`, and `SvgReader`, which reads an SVG file as a picture. A type's
 * Schema is its `Model`, in `effect-diagram/types`, so a page that only draws loads none of this, and a page that
 * reads JSON loads no other language.
 */
export * as Data from "./Data.ts"
export { Markdown } from "./Markdown.ts"
export { Json } from "./Json.ts"
export { Json5 } from "./Json5.ts"
export * as SvgReader from "../picture/SvgReader.ts"
export { Toml } from "./Toml.ts"
export { Yaml } from "./Yaml.ts"
