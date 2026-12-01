/**
 * What a screen reader calls a line, in a type's wide drawing and in its narrow stack: one rule, GraphMarks'
 * `lineName`. A line is called by its label's words, or where the label has none, as one that is an icon alone,
 * by the parts it is written between, each by its words, or as the type's text calls a part with none, such as a
 * state machine's end. So a narrow form says what its wide drawing says, wherever both draw the line.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import type { Mark } from "effect-diagram"
import { grammarOf } from "./reading.ts"

const namesOf = (picture: Mark.Picture): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(picture.marks.flatMap((mark) => (mark.role === "line" && mark.name !== undefined ? [[mark.id, mark.name] as const] : [])))

/** Each stacking type's text, a room it stacks in, and what each line is called, wide and then stacked, by its mark's id. */
const CASES: ReadonlyArray<readonly [name: "state" | "c4" | "architecture", text: string, room: number, wide: Readonly<Record<string, string>>, stacked: Readonly<Record<string, string>>]> = [
  [
    "state",
    "stateDiagram-v2\n  direction LR\n  state c <<choice>>\n  [*] --> a\n  a: **Paid** fa:fa-user\n  b: Points #9829;\n  a --> b : fa:fa-box\n  a --> c : fa:fa-box ships\n  b --> [*]\n  c --> b : yes\n  c --> d : fa:fa-box\n  d: Kept\n  d --> Outer\n  state Outer {\n    x: Inside\n  }",
    120,
    {
      // A start and an end are called as the state machine's text calls them, and a choice, which has no words, by its id.
      "edge:root_start>a": "from start to Paid",
      "edge:a>b": "from Paid to Points ♥",
      "edge:a>c": "ships",
      "edge:b>root_end": "from Points ♥ to end",
      "edge:c>b": "yes",
      "edge:c>d": "from c to Kept",
      "edge:d>Outer": "from Kept to Outer"
    },
    {
      // Through the choice, a line is called by the words of each way it takes that has some.
      "edge:a>b": "from Paid to Points ♥",
      "edge:a>b:1": "ships, yes",
      "edge:a>d": "ships",
      "edge:b>root_end": "from Points ♥ to end",
      "edge:d>Outer": "from Kept to Outer"
    }
  ],
  [
    "c4",
    'C4Context\n  Person(a, "fa:fa-user **Ann**")\n  Enterprise_Boundary(bank, "The bank") {\n    System(s, "Shop #9829;")\n    System(t, "Till")\n  }\n  Rel(a, bank, "")\n  Rel(a, t, "fa:fa-box pays")\n  Rel(bank, a, "fa:fa-box")',
    150,
    // A relation with a boundary for an end is drawn to the first element inside it, and named and called for the boundary.
    { "edge:a>bank": "from Ann to The bank", "edge:a>t": "pays", "edge:bank>a": "from The bank to Ann" },
    { "edge:a>bank": "from Ann to The bank", "edge:a>t": "pays", "edge:bank>a": "from The bank to Ann" }
  ],
  [
    "architecture",
    "architecture-beta\n  group g(cloud)[The cloud]\n  service a(disk)[fa:fa-user Paid]\n  service b(disk)[Points] in g\n  service c(disk)[Kept] in g\n  service d(disk)[Sent]\n  junction j\n  a:R -[fa:fa-box]- L:b{group}\n  a:B -[fa:fa-box ships]- T:j\n  j:R -- L:c\n  a:L -[fa:fa-box]- R:d",
    150,
    { "edge:a>b": "from Paid to Points", "edge:a>j": "ships", "edge:j>c": "from a junction to Kept", "edge:a>d": "from Paid to Sent" },
    // The stack says the lines from Paid to both of the group's services once, as one line to the group's frame,
    // which has no words between them, and is called by the cards it reaches.
    { "edge:a>b": "to Points, Kept", "edge:a>d": "from Paid to Sent" }
  ]
]

describe("a line's name, wide and stacked", () => {
  for (const [name, text, room, wide, stacked] of CASES) {
    it(`is one rule in ${name}'s wide drawing and in its stack`, () => {
      const grammar = grammarOf(name)
      const { type } = grammar
      const model = Result.getOrThrow(grammar.decode(text))
      expect(namesOf(type.draw(model))).toEqual(wide)
      const narrow = type.draw(model, { room })
      expect(narrow.width).toBeLessThanOrEqual(room)
      expect(namesOf(narrow)).toEqual(stacked)
    })
  }
})
