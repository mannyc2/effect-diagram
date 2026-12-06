/**
 * The docs app uses the library as any app does (step 14's gate): every `effect-diagram` import names an entry of
 * the package's `exports`, nothing reaches into `internal/` or by a relative path into packages/, and the
 * character's own files never name the `@effect-diagram/source` condition (only the build's command line does).
 * Effect and Effect UI are allowed. No model SDK is imported and no model provider's API is named anywhere in the
 * app: the character offers tours, never a model.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { appDir } from "../src/files.ts"

const root = join(appDir, "../..")
const pkgDir = join(root, "packages/effect-diagram")
const exportsOf = (JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as {
  readonly exports: Readonly<Record<string, unknown>>
}).exports
const exactEntries = new Set<string>()
const patternEntries: Array<readonly [string, string, string]> = []
for (const [k, v] of Object.entries(exportsOf)) {
  const full = k === "." ? "effect-diagram" : `effect-diagram/${k.slice(2)}`
  const star = full.indexOf("*")
  if (star < 0) {
    exactEntries.add(full)
  } else {
    const src = typeof v === "object" && v !== null && "@effect-diagram/source" in v
      ? String((v as Record<string, unknown>)["@effect-diagram/source"])
      : undefined
    if (src !== undefined) patternEntries.push([full.slice(0, star), full.slice(star + 1), src])
  }
}
const isExported = (spec: string): boolean => {
  if (exactEntries.has(spec)) return true
  for (const [pre, suf, src] of patternEntries) {
    if (spec.startsWith(pre) && spec.endsWith(suf) && spec.length > pre.length + suf.length) {
      const mid = spec.slice(pre.length, suf.length === 0 ? undefined : -suf.length)
      if (!mid.includes("/") && existsSync(join(pkgDir, src.replace("*", mid)))) return true
    }
  }
  return false
}

const skip = new Set(["dist", "node_modules", ".build", "exp"])
const filesUnder = (dir: string, ext: RegExp): ReadonlyArray<string> =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (skip.has(d.name)) return []
    const full = join(dir, d.name)
    return d.isDirectory() ? filesUnder(full, ext) : ext.test(d.name) ? [full] : []
  })

const sources = filesUnder(appDir, /\.tsx?$/)
/** The specifiers a module imports. One the build writes from a template (`effect-diagram/types/${key}`) is left out. */
const specifiers = (text: string): ReadonlyArray<string> =>
  [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)].map((m) => m[1]!).filter((s) =>
    !s.includes("${")
  )

/** Model SDKs and AI modules: none belongs in the docs app. */
const MODEL_SDK =
  /^(@anthropic-ai\/|openai$|@openai\/|@google\/(generative-ai|genai)|@ai-sdk\/|ai$|langchain|@langchain\/|@effect\/ai|@mistralai\/|cohere-ai|ollama|groq-sdk|effect\/(unstable\/)?ai\b)/
/** Model providers' API hosts. */
const PROVIDER =
  /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|api\.mistral\.ai|api\.cohere\.(ai|com)|api\.groq\.com|openrouter\.ai|bedrock-runtime/

describe("the docs app's imports", () => {
  it("name only the package's exports, never internal/ or a path into packages/", () => {
    const bad: Array<string> = []
    for (const file of sources) {
      const rel = relative(root, file)
      for (const spec of specifiers(readFileSync(file, "utf8"))) {
        if (spec.startsWith("effect-diagram") && !isExported(spec)) {
          bad.push(`${rel}: ${spec} is not an export of effect-diagram`)
        }
        if (/(^|\/)internal(\/|$)/.test(spec) && !spec.startsWith("effect/")) {
          bad.push(`${rel}: ${spec} reaches into internal/`)
        }
        if (spec.startsWith(".") && relative(root, join(file, "..", spec)).startsWith("packages/")) {
          bad.push(`${rel}: ${spec} is a path into packages/`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it("keep the source condition out of the character's files", () => {
    const character = sources.filter((f) => f.includes(`${join("src", "character")}/`))
    expect(character.length).toBeGreaterThan(5)
    expect(
      character.filter((f) => readFileSync(f, "utf8").includes("@effect-diagram/source")).map((f) => relative(root, f))
    ).toEqual([])
  })

  it("import no model SDK and name no model provider", () => {
    const bad: Array<string> = []
    for (const file of sources) {
      for (const spec of specifiers(readFileSync(file, "utf8"))) {
        if (MODEL_SDK.test(spec)) bad.push(`${relative(root, file)}: ${spec}`)
      }
    }
    for (const file of filesUnder(appDir, /\.(tsx?|json|html|md|css)$/)) {
      if (file !== fileURLToPath(import.meta.url) && PROVIDER.test(readFileSync(file, "utf8"))) {
        bad.push(`${relative(root, file)} names a model provider's API`)
      }
    }
    const deps = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")) as Record<
      string,
      Record<string, string> | undefined
    >
    for (const name of Object.keys({ ...deps["dependencies"], ...deps["devDependencies"] })) {
      if (MODEL_SDK.test(name)) bad.push(`package.json: ${name}`)
    }
    expect(bad).toEqual([])
  })
})
