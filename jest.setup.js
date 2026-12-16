// Learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom'

// Polyfill for jsPDF (requires TextEncoder/TextDecoder for Node.js)
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;

// Polyfill for Next.js server APIs (Request/Response)
// Required for testing Next.js API routes that use NextRequest/NextResponse
if (typeof global.Request === 'undefined') {
  global.Request = class Request {
    constructor(url, init = {}) {
      // Store internal state without setting properties that might be getters in subclasses
      Object.defineProperty(this, '_url', { value: url, writable: true });
      Object.defineProperty(this, '_init', { value: init, writable: true });
      Object.defineProperty(this, '_method', { value: init.method || 'GET', writable: true });
      Object.defineProperty(this, '_headers', { value: new Headers(init.headers || {}), writable: true });
      Object.defineProperty(this, '_body', { value: init.body || null, writable: true });
    }
    get url() { return this._url; }
    get method() { return this._method; }
    get headers() { return this._headers; }
    get body() { return this._body; }

    // Parse JSON from request body
    async json() {
      if (typeof this._body === 'string') {
        return JSON.parse(this._body);
      }
      if (this._body && typeof this._body === 'object') {
        return this._body;
      }
      throw new Error('Request body is not JSON');
    }

    // Parse text from request body
    async text() {
      if (typeof this._body === 'string') {
        return this._body;
      }
      return String(this._body || '');
    }
  };
}

if (typeof global.Response === 'undefined') {
  global.Response = class Response {
    constructor(body, init = {}) {
      Object.defineProperty(this, '_body', { value: body, writable: true });
      Object.defineProperty(this, '_init', { value: init, writable: true });
      Object.defineProperty(this, '_status', { value: init.status || 200, writable: true });
      Object.defineProperty(this, '_statusText', { value: init.statusText || '', writable: true });
      Object.defineProperty(this, '_headers', { value: new Headers(init.headers || {}), writable: true });
    }
    get body() { return this._body; }
    get status() { return this._status; }
    get statusText() { return this._statusText; }
    get headers() { return this._headers; }

    // Parse JSON from response body
    async json() {
      if (typeof this._body === 'string') {
        return JSON.parse(this._body);
      }
      return this._body;
    }

    // Parse text from response body
    async text() {
      if (typeof this._body === 'string') {
        return this._body;
      }
      return String(this._body || '');
    }

    // Static method to create JSON response (like NextResponse.json)
    static json(data, init = {}) {
      return new Response(JSON.stringify(data), {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...init.headers,
        },
      });
    }
  };
}

if (typeof global.Headers === 'undefined') {
  global.Headers = class Headers {
    constructor(init) {
      Object.defineProperty(this, '_map', { value: new Map(), writable: false });
      if (init) {
        if (typeof init === 'object') {
          Object.entries(init).forEach(([key, value]) => {
            this._map.set(key.toLowerCase(), String(value));
          });
        }
      }
    }
    get(name) {
      return this._map.get(String(name).toLowerCase()) || null;
    }
    set(name, value) {
      this._map.set(String(name).toLowerCase(), String(value));
    }
    has(name) {
      return this._map.has(String(name).toLowerCase());
    }
    delete(name) {
      this._map.delete(String(name).toLowerCase());
    }
    forEach(callback) {
      this._map.forEach((value, key) => callback(value, key, this));
    }
    entries() {
      return this._map.entries();
    }
    keys() {
      return this._map.keys();
    }
    values() {
      return this._map.values();
    }
  };
}

