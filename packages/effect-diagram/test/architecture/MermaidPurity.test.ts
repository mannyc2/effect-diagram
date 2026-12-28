/**
 * A Mermaid parse keeps its place in the text to itself: no `/g` or `/y` regular expression, whose `lastIndex` a search
 * writes, is shared by two parses. Every such search, `String.replace` and `match` among them, goes through
 * `RegExp.prototype.exec`, so the tests watch it there, and run one parse in the middle of another.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { files } from "../host.ts"

/** For each type whose reader scans a line, a text it refuses part way through one. */
const BROKEN: Readonly<Record<string, string>> = {
  agentflow: "agentflow-beta\n a[One] --> b[Two] --> ]\n",
  block: "block-beta\n a --> b[\"x\"] --> ]\n",
  c4: "C4Context\n Person(a, \"A\", \"d\")\n Nobody(b, \"B\")\n",
  cynefin: "cynefin-beta\n complex \"a\" x \"b\"\n",
  flowchart: "flowchart LR\n a -- said --> b[x] -- never ends\n",
  gantt: "gantt\n dateFormat YYYY-MM-DD\n section S\n A :a, 2020-01-01, 3d\n nonsense here\n",
  gitGraph: "gitGraph\n commit id: \"a\" tag: \"b\n",
  railroad: "railroad-beta\n a = \"x\" ! ( b ;\n",
  swimlane: "swimlane-beta LR\n a -- said --> b[x] -- never ends\n",
  venn: "venn-beta\n set A [\"a\"] : 1 %\n"
}

const decodeTexts = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)))

/** The documented examples that read, by the name of the type they read as, the shortest first. */
const documented = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = path.join(import.meta.dirname, "..", "corpus")
  const names = Array.filter(yield* fs.readDirectory(dir), (name) => String.endsWith(name, "-docs.json"))
  const texts = yield* Effect.forEach(
    names,
    (name) => Effect.flatMap(fs.readFileString(path.join(dir, name)), decodeTexts),
    { concurrency: 4 }
  )
  const sorted = Array.sortWith(Array.flatten(texts), String.length, Order.Number)
  const byType = Array.groupBy(
    sorted,
    (text) => Result.match(Mermaid.read(Types.all)(text), { onFailure: () => "", onSuccess: (r) => r.type })
  )
  return (codec: Mermaid.Codec<any>): ReadonlyArray<string> => byType[codec.diagram.name] ?? []
}).pipe(Effect.provide(Layer.merge(files, Path.layer)))

// oxlint-disable-next-line typescript/unbound-method -- called below with the expression searched with as `this`
const exec = RegExp.prototype.exec
const patch = (value: typeof exec) =>
  Object.defineProperty(RegExp.prototype, "exec", { value, writable: true, configurable: true })

/** Runs `f`, calling `hook` before each search by an expression that keeps its place, but not within a hook. */
const watched = <A>(hook: (re: RegExp) => void, f: () => A): A => {
  let within = false
  patch(function(this: RegExp, text: string) {
    if (!within && (this.global || this.sticky)) {
      within = true
      try {
        hook(this)
      } finally {
        within = false
      }
    }
    return exec.call(this, text)
  })
  try {
    return f()
  } finally {
    patch(exec)
  }
}

/** Everything a codec does with a text, as text: what it reads, and what it writes of that. */
const trip = (codec: Mermaid.Codec<any>, text: string): string => {
  const read = codec.parseBody(text)
  return Formatter.format({ read, written: Result.map(read, (r) => codec.printBody(r.model)) })
}

describe("Mermaid parses share no place in a text", () => {
  it.effect("no two parses search with the same expression that keeps its place", () =>
    Effect.gen(function*() {
      const textsOf = yield* documented
      const shared = Array.flatMap(Types.all, (codec) => {
        const texts = textsOf(codec)
        expect(texts.length, codec.diagram.name).toBeGreaterThan(0)
        const seen = (): ReadonlySet<RegExp> => {
          const out = new Set<RegExp>()
          watched((re) => void out.add(re), () => Array.forEach(texts, (text) => trip(codec, text)))
          return out
        }
        const first = seen()
        return Array.map(Array.filter([...seen()], (re) => first.has(re)), (re) => `${codec.diagram.name}: ${re}`)
      })
      expect(shared).toEqual([])
    }))

  it.effect("a parse run within another, whether it reads or is refused, changes neither", () =>
    Effect.gen(function*() {
      const textsOf = yield* documented
      const changed = Array.filter(Types.all, (codec) => {
        const broken = Array.fromNullishOr(BROKEN[codec.diagram.name])
        for (const text of broken) expect(Result.isFailure(codec.parseBody(text)), codec.diagram.name).toBe(true)
        const texts = Array.map([...textsOf(codec), ...broken], (text) => ({ text, alone: trip(codec, text) }))
        return Array.some(
          [...Array.take(texts, 1), ...Array.takeRight(texts, broken.length)],
          (inner) =>
            Array.some(texts, (outer) => {
              // The first two searches with each expression: a replace or match keeps its place from one to the next.
              const searches = new Map<string, number>()
              let same = true
              const read = watched((re) => {
                const n = searches.get(re.source) ?? 0
                searches.set(re.source, n + 1)
                if (n < 2 && trip(codec, inner.text) !== inner.alone) same = false
              }, () => trip(codec, outer.text))
              return !same || read !== outer.alone
            })
        )
      })
      expect(Array.map(changed, (codec) => codec.diagram.name)).toEqual([])
    }))

  it.effect("a parse that throws part way leaves nothing behind for the next", () =>
    Effect.gen(function*() {
      const textsOf = yield* documented
      for (const codec of Types.all) {
        for (const text of textsOf(codec)) {
          const expected = trip(codec, text)
          let searches = 0
          watched(() => {
            searches++
          }, () => trip(codec, text))
          const stop = Math.ceil(searches / 2)
          if (stop === 0) continue
          const thrown = Result.try(() =>
            watched(() => {
              if (--searches < stop) throw new Error("stopped")
            }, () => trip(codec, text))
          )
          expect(Result.isFailure(thrown), codec.diagram.name).toBe(true)
          expect(trip(codec, text), `${codec.diagram.name}: ${text}`).toEqual(expected)
        }
      }
    }))
})
