/**
 * elkjs's in-thread stand-in for a Web Worker (`lib/elk-worker.min.js`, untyped upstream): what `Elk.test.ts` hands
 * `new ELK({ workerFactory })` as a host would hand a real worker.
 */
declare module "elkjs/lib/elk-worker.min.js" {
  export const Worker: new(url?: string) => globalThis.Worker
}
