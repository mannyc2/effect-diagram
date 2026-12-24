/**
 * A `Visual` as JSON and back (`fold`, `unfold`), as `DiagramLaws.visualFoldRoundTripLaw` reads it. The fold reads the
 * node kinds a diagram's visual holds today: scene leaves (`Visual.fromScene`, each run of a drawing's marks for one
 * part), the canvas they sit on, the backdrop under it (the drawing emptied of marks), nothing (`Visual.empty`), and a
 * layout of one's own by its registered key, each with the names bound to it and the point it is placed at; any other
 * kind is refused by name, never dropped.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Solver from "@effect-diagram/layout/Solver"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const readScene = /*#__PURE__*/ Schema.decodeUnknownResult(Scene.Schema)
const Json = /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown)
const readJson = /*#__PURE__*/ Schema.decodeUnknownResult(Json)
const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(Json)

/** A layout of one's own, as a fold reads it back: its solve, at the version it was written for. */
export interface Registered {
  readonly version: number
  readonly solve: (
    measured: ReadonlyMap<string, Solver.Size>,
    constraints: Visual.BoxConstraints
  ) => Visual.LayoutResult
}

/** The layouts of one's own a fold may read back, by key. */
export type Registry = ReadonlyMap<string, Registered>

/**
 * A visual as JSON, by its own `toJSON`: a closure is written as `"<function>"`, never as code. Empty where it
 * does not write (a cycle).
 */
export const fold = (visual: Visual.Visual): string => Result.getOrElse(writeJson(visual), () => "")

const isRecord = (u: unknown): u is Readonly<Record<string, unknown>> => Predicate.isObject(u) && !Array.isArray(u)

/** Whether a node read back has this tag; its fields stay unknowns, read one by one. */
const hasTag = (u: Readonly<Record<string, unknown>>, tag: string): boolean => Predicate.isTagged(u, tag)

const isPoint = (u: unknown): u is Scene.Point =>
  isRecord(u) && typeof u["x"] === "number" && typeof u["y"] === "number" && Record.size(u) === 2

/** A node read back with the fields every kind may carry: the names bound to it and where it is placed. */
const node = (u: unknown, registry: Registry): Result.Result<Visual.Visual, string> =>
  Result.flatMap(kind(u, registry), (visual) => {
    if (!isRecord(u)) return Result.succeed(visual)
    const names = u["names"]
    const at = u["at"]
    if (at !== undefined && !isPoint(at)) return Result.fail("a node is placed at an anchor, which does not fold")
    const bound = Array.isArray(names)
      ? Array.reduce(Array.filter(names, Predicate.isString), visual, (v, name) => Visual.bind(v, Visual.ref(name)))
      : visual
    return Result.succeed(at === undefined ? bound : Visual.place(bound, at))
  })

const kids = (u: unknown, registry: Registry): Result.Result<ReadonlyArray<Visual.Visual>, string> => {
  if (!Array.isArray(u)) return Result.fail("a container has no children")
  return Result.all(Array.map(u, (k) => node(k, registry)))
}

/** A sync node as a backdrop takes it: a canvas of scene leaves, each with its names and place, or a backdrop. */
const syncNode = (u: unknown): Result.Result<Visual.Visual, string> => {
  if (!isRecord(u)) return Result.fail("a node is no object")
  const names = u["names"]
  const at = u["at"]
  if (at !== undefined && !isPoint(at)) return Result.fail("a node is placed at an anchor, which does not fold")
  const common = (v: Visual.Visual): Visual.Visual => {
    const bound = Array.isArray(names)
      ? Array.reduce(Array.filter(names, Predicate.isString), v, (w, name) => Visual.bind(w, Visual.ref(name)))
      : v
    return at === undefined ? bound : Visual.place(bound, at)
  }
  if (hasTag(u, "FromScene")) {
    return Result.mapBoth(readScene(u["scene"]), {
      onFailure: (e) => `a scene leaf's scene does not read: ${e.message}`,
      onSuccess: (scene) => common(Visual.fromScene(scene))
    })
  }
  if (hasTag(u, "Canvas")) {
    const options = isRecord(u["options"]) ? u["options"] : {}
    const solver = options["solver"]
    const children = u["children"]
    if (!Array.isArray(children)) return Result.fail("a canvas has no children")
    return Result.map(
      Result.all(Array.map(children, syncNode)),
      (kids) => common(Visual.canvas(kids, Predicate.isString(solver) ? { solver } : undefined))
    )
  }
  // A drawing given as a visual (C1) is a backdrop over the type's own, itself a backdrop.
  if (hasTag(u, "Backdrop")) return Result.map(backdropOf(u), common)
  const tag = u["_tag"]
  return Result.fail(`a ${Predicate.isString(tag) ? tag : "nameless"} backdrop does not fold yet`)
}

