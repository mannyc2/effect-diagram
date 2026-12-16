/**
 * `appsCliBoundaryLaw` (specs/01-effect-conventions.md §3.8, §2.6): the library under `packages/` holds no platform
 * code, and what runs on a host lives under `apps/`.
 *
 * - No module under any package's `src/` imports a platform (`node:*`, `bun`, `bun:*`, `@effect/platform-*`) or reads
 *   one of its globals (`process`, `Bun`, `fetch`), and no package's manifest depends on one.
 * - No module imports another package's `internal/` modules, and no relative import leaves its own package.
 * - The workspace's packages form no cycle, by their manifests or by what their code imports.
 * - The command is `apps/cli` (published as `effect-diagram-cli`): its bin is there and `packages/effect-diagram-cli` is
 *   gone. That it builds, its tests pass and it packs cleanly is the `cli` test project's and check-packed's to say.
 *
 * Imports and globals are read through TypeScript 5.9's parser (the workspace's `typescript-5.9`, as bench/lib/ts.ts
 * loads it: TypeScript 7 has no JS API), so a word in a comment or a string is never taken for code. oxlint's
 * `no-restricted-imports` and `no-restricted-globals` hold the same rule for the library's `src/**` (docs/layout.md
 * LAY-08); this law holds it for every folder under `packages/`, whatever the lint config lists.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** The repository's root, its packages (the library) and its apps (the deployables and hosts). */
const places = Effect.gen(function*() {
  const path = yield* Path.Path
  const root = path.resolve(import.meta.dirname, "../../../..")
  return { root, packages: path.join(root, "packages"), apps: path.join(root, "apps") }
})

/** A platform's own modules, or an Effect platform package: none belongs in the library. */
const isPlatform = (specifier: string): boolean =>
  String.startsWith(specifier, "node:") || specifier === "bun" || String.startsWith(specifier, "bun:") ||
  String.startsWith(specifier, "@effect/platform-")

/** The platform's globals the library never reads. */
const GLOBALS: ReadonlyArray<string> = ["process", "Bun", "fetch"]

/** The folders directly under one, by path, sorted, none when it is missing; a stray file (`.DS_Store`) is no folder. */
const foldersIn = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    if (!(yield* fs.exists(dir))) return Array.empty<string>()
    const names = Array.map(
      Array.filter(yield* fs.readDirectoryEntries(dir), (e) => e.type === "Directory"),
      (e) => e.name
    )
    return Array.map(Array.sort(names, String.Order), (name) => path.join(dir, name))
  })

/** Every TypeScript module under a folder, but dependencies and build output; none when the folder is missing. */
const walk = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    if (!(yield* fs.exists(dir))) return Array.empty<string>()
    const found = yield* Effect.forEach(
      yield* fs.readDirectoryEntries(dir),
      (e) =>
        e.name === "node_modules" || e.name === "dist"
          ? Effect.succeed(Array.empty<string>())
          : e.type === "Directory"
          ? walk(path.join(dir, e.name))
          : Effect.succeed(
            /\.(ts|tsx|mts)$/.test(e.name) && !String.endsWith(e.name, ".d.ts")
              ? Array.of(path.join(dir, e.name))
              : Array.empty<string>()
          ),
      { concurrency: 1 }
    )
    return Array.flatten(found)
  })

/** What a module imports (static, type-only, re-exported and dynamic alike) and which platform globals it reads. */
interface Read {
  readonly specifiers: ReadonlyArray<string>
  readonly globals: ReadonlyArray<string>
}

// The parser's types are not worth carrying for one walk.
// oxlint-disable-next-line typescript/no-explicit-any
type TypeScript = any

/** TypeScript 5.9's parser. */
const parser = Effect.gen(function*() {
  const file = (yield* Path.Path).join(import.meta.dirname, "../../../../node_modules/typescript-5.9/lib/typescript.js")
  const loaded: { readonly default: TypeScript } = yield* Effect.promise(() => import(file))
  return loaded.default
})

/** The module a node imports, when it is an import or re-export, a dynamic `import("...")` or an `import("...")` type. */
const specifierOf = (ts: TypeScript, node: TypeScript): string | undefined => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : undefined
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    const [first] = node.arguments
    return first !== undefined && ts.isStringLiteralLike(first) ? first.text : undefined
  }
  return ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal.text : undefined
}

