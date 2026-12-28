/**
 * Check and fix: what happens to a text with a mistake in it. The four calls on one mistake, and the loop that repairs
 * an answer and draws it again, are files under `check-and-fix/` (the loop's entry point is
 * `examples/code/guide-check-and-fix.ts`), which test/guides.test.ts and test/guidePrograms.test.ts run, and the facts in the
 * prose (a problem's path and fix, what salvage removed, what the repair leaves) are checked against what the files
 * return. Then the catalog's examples of checks, and every code.
 * test/guideGoal4.test.ts runs the selection and a problem's fields.
 */
import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import { json } from "../src/Example.ts"
import { input } from "./check-and-fix/mistakes.ts"
import { drawing, file, type Guide, note, page, section, shows, sub, text } from "./guide.ts"

export const files = {
  mistakes: "guides/check-and-fix/mistakes.ts",
  repair: "guides/check-and-fix/repair.ts",
  main: "examples/code/guide-check-and-fix.ts"
} as const

const codeLines = (severity: Problem.Severity) =>
  Array.join(
    Array.map(
      Array.filter(Problem.codes, (c) => c.severity === severity),
      (c) => `- \`${c.code}\`: ${c.summary}${c.fix === undefined ? "" : ` Its fix ${c.fix}.`}`
    ),
    "\n"
  )

