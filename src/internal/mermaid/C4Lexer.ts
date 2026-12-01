/**
 * The tokens of a C4 diagram's text and the lexer that reads them, state by state as Pele's does, so that
 * the two read the same texts.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/c4/lexer.ts, tokens.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { isSpace, isWord } from "./Chars.ts"

export const T = {
  END: 0,
  ERROR: 1,
  direction_tb: 2,
  direction_bt: 3,
  direction_rl: 4,
  direction_lr: 5,
  title: 6,
  accDescription: 7,
  acc_title: 8,
  acc_title_value: 9,
  acc_descr: 10,
  acc_descr_value: 11,
  acc_descr_multiline_value: 12,
  NEWLINE: 13,
  C4_CONTEXT: 14,
  C4_CONTAINER: 15,
  C4_COMPONENT: 16,
  C4_DYNAMIC: 17,
  C4_DEPLOYMENT: 18,
  PERSON: 19,
  PERSON_EXT: 20,
  SYSTEM: 21,
  SYSTEM_DB: 22,
  SYSTEM_QUEUE: 23,
  SYSTEM_EXT: 24,
  SYSTEM_EXT_DB: 25,
  SYSTEM_EXT_QUEUE: 26,
  CONTAINER: 27,
  CONTAINER_DB: 28,
  CONTAINER_QUEUE: 29,
  CONTAINER_EXT: 30,
  CONTAINER_EXT_DB: 31,
  CONTAINER_EXT_QUEUE: 32,
  COMPONENT: 33,
  COMPONENT_DB: 34,
  COMPONENT_QUEUE: 35,
  COMPONENT_EXT: 36,
  COMPONENT_EXT_DB: 37,
  COMPONENT_EXT_QUEUE: 38,
  ENTERPRISE_BOUNDARY: 39,
  SYSTEM_BOUNDARY: 40,
  BOUNDARY: 41,
  CONTAINER_BOUNDARY: 42,
  NODE: 43,
  NODE_L: 44,
  NODE_R: 45,
  REL: 46,
  BIREL: 47,
  REL_U: 48,
  REL_D: 49,
  REL_L: 50,
  REL_R: 51,
  REL_B: 52,
  REL_INDEX: 53,
  UPDATE_EL_STYLE: 54,
  UPDATE_REL_STYLE: 55,
  UPDATE_LAYOUT_CONFIG: 56,
  EOF_IN_STRUCT: 57,
  ATTRIBUTE_EMPTY: 58,
  STR: 59,
  STR_KEY: 60,
  STR_VALUE: 61,
  LBRACE: 62,
  RBRACE: 63,
  EOF: 64,
} as const

/** What each token is called in the grammar, by its number. */
export const TOKEN_NAMES: ReadonlyArray<string> = ['$end', 'INVALID', 'direction_tb', 'direction_bt', 'direction_rl', 'direction_lr', 'title', 'accDescription', 'acc_title', 'acc_title_value', 'acc_descr', 'acc_descr_value', 'acc_descr_multiline_value', 'NEWLINE', 'C4_CONTEXT', 'C4_CONTAINER', 'C4_COMPONENT', 'C4_DYNAMIC', 'C4_DEPLOYMENT', 'PERSON', 'PERSON_EXT', 'SYSTEM', 'SYSTEM_DB', 'SYSTEM_QUEUE', 'SYSTEM_EXT', 'SYSTEM_EXT_DB', 'SYSTEM_EXT_QUEUE', 'CONTAINER', 'CONTAINER_DB', 'CONTAINER_QUEUE', 'CONTAINER_EXT', 'CONTAINER_EXT_DB', 'CONTAINER_EXT_QUEUE', 'COMPONENT', 'COMPONENT_DB', 'COMPONENT_QUEUE', 'COMPONENT_EXT', 'COMPONENT_EXT_DB', 'COMPONENT_EXT_QUEUE', 'ENTERPRISE_BOUNDARY', 'SYSTEM_BOUNDARY', 'BOUNDARY', 'CONTAINER_BOUNDARY', 'NODE', 'NODE_L', 'NODE_R', 'REL', 'BIREL', 'REL_U', 'REL_D', 'REL_L', 'REL_R', 'REL_B', 'REL_INDEX', 'UPDATE_EL_STYLE', 'UPDATE_REL_STYLE', 'UPDATE_LAYOUT_CONFIG', 'EOF_IN_STRUCT', 'ATTRIBUTE_EMPTY', 'STR', 'STR_KEY', 'STR_VALUE', 'LBRACE', 'RBRACE', 'EOF',]


