/**
 * The `effect-diagram` oxlint plugin's rules (bench/lint), each on the bad forms its reference test (shopify-dvr's
 * packages/lint/test) names and the good forms that look close to them, plus this repo's own. oxlint's RuleTester
 * parses each case with oxlint's parser and runs the rule as `.oxlintrc.json` loads it.
 */
import { describe, it } from "@effect/vitest"
import { RuleTester } from "oxlint/plugins-dev"
import { plugin } from "../lint/plugin.ts"

RuleTester.describe = (name, body) => {
  describe(name, body)
}
RuleTester.it = (name, body) => {
  it(name, body)
}
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })

const schemaNs = "import * as Schema from \"effect/Schema\";\nconst User = Schema.Struct({});\n"
const schemaNamed = "import { Schema } from \"effect\";\nconst User = Schema.Struct({});\n"

tester.run("hoist-schema-codecs", plugin.rules["hoist-schema-codecs"], {
  valid: [
    `${schemaNs}const decodeUser = Schema.decodeUnknownEffect(User);`,
    `${schemaNs}export const isUser = Schema.is(User);`,
    `${schemaNs}const decodeWith = (schema) => Schema.decodeUnknownEffect(schema);`,
    `${schemaNs}const f = (options) => Schema.decodeUnknownEffect(options.schema);`,
    `${schemaNs}const f = (raw) => Schema.decodeUnknownEffect(User, raw);`,
    `${schemaNs}const f = (s) => Schema.decodeEffect(Schema.fromJsonString(s));`,
    `${schemaNs}const f = () => { const Local = Schema.Struct({}); return Schema.is(Local); };`,
    `${schemaNs}class A { decode() { return Schema.decodeUnknownEffect(this.schema); } }`,
    `${schemaNs}const f = (u) => Schema.decodeTo(User)(u);`,
    `${schemaNs}const f = (u) => Schema.asserts(User, u);`,
    `${schemaNs}const f = (u) => Schema.isInt()(u);`,
    "import * as Other from \"./Other.ts\";\nconst User = 1;\nconst f = (u) => Other.decodeUnknownEffect(User)(u);",
    `${schemaNs}const f = (Schema) => Schema.decodeUnknownEffect(User);`
  ],
  invalid: [
    { code: `${schemaNs}const f = (u) => Schema.decodeUnknownEffect(User)(u);`, errors: [{ messageId: "hoist" }] },
    { code: `${schemaNamed}function f(u) { return Schema.is(User)(u); }`, errors: [{ messageId: "hoist" }] },
    {
      code:
        "import * as Schema from \"effect/Schema\";\nimport { User } from \"./User.ts\";\nconst f = (u) => Schema.encodeSync(User)(u);",
      errors: [{ messageId: "hoist" }]
    },
    {
      code:
        `${schemaNs}const program = Effect.gen(function* () { return yield* Schema.decodeEffect(Schema.Array(User))([]); });`,
      errors: [{ messageId: "hoist" }]
    },
    {
      code: `${schemaNs}const f = (u) => Schema.decodeUnknownOption(User, { onExcessProperty: "error" })(u);`,
      errors: [{ messageId: "hoist" }]
    },
    {
      code:
        `${schemaNs}const f = (u) => Schema.decodeUnknownSync(Schema.Struct({ a: Schema.suspend(() => User) }))(u);`,
      errors: [{ messageId: "hoist" }]
    }
  ]
})

const layerNs = "import * as Layer from \"effect/Layer\";\nimport * as Effect from \"effect/Effect\";\n"