/** The declarations whose name is a name of the module's own, shadowing a global of that name. */
const DECLARES: ReadonlyArray<string> = [
  "isVariableDeclaration",
  "isParameter",
  "isFunctionDeclaration",
  "isClassDeclaration",
  "isImportSpecifier",
  "isImportClause",
  "isNamespaceImport",
  "isBindingElement"
]

/** The members whose name is a property's, never a reference to a global: `x.fetch`, `{ fetch: 1 }`, `fetch(): ...`. */
const MEMBERS: ReadonlyArray<string> = [
  "isPropertyAccessExpression",
  "isPropertyAssignment",
  "isPropertySignature",
  "isPropertyDeclaration",
  "isMethodDeclaration",
  "isMethodSignature",
  "isGetAccessor",
  "isSetAccessor",
  "isEnumMember"
]

/** What an identifier that spells a platform global is where it stands: a declaration, a member's name, or a use. */
const roleOf = (ts: TypeScript, node: TypeScript): "declared" | "member" | "used" => {
  const parent = node.parent
  if (parent === undefined) return "used"
  if (ts.isQualifiedName(parent) && parent.right === node) return "member"
  if (parent.name !== node) return "used"
  if (Array.some(DECLARES, (is) => ts[is](parent))) return "declared"
  return Array.some(MEMBERS, (is) => ts[is](parent)) ? "member" : "used"
}

/**
 * A module's imports and the platform globals it reads. A global counts where its name is a reference: not a property
 * (`options.fetch`, `{ fetch: ... }`, `readonly fetch: ...`), and not a name the module declares itself.
 */
const readModule = Effect.fnUntraced(function*(ts: TypeScript, file: string) {
  const fs = yield* FileSystem.FileSystem
  const source = ts.createSourceFile(file, yield* fs.readFileString(file), ts.ScriptTarget.Latest, true)
  const specifiers: Array<string> = []
  const used = new Set<string>()
  const declared = new Set<string>()
  const visit = (node: TypeScript): void => {
    const specifier = specifierOf(ts, node)
    if (specifier !== undefined) specifiers.push(specifier)
    else if (ts.isIdentifier(node) && Array.contains(GLOBALS, node.text)) {
      const role = roleOf(ts, node)
      if (role === "declared") declared.add(node.text)
      else if (role === "used") used.add(node.text)
    }
    node.forEachChild(visit)
  }
  visit(source)
  return { specifiers, globals: Array.filter([...used], (name) => !declared.has(name)) } satisfies Read
})

/** A bare specifier's package: `@effect-diagram/scene/Scene` is `@effect-diagram/scene`, `effect/Schema` is `effect`. */
const packageName = (specifier: string): string =>
  Array.join(Array.take(String.split(specifier, "/"), String.startsWith(specifier, "@") ? 2 : 1), "/")

/** What the law reads of a package.json. */
const Manifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    private: Schema.optional(Schema.Boolean),
    bin: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    repository: Schema.optional(Schema.Struct({ directory: Schema.optional(Schema.String) })),
    dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    peerDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String))
  })
)

const decodeManifest = Schema.decodeEffect(Manifest)

/** A workspace member: its folder, its manifest, and each of its modules (under `src/` and `bin/`) as read. */
interface Member {
  readonly dir: string
  readonly manifest: typeof Manifest.Type
  readonly modules: ReadonlyArray<readonly [string, Read]>
}

/** Every folder with a package.json under `packages/` and `apps/`, each module of its `src/` and `bin/` read. */
const members = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { apps, packages } = yield* places
  const ts = yield* parser
  const dirs = [...(yield* foldersIn(packages)), ...(yield* foldersIn(apps))]
  const found = yield* Effect.forEach(dirs, (dir) =>
    Effect.gen(function*() {
      const file = path.join(dir, "package.json")
      if (!(yield* fs.exists(file))) return Array.empty<Member>()
      const manifest = yield* decodeManifest(yield* fs.readFileString(file))
      const files = Array.flatten(
        yield* Effect.forEach(["src", "bin"], (sub) => walk(path.join(dir, sub)), { concurrency: 1 })
      )
      const modules = yield* Effect.forEach(
        files,
        (f) => Effect.map(readModule(ts, f), (read) => [f, read] as const),
        { concurrency: 16 }
      )
      return Array.of<Member>({ dir, manifest, modules })
    }), { concurrency: 1 })
  return Array.flatten(found)
})