// Token text is src.slice(starts[i], ends[i]); nothing is copied until the parser asks for it.
export interface Tokens {
  types: number[];
  starts: number[];
  ends: number[];
}

const S = {
  INITIAL: 0,
  struct: 1,
  attribute: 2,
  string: 3,
  string_kv: 4,
  string_kv_key: 5,
  string_kv_value: 6,
  acc: 7,
  acc_descr_multiline: 8,
} as const

const KEYWORDS = new Map<string, number>([
  ['C4Context', T.C4_CONTEXT],
  ['C4Container', T.C4_CONTAINER],
  ['C4Component', T.C4_COMPONENT],
  ['C4Dynamic', T.C4_DYNAMIC],
  ['C4Deployment', T.C4_DEPLOYMENT],
  ['Person', T.PERSON],
  ['Person_Ext', T.PERSON_EXT],
  ['System', T.SYSTEM],
  ['SystemDb', T.SYSTEM_DB],
  ['SystemQueue', T.SYSTEM_QUEUE],
  ['System_Ext', T.SYSTEM_EXT],
  ['SystemDb_Ext', T.SYSTEM_EXT_DB],
  ['SystemQueue_Ext', T.SYSTEM_EXT_QUEUE],
  ['Container', T.CONTAINER],
  ['ContainerDb', T.CONTAINER_DB],
  ['ContainerQueue', T.CONTAINER_QUEUE],
  ['Container_Ext', T.CONTAINER_EXT],
  ['ContainerDb_Ext', T.CONTAINER_EXT_DB],
  ['ContainerQueue_Ext', T.CONTAINER_EXT_QUEUE],
  ['Component', T.COMPONENT],
  ['ComponentDb', T.COMPONENT_DB],
  ['ComponentQueue', T.COMPONENT_QUEUE],
  ['Component_Ext', T.COMPONENT_EXT],
  ['ComponentDb_Ext', T.COMPONENT_EXT_DB],
  ['ComponentQueue_Ext', T.COMPONENT_EXT_QUEUE],
  ['Enterprise_Boundary', T.ENTERPRISE_BOUNDARY],
  ['System_Boundary', T.SYSTEM_BOUNDARY],
  ['Boundary', T.BOUNDARY],
  ['Container_Boundary', T.CONTAINER_BOUNDARY],
  ['Deployment_Node', T.NODE],
  ['Node', T.NODE],
  ['Node_L', T.NODE_L],
  ['Node_R', T.NODE_R],
  ['Rel', T.REL],
  ['BiRel', T.BIREL],
  ['Rel_Up', T.REL_U],
  ['Rel_U', T.REL_U],
  ['Rel_Down', T.REL_D],
  ['Rel_D', T.REL_D],
  ['Rel_Left', T.REL_L],
  ['Rel_L', T.REL_L],
  ['Rel_Right', T.REL_R],
  ['Rel_R', T.REL_R],
  ['Rel_Back', T.REL_B],
  ['RelIndex', T.REL_INDEX],
  ['UpdateElementStyle', T.UPDATE_EL_STYLE],
  ['UpdateRelStyle', T.UPDATE_REL_STYLE],
  ['UpdateLayoutConfig', T.UPDATE_LAYOUT_CONFIG],
]);

const RE_DIRECTION = [
  /.*direction\s+TB[^\n]*/y,
  /.*direction\s+BT[^\n]*/y,
  /.*direction\s+RL[^\n]*/y,
  /.*direction\s+LR[^\n]*/y,
];
const RE_LINE_END = /[\n\r\u2028\u2029]/g;
// Consume line breaks too: the grammar rejects blank statements.
const RE_BARE_TITLE = /title[^\S\r\n]*(?=[\r\n]|$)\s*/y;

