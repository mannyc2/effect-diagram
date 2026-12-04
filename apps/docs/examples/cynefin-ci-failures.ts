import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const { data, value } = dataJson(
  "ci-failures.json",
  Schema.Struct({
    at: Schema.String,
    failures: Schema.Array(Schema.Struct({
      commit: Schema.String,
      date: Schema.String,
      subject: Schema.String,
      sentence: Schema.String,
      found: Schema.Literals(["failed", "audit"])
    }))
  })
)

type Failure = (typeof value.failures)[number]
type Name = "clear" | "complicated" | "complex" | "chaotic"

// cynefin-library-problems' rule, applied to the checks that failed: a failure whose message names its fix is clear
// (tsc's unused name, the pure gate's unmarked call); one that names what broke and leaves the fix to choose is
// complicated (a law with its failing sample); one found by looking is complex (r11's render audit, in Chrome); one
// where nothing ran to be checked is chaotic (a module or function that would not load, a render that threw).
const domain = (f: Failure): Name =>
  f.found === "audit"
    ? "complex"
    : /\bTS\d{4}\b|pure\.ts/.test(f.sentence)
    ? "clear"
    : /\b(?:loading|missing)\b|render failed/.test(f.sentence)
    ? "chaotic"
    : "complicated"
// Each failure by the check it names, the first of these its sentence holds.
const checks: ReadonlyArray<readonly [RegExp, (s: string) => string]> = [
  [/\bTS\d{4}\b/, (s) => `tsc ${/\bTS\d{4}\b/.exec(s)?.[0] ?? ""}`],
  [/pure\.ts/, () => "the pure gate"],
  [/roundTrip/, () => "the roundTrip law"],
  [/drawTotal/, () => "the drawTotal law"],
  [/\blaws?\b/, () => "the laws, with looks"],
  [/frame test/, () => "the frames test"],
  [/code checks/, () => "the code checks"],
  [/firstBoard/, () => "the firstBoard probe"],
  [/textWraps/, () => "the textWraps row"]
]
const findings: ReadonlyArray<readonly [RegExp, string]> = [
  [/\d\.\d+:1|contrast/, "contrast"],
  [/lost word/, "a lost word"],
  [/clipped/, "clipped text"]
]
const check = (f: Failure): string => {
  if (f.found === "audit") {
    return `r11's audit: ${findings.filter(([re]) => re.test(f.sentence)).map(([, what]) => what).join(", ")}`
  }
  const hit = checks.find(([re]) => re.test(f.sentence))
  if (hit === undefined) throw new Error(`${f.commit}'s sentence names no check this example knows`)
  return hit[1](f.sentence)
}
const order: ReadonlyArray<Name> = ["complex", "complicated", "clear", "chaotic"]
const placed = order.map((name) => [name, value.failures.filter((f) => domain(f) === name)] as const)
const count = (name: Name) => placed.find(([n]) => n === name)?.[1].length ?? 0

export default Example.make({
  id: "cynefin-ci-failures",
  title: "Checks that failed in the history, by domain",
  types: ["cynefin"],
  features: ["json"],
  level: 2,
  source: {
    from: "own",
    cite:
      "git log rewrite --no-merges: each commit message's sentences that say a check failed or name a finding of r11's render audit, plants (failures made on purpose) left out",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts",
    at: value.at
  },
  story:
    `The ${value.failures.length} failures the rewrite's commit messages record, each placed by cynefin-library-problems' rule, which reads the sentence and not an opinion: ${
      count("clear")
    } clear (the message named the fix), ${count("complicated")} complicated (a law named its failing sample), ${
      count("complex")
    } complex (the render audit, by looking) and ${
      count("chaotic")
    } chaotic (nothing ran to be checked). Each item is the check and the commit that fixed it.`,
  format: "json",
  data: [data],
  text: asJson({
    title: "Failed checks in the rewrite's history",
    domains: order.map((name) => ({ id: name, name })),
    items: placed.flatMap(([name, fs]) =>
      fs.map((f) => ({ id: `c${f.commit}`, domain: name, text: `${check(f)} (${f.commit})` }))
    ),
    moves: []
  })
})