tester.run("layer-service-of", plugin.rules["layer-service-of"], {
  valid: [
    `${layerNs}const l = Layer.succeed(Svc, Svc.of({ a: 1 }));`,
    `${layerNs}const l = Layer.succeed(Svc, impl);`,
    `${layerNs}const l = Layer.succeed(Svc)(Svc.of({ a: 1 }));`,
    `${layerNs}const l = Layer.sync(Svc, () => Svc.of({ a: 1 }));`,
    `${layerNs}const l = Layer.effect(Svc, Effect.gen(function* () { return Svc.of({ a: 1 }); }));`,
    `${layerNs}const l = Layer.effect(Svc, Effect.gen(function* () { const f = () => { return { a: 1 }; }; return Svc.of({ f }); }));`,
    `${layerNs}const l = Layer.effect(Svc, Effect.map(Dep, (d) => Svc.of({ d })));`,
    `${layerNs}const l = Layer.effect(Svc, makeSvc);`,
    `${layerNs}const l = Layer.succeed(Factory, () => ({ a: 1 }));`,
    `${layerNs}const l = Layer.effectDiscard(Effect.gen(function* () { return { a: 1 }; }));`,
    // A reference's value is not a service's shape: a boolean or a registry record stays as it is.
    `${layerNs}const l = Layer.succeed(Logger.LogToStderr, true);`,
    "import * as Layer from \"./Layer.ts\";\nconst l = Layer.succeed(Svc, { a: 1 });"
  ],
  invalid: [
    { code: `${layerNs}const l = Layer.succeed(Svc, { a: 1 });`, errors: [{ messageId: "serviceOf" }] },
    {
      code: "import { Layer } from \"effect\";\nconst l = Layer.succeed(Svc)({ a: 1 });",
      errors: [{ messageId: "serviceOf" }]
    },
    { code: `${layerNs}const l = Layer.sync(Svc, () => ({ a: 1 }));`, errors: [{ messageId: "serviceOf" }] },
    {
      code: `${layerNs}const l = Layer.sync(Svc, () => { const a = 1; return { a }; });`,
      errors: [{ messageId: "serviceOf" }]
    },
    {
      code: `${layerNs}const l = Layer.effect(Svc, Effect.gen(function* () { const a = yield* Dep; return { a }; }));`,
      errors: [{ messageId: "serviceOf" }]
    },
    {
      code: `${layerNs}class S { static layer = Layer.effect(this, Effect.map(Dep, (d) => ({ d }))); }`,
      errors: [{ messageId: "serviceOf" }]
    },
    {
      code: `${layerNs}const l = Layer.effect(Svc, Effect.succeed({ a: 1 }));`,
      errors: [{ messageId: "serviceOf" }]
    }
  ]
})

