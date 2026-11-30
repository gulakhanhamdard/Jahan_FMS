import "fake-indexeddb/auto";
import { webcrypto } from "node:crypto";

// jsdom exposes crypto.randomValues but not SubtleCrypto. The browser build
// uses the real Web Crypto API, so tests provide Node's implementation.
Object.defineProperty(globalThis, "crypto", {
  value: webcrypto,
  configurable: true,
});

if (!AbortSignal.timeout) {
  AbortSignal.timeout = (ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}
