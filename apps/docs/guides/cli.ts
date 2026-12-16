/**
 * The command line: the bin `effect-diagram-cli` installs, checking in CI, fixing a file in place, a diff for review, the
 * types, parts and words of a drawing, a PNG, a film of a build or of a scene, a config file of your own layers,
 * pictures by address, `--watch`, and traces to Effect's DevTools or an OpenTelemetry collector. Every example's code
 * runs the bin in test/code/bin.test.ts.
 */
import { code, type Guide, note, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Going further",
  page: () =>
    page({
      id: "cli",
      title: "The command line",
      lede: "Check every diagram in CI, fix a file in place, review what an edit changed, write PNGs and film a " +
        "build or a scene, all with effect-diagram, the command the package effect-diagram-cli installs.",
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
          "`effect-diagram types` lists the types it draws, with what each is for, then says on stderr what the " +
            "command can do here: PNGs, pictures by address, faces beyond the default and ffmpeg, each found or not. " +
            "`effect-diagram doctor` says the same with the config file it read, and tries the rasterizer on one " +
            "pixel. `draw --as parts` gives each part's pointer, role, label and box, and `draw --png` writes the " +
            "picture to look at."
        ),
        code(
          "inspect-commands",
          "sh",
          "effect-diagram types\neffect-diagram doctor\neffect-diagram draw box.mmd --as parts\neffect-diagram draw box.mmd --png box.png --width 390"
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
        shows("tcp-png", "png-cli-draw"),
        section("render", "Film a build"),
        text(
          "render-what",
          "`effect-diagram render <file>` films a diagram's build, its parts revealed one by one (`Motion.build`), " +
            "with `Frames.stream`. By default it writes numbered PNG frames into a folder beside the file (`tcp.mmd` " +
            "to `tcp-frames`). `--to mp4`, `webm` or `mov` writes a video through ffmpeg, which it looks for on PATH " +
            "only then and never installs. `--to rgba` writes raw frames to stdout for a pipe of your own (never to " +
            "a terminal) and puts its answer on stderr. `--fps` (30), `--scale` (device pixels per CSS pixel, 1), " +
            "`--background` (transparent, but the canvas for mp4, which holds no alpha) and `--out` set the rest."
        ),
        code(
          "render-commands",
          "sh",
          "effect-diagram render tcp.mmd\neffect-diagram render tcp.mmd --to mp4 --fps 60 --scale 2\n" +
            "effect-diagram render reel.ts --to webm --out reel.webm\neffect-diagram render story.json --to mp4"
        ),
        text(
          "render-module",
          "A `.ts` or `.js` file is a module whose default export is a `Frames.Seekable`, an animation of your own " +
            "such as a `Motion` timeline, filmed the same way. A JSON file with a `base` and `entries` is a " +
            "story, as `Story.toSpec` writes one (`Story.SpecSchema`): its entries are drawn and played in " +
            "order, as `Story.compile` plays them ([Motion](/guides/motion#reel)). A folder of frames or a video " +
            "is written whole or not at all."
        ),
        section("film", "Film a scene"),
        text(
          "film-what",
          "`effect-diagram film <file>` records a film on a page of its own, with no browser. Each cast member's " +
            "script is planned into its line, and every frame is drawn and captured. The file is a film as JSON, the " +
            "one the agent's `film_plan` tool plans (`Agent.FilmInput`: a page, a cast of the types served, each " +
            "with a first state and a script, and a rate). It can also be a `.ts` or `.js` module whose default " +
            "export is a film, as that data or made with `Film.make`. Its frames go where `render`'s go: PNG frames, " +
            "raw RGBA or a video. `--to svg` writes each frame's SVG into a folder instead, and needs no rasterizer. " +
            "There is no `--fps`, because the rate is the film's own."
        ),
        code(
          "film-commands",
          "sh",
          "effect-diagram film hero.json\neffect-diagram film hero.json --to mp4 --scale 2\n" +
            "effect-diagram film scene.ts --to svg --out frames"
        ),
        text(
          "film-answer",
          "The answer is JSON. It lists the film's problems, each at its place in the film as written " +
            "(`/cast/1/script/entries/0`), how many frames were made at what size and rate, and where they went. " +
            "When no line of the cast can be planned, nothing is filmed, and the command exits 1, as `check` does."
        ),
        section("config", "Your own fonts, types and engines"),
        text(
          "config-what",
          "`--config <file>`, on any subcommand, loads a file of layers; with no flag, `./effect-diagram.config.ts` " +
            "is loaded when there is one. Its default export is a record of slots, each one layer: `fonts` " +
            "(`Text.Fonts`), `assets` (`Assets.Assets`), `rasterizer` (`Png.Rasterizer`), `engines` " +
            "(`Layout.register`) and `types` (`Diagram.register`). They are built in that order, each with the " +
            "command's services and the slots before it, and each is checked against what it promises: a slot that " +
            "builds but holds nothing of its service fails, with one line saying which."
        ),
        code(
          "config-file",
          "ts",
          "// effect-diagram.config.ts\n" +
            "import type * as Cli from \"effect-diagram/Cli\"\n" +
            "import * as Diagram from \"effect-diagram/Diagram\"\n" +
            "import { Roadmap } from \"./roadmap.ts\"\n\n" +
            "export default { types: Diagram.register([Roadmap]) } satisfies Cli.Config"
        ),
        text(
          "config-override",
          "A `types` or `engines` slot may not take a name the command already serves, so a config never replaces " +
            "a built-in type by accident; `override: { types: [\"flowchart\"] }` says it means to. To write the " +
            "type itself, see [A type of your own](/guides/own-type)."
        ),
        section("assets", "Pictures by address"),
        text(
          "assets-what",
          "A diagram may name a picture by its web address. The command fetches none unless the config's `assets` " +
            "slot says which: `Assets.layerHttp({ allow })`, where `allow` is asked of the first address and of " +
            "every redirect. The slot leaves its `HttpClient` to the command, which `Cli.Config` types."
        ),
        code(
          "assets-config",
          "ts",
          "// effect-diagram.config.ts\n" +
            "import * as Assets from \"effect-diagram/Assets\"\n" +
            "import type * as Cli from \"effect-diagram/Cli\"\n\n" +
            "export default {\n" +
            "  assets: Assets.layerHttp({ allow: (url) => url.hostname === \"img.example.com\" })\n" +
            "} satisfies Cli.Config"
        ),
        text(
          "assets-pinned",
          "The command's own client resolves and pins each request. It looks the name up itself and refuses it, " +
            "unsent, when any address it resolves to is loopback, link-local or private. Then it connects to the " +
            "addresses it checked, the next while one cannot be reached, with the name kept for the `Host` header " +
            "and for TLS. A name that answers otherwise when it is looked up a second time (DNS rebinding) is " +
            "never reached. `layerHttp` checks the rest: the bytes' own signature (an SVG labelled as a PNG is " +
            "refused), `maxBytes` as the body streams (20 MiB), `maxPixels` read from the header (64 million), " +
            "`maxRedirects` (5) and `timeout` (10 seconds). A picture that is refused draws as a dashed " +
            "placeholder, with a warning that says which and why."
        ),
        note(
          "assets-fallback",
          "A slot that takes an `HttpClient` gets the command's. Under a host that serves none (a program of " +
            "your own running `effect-diagram/Cli` without one), it gets a client that refuses every request, " +
            "unsent, so a config never reaches the network through a client nobody chose."
        ),
        section("watch", "Run again on every save"),
        text(
          "watch-what",
          "`--watch`, on any subcommand but `mcp`, keeps the command running: it runs once, then again whenever " +
            "the config file changes (`--config`'s, else `./effect-diagram.config.ts`, even one written after it " +
            "starts), or a diagram file it reads, or a module beside either, which is what a config imports from " +
            "its folder."
        ),
        code(
          "watch-commands",
          "sh",
          "effect-diagram draw flow.mmd --png flow.png --watch\neffect-diagram check flow.mmd --watch"
        ),
        text(
          "watch-how",
          "Each run after a change imports the config and those modules anew and builds the command's services " +
            "and the config's layers afresh, the rasterizer among them. The build before it is released first: " +
            "its finalizers run, so what a slot held open, a worker pool or a browser, is closed and not left " +
            "behind. The layers are kept in Effect's `LayerRef`, so the runs between two changes share one build. " +
            "A change stops a run still going. A run or a config that fails says why on stderr, and the next " +
            "change runs it again. Ctrl-C stops the watch. `mcp` is never run again mid-session, since that would " +
            "end the session its client holds: under `--watch` it runs once. A JSON file a flag names is not " +
            "watched, and a module the config imports from another folder is read again only with the config."
        ),
        section("telemetry", "Traces, metrics and logs"),
        text(
          "telemetry-what",
          "Every draw runs as spans ([With Effect](/guides/effect#spans)), and two flags, on any subcommand, send " +
            "them somewhere. Both come before any `--`, and `effect-diagram --help` names them with `--watch`.\n\n" +
            "- `--devtools[=url]` sends traces to Effect's DevTools, at `ws://localhost:34437` unless given a URL.\n" +
            "- `--otlp[=url]` sends traces, metrics and logs to an OpenTelemetry collector as OTLP JSON over HTTP, " +
            "at `http://localhost:4318` unless given a URL, under the service name `effect-diagram`. They are " +
            "flushed when the command ends."
        ),
        code(
          "telemetry-commands",
          "sh",
          "effect-diagram draw flow.mmd --devtools\n" +
            "effect-diagram render reel.ts --to mp4 --otlp=http://collector.internal:4318"
        ),
        text(
          "telemetry-env",
          "The command's own knobs are environment variables, read once as it starts. A flag wins over its " +
            "variable, and a malformed value (workers that are not a whole number) stops the command with one line " +
            "on stderr.\n\n" +
            "- `ED_OTLP_URL`: the collector `--otlp` would name.\n" +
            "- `ED_DEVTOOLS_URL`: the DevTools URL `--devtools` would name.\n" +
            "- `ED_WORKERS`: draw PNG frames on this many worker threads; 0 or less, in place.\n" +
            "- `ED_FFMPEG`: the ffmpeg to run, tried before the one on PATH.\n" +
            "- `ED_LOG_LEVEL`: the least level logged on stderr (`Info` unless set).\n\n" +
            "The library reads no environment at all: these belong to the command, and a config file's slots are " +
            "set in the file."
        )
      ]
    })
}
