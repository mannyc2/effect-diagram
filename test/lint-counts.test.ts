/**
 * The lint gate's counting: what `scripts/lint.ts` makes of oxlint's report, and what it says moved.
 * `bun run lint` is the gate, and this doesn't run it.
 */
import { describe, expect, it } from "@effect/vitest"
import { asked, moved, read, rulesAsked } from "../scripts/lint.ts"

/** oxlint's JSON report of a run of so many rules, with one finding for each rule named. A finding of no rule has no `code`. */
const report = (rules: ReadonlyArray<string | undefined>, ran = 9): string =>
  JSON.stringify({ diagnostics: rules.map((code) => (code === undefined ? { message: "x" } : { message: "x", code })), number_of_files: 1, number_of_rules: ran })

describe("the lint gate's counts", () => {
  it("reads how many rules ran, and a report's findings by rule", () => {
    expect(read(report(["eslint(no-unused-vars)", "typescript(no-explicit-any)", "eslint(no-unused-vars)"], 116))).toEqual({
      rules: 116,
      findings: { "eslint(no-unused-vars)": 2, "typescript(no-explicit-any)": 1 }
    })
  })

  it("counts a finding of no rule, so a file that doesn't parse isn't passed over", () => {
    expect(read(report([undefined, "eslint(no-unused-vars)", undefined])).findings).toEqual({ unparsed: 2, "eslint(no-unused-vars)": 1 })
  })

  it("counts nothing in a report with no findings", () => {
    expect(read(report([]))).toEqual({ rules: 9, findings: {} })
  })

  it("refuses what isn't a report, as oxlint prints when it can't run, and a report that doesn't say what ran", () => {
    expect(() => read("Failed to parse configuration file.")).toThrow()
    expect(() => read(JSON.stringify({ number_of_files: 0, number_of_rules: 9 }))).toThrow()
    expect(() => read(JSON.stringify({ diagnostics: [] }))).toThrow()
  })

  it("says nothing moved when each rule has its kept count, whatever the order", () => {
    expect(moved({ a: 2, b: 1 }, { b: 1, a: 2 })).toEqual([])
  })

  it.each([
    { name: "a rule with more findings", kept: { a: 2 }, now: { a: 3 }, rows: [{ rule: "a", kept: 2, now: 3 }] },
    { name: "a rule with fewer", kept: { a: 2 }, now: { a: 1 }, rows: [{ rule: "a", kept: 2, now: 1 }] },
    { name: "a rule the file doesn't name", kept: {}, now: { a: 1 }, rows: [{ rule: "a", kept: 0, now: 1 }] },
    { name: "a rule the source has no more findings of", kept: { a: 2 }, now: {}, rows: [{ rule: "a", kept: 2, now: 0 }] },
    {
      name: "only the rules that did, in the rules' order",
      kept: { c: 5, b: 1, a: 1 },
      now: { c: 5, b: 2, a: 0 },
      rows: [{ rule: "a", kept: 1, now: 0 }, { rule: "b", kept: 1, now: 2 }]
    }
  ])("says $name moved", ({ kept, now, rows }) => {
    expect(moved(kept, now)).toEqual(rows)
  })

  it("asks for a rise to be mended, with the config that lists it, and for a fall to be written down under that config", () => {
    expect(asked(".oxlintrc.effect.json", { rule: "a", kept: 2, now: 3 })).toBe(
      "a: 3 findings where 2 are kept. Mend the 1 new. `bun x oxlint -c .oxlintrc.effect.json <file>` lists a file's."
    )
    expect(asked(".oxlintrc.json", { rule: "a", kept: 3, now: 2 })).toBe("a: 2 findings where 3 are kept. Write 2 for it under .oxlintrc.json in scripts/lint-counts.json.")
  })

  it("says nothing of a config that ran as many rules as are kept", () => {
    expect(rulesAsked(".oxlintrc.json", 9, 9)).toBeUndefined()
  })

  it("asks for a rule to be turned back on where fewer ran, and for the number to be written where more did", () => {
    expect(rulesAsked(".oxlintrc.effect.json", 116, 115)).toBe(
      ".oxlintrc.effect.json ran 115 rules where 116 are kept. A rule was turned off, or the linter didn't load them all. Turn it back on."
    )
    expect(rulesAsked(".oxlintrc.effect.json", 116, 119)).toBe(".oxlintrc.effect.json ran 119 rules where 116 are kept. Write 119 for its rules in scripts/lint-counts.json.")
  })
})