tester.run("no-raw-tag-check", plugin.rules["no-raw-tag-check"], {
  valid: [
    "const a = Option.isSome(maybe);",
    "const a = isCircle(shape);",
    "const a = $match(shape, { Circle: () => 1, Square: () => 2 });",
    "const a = shape.kind === \"Circle\";",
    "const a = { _tag: \"Circle\" };",
    "switch (shape.kind) { case \"Circle\": break; }",
    // A tag there or not tells no kind apart; printed, logged or keyed, it chooses nothing.
    "const a = shape._tag === undefined;",
    "const a = `a ${shape._tag}`;",
    "log({ kind: shape._tag });",
    "const f = (n, s) => ({ ...n, [s._tag]: n[s._tag] + 1 });",
    "const seen = new Map(); seen.set(shape._tag, shape);",
    // Looked for in data, not in a fixed set of names: an engine's capability, a skip list given as an option.
    "const ok = (engine, r) => engine.honors.includes(r._tag);",
    "const skip = (options, e) => options.skip.has(e._tag);",
    "function f(tags, e) { return tags.has(e._tag); }",
    "import { honors } from \"./engine\"; const f = (r) => honors.includes(r._tag);",
    // A name that holds no tag.
    "const tag = \"Circle\"; const a = kind === tag;",
    "const a = typeof shape._tag === \"string\";"
  ],
  invalid: [
    { code: "const a = shape._tag === \"Circle\";", errors: [{ messageId: "comparison" }] },
    { code: "const a = \"None\" !== maybe._tag;", errors: [{ messageId: "comparison" }] },
    { code: "const a = shape?._tag === \"Circle\";", errors: [{ messageId: "comparison" }] },
    { code: "const a = shape[\"_tag\"] == `Circle`;", errors: [{ messageId: "comparison" }] },
    { code: "const a = shape._tag === (round ? \"Circle\" : \"Square\");", errors: [{ messageId: "comparison" }] },
    { code: "const is = (tag) => (e) => e._tag === tag;", errors: [{ messageId: "comparison" }] },
    { code: "const now = hand.state._tag; const a = now === \"Dragging\";", errors: [{ messageId: "comparison" }] },
    { code: "const { _tag } = shape; const a = _tag !== \"Circle\";", errors: [{ messageId: "comparison" }] },
    { code: "const f = ({ _tag: kind }) => kind === \"Circle\";", errors: [{ messageId: "comparison" }] },
    { code: "const a = left._tag === right._tag;", errors: [{ messageId: "same" }] },
    { code: "const a = marks.every((m) => m._tag === first?._tag);", errors: [{ messageId: "same" }] },
    {
      code: "switch (shape._tag) { case \"Circle\": break; case \"Square\": break; }",
      errors: [{ messageId: "switch" }]
    },
    {
      code: "const tag = shape._tag; switch (tag) { case \"Circle\": break; }",
      errors: [{ messageId: "switch" }]
    },
    {
      code: "const SHAPES = new Set([\"Rect\", \"Ellipse\"]); const is = (m) => SHAPES.has(m._tag);",
      errors: [{ messageId: "membership" }]
    },
    {
      code: "const ALWAYS = [\"Pin\", \"Gap\"] as const; const f = (r) => ALWAYS.includes(r._tag);",
      errors: [{ messageId: "membership" }]
    },
    {
      code: "const LEAF = [\"Text\"]; const f = (r) => Array.contains(LEAF, r._tag);",
      errors: [{ messageId: "membership" }]
    },
    {
      code: "const cases = { Circle: f, Square: g }; const a = cases[shape._tag](shape);",
      errors: [{ messageId: "table" }]
    },
    {
      code: "const NOUN = { Draw: \"draw\", Laws: \"laws\" }; const a = NOUN[r._tag];",
      errors: [{ messageId: "table" }]
    },
    { code: "const a = ({ Circle: 1, Square: 2 })[shape._tag];", errors: [{ messageId: "table" }] },
    { code: "const a = Types.CATEGORY_OF[event._tag];", errors: [{ messageId: "table" }] },
    {
      code: "import { CATEGORY_OF } from \"./types\"; const a = CATEGORY_OF[event._tag];",
      errors: [{ messageId: "table" }]
    },
    {
      code: "import { ALWAYS } from \"./groups\"; const f = (r) => ALWAYS.includes(r._tag);",
      errors: [{ messageId: "membership" }]
    },
    {
      code: "const LEAVES = [\"Text\", \"Rect\"]; const LEAF = new Set(LEAVES); const f = (n) => LEAF.has(n._tag);",
      errors: [{ messageId: "membership" }]
    },
    {
      code: "const a = \"_tag\" in u && u._tag === \"Rect\";",
      errors: [{ messageId: "has" }, { messageId: "comparison" }]
    }
  ]
})

const optionNs = "import * as Option from \"effect/Option\";\n"

tester.run("no-option-ternary", plugin.rules["no-option-ternary"], {
  valid: [
    `${optionNs}const a = Option.getOrElse(maybe, () => 0);`,
    `${optionNs}const a = Option.isSome(maybe) ? f(maybe) : 0;`,
    `${optionNs}const a = Option.isSome(maybe) && maybe.value;`,
    `${optionNs}const a = Option.isSome(maybe) ? 1 : maybe.value;`,
    `${optionNs}const a = Option.isNone(maybe) ? maybe.value : 0;`,
    `${optionNs}const a = Option.isSome(maybe) ? other.maybe.value : 0;`,
    `${optionNs}const a = Option.isSome(maybe) ? "maybe.value" : 0;`,
    `${optionNs}const a = Option.isSome(f()) ? 1 : 0;`,
    "import * as O from \"./O.ts\";\nconst a = O.isSome(maybe) ? maybe.value : 0;"
  ],
  invalid: [
    {
      code: `${optionNs}const a = Option.isSome(maybe) ? maybe.value : 0;`,
      errors: [{ messageId: "optionTernary" }]
    },
    {
      code: `${optionNs}const a = Option.isNone(maybe) ? 0 : maybe.value + 1;`,
      errors: [{ messageId: "optionTernary" }]
    },
    {
      code:
        "import { Option } from \"effect\";\nconst a = Option.isSome(model.selected) ? render(model.selected.value) : null;",
      errors: [{ messageId: "optionTernary" }]
    }
  ]
})

