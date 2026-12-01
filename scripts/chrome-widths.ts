/**
 * Records how wide headless Chrome draws a fixed list of labels in Geist, so `test/Measure.test.ts` can hold
 * the font table to the browser with no browser in the test. Each label is measured at 14 pixels in regular,
 * bold (600) and mono, both by the canvas's `measureText` and by a span's width, with the font files in fonts/
 * embedded in the page and the font stacks `Paint.css` writes, so a character Geist lacks falls back as it does
 * in a drawing.
 *
 *   bun scripts/chrome-widths.ts          writes test/fixtures/chrome-widths.json
 *
 * Run it again when the font files or the list change.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Config, Console, Effect, FileSystem, Path, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

const DEFAULT_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

/** Labels like the ones kace's diagrams and Mermaid's docs hold, with kerning pairs, digits and punctuation. */
export const LABELS: ReadonlyArray<string> = [
  "Faheem Akram",
  "LabelsBank.com",
  "Crypto exchange wallet",
  "Bank account",
  "In Pakistan",
  "The website",
  "Charged",
  "owns",
  "held",
  "Shipper",
  "pays $2 a label",
  "? pays USPS how much",
  "Postage paid",
  "Intelligent Mail barcode",
  "Package Tracking Record",
  "Is it valid?",
  "Yes",
  "No",
  "Start",
  "End",
  "Wave",
  "AVATAR",
  "Toyota Yaris",
  "WAVY LAVA",
  "Type checks",
  "Your account",
  "Tracking number 9400 1000 0000 0000 0000 00",
  "eVS® manifest",
  "PC Postage",
  "Refund request",
  "Revenue assurance",
  "Short-paid",
  "“Quoted” — and dashed",
  "Lorem ipsum dolor sit amet",
  "A → B",
  "Sent ← Received",
  "↑ up ↓ down",
  "1,234.56",
  "(optional)",
  "Café au lait",
  "Œuvre & co.",
  "user@example.com",
  "x = f(y)",
  "Hard to reach",
  "Process data",
  "Decision",
  "Database",
  "Christmas",
  "Go shopping",
  "Let me think",
  "Laptop",
  "iPhone",
  "Car"
]

const html = Effect.fnUntraced(function*(fontsDir: string) {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const font = (file: string) =>
    Effect.map(fs.readFile(path.join(fontsDir, file)), (bytes) => `data:font/woff2;base64,${Buffer.from(bytes).toString("base64")}`)
  const [sans, mono] = yield* Effect.zip(font("geist-latin.woff2"), font("geist-mono-latin.woff2"), { concurrent: true })
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Geist'; font-weight: 400 700; src: url('${sans}') format('woff2'); }
@font-face { font-family: 'Geist Mono'; font-weight: 400 500; src: url('${mono}') format('woff2'); }
span { white-space: pre; position: absolute; font-size: 14px; }
</style></head><body><pre id="out">waiting</pre><script>
const LABELS = ${JSON.stringify(LABELS)};
const SANS = "Geist, ui-sans-serif, system-ui, sans-serif";
const MONO = "'Geist Mono', ui-monospace, monospace";
const FACES = [
  { name: "regular", css: "400 14px " + SANS, family: SANS, weight: "400" },
  { name: "bold", css: "600 14px " + SANS, family: SANS, weight: "600" },
  { name: "mono", css: "400 14px " + MONO, family: MONO, weight: "400" }
];
(async () => {
  for (const face of FACES) await document.fonts.load(face.css, "AaBb");
  await document.fonts.ready;
  const ctx = new OffscreenCanvas(1, 1).getContext("2d");
  const out = {};
  for (const face of FACES) {
    ctx.font = face.css;
    out[face.name] = LABELS.map((label) => {
      const span = document.createElement("span");
      span.style.fontFamily = face.family;
      span.style.fontWeight = face.weight;
      span.textContent = label;
      document.body.appendChild(span);
      const width = span.getBoundingClientRect().width;
      span.remove();
      return { label, canvas: Math.round(ctx.measureText(label).width * 1000) / 1000, span: Math.round(width * 1000) / 1000 };
    });
  }
  out.loaded = FACES.map((face) => document.fonts.check(face.css, "Aa"));
  document.getElementById("out").textContent = JSON.stringify(out);
})();
</script></body></html>`
})

const exec = (cmd: string, args: ReadonlyArray<string>) =>
  Effect.scoped(Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(ChildProcess.make(cmd, [...args]))
    const [stdout, stderr] = yield* Effect.zip(
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
      { concurrent: true }
    )
    yield* handle.exitCode
    return { stdout, stderr }
  }))

const main = Effect.scoped(Effect.gen(function*() {
  const [fs, path, chrome] = yield* Effect.all([
    FileSystem.FileSystem,
    Path.Path,
    Config.String("CHROME").pipe(Config.withDefault(DEFAULT_CHROME))
  ])
  const fontsDir = path.join(import.meta.dirname, "../fonts")
  const out = path.join(import.meta.dirname, "../test/fixtures/chrome-widths.json")
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "chrome-widths-" })
  const page = path.join(dir, "widths.html")
  yield* fs.writeFileString(page, yield* html(fontsDir))
  const [run, versionRun] = yield* Effect.zip(
    exec(chrome, ["--headless=new", "--disable-gpu", "--virtual-time-budget=10000", "--dump-dom", `file://${page}`]),
    exec(chrome, ["--version"]),
    { concurrent: true }
  )
  const match = /<pre id="out">([\s\S]*?)<\/pre>/.exec(run.stdout)
  if (match === null || match[1] === "waiting") return yield* Effect.fail(new Error(`Chrome didn't finish measuring:\n${run.stderr.slice(0, 2000)}`))
  const recorded = JSON.parse(match[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"))
  if (!(recorded.loaded as Array<boolean>).every(Boolean)) return yield* Effect.fail(new Error("Chrome measured before Geist loaded"))
  const version = versionRun.stdout.trim()
  yield* fs.writeFileString(out, `${JSON.stringify({ chrome: version, size: 14, ...recorded, loaded: undefined }, null, 1)}\n`)
  yield* Console.log(`wrote ${out} from ${version}`)
}))

if (import.meta.main) {
  main.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
