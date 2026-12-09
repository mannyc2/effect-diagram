/**
 * The playground reads a text with only the readers readers.ts names before loading any, and must read it as the
 * docs read it with all 33: the same format detected and the same outcome (type, model, problems). Held for every
 * example's text, in its own format and as detected, for each type's guide example in Mermaid, and for the cases
 * detection turns on: aliases, case, front matter, comments, JSON that names its type, and texts that name none.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Format } from "../src/Example.ts"
import { examples } from "../src/files.ts"
import { detect, read } from "../src/read.ts"
import { wanted } from "../src/readers.ts"
import { reading } from "../src/reading.ts"
import { codecs, isKey, keys, typeNames, words } from "../src/types.ts"
import type { Key } from "../src/types.ts"
import { load } from "./load.ts"

const all = await load(examples)

const guide = (k: Key): string => Mermaid.write(codecs[k])(codecs[k].diagram.guide.example).text

const edges: ReadonlyArray<string> = [
  "",
  "   ",
  "unknownword x",
  "graph TD\nA-->B",
  "flowchart-elk LR\nA-->B",
  "GANTT\ntitle Plan",
  "SEQUENCEDIAGRAM\nA->>B: hi",
  "stateDiagram-v2\n[*] --> A",
  "classDiagram-v2\nclass A",
  "C4Container\ntitle Shop",
  "sankey-beta\na,b,1",
  "treemap\n\"A\": 1",
  "---\ntitle: Front\n---\ngraph LR\nA-->B",
  "---\ntitle: Front\n---\n%% a comment\npie\n\"a\": 1",
  "%% a comment\n\nflowchart LR\nA-->B",
  "pie\n\"Dogs\": 3",
  "pie title Pets",
  "journey\ntitle Day",
  "{\"type\": \"gitGraph\", \"model\": {}}",
  "{\"type\": \"pie\", \"model\": {\"slices\": []}}",
  "{\"type\": \"nothing\", \"model\": {}}",
  "{\"a\": 1}",
  "{not json",
  "title: Pets\nslices: []",
  String.replace(guide("flowchart"), "flowchart", "graph")
]

interface Case {
  readonly text: string
  readonly format: Format | undefined
  readonly type: Key | undefined
}

const cases: ReadonlyArray<Case> = [
  ...Array.flatMap(all, (e) => {
    const key = e.types[0] !== undefined && isKey(e.types[0]) ? e.types[0] : undefined
    return e.diagram !== undefined ? [] : [
      { text: e.text, format: e.format, type: e.format === "mermaid" ? undefined : key },
      { text: e.text, format: undefined, type: undefined }
    ]
  }),
  ...Array.flatMap(keys, (k) => [
    { text: guide(k), format: undefined, type: undefined },
    { text: guide(k), format: "mermaid" as const, type: undefined }
  ]),
  ...Array.flatMap(edges, (text) => [
    { text, format: undefined, type: undefined },
    { text, format: "mermaid" as const, type: undefined },
    { text, format: "json" as const, type: undefined },
    { text, format: "yaml" as const, type: "pie" as const },
    { text, format: "lines" as const, type: undefined }
  ])
]

describe("the playground's readers", () => {
  it("knows the library's types by their folders, in order, without loading them", () => {
    expect(keys).toEqual(Types.folders)
  })

  it("names each type by its grammar's words and its diagram name", () => {
    for (const k of keys) {
      expect(words[k].words[0]).toBe(codecs[k].keyword)
      expect(words[k].name).toBe(codecs[k].diagram.name)
    }
  })

  it.each(Array.map(cases, (c, i) => [i, c] as const))("reads case %i as with all 33", (_, { format, text, type }) => {
    const want = wanted(text, format, type, words)
    const some = reading(Record.fromEntries(Array.map(want, (k) => [k, codecs[k]] as const)), typeNames)
    expect(some.detect(text)).toBe(detect(text))
    const f = format ?? detect(text)
    expect(some.read(f, text, type)).toEqual(read(f, text, type))
  })
})
