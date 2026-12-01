/**
 * The parts a type draws, named once from its model's Schema. Each record a reader can point at, a node, a slice, a
 * branch of a mind map, carries `Part.named` on its Schema, and `fromSchema` reads each part's fields and joins from
 * there. A model's instances are each part it holds, as `instances` walks it with its Schema, and a mark falls in the
 * instance whose path is the longest start of its own. Every model is the part `diagram` at its root, so a mark of no
 * part, an axis or a frame, falls in the diagram.
 *
 * @since 0.1.0
 */
import { Function, Order, Predicate, Schema, SchemaAST } from "effect"
import { type Named, PART } from "../internal/model/PartAnnotation.ts"
import { memberOf, names, namesOf, unwrap } from "./Draggable.ts"

export { named, type Named } from "../internal/model/PartAnnotation.ts"
export { find } from "../internal/model/Picks.ts"

/**
 * Schema annotation keys describing a part and the ids it names, kept when emitting JSON Schema for agents.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const ANNOTATIONS: ReadonlySet<string> = new Set([PART, names])

/**
 * The part at the root of every model, which a mark of no other part falls in.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const DIAGRAM = "diagram"

/**
 * A kind of part: its name, the field that keys an instance where it isn't `id`, the fields a selector may test,
 * a string, a number or a truth value each, the fields that name another part by its id, whether its instances are
 * the model's steps, and the layer a figure draws it in. A part that is a value, not a record, has the one field `value`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Part = Readonly<{
  name: string
  key?: string | undefined
  steps?: boolean | undefined
  layer?: string | undefined
  fields: ReadonlyArray<string>
  joins: ReadonlyArray<string>
}>

/**
 * A type's parts, by name.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Parts = Readonly<Record<string, Part>>

/**
 * The path to an instance in its model, a field's name or a place in a list at each step, as a mark's `of` is.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Path = Schema.Array(Schema.Union([Schema.String, Schema.Int]))

/**
 * The type of a path.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Path = typeof Path.Type

/**
 * An instance's fields: each that is a string, a number or a truth value, by its name.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Fields = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]))

/**
 * The type of an instance's fields.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Fields = typeof Fields.Type

/**
 * One instance of a part in a model: its part, its key, its path and its fields, and its part's layer where its Schema
 * names one.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Instance = Schema.Struct({ part: Schema.String, key: Schema.String, of: Path, fields: Fields, layer: Schema.optional(Schema.String) })

/**
 * The type of an instance.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Instance = typeof Instance.Type

/**
 * The fields to sort a part's instances by, in turn, each from least to most unless `desc`.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Sort = Schema.Array(Schema.Struct({ by: Schema.String, desc: Schema.optional(Schema.Boolean) }))

/**
 * The type of a sort.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Sort = typeof Sort.Type

const namedAt = (ast: SchemaAST.AST): Named | undefined => SchemaAST.resolveAt<Named>(PART)(ast) ?? SchemaAST.resolveAt<Named>(PART)(unwrap(ast))

const SCALARS = new Set(["String", "Number", "Boolean", "Literal", "Enum", "TemplateLiteral"])

/** Whether a field holds a string, a number or a truth value, or a choice of them. */
const isScalar = (ast: SchemaAST.AST): boolean => {
  const node = unwrap(ast)
  return SCALARS.has(node._tag) || (node._tag === "Union" && node.types.every((member) => member._tag === "Undefined" || member._tag === "Null" || isScalar(member)))
}

/** The fields of a record node a selector may test: each that holds a value and isn't a part of its own. */
const fieldsOf = (node: SchemaAST.AST): ReadonlyArray<SchemaAST.PropertySignature> =>
  node._tag === "Objects" ? node.propertySignatures.filter((signature) => isScalar(signature.type) && namedAt(signature.type) === undefined) : []

/** A field's names annotation, on the field or on each item of its list. */
const joinsTo = (ast: SchemaAST.AST): boolean => {
  const node = unwrap(ast)
  return namesOf(ast) !== undefined || (node._tag === "Arrays" && node.rest[0] !== undefined && namesOf(node.rest[0]) !== undefined)
}

const merged = (was: ReadonlyArray<string>, more: ReadonlyArray<string>): ReadonlyArray<string> => [...was, ...more.filter((name) => !was.includes(name))]

