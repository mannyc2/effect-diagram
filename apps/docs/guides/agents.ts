/**
 * Agents and MCP: the server and its tools, a type's Schema for a prompt, the check, fix and look loop, a model's
 * answers checked, a drag's state picked by number, a type chosen as a question is typed, and the verbs over AG-UI.
 * No model is called anywhere: every session is recorded, and test/code replays each.
 */
import { code, type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Going further",
  page: () =>
    page({
      id: "agents",
      title: "Agents and MCP",
      lede: "Give an agent the library as an MCP server: it reads a type's Schema, writes a model, checks it, fixes " +
        "it and looks at the picture.",
      blocks: [
        section("server", "Add the server"),
        text(
          "server-what",
          "`effect-diagram mcp` is an MCP server: a client starts it, and speaks JSON-RPC over its stdin and stdout. " +
            "Most clients take the command in an `mcpServers` entry. It serves four tools, `guide`, `check`, `draw` " +
            "and `edit`; `diff` and `moves` join them with `--verbs`."
        ),
        shows("client-config", "mcp-client-config"),
        section("schema", "A type's Schema, for the prompt"),
        text(
          "schema-guide",
          "`guide` answers with what an agent needs to write a model that checks: the type's JSON Schema, generated " +
            "from the Effect Schema the type is, an example in the line form, and every problem code the type can " +
            "raise, with what fixes it. The command line gives the same answer: `effect-diagram guide --type gantt`."
        ),
        shows("guide-gantt", "cli-schema-for-agents"),
        text(
          "schema-write",
          "Here an agent asks `guide` for the gantt's Schema and writes Python's release cycles in the fields it " +
            "names, as YAML. The tools take JSON, Mermaid or the line form, so the agent's own tool reads the YAML " +
            "with `Data.codec` and sends the model; `check` finds no problems, and `draw` describes it in words."
        ),
        shows("schema-write-gantt", "mcp-schema-write"),
        section("loop", "Check, fix, look"),
        text(
          "loop-what",
          "The loop an agent runs: `check` finds a problem and hands back its fix, the agent sends that patch to " +
            "`edit`, checks again, and asks `draw` to look. Here the edge to `lasw` is fixed that way, and the page's " +
            "board takes the edit through `accept`, like any other. The session is recorded, and replaying it must " +
            "answer the same."
        ),
        shows("agent-fix", "mcp-agent-fix"),
        text(
          "loop-look",
          "`draw` answers with a PNG to look at and the drawing in words, at the room the agent names: here the " +
            "narrow form at 390 px, and the wide one at 1440."
        ),
        shows("look-png", "mcp-look-png"),
        section("answers", "A model's answer, checked"),
        text(
          "answers-what",
          "When a model writes the diagram, check its answer before anyone sees it. Here the first answer sends a " +
            "state to one it never named. `Diagram.problems` names it at its pointer with the fix, that goes back as " +
            "the reply, once, and the second answer checks clean."
        ),
        shows("paste", "genui-paste-text"),
        text(
          "answers-stream",
          "An answer with mistakes still draws as it streams: every prefix draws. At the end, salvage has renamed a " +
            "node named twice, dropped the edge to a node never written, and kept the problems, each with its " +
            "pointer, for the next turn."
        ),
        shows("stress", "genui-stress"),
        section("moves", "Pick a drag's state"),
        text(
          "moves-what",
          "`moves` answers where a part can go: every state its drag can reach, numbered and in words, with its " +
            "patch. Here an agent asks where the newest untriaged issue can go, picks the move into Bug by its " +
            "number, and sends that patch to `edit`, which checks it and applies it."
        ),
        shows("pick-state", "mcp-choices"),
        section("ghost", "A type as the question is typed"),
        text(
          "ghost-what",
          "`Agent.guide` also ranks the types for a need given in words, by the words their guides share with it. " +
            "Asked after each word of a question, it gives a type whose own example is drawn as a ghost of the " +
            "picture to come, and changes only when the ranking does. The ghost is the type's example, not an answer."
        ),
        shows("ghost-diagram", "genui-ghost-diagram"),
        section("ag-ui", "A chat page, over AG-UI"),
        text(
          "ag-ui-what",
          "`effect-diagram/AgUi` serves the same verbs to a page that speaks AG-UI, such as a chat built on " +
            "`effect/ui`. A run is the conversation handed to the `LanguageModel` in context, with `guide`, " +
            "`check`, `draw`, `edit` and `animate` as its tools, answered as AG-UI events from `RUN_STARTED` to " +
            "`RUN_FINISHED`, or `RUN_ERROR`. The module names no provider: the program provides the model.\n\n" +
            "Two `CUSTOM` events are the library's own. While the model is still writing a diagram, each part it " +
            "completes is drawn and sent as `AgUi.PROVISIONAL` (`{ toolCallId, verb, type, svg, problems }`), so " +
            "the picture builds as the model types. After an `animate` call, `AgUi.ANIMATION` carries its " +
            "keyframes (`{ toolCallId, durationMs, labels, frames }`) for the page to play."
        ),
        code(
          "ag-ui-code",
          "ts",
          "import * as AgUi from \"effect-diagram/AgUi\"\n" +
            "import * as AgUiServer from \"effect/ai/AgUiServer\"\n\n" +
            "// In an Effect that has the verbs' services (as `Agent`'s server has) and a `LanguageModel`:\n" +
            "const agUi = yield* AgUi.handler({ verbs: [\"guide\", \"check\", \"draw\", \"edit\"], maxSteps: 8 })\n" +
            "const serve = AgUiServer.handler((input) => agUi.run(input))"
        ),
        text(
          "ag-ui-more",
          "`AgUi.handler` takes `verbs`, `streamProvisional` (on unless `false`), `system` (instructions after the " +
            "verbs' own) and `maxSteps` (8). It is experimental, as Effect's AG-UI modules are, and it is a subpath " +
            "of its own: a program that serves no AG-UI loads none of it."
        )
      ]
    })
}
