// @vitest-environment node
import { RuleTester } from "oxlint/plugins-dev"
import { describe, it } from "@effect/vitest"
import { checkMake } from "../lint/checkMake.ts"
import { throws } from "../scripts/throws.ts"

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })

const OVERLAP = /\[overlap\]$/

tester.run("check-make", checkMake, {
  valid: [
    {
      name: "LabelsBank's links, which Check finds nothing in",
      code: `Flowchart.make({
        title: "How LabelsBank.com's owner and money are linked",
        groups: { money: { label: "In Akram's name" } },
        nodes: {
          akram: { label: "Faheem Akram", note: "Charged" },
          site: { label: "LabelsBank.com", note: "The website" },
          wallet: { label: "Crypto exchange wallet", group: "money" },
          bank: { label: "Bank account", note: "In Pakistan", group: "money" }
        },
        edges: [
          { from: "akram", to: "site", label: "owns" },
          { from: "akram", to: "wallet", label: "held" },
          { from: "akram", to: "bank", label: "held" }
        ]
      })`
    },
    {
      name: "a call with a variable in it, left to the build check",
      code: `Flowchart.make({ title: "x", nodes: { a: { label: name } }, edges: [] })`
    },
    {
      name: "another make",
      code: `Pie.make({ title: "x", nodes: { a: { label: "" } } })`
    }
  ],
  invalid: [
    {
      name: "a group inside itself, at the group's property",
      code: `Flowchart.make({
  title: "Loop",
  groups: { money: { label: "Money", group: "money" } },
  nodes: { bank: { label: "Bank", group: "money" }, site: { label: "Site" } },
  edges: [{ from: "bank", to: "site" }]
})`,
      errors: [{ message: /group-loop/, line: 3, column: 37 }]
    },
    {
      name: "a key the fix adds where the object lacks it",
      code: `Flowchart.make({
  title: "Pinned",
  layout: { type: "pinned", at: { a: { x: 100, y: 60 }, b: { x: 110, y: 60 } } },
  nodes: { a: { label: "Shipper" }, b: { label: "USPS" } },
  edges: [{ from: "a", to: "b" }]
} as const)`,
      errors: [{ message: OVERLAP }],
      output: `Flowchart.make({
  title: "Pinned",
  layout: { type: "pinned", at: { a: { x: 100, y: 60 }, b: { x: 110, y: 119 } } },
  nodes: { a: { label: "Shipper" }, b: { label: "USPS" } },
  edges: [{ from: "a", to: "b" }]
} as const)`
    },
    {
      name: "a missing node, with the closest id as the fix",
      code: `Flowchart.make({
  title: "Typo",
  nodes: { site: { label: "Site" }, bank: { label: "Bank" } },
  edges: [{ from: "site", to: "bnak" }]
})`,
      errors: [
        { message: /^\(warning\) "bank" has no edges.*\[orphan-node\]/, line: 3, column: 36 },
        { message: /goes to "bnak", and no node has that id.*Change it to `"bank"`.*\[missing-node\]/, line: 4, column: 26 }
      ],
      output: `Flowchart.make({
  title: "Typo",
  nodes: { site: { label: "Site" }, bank: { label: "Bank" } },
  edges: [{ from: "site", to: "bank" }]
})`
    },
    {
      name: "two boxes 16 pixels across and down, under the 24 a finger presses, each at its node, with no change to make",
      code: `Flowchart.make({
  title: "Small",
  layout: { type: "pinned", node: { width: 16, height: 16 }, at: { a: { x: 100, y: 60 }, b: { x: 260, y: 60 } } },
  nodes: { a: { label: "A" }, b: { label: "B" } },
  edges: [{ from: "a", to: "b" }]
})`,
      errors: [
        { message: /^\(warning\) "a" is 16 by 16 pixels.*`layout\.node`.*\[target-size\]$/, line: 4, column: 11 },
        { message: /^\(warning\) "b" is 16 by 16 pixels.*`layout\.node`.*\[target-size\]$/, line: 4, column: 30 }
      ]
    },
    {
      name: "two pinned boxes on each other, at the pin, with a move as the fix",
      code: `Flowchart.make({
  title: "Pinned",
  layout: { type: "pinned", at: { a: { x: 100, y: 60 }, b: { x: 110, y: 60 } } },
  nodes: { a: { label: "Shipper" }, b: { label: "USPS" } },
  edges: [{ from: "a", to: "b" }]
})`,
      errors: [{ message: OVERLAP, line: 3, column: 56 }],
      output: `Flowchart.make({
  title: "Pinned",
  layout: { type: "pinned", at: { a: { x: 100, y: 60 }, b: { x: 110, y: 119 } } },
  nodes: { a: { label: "Shipper" }, b: { label: "USPS" } },
  edges: [{ from: "a", to: "b" }]
})`
    }
  ]
})

const THROWN = /^A refusal is a value/

tester.run("throws", throws, {
  valid: [
    { name: "a refusal returned as a Result", code: `const parsed = (text) => (text === "" ? Result.fail("empty") : Result.succeed(text))` },
    { name: "a failed Effect", code: `const read = Effect.fail(new LoadError({ what: "pie", cause: undefined }))` },
    { name: "a Result read with a fallback", code: `const value = Result.getOrElse(parsed, () => 0)` },
    { name: "a name that only starts like one", code: `const getOrThrowing = getOrThrowLater(x)` }
  ],
  invalid: [
    { name: "a throw statement", code: `if (marks.length === 0) throw new Error("Mark.blend needs at least one mark")`, errors: [{ message: THROWN, line: 1, column: 24 }] },
    { name: "a Result's value or its throw", code: `const value = Result.getOrThrow(parsed)`, errors: [{ message: THROWN }] },
    { name: "a Result's value or a throw of its own", code: `const value = Result.getOrThrowWith(Jsonc.parse(text), (error) => new SyntaxError(error.message))`, errors: [{ message: THROWN }] },
    { name: "the function called by itself", code: `const value = getOrThrow(parsed)`, errors: [{ message: THROWN }] }
  ]
})