tester.run("no-raw-context-provide", plugin.rules["no-raw-context-provide"], {
  valid: [
    `function* f() {
      const pinned = yield* capturePinnedContext(Db);
      return handler.pipe(Effect.provideContext(pinned));
    }`,
    `function* f() {
      const services = (yield* Effect.context<R>()).pipe(stripRequestContext);
      return handler.pipe(Effect.provideContext(services));
    }`,
    // This repo's form: the captured context pinned to the services the effect reads.
    `function* f() {
      const services = Context.pick(Text.TextMetrics)(yield* Effect.context<Text.TextMetrics>());
      return handler.pipe(Effect.provideContext(services));
    }`,
    "const run = (context) => handler.pipe(Effect.provideContext(context));",
    // Data-first: the context is the second argument, pinned here.
    `function* f() {
      const services = Context.pick(Db)(yield* Effect.context<Db>());
      return Effect.provideContext(handler, services);
    }`,
    "const run = (effect, context) => Effect.provideContext(effect, context);"
  ],
  invalid: [
    {
      code: `function* f() {
        const ctx = yield* Effect.context<Db>();
        handlers.set(topic, flow(handler, Effect.provideContext(ctx), Effect.scoped));
      }`,
      errors: [{ messageId: "rawContext" }]
    },
    {
      code: "function* f() { return handler.pipe(Effect.provideContext(yield* Effect.context())); }",
      errors: [{ messageId: "rawContext" }]
    },
    // Data-first, `Effect.provideContext(effect, context)`: the context is the second argument.
    {
      code: `function* f() {
        const ctx = yield* Effect.context<Db>();
        return Effect.provideContext(handler, ctx);
      }`,
      errors: [{ messageId: "rawContext" }]
    },
    {
      code: "function* f() { return Effect.provideContext(handler, yield* Effect.context()); }",
      errors: [{ messageId: "rawContext" }]
    }
  ]
})

tester.run("scoped-innermost", plugin.rules["scoped-innermost"], {
  valid: [
    "flow(handler, Effect.scoped, Effect.provideContext(ctx));",
    "handler.pipe(Effect.provide(layer), Effect.scoped);",
    "pipe(handler, Effect.scoped);"
  ],
  invalid: [
    {
      code: "flow(auditOrder, Effect.provideContext(ctx), Effect.scoped);",
      errors: [{ messageId: "scopedOutside" }]
    },
    {
      code: "handler.pipe(Effect.provideContext(ctx), Effect.orDie, Effect.scoped);",
      errors: [{ messageId: "scopedOutside" }]
    }
  ]
})

tester.run("bounded-concurrency", plugin.rules["bounded-concurrency"], {
  valid: [
    "Effect.forEach(xs, f, { concurrency: 4 });",
    "Effect.all(xs, { concurrency: 1 });",
    "const o = { mode: 'unbounded' };",
    "const { concurrency = 'unbounded' } = options;",
    // A method named `concurrency` is not the option (oxlint 1.96 types it apart from a property).
    "const o = { concurrency() { return 'unbounded'; } };"
  ],
  invalid: [
    {
      code: "Effect.forEach(xs, f, { concurrency: \"unbounded\" });",
      errors: [{ messageId: "unbounded", data: { value: "unbounded" } }]
    },
    {
      code: "Effect.all(xs, { 'concurrency': 'inherit' });",
      errors: [{ messageId: "unbounded", data: { value: "inherit" } }]
    }
  ]
})