// Follows the lexer Jison compiles from c4Diagram.jison: its rule order, its start conditions,
// and what it returns once the input runs out in each of them.
class C4Lexer {
  private readonly n: number;
  readonly types: number[] = [];
  readonly starts: number[] = [];
  readonly ends: number[] = [];
  private state: number = S.INITIAL;
  private accValue: number = T.acc_title_value;
  private p = 0;
  // Where the next `direction` is; -2 until the first search. The search is made inside the loop on purpose:
  // made up here, one optimized version of this function in V8 ran it again for every statement,
  // which took seconds on 50,000 characters.
  private dirNext = -2;
  private lineEnd = -1;
  private dirFailed = 0;

  constructor(private readonly src: string) {
    this.n = src.length;
  }

  private emit(type: number, s: number, e: number): void {
    this.types.push(type);
    this.starts.push(s);
    this.ends.push(e);
    this.p = e;
  }

  private skipWs(q: number): number {
    const { src, n } = this;
    while (q < n && isSpace(src.charCodeAt(q))) q++;
    return q;
  }

  private upTo(ch: string, from: number): number {
    const q = this.src.indexOf(ch, from);
    return q === -1 ? this.n : q;
  }

  // `word\s[^#\n;]+`
  private statement(word: string, type: number): boolean {
    const { src, n, p } = this;
    let q = p + word.length;
    if (!src.startsWith(word, p) || !isSpace(src.charCodeAt(q))) return false;
    const from = ++q;
    while (q < n) {
      const c = src.charCodeAt(q);
      if (c === 35 || c === 10 || c === 59) break;
      q++;
    }
    if (q === from) return false;
    this.emit(type, p, q);
    return true;
  }

  private stepInitial(c: number): boolean {
    const { src, n, p } = this;
    if (p >= n) {
      this.emit(T.EOF, n, n);
      return true;
    }
    if (this.dirNext !== -1 && p >= this.dirFailed) {
      if (this.dirNext < p) this.dirNext = src.indexOf('direction', p);
      if (this.dirNext !== -1) {
        if (this.lineEnd < p) {
          RE_LINE_END.lastIndex = p;
          this.lineEnd = RE_LINE_END.test(src) ? RE_LINE_END.lastIndex - 1 : n;
        }
        if (this.dirNext < this.lineEnd) {
          let matched = false;
          for (let i = 0; i < 4 && !matched; i++) {
            const direction = RE_DIRECTION[i];
            if (direction === undefined) continue;
            direction.lastIndex = p;
            if (direction.test(src)) {
              this.emit(T.direction_tb + i, p, direction.lastIndex);
              matched = true;
            }
          }
          if (matched) return true;
          // No direction statement starts anywhere in the rest of this line either.
          this.dirFailed = this.lineEnd;
        }
      }
    }
    if (c === 116) {
      RE_BARE_TITLE.lastIndex = p;
      if (RE_BARE_TITLE.test(src)) {
        this.p = RE_BARE_TITLE.lastIndex;
        return true;
      }
      if (this.statement('title', T.title)) return true;
    }
    if (c === 97) {
      if (this.statement('accDescription', T.accDescription)) return true;
      const title = src.startsWith('accTitle', p);
      if (title || src.startsWith('accDescr', p)) {
        const q = this.skipWs(p + 8);
        const d = src.charCodeAt(q);
        if (d === 58) {
          this.emit(title ? T.acc_title : T.acc_descr, p, this.skipWs(q + 1));
          this.accValue = title ? T.acc_title_value : T.acc_descr_value;
          this.state = S.acc;
          return true;
        }
        if (d === 123 && !title) {
          this.p = this.skipWs(q + 1);
          this.state = S.acc_descr_multiline;
          return true;
        }
      }
    }
    if (c === 37 && src.charCodeAt(p + 1) === 37) {
      // A comment takes the line breaks after it, so no NEWLINE follows.
      let q = this.upTo('\n', p + 2);
      while (q < n && (src.charCodeAt(q) === 10 || src.charCodeAt(q) === 13)) q++;
      this.p = q;
      return true;
    }
    if (isSpace(c)) {
      let q = p;
      let last = -1;
      while (q < n) {
        const d = src.charCodeAt(q);
        if (!isSpace(d)) break;
        if (d === 10) last = q;
        q++;
      }
      if (last !== -1) this.emit(T.NEWLINE, p, last + 1);
      else this.p = q;
      return true;
    }
    if (c === 123) {
      this.emit(T.LBRACE, p, p + 1);
      return true;
    }
    if (c === 125) {
      this.emit(T.RBRACE, p, p + 1);
      return true;
    }
    if (isWord(c)) {
      let q = p + 1;
      while (q < n && isWord(src.charCodeAt(q))) q++;
      const type = q - p <= 19 ? KEYWORDS.get(src.slice(p, q)) : undefined;
      if (type !== undefined) {
        if (type > T.C4_DEPLOYMENT) this.state = S.struct;
        this.emit(type, p, q);
        return true;
      }
    }
    this.emit(T.ERROR, p, p);
    return false;
  }