/**
 * A type's parts, from the part annotations on its model's Schema: `diagram`, at the root, and each part the Schema
 * marks, with the fields its records hold and the fields that name another part. A recursive Schema's part is one
 * part, read once.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fromSchema = (schema: Schema.Top): Parts => {
  const found: Record<string, Part> = {}
  const add = (part: Part): void => {
    const was = found[part.name]
    found[part.name] = was === undefined ? part : { ...was, fields: merged(was.fields, part.fields), joins: merged(was.joins, part.joins) }
  }
  const seen = new Set<SchemaAST.AST>()
  const walk = (ast: SchemaAST.AST, root: boolean): void => {
    const node = unwrap(ast)
    const named = root ? { name: DIAGRAM } : namedAt(ast)
    if (named !== undefined) {
      // A part that is a choice of records, as an axis is a band or a range, has the fields of each.
      const records = node._tag === "Union" ? node.types.map(unwrap).filter((member) => member._tag === "Objects") : node._tag === "Objects" ? [node] : []
      const names = (signatures: ReadonlyArray<SchemaAST.PropertySignature>) => signatures.map((signature) => String(signature.name))
      const fields = records.length === 0 ? ["value"] : records.map((record) => names(fieldsOf(record))).reduce<ReadonlyArray<string>>(merged, [])
      const joins = records
        .map((record) => names(record._tag === "Objects" ? record.propertySignatures.filter((signature) => joinsTo(signature.type)) : []))
        .reduce<ReadonlyArray<string>>(merged, [])
      add({ ...named, fields, joins })
    }
    if (seen.has(node)) return
    seen.add(node)
    if (node._tag === "Objects") for (const signature of [...node.propertySignatures, ...node.indexSignatures]) walk(signature.type, false)
    else if (node._tag === "Arrays") for (const item of [...node.elements, ...node.rest]) walk(item, false)
    else if (node._tag === "Union") for (const member of node.types) walk(member, false)
  }
  walk(schema.ast, true)
  return found
}

const isField = (value: unknown): value is string | number | boolean =>
  typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))

/** The instance of `named` at `of`, its fields read from the value. */
const instanceOf = (named: Named, node: SchemaAST.AST, value: unknown, of: Path): Instance => {
  const fields: Record<string, string | number | boolean> = {}
  if (node._tag !== "Objects") {
    if (isField(value)) fields.value = value
  } else if (Predicate.isObject(value)) {
    for (const signature of fieldsOf(node)) {
      const held = value[String(signature.name)]
      if (isField(held)) fields[String(signature.name)] = held
    }
  }
  const keyed = fields[named.key ?? "id"]
  const key = of.length === 0 ? DIAGRAM : typeof keyed === "string" || typeof keyed === "number" ? String(keyed) : of.join(".")
  return { part: named.name, key, of, fields, ...(named.layer === undefined ? {} : { layer: named.layer }) }
}

/**
 * Each instance of a part the model holds, as its Schema says them, in the order the model writes them: the
 * diagram first, then each part as the walk meets it, a part inside another after it.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const instances: {
  (model: unknown): (schema: Schema.Top) => ReadonlyArray<Instance>
  (schema: Schema.Top, model: unknown): ReadonlyArray<Instance>
} = /* @__PURE__ */ Function.dual(2, (schema: Schema.Top, model: unknown): ReadonlyArray<Instance> => {
  const out: Array<Instance> = []
  const visit = (ast: SchemaAST.AST, value: unknown, of: Path): void => {
    const here = unwrap(ast)
    const node = memberOf(here, value)
    const named = of.length === 0 ? { name: DIAGRAM } : node === here ? namedAt(ast) : (namedAt(node) ?? namedAt(ast))
    if (named !== undefined) out.push(instanceOf(named, node, value, of))
    if (node._tag === "Objects" && Predicate.isObject(value)) {
      for (const signature of node.propertySignatures) {
        const key = String(signature.name)
        if (value[key] !== undefined) visit(signature.type, value[key], [...of, key])
      }
      const index = node.indexSignatures[0]
      if (index !== undefined) {
        const own = new Set(node.propertySignatures.map((signature) => String(signature.name)))
        for (const key of Object.keys(value)) if (!own.has(key)) visit(index.type, value[key], [...of, key])
      }
    } else if (node._tag === "Arrays" && Array.isArray(value)) {
      value.forEach((item, at) => {
        const element = node.elements[at] ?? node.rest[0]
        if (element !== undefined) visit(element, item, [...of, at])
      })
    }
  }
  visit(schema.ast, model, [])
  return out
})

/**
 * The names of a type's parts as literals, so a misspelt name fails to decode with the real ones listed.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Name = (parts: Parts): Schema.Codec<string> => Schema.Literals(Object.keys(parts))

/** Where a field's value sorts among the kinds: numbers, then words, then truth values, and none last. */
const rank = (value: string | number | boolean | undefined): number =>
  typeof value === "number" ? 0 : typeof value === "string" ? 1 : typeof value === "boolean" ? 2 : 3

/** One order for a field's values: numbers, then words, then truth values, each in its own order, and none last. */
const byValue: Order.Order<string | number | boolean | undefined> = Order.make((self, that) => {
  const [a, b] = [rank(self), rank(that)]
  if (a !== b) return a < b ? -1 : 1
  if (self === undefined || that === undefined) return 0
  return self < that ? -1 : self > that ? 1 : 0
})

/** The order a model writes its instances in: path by path, a place in a list by its number. */
const written: Order.Order<Instance> = Order.make((self, that) => {
  for (let at = 0; at < Math.min(self.of.length, that.of.length); at++) {
    const [a, b] = [self.of[at], that.of[at]]
    if (a === b) continue
    if (typeof a === "number" && typeof b === "number") return a < b ? -1 : 1
    return String(a) < String(b) ? -1 : 1
  }
  return self.of.length === that.of.length ? 0 : self.of.length < that.of.length ? -1 : 1
})

/**
 * The order of a part's instances: by each of its sort's fields in turn, then as the model writes them, one Order
 * through `Order.combineAll`, which a legend and a stagger both read.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const order = (sort: Sort): Order.Order<Instance> =>
  Order.combineAll([
    ...sort.map(({ by, desc }) => {
      const field = Order.mapInput(byValue, (instance: Instance) => instance.fields[by])
      return desc === true ? Order.flip(field) : field
    }),
    written
  ])