tester.run("no-module-let", plugin.rules["no-module-let"], {
  valid: [
    "const cache = 1;",
    "function f() { let i = 0; return i; }",
    "const g = () => { let x = 1; return x; };"
  ],
  invalid: [
    { code: "let runtime = undefined;", errors: [{ messageId: "moduleLet" }] },
    { code: "export let counter = 0;", errors: [{ messageId: "moduleLet" }] }
  ]
})

tester.run("tagged-error-message", plugin.rules["tagged-error-message"], {
  valid: [
    `${schemaNs}class E extends Schema.TaggedError<E>()("E", { why: Schema.String }) { override get message() { return this.why; } }`,
    `${schemaNs}export class E extends Schema.TaggedError<E, Brand>()("E", { message: Schema.String }) {}`,
    // Fields the class does not write in place may hold one.
    `${schemaNs}class E extends Schema.TaggedError<E>()("E", { ...shared }) {}`,
    `${schemaNs}class E extends Schema.TaggedError<E>()("E", fields) {}`,
    `${schemaNs}class R extends Schema.TaggedClass<R>()("R", { why: Schema.String }) {}`,
    "import * as Schema from \"./Schema.ts\";\nclass E extends Schema.TaggedError<E>()(\"E\", { why: 1 }) {}"
  ],
  invalid: [
    {
      code: `${schemaNs}export class E extends Schema.TaggedError<E>()("E", { why: Schema.String }) {}`,
      errors: [{ messageId: "message" }]
    },
    {
      code: `${schemaNamed}class E extends Schema.TaggedError<E, Brand>()("E", {}) { get why() { return ""; } }`,
      errors: [{ messageId: "message" }]
    }
  ]
})

tester.run("no-throwing-url-globals", plugin.rules["no-throwing-url-globals"], {
  valid: [
    "const e = encodeURIComponent(x);",
    "const u = Url.fromString(x);",
    "const u = URL.parse(x);",
    "const ok = URL.canParse(x);",
    "const p = UrlParams.fromInput({ a: 1 });",
    "const d = codec.decodeURIComponent(x);",
    "import { URL } from \"./url.ts\";\nconst u = new URL(x);",
    "const decodeURI = (s: string) => s;\nconst d = decodeURI(x);"
  ],
  invalid: [
    { code: "const d = decodeURIComponent(x);", errors: [{ messageId: "decode" }] },
    { code: "const d = decodeURI(x);", errors: [{ messageId: "decode" }] },
    { code: "const d = globalThis.decodeURIComponent(x);", errors: [{ messageId: "decode" }] },
    { code: "const u = new URL(x);", errors: [{ messageId: "url" }] },
    { code: "const u = new URL(x, base);", errors: [{ messageId: "url" }] },
    { code: "const u = new globalThis.URL(x);", errors: [{ messageId: "url" }] },
    {
      code: "import { URL } from \"./url.ts\";\nconst u = new globalThis.URL(x);",
      errors: [{ messageId: "url" }]
    },
    { code: "const p = new URLSearchParams();", errors: [{ messageId: "searchParams" }] },
    { code: "const p = new URLSearchParams(q);", errors: [{ messageId: "searchParams" }] }
  ]
})