// Mock next-intl (ESM module that Jest cannot parse directly)
// Load actual English translations so existing tests that query for English text continue to work
jest.mock('next-intl', () => {
  const messages = jest.requireActual('./messages/en.json');
  // {count, plural, one {# day} other {# days}}, for English; the real rules are in *.icu.test.ts
  const plurals = (text, values) =>
    String(text).replace(
      /\{(\w+), plural, one \{([^{}]*)\} other \{([^{}]*)\}\}/g,
      (_, name, one, other) => (values[name] === 1 ? one : other).split('#').join(values[name])
    );
  return {
    useTranslations: jest.fn((namespace) => {
      // No namespace: the key is the full path ("errors.generic"), like next-intl.
      const nsMessages = namespace
        ? messages[namespace] || {}
        : new Proxy({}, { get: (_, path) => String(path).split('.').reduce((m, k) => m?.[k], messages) });
      const t = (key, params) => {
        const value = nsMessages[key];
        if (value === undefined) return `${namespace}.${key}`;
        if (params) {
          return Object.entries(params).reduce(
            (str, [k, v]) => String(str).replace(`{${k}}`, String(v)),
            plurals(value, params)
          );
        }
        return value;
      };
      // Like next-intl: {placeholders} filled, and each <tag>text</tag> handed to
      // the tag's function (the product code renders links and bold text that
      // way, e.g. the forgot-password page's "try again" button).
      t.rich = (key, params = {}) => {
        const value = nsMessages[key];
        if (value === undefined) return `${namespace}.${key}`;
        const React = jest.requireActual('react');
        const text = Object.entries(params)
          .filter(([, v]) => typeof v !== 'function')
          .reduce((str, [k, v]) => str.split(`{${k}}`).join(String(v)), value);
        const parts = [];
        const tag = /<(\w+)>(.*?)<\/\1>/g;
        let last = 0;
        let match;
        while ((match = tag.exec(text)) !== null) {
          if (match.index > last) parts.push(text.slice(last, match.index));
          const render = params[match[1]];
          parts.push(typeof render === 'function' ? render(match[2]) : match[2]);
          last = tag.lastIndex;
        }
        if (last < text.length) parts.push(text.slice(last));
        return React.createElement(React.Fragment, null, ...parts);
      };
      return t;
    }),
    useLocale: jest.fn(() => 'en'),
    // The server-side translator: the messages it was GIVEN, {placeholders}
    // filled, and a missing key reported through onError and returned as its
    // path, as the real one does. No plurals: those are tested with the real
    // engine (*.icu.test.ts).
    createTranslator: ({ messages: given, namespace, onError }) => (key, values = {}) => {
      const path = namespace ? `${namespace}.${key}` : key;
      const template = path.split('.').reduce((node, part) => node?.[part], given);
      if (typeof template !== 'string') {
        onError?.(new Error(`MISSING_MESSAGE: ${path}`));
        return path;
      }
      return Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), template);
    },
    useMessages: jest.fn(() => messages),
    useNow: jest.fn(() => new Date()),
    useTimeZone: jest.fn(() => 'UTC'),
    NextIntlClientProvider: ({ children }) => children,
  };
})

// Mock next-intl/server (ESM module)
jest.mock('next-intl/server', () => ({
  getLocale: jest.fn(async () => 'en'),
  getMessages: jest.fn(async () => ({})),
  getTranslations: jest.fn(async () => (key) => key),
  getRequestConfig: jest.fn((fn) => fn),
}))

// Mock Next.js router
jest.mock('next/navigation', () => ({
  useRouter: jest.fn(() => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  })),
  usePathname: jest.fn(() => '/'),
  useSearchParams: jest.fn(() => new URLSearchParams()),
}))

// Mock Chakra UI toast
jest.mock('@chakra-ui/react', () => {
  const actual = jest.requireActual('@chakra-ui/react')
  return {
    ...actual,
    useToast: jest.fn(() => jest.fn()),
  }
})

// NO GLOBAL SUPABASE MOCK. There was one here until 2026-11-18, and it was a
// trap: `@/lib/supabase/client` was mocked with `createBrowserClient` (the real
// export is `createClient`), `@/lib/supabase/server` had no
// `createServiceRoleClient`, and the chain was not thenable. Probes (each with a
// must-find, suite count matched) found no test reaching its chain and only two
// files reaching its factory - both now own their mocks. A test that needs
// Supabase mocks it itself, with createSupabaseMock from @/test-utils/supabaseChain.

// Set test environment variables
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';

// Mock matchMedia for Chakra UI responsive hooks.
// Guarded so this setup is safe under the `node` test environment (used by the
// real-DB *.rls.test.ts suites), where `window` is undefined.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(), // deprecated
      removeListener: jest.fn(), // deprecated
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
}
