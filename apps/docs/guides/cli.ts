/**
 * The command line: the bin `effect-diagram-cli` installs, checking in CI, fixing a file in place, a diff for review, the
 * types, parts and words of a drawing, and a PNG. Every example's code runs the bin in test/code.test.ts.
 */
import { code, type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Going further",
  page: () =>
    page({
      id: "cli",
      title: "The command line",
      lede: "Check every diagram in CI, fix a file in place, review what an edit changed and write PNGs, all with " +
        "effect-diagram, the command the package effect-diagram-cli installs.",
      blocks: [
        section("ci", "Check every diagram in CI"),
        text(
          "ci-what",
          "`effect-diagram check <file>` prints its answer as JSON and exits 1 when the diagram has an error, so one " +
            "step fails a build on it. It reads Mermaid, JSON (`{ \"type\": ..., \"model\": ... }`) and the line " +
            "form. In GitHub Actions, with `effect-diagram-cli` among the dev dependencies, after `bun install`:"
        ),
        code("ci-step", "yaml", "- run: for f in docs/*.mmd; do bunx effect-diagram check \"$f\" || exit 1; done"),
        text(
          "ci-here",
          "Run over these docs' own flowcharts, every file passes but one, whose edge to `lasw` is an error."
        ),
        shows("check-in-ci", "cli-check-in-ci"),
        section("fix", "Fix a file in place"),
        text(
          "fix-what",
          "Each problem `check` names comes with its fix, a JSON Patch. `effect-diagram edit --ops fix.json " +
            "--write` applies a patch and writes the diagram back in its file's own form. `check --fix` does both " +
            "at once: it makes each problem's fix, checks again and writes the file back, never salvage's removals. " +
            "[Check and fix](/guides/check-and-fix#salvage) says what the difference is."
        ),
        shows("fix-file", "cli-fix-yaml"),
        section("diff", "Review what an edit changed"),
        text(
          "diff-what",
          "`effect-diagram diff before.mmd after.mmd` compares two diagrams of one type by key, and answers in words " +
            "and as a JSON Patch; `--png` writes both drawings side by side. Here are two versions of this " +
            "repository's ready gate, before and after its tests stage took in the docs."
        ),
        shows("review", "cli-diff-review"),
        section("inspect", "Types, parts and pictures"),
        text(
          "inspect-what",
          "`effect-diagram types` lists the types it draws, with what each is for. `draw --as parts` gives each " +
            "part's pointer, role, label and box, and `draw --png` writes the picture to look at."
        ),
        code(
          "inspect-commands",
          "sh",
          "effect-diagram types\neffect-diagram draw box.mmd --as parts\neffect-diagram draw box.mmd --png box.png --width 390"
        ),
        shows("box-model", "cli-types-marks-look"),
        section("words", "What a screen reader hears"),
        text(
          "words-what",
          "`effect-diagram draw <file> --as words` answers with the words the drawing is described by: what " +
            "`Diagram.describe` writes, and the SVG carries as its description. Every `draw` answer carries them, " +
            "beside the problems drawing found."
        ),
        shows("pkce-words", "cli-describe"),
        section("png", "A PNG"),
        text(
          "png-what",
          "`effect-diagram draw tcp.mmd --png tcp.png --width 390` writes a PNG. Its words are set in the font files " +
            "the layout measured them in, Geist, which ships in the package, so a PNG needs no font installed. " +
            "`@resvg/resvg-wasm`, the package's optional peer, draws the pixels. To write many from a program of " +
            "your own, see [With Effect](/guides/effect#repo)."
        ),
        shows("tcp-png", "png-cli-draw")
      ]
    })
}