tester.run("no-tuple-pack-declaration", plugin.rules["no-tuple-pack-declaration"], {
  valid: [
    "const a = x;\nconst b = y;",
    // A tuple a function returns, and destructuring a value that is not an array literal.
    "const [a, b] = f();",
    "const [head, ...rest] = xs;",
    "function* g() { const [a, b] = yield* Effect.all([x, y]); }",
    // A swap: every value is a name the pattern assigns.
    "let a = 1, b = 2;\n[a, b] = [b, a];",
    "let a = 1, b = 2, c = 3;\n[a, b, c] = [c, a, b];",
    // A spread or a hole is not one value per name.
    "const [a, b] = [...xs];",
    "const [a, b] = [x, , y];",
    "const { a, b } = { a: x, b: y };",
    "a += [x, y];"
  ],
  invalid: [
    { code: "const [a, b] = [x, y];", errors: [{ messageId: "pack" }] },
    { code: "let [w, h] = [box.width, box.height];", errors: [{ messageId: "pack" }] },
    {
      code: "function* g() { const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]; }",
      errors: [{ messageId: "pack" }]
    },
    { code: "const [a, b] = [x, y] as const;", errors: [{ messageId: "pack" }] },
    { code: "let a, b;\n[a, b] = [x, y];", errors: [{ messageId: "pack" }] },
    // Not a swap: one value is not a name the pattern assigns.
    { code: "let a, b;\n[a, b] = [b, c];", errors: [{ messageId: "pack" }] }
  ]
})

tester.run("no-unbounded-module-collection", plugin.rules["no-unbounded-module-collection"], {
  valid: [
    // Weakly keyed, so it lets its keys go.
    "const seen = new WeakMap();\nexport const f = (k, v) => seen.set(k, v);",
    "const seen = new WeakSet();\nexport const f = (k) => seen.add(k);",
    // Filled once at load, not from a function.
    "const table = new Map();\ntable.set('a', 1);\nfor (const x of xs) table.set(x, 1);",
    "const names = ['a', 'b'];\nexport const has = (n) => names.includes(n);",
    // Bounded: the file reads its size or evicts.
    "const cache = new Map();\nexport const put = (k, v) => { if (cache.size > 64) cache.clear(); cache.set(k, v); };",
    "const log = [];\nexport const note = (x) => { log.push(x); if (log.length > 9) log.shift(); };",
    "const buf = [];\nexport const note = (x) => { buf[buf.length] = x; if (buf.length > 9) buf.length = 0; };",
    // Plain objects: static fields or bounded caches with delete / Object.keys.
    "const flags = { on: false };\nexport const toggle = () => { flags.on = !flags.on; };",
    "const lookup = {};\nexport const get = (k) => lookup[k];",
    "const memo = {};\nexport const put = (k, v) => { if (Object.keys(memo).length > 8) delete memo[k]; memo[k] = v; };",
    // A local collection, or one that shadows the module's.
    "export const f = () => { const out = new Map(); out.set(1, 2); return out; };",
    "const out = new Map();\nexport const f = () => { const out = []; out.push(1); return out; };",
    // A module-level value that is not a collection.
    "const builder = makeBuilder();\nexport const f = (x) => builder.add(x);"
  ],
  invalid: [
    {
      code: "const parsed = new Map<string, number>();\nexport const parse = (s) => { parsed.set(s, 1); };",
      errors: [{ messageId: "unbounded", data: { name: "parsed", member: "set" } }]
    },
    {
      code: "const ids = new Set();\nexport function mark(id) { ids.add(id); }",
      errors: [{ messageId: "unbounded", data: { name: "ids", member: "add" } }]
    },
    {
      code: "export const queue: Array<number> = [];\nclass A { m(x) { queue.push(x); queue.unshift(x); } }",
      errors: [
        { messageId: "unbounded", data: { name: "queue", member: "push" } },
        { messageId: "unbounded", data: { name: "queue", member: "unshift" } }
      ]
    },
    {
      code: "const all = new Array();\nexport const f = (x) => () => all.push(x);",
      errors: [{ messageId: "unbounded", data: { name: "all", member: "push" } }]
    },
    // Shadowing local variable calling .clear() must NOT exempt the module-level collection of the same name.
    {
      code:
        "const cache = new Map();\nexport const put = (k, v) => { cache.set(k, v); };\nconst unrelated = () => { const cache = new Map(); cache.clear(); };",
      errors: [{ messageId: "unbounded", data: { name: "cache", member: "set" } }]
    },
    // Array growth via `arr[arr.length] = v`.
    {
      code: "const items = [];\nexport const add = (v) => { items[items.length] = v; };",
      errors: [{ messageId: "unboundedIndex", data: { name: "items", kind: "array" } }]
    },
    // Unbounded plain object caches (`{}` and `Object.create(null)`).
    {
      code: "const have: Record<string, number> = {};\nexport const put = (k: string, v: number) => { have[k] = v; };",
      errors: [{ messageId: "unboundedIndex", data: { name: "have", kind: "object" } }]
    },
    {
      code: "const have = Object.create(null);\nexport const put = (k: string, v: number) => { have[k] = v; };",
      errors: [{ messageId: "unboundedIndex", data: { name: "have", kind: "object" } }]
    }
  ]
})

