import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "png-ihdr.json",
  Schema.Struct({
    at: Schema.String,
    signature: Schema.String,
    length: Schema.Finite,
    type: Schema.String,
    width: Schema.Finite,
    height: Schema.Finite,
    depth: Schema.Finite,
    colour: Schema.Finite,
    compression: Schema.Finite,
    filter: Schema.Finite,
    interlace: Schema.Finite,
    crc: Schema.String
  })
)
const v = value

export default Example.make({
  id: "packet-png-ihdr",
  title: "The first 33 bytes of a PNG the bin wrote",
  types: ["packet"],
  features: ["mermaid", "png"],
  level: 1,
  source: {
    from: "own",
    cite: "a PNG from effect-diagram draw --png, read field by field; the PNG specification §5.2, §11.2.1",
    url: "https://www.w3.org/TR/png-3/#11IHDR",
    command: "bun apps/docs/scripts/facts.ts",
    at: v.at
  },
  story:
    `The signature and the IHDR chunk of a real file: ${v.width} by ${v.height} pixels, ${v.depth} bits a channel, colour type ${v.colour} (RGBA).`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "---",
    "title: A PNG's signature and IHDR chunk",
    "---",
    "packet",
    `  0-63: "Signature ${v.signature}"`,
    `  64-95: "Length ${v.length}"`,
    `  96-127: "Type ${v.type}"`,
    `  128-159: "Width ${v.width}"`,
    `  160-191: "Height ${v.height}"`,
    `  192-199: "Depth ${v.depth}"`,
    `  200-207: "Colour ${v.colour}"`,
    `  208-215: "Compression ${v.compression}"`,
    `  216-223: "Filter ${v.filter}"`,
    `  224-231: "Interlace ${v.interlace}"`,
    `  232-263: "CRC ${v.crc}"`
  ], "\n")
})