  private stepOther(c: number): boolean {
    const { src, n, p } = this;
    if (this.state === S.struct) {
      if (p >= n) {
        this.emit(T.EOF_IN_STRUCT, n, n);
      } else if (c === 40) {
        let q = p + 1;
        while (src.charCodeAt(q) === 32) q++;
        if (src.charCodeAt(q) === 44) this.emit(T.ATTRIBUTE_EMPTY, p, q + 1);
        else this.p++;
        this.state = S.attribute;
      } else if (c === 41) {
        this.p++;
        this.state = S.INITIAL;
      } else {
        this.emit(T.ERROR, p, p);
        return false;
      }
      return true;
    }
    if (this.state === S.attribute) {
      if (p >= n) return true;
      if (c === 41) {
        this.p++;
        this.state = S.INITIAL;
      } else if (c === 44) {
        if (src.charCodeAt(p + 1) === 44) this.emit(T.ATTRIBUTE_EMPTY, p, p + 2);
        else this.p++;
      } else {
        let q = p;
        while (src.charCodeAt(q) === 32) q++;
        const d = src.charCodeAt(q);
        if (d === 34) {
          if (src.charCodeAt(q + 1) === 34) {
            this.emit(T.ATTRIBUTE_EMPTY, p, q + 2);
          } else {
            this.p = q + 1;
            this.state = S.string;
          }
        } else if (d === 36) {
          this.p = q + 1;
          this.state = S.string_kv;
        } else {
          // An unquoted value runs to the next comma, through closing parentheses and line breaks.
          this.emit(T.STR, p, this.upTo(',', p));
        }
      }
      return true;
    }
    if (this.state === S.string) {
      if (c === 34) {
        this.p++;
        this.state = S.attribute;
      } else {
        this.emit(T.STR, p, this.upTo('"', p));
      }
      return true;
    }
    if (this.state === S.string_kv) {
      this.emit(T.STR_KEY, p, this.upTo('=', p));
      this.state = S.string_kv_key;
      return true;
    }
    if (this.state === S.string_kv_key) {
      if (p >= n) return true;
      let q = p + 1;
      if (c === 61) while (src.charCodeAt(q) === 32) q++;
      if (c !== 61 || src.charCodeAt(q) !== 34) {
        this.emit(T.ERROR, p, p);
        return false;
      }
      this.p = q + 1;
      this.state = S.string_kv_value;
      return true;
    }
    if (this.state === S.string_kv_value) {
      if (p >= n) return true;
      if (c === 34) {
        this.p++;
        this.state = S.attribute;
      } else {
        this.emit(T.STR_VALUE, p, this.upTo('"', p));
      }
      return true;
    }
    if (this.state === S.acc) {
      this.emit(this.accValue, p, this.upTo('\n', p));
      this.state = S.INITIAL;
      return true;
    }
    if (c === 125) {
      this.p++;
      this.state = S.INITIAL;
    } else {
      this.emit(T.acc_descr_multiline_value, p, this.upTo('}', p));
    }
    return true;
  }

  run(): Tokens {
    let done = false;
    for (;;) {
      // Jison notes the end of input one call before it reports it, so a rule that matches
      // nothing gets one last turn.
      if (done) {
        this.emit(T.END, this.n, this.n);
        break;
      }
      if (this.p >= this.n) done = true;
      const c = this.src.charCodeAt(this.p);
      const ok = this.state === S.INITIAL ? this.stepInitial(c) : this.stepOther(c);
      if (!ok) break;
    }
    return { types: this.types, starts: this.starts, ends: this.ends };
  }
}

export function tokenize(src: string): Tokens {
  return new C4Lexer(src).run();
}