/** A cycle in a graph of names, as the path round it, or none. */
const cycleIn = (edges: ReadonlyMap<string, ReadonlySet<string>>): ReadonlyArray<string> => {
  const state = new Map<string, "open" | "done">()
  const stack: Array<string> = []
  const visit = (node: string): ReadonlyArray<string> => {
    state.set(node, "open")
    stack.push(node)
    for (const next of edges.get(node) ?? []) {
      if (state.get(next) === "open") return [...stack.slice(stack.indexOf(next)), next]
      if (state.get(next) === undefined) {
        const found = visit(next)
        if (found.length > 0) return found
      }
    }
    stack.pop()
    state.set(node, "done")
    return []
  }
  for (const node of edges.keys()) {
    if (state.get(node) === undefined) {
      const found = visit(node)
      if (found.length > 0) return found
    }
  }
  return []
}

describe("appsCliBoundaryLaw (specs/01 §3.8)", () => {
  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("keeps platform imports, platform globals and platform dependencies out of packages/", () =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const { packages, root } = yield* places
        const library = Array.filter(yield* members, (m) => path.dirname(m.dir) === packages)
        const bad = Array.flatMap(library, (m) => [
          ...Array.flatMap(m.modules, ([file, read]) => [
            ...Array.map(Array.filter(read.specifiers, isPlatform), (s) => `${path.relative(root, file)} imports ${s}`),
            ...Array.map(read.globals, (g) => `${path.relative(root, file)} reads the global ${g}`)
          ]),
          ...Array.map(
            Array.filter(
              Record.keys({ ...m.manifest.dependencies, ...m.manifest.peerDependencies }),
              isPlatform
            ),
            (name) => `${m.manifest.name} depends on ${name}`
          )
        ])
        expect(library.length).toBeGreaterThan(0)
        expect(bad).toEqual([])
      }))

    it.effect("imports no other package's internal modules, and no relative import leaves its package", () =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const { root } = yield* places
        const all = yield* members
        const bad = Array.flatMap(
          all,
          (m) =>
            Array.flatMap(m.modules, ([file, read]) =>
              Array.flatMap(read.specifiers, (s) => {
                const where = `${path.relative(root, file)} -> ${s}`
                if (String.startsWith(s, ".")) {
                  const to = path.relative(m.dir, path.resolve(path.dirname(file), s))
                  return String.startsWith(to, "..") ? [`${where} leaves ${m.manifest.name}`] : []
                }
                const pkg = packageName(s)
                const rest = String.slice(s, pkg.length + 1)
                return pkg !== m.manifest.name && /^internal(\/|$)/.test(rest) ? [`${where} reaches inside ${pkg}`] : []
              }))
        )
        expect(bad).toEqual([])
      }))

    it.effect("forms no cycle among the workspace's packages, by manifest or by import", () =>
      Effect.gen(function*() {
        const all = yield* members
        const names = new Set(Array.map(all, (m) => m.manifest.name))
        const byManifest = new Map(Array.map(all, (m) =>
          [
            m.manifest.name,
            new Set(Array.filter(
              Record.keys({ ...m.manifest.dependencies, ...m.manifest.peerDependencies }),
              (name) => names.has(name) && name !== m.manifest.name
            ))
          ] as const))
        const byImport = new Map(Array.map(all, (m) =>
          [
            m.manifest.name,
            new Set(Array.filter(
              Array.map(
                Array.filter(
                  Array.flatMap(m.modules, ([, read]) => read.specifiers),
                  (s) => !String.startsWith(s, ".")
                ),
                packageName
              ),
              (name) => names.has(name) && name !== m.manifest.name
            ))
          ] as const))
        expect(cycleIn(byManifest)).toEqual([])
        expect(cycleIn(byImport)).toEqual([])
      }))

    it.effect("keeps the command in apps/cli, published as effect-diagram-cli, with its bin there", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { apps, packages } = yield* places
        expect(yield* fs.exists(path.join(packages, "effect-diagram-cli"))).toBe(false)
        const cli = Array.filter(yield* members, (m) => m.dir === path.join(apps, "cli"))
        expect(Array.map(cli, (m) => m.manifest.name)).toEqual(["effect-diagram-cli"])
        const [manifest] = Array.map(cli, (m) => m.manifest)
        expect(manifest?.private).toBeUndefined()
        expect(manifest?.repository?.directory).toBe("apps/cli")
        expect(manifest?.bin).toEqual({ "effect-diagram": "./bin/effect-diagram.ts" })
        expect(yield* fs.exists(path.join(apps, "cli", "bin", "effect-diagram.ts"))).toBe(true)
      }))
  })
})