export const guide: Guide = {
  group: "Checking",
  files,
  page: (read) =>
    page({
      id: "check-and-fix",
      title: "Check and fix",
      lede: "What happens to a text with a mistake in it: each problem says where it is and how to fix it, the " +
        "drawing is drawn anyway, and the fixes that can't be wrong are made for you.",
      blocks: [
        section("mistakes", "My text has a mistake. What happens?"),
        text("mistakes-what", "That depends on what you ask. Here an edge goes to `chek`, but the node is `check`."),
        file("mistakes-code", files.mistakes, read),
        text(
          "mistakes-calls",
          "Four questions, four calls:\n\n" +
            "- **Is it right?** `Diagram.check` gives back the model, or every problem. Here it fails.\n" +
            "- **What is wrong?** `Diagram.problems` lists each problem with its code, where it is, and its fix. " +
            "Here there is one: `dangling-ref` at `/edges/write->chek/to`, and its fix \"retargets chek to check, " +
            "the nearest id\". A problem's fields are `code`, `severity` (`\"error\"`, `\"warning\"` or " +
            "`\"info\"`), `at` (where it is, a JSON Pointer into the model), `message` and, where there is one, " +
            "`fix`: a JSON Patch, an operation's `description` saying what it does.\n" +
            "- **Can I see it anyway?** `Diagram.drawUnknown` draws it anyway, and hands back the problems with the " +
            "drawing.\n" +
            "- **Can I have the repaired model, without a drawing?** `Diagram.salvage` gives back the model it would " +
            "draw, the changes it made, and the problems.\n\n" +
            "The path names parts by id, not by position. An edge with no id is known by its ends, `write->chek`."
        ),
        drawing(
          "mistakes-drawn",
          { format: "json", text: json(input), type: "flowchart" },
          "The text with the mistake, drawn anyway: both nodes, and no edge."
        ),
        section("salvage", "Isn't drawing anyway just an option when I draw?"),
        text(
          "salvage-is",
          "It is, and that option is `drawUnknown`. It runs `salvage`, then `draw`.\n\n" +
            "- `draw` takes a model that is already right. Its type says so: a flowchart model, not unknown input.\n" +
            "- `drawUnknown` takes anything: text a codec read, JSON from an agent, a half-written file. It repairs " +
            "what it safely can, draws what is left, and tells you what it did.\n\n" +
            "`salvage` is that first half on its own, for callers who want the repaired model and no picture. An " +
            "agent's `check` tool returns it, so the agent can keep editing.\n\n" +
            "`effect-diagram check --fix` does something else. It makes the fixes the problems offer (here, the edge " +
            "to `chek` retargeted to `check`) and leaves the rest for you. Salvage's removals are never written to " +
            "your file. [The command line](/guides/cli) shows it on a file."
        ),
        note(
          "salvage-safe",
          "Salvage makes only the fixes that can't be wrong. Above, it removed the edge to `chek`. It did not guess " +
            "that you meant `check`: that guess is the problem's fix, for you, an agent or `check --fix` to apply. " +
            "A field gone wrong is left out and its part kept: a node whose shape is none is drawn as a box."
        ),
        section("fix", "A fix is a patch"),
        text(
          "fix-what",
          "A problem's fix is a JSON Patch on the model: a person, an agent or the command line can apply it, and " +
            "check again. In this flow `laws` is typed `lasw`. The problem names the edge by its ends, " +
            "`/edges/tests->lasw/to`, and its fix points the edge at the nearest id. Drawn anyway, the edge is left out."
        ),
        shows("misspelt", "check-misspelt-node", { text: true }),
        section("repair", "Repair an answer, then draw it"),
        text(
          "repair-what",
          "Put together, that is the loop for input a program did not write, such as a model's answer: draw it " +
            "whatever it holds, apply every fix its problems carry, and draw the result."
        ),
        file("repair-code", files.repair, read),
        text(
          "repair-how",
          "The answer has two mistakes, and `drawUnknown` reports both: `wrong-value` at `/nodes/review/shape` " +
            "(`diamnd` is no shape; its fix replaces it with `diamond`, the nearest) and `dangling-ref` at " +
            "`/edges/review->merg/to` (its fix retargets the edge to `merge`). The drawing it hands back is of what " +
            "salvage kept: three nodes, `review` a plain box, and one edge.\n\n" +
            "`Problem.fixes(problems)` adds every fix up into one JSON Patch, and " +
            "`Patch.applyUnknown(Flowchart)(input, patch)` applies it and checks what it leaves, answering a " +
            "`Result`: the checked model, or the problems still there. The patch goes onto the input as it was " +
            "given. Applied to `first.model` it would fail, since salvage has already dropped the shape and the " +
            "edge the fixes point at.\n\n" +
            "The second drawing has no problems: three nodes, `review` a diamond, and both edges between nodes " +
            "that exist. A problem with no fix, or a patch that does not apply, leaves the first drawing and its " +
            "problems, which go back to whoever wrote the answer.\n\n" +
            "The file names no provider. A draw asks for `Text.TextMetrics`, and the program's entry point provides " +
            "it with everything else a draw needs, `Layers.headless` from `effect-diagram/Layers`:"
        ),
        file("repair-run", files.main, read),
        text(
          "repair-defect",
          "`drawUnknown` turns bad input into problems. It does not swallow a bug: a service that fails, such as " +
            "the text measure that dies in the entry point's second half, still surfaces as a defect of the " +
            "Effect and never as a problem in the list. `Text.TextMetrics.of({ prepare })` is the whole service: " +
            "one function from the fonts asked for to a measure.\n\n" +
            "`Flowchart.select(\"nodes\", { where: { shape: \"diamond\" } })` at the end of the first file is a " +
            "selection of parts by a field's value, typed by the Schema, which a look's rule or a motion's " +
            "target takes. It is plain data, and `Part.select(Flowchart)(model, selection)` from " +
            "`effect-diagram/Part` runs it over a model: the parts it picks, each `{ collection, id }`, in the " +
            "model's order. Over the repaired answer that is one part, `{ collection: \"nodes\", id: " +
            "\"review\" }`."
        ),
        section("where", "Where in the text"),
        text(
          "where-what",
          "Reading Mermaid keeps where each part came from, so a problem names the model's path and the span of " +
            "text it was read from, for an editor to underline. A retarget is offered only when an id is near: " +
            "within a third of the name's length in edits, which is one edit for a name of two to five letters. A " +
            "one-letter name is offered none, since one edit is the whole of it: an edge to `c` beside nodes `a` " +
            "and `b` is removed, not sent to `a`. Of ids equally near, the first is offered: an edge to `n4` " +
            "beside `n1`, `n2` and `n3` is a tie, and the fix picks one, so read a retarget before applying it. " +
            "`v24curent` is five edits from `v24c`, so this problem " +
            "offers none rather than guess; the read drops that `after`, as salvage would, and the rest draws."
        ),
        shows("gantt", "check-gantt-missing-dependency"),
        section("schema", "A Schema's errors, all of them"),
        text(
          "schema-what",
          "Decoding with the Schema alone stops at the first issue. `Diagram.problems` walks the whole input " +
            "against the same Schema and the type's catalog, and gives each issue at its JSON pointer. Here a field " +
            "typed `nmae` is an `unknown-field` warning whose fix moves it to `name`, and the missing `name` is the " +
            "error that fix clears. `Patch.applyUnknown` applies the fixes and checks again."
        ),
        shows("schema-problems", "effect-schema-problems"),
        section("width", "Problems found at a width"),
        text(
          "width-what",
          "Drawing finds problems of its own, at the width it is given. At 390 px the ClientHello's words would " +
            "run past the server's lane, so the narrow form wraps them over their arrow and says so: `wrapped` at " +
            "`/steps/c->s/text`. Pinned to the form as written (`layout: { forms: [\"as-written\"] }`), the words " +
            "keep one line and the drawing scrolls instead, which `scrolls`, `text-floor` and `too-narrow` say."
        ),
        shows("overlap", "check-overlapping-words"),
        section("limits", "Limits"),
        text(
          "limits-what",
          "Every read and drawing runs under a budget, `Kernel.Budget`, so a large input gets a typed answer, " +
            "never a hang. A text longer than `maxSource` characters, or a model of more than `maxParts` parts, " +
            "fails `TooLarge` before any layout; a layout that runs past `maxUnits` fails with a typed " +
            "`DrawError` (`BudgetExceeded`), which `drawTotal` turns into a `too-large` problem and an empty " +
            "scene. The defaults, 200,000 characters and 2,000 parts, hold this graph of " +
            "the library's modules."
        ),
        shows("limits-graph", "check-limits"),
        section("codes", "Every problem code"),
        text(
          "codes-about",
          `These are the library's own ${Problem.codes.length} codes. A type can add codes of its own, named after ` +
            "it, such as `pie/no-slices`. Each problem names its code, where it is and what it says; " +
            `${Array.filter(Problem.codes, (c) => c.fix !== undefined).length} of these codes also come with a fix. ` +
            "The board below raises every one of them, and every type's own, with a small model each."
        ),
        shows("every-code", "check-every-problem-code", { code: false }),
        sub("codes-error", "Errors"),
        text("codes-error-list", codeLines("error")),
        sub("codes-warning", "Warnings"),
        text("codes-warning-list", codeLines("warning")),
        sub("codes-info", "Notes"),
        text("codes-info-list", codeLines("info"))
      ]
    })
}
