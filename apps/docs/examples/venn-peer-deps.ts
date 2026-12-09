import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "peers.json",
  Schema.Struct({
    at: Schema.String,
    dependencies: Schema.Array(Schema.Struct({ name: Schema.String })),
    peers: Schema.Array(Schema.Struct({ name: Schema.String, optional: Schema.Boolean }))
  })
)
const has = (name: string) => Array.some([...value.peers, ...value.dependencies], (p) => p.name === name)
for (const name of ["effect", "@resvg/resvg-wasm", "@effect/platform-bun"]) {
  if (!has(name)) throw new Error(`package.json no longer names ${name}`)
}

export default Example.make({
  id: "venn-peer-deps",
  title: "What each part of the package needs installed",
  types: ["venn"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite:
      "packages/effect-diagram/package.json (peerDependencies, peerDependenciesMeta); packages/effect-diagram-cli/package.json (dependencies) and bin/effect-diagram.ts",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "Every entry needs effect; Png needs the optional resvg peer too; the bin, in its own package effect-diagram-cli, also runs on @effect/platform-bun, that package's dependency.",
  format: "mermaid",
  data: [data],
  text: `venn-beta
title Which packages each part needs
set effect
set resvg
set platform
union effect,resvg["Png"]
union effect,resvg,platform["the bin"]`
})