tester.run("no-throw-in-effect", plugin.rules["no-throw-in-effect"], {
  valid: [
    "const f = () => { throw new Error('plain'); };",
    "Effect.gen(function*() { return yield* Effect.fail(new Boom()); });",
    // Effect.try and Effect.tryPromise catch what their body throws (including nested synchronous callbacks).
    "Effect.try(() => { throw new Error('caught'); });",
    "Effect.try(() => xs.map((x) => { throw x; }));",
    "Effect.gen(function*() { return yield* Effect.try(() => xs.map((x) => { throw x; })); });",
    "Effect.try({ try: () => { throw new Error('caught'); }, catch: (e) => new Boom({ cause: e }) });",
    "Effect.tryPromise({ try: async () => { throw new Error('caught'); }, catch: (e) => new Boom({ cause: e }) });",
    // A variable-bound closure inside an Effect stops the search: what runs it is not the Effect.
    "Effect.gen(function*() { const check = (x) => { if (!x) throw new Error('no'); }; yield* Effect.sync(() => 1); });",
    // Not Effect's module, or an unrelated binding named Effect.
    "Stream.map(s, () => { throw new Error('other'); });",
    "import * as Effect from './not-effect.ts';\nEffect.gen(function*() { throw new Error('ok'); });"
  ],
  invalid: [
    {
      code: "Effect.gen(function*() { throw new Error('boom'); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "const f = Effect.fn('f')(function*(x) { if (x) throw new Error('boom'); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "const f = Effect.fnUntraced(function*() { throw new Error('boom'); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "e.pipe(Effect.map((x) => { throw new Error(x); }));",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "Effect.sync(function() { throw new Error('boom'); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "Effect.match(e, { onFailure: () => { throw new Error('boom'); }, onSuccess: (a) => a });",
      errors: [{ messageId: "throwInEffect" }]
    },
    // Effect.try's catch is not caught: it throws a defect.
    {
      code: "Effect.try({ try: () => 1, catch: () => { throw new Error('boom'); } });",
      errors: [{ messageId: "throwInEffect" }]
    },
    // Synchronous callbacks inside an Effect run inside the Effect and turn throws into defects.
    {
      code: "Effect.sync(() => xs.map((x) => { throw x; }));",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code:
        "Effect.gen(function*() { return Option.match(o, { onNone: () => { throw new Error('nope'); }, onSome: (x) => x }); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "Effect.gen(function*() { return (() => { throw new Error('iife'); })(); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    // Aliased Effect imports (`effect/Effect` and named `effect`).
    {
      code: "import * as E from 'effect/Effect';\nE.gen(function*() { throw new Error('boom'); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "import { Effect as Eff } from 'effect';\nEff.sync(() => { throw new Error('boom'); });",
      errors: [{ messageId: "throwInEffect" }]
    },
    // Parenthesized and TypeScript type-asserted callbacks.
    {
      code: "Effect.sync((() => { throw new Error('paren'); }));",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "Effect.sync((() => { throw new Error('as'); }) as () => number);",
      errors: [{ messageId: "throwInEffect" }]
    },
    {
      code: "Effect.match(e, ({ onFailure: (() => { throw new Error('wrapped'); }) as () => never }));",
      errors: [{ messageId: "throwInEffect" }]
    }
  ]
})
