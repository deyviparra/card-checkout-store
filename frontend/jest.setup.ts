import '@testing-library/jest-dom';
import { randomUUID } from 'node:crypto';
import { TextDecoder, TextEncoder } from 'node:util';

// jsdom does not expose WHATWG TextEncoder/TextDecoder, which react-router v8 uses.
if (!globalThis.TextEncoder) {
  globalThis.TextEncoder = TextEncoder;
}
if (!globalThis.TextDecoder) {
  globalThis.TextDecoder = TextDecoder as typeof globalThis.TextDecoder;
}

// jsdom may not expose Web Crypto randomUUID, which checkout uses for Idempotency-Key.
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID },
    configurable: true,
  });
} else if (typeof globalThis.crypto.randomUUID !== 'function') {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: randomUUID,
    configurable: true,
  });
}

// jsdom logs "Not implemented" when AppLayout resets scroll position on route change.
if (typeof window !== 'undefined') {
  window.scrollTo = () => {};
}