/** A canvas read back: its children, its fixed size and the solver that filled it. */
const canvasOf = (u: Readonly<Record<string, unknown>>, registry: Registry): Result.Result<Visual.Visual, string> => {
  const options = isRecord(u["options"]) ? u["options"] : {}
  const width = options["width"]
  const height = options["height"]
  const solver = options["solver"]
  return Result.map(kids(u["children"], registry), (children) =>
    Visual.canvas(children, {
      ...(typeof width === "number" ? { width } : {}),
      ...(typeof height === "number" ? { height } : {}),
      ...(typeof solver === "string" ? { solver } : {})
    }))
}

/** A backdrop read back, over the one host a diagram's visual has: a scene leaf. */
const backdropOf = (u: Readonly<Record<string, unknown>>): Result.Result<Visual.Visual, string> => {
  const host = u["child"]
  if (!isRecord(host) || !hasTag(host, "FromScene") || host["id"] !== undefined) {
    return Result.fail("a backdrop over other than a scene leaf does not fold yet")
  }
  return Result.flatMap(syncNode(u["backdrop"]), (back) =>
    Result.mapBoth(readScene(host["scene"]), {
      onFailure: (e) => `a backdrop's host scene does not read: ${e.message}`,
      onSuccess: (scene) => Visual.withBackdrop(Visual.fromScene(scene), back)
    }))
}

const kind = (u: unknown, registry: Registry): Result.Result<Visual.Visual, string> => {
  if (!isRecord(u)) return Result.fail("a node is no object")
  if (hasTag(u, "Empty")) return Result.succeed(Visual.empty)
  if (hasTag(u, "Canvas")) return canvasOf(u, registry)
  if (hasTag(u, "Backdrop")) return backdropOf(u)
  if (hasTag(u, "FromScene")) {
    const id = u["id"]
    return Result.mapBoth(readScene(u["scene"]), {
      onFailure: (e) => `a scene leaf's scene does not read: ${e.message}`,
      onSuccess: (scene) => Visual.fromScene(scene, typeof id === "string" ? { id } : undefined)
    })
  }
  if (hasTag(u, "Custom")) {
    const key = u["key"]
    const version = u["version"]
    const kids = u["children"]
    if (typeof key !== "string" || typeof version !== "number") return Result.fail("a layout of one's own has no key")
    const found = registry.get(key)
    if (found === undefined) return Result.fail(`no layout is registered as ${key}`)
    if (found.version !== version) return Result.fail(`${key} is registered at ${found.version}, not ${version}`)
    if (!Array.isArray(kids)) return Result.fail(`${key} has no children`)
    const children: Array<{ readonly id: string; readonly visual: Visual.Visual }> = []
    for (const kid of kids) {
      if (!isRecord(kid) || typeof kid["id"] !== "string") return Result.fail(`a child of ${key} has no id`)
      const visual = node(kid["visual"], registry)
      if (Result.isFailure(visual)) return visual
      children.push({ id: kid["id"], visual: visual.success })
    }
    return Result.succeed(Visual.customLayout({ key, version, children, solve: found.solve }))
  }
  const tag = u["_tag"]
  return Result.fail(`a ${typeof tag === "string" ? tag : "nameless"} node does not fold yet`)
}

/** A visual read back from its JSON (`fold`), each layout of one's own by its registered key and version. */
export const unfold = (text: string, registry: Registry): Result.Result<Visual.Visual, string> =>
  Result.flatMap(Result.mapError(readJson(text), (e) => e.message), (u) => node(u, registry))
