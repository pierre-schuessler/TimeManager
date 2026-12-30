/**
 * Browser adapter for the test harness (tests/v2/harness.mjs).
 *
 * harness.mjs + fake-dom.mjs read files with node:fs and build file:// URLs.
 * In the browser (perf.html's app-test runner) there is no filesystem: the
 * same files are fetched over HTTP from the dev server instead, and module
 * URLs are plain `${base}/path.js?suite=<token>`.
 *
 * This module is only imported when `window` exists; Node keeps using the
 * fs-based code paths. It mirrors the harness's file access through two
 * small hooks read by harness.mjs / fake-dom.mjs:
 *   - `readIndexHtmlText()` used by createApp() for index.html
 *   - `readFileText(fetchPath)` used by createFakeDocument()/readText()
 * Everything else (fake DOM, fake clock, fake Firebase, fake storage) is
 * environment-agnostic already.
 */

let baseUrl = "";
let indexHtmlCache = null;

export function setBrowserTestBase(url) {
  baseUrl = String(url || "").replace(/\/$/, "");
}

export function browserTestBase() {
  return baseUrl;
}

/** Fetch a file as text from the dev server (relative path, e.g. "src/main.js"). */
export async function fetchFileText(rel) {
  const path = String(rel || "").replace(/^\.\//, "");
  const res = await fetch(`${baseUrl}/${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  return await res.text();
}

/** Fetch a file as bytes (icons/mp3s): returns a Uint8Array with a readUInt32BE helper. */
export async function fetchFileBytes(rel) {
  const path = String(rel || "").replace(/^\.\//, "");
  const res = await fetch(`${baseUrl}/${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  buf.readUInt32BE = (offset) => ((buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3]) >>> 0;
  buf.toString = (enc) => new TextDecoder().decode(buf);
  return buf;
}

/** index.html text for createApp(), fetched once and cached. */
export async function readIndexHtmlText() {
  if (indexHtmlCache == null) {
    indexHtmlCache = await fetchFileText("index.html");
  }
  return indexHtmlCache;
}

/** Existence probe over HTTP (HEAD; falls back to GET range if HEAD fails). */
export async function fileExists(rel) {
  const path = String(rel || "").replace(/^\.\//, "");
  try {
    const res = await fetch(`${baseUrl}/${path}`, { method: "HEAD", cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

/** URL of a module for dynamic import (with cache-busting suite token). */
export function browserModuleUrl(rel, token) {
  const path = String(rel || "").replace(/^\.\//, "");
  return `${baseUrl}/${path}?suite=${token}`;
}

/* --------------------------------------------- blob module graph loader
 * Node propagates ?suite=<token> to relative imports via its loader hook, so
 * every createApp() boot gets a FRESH module graph. The browser twin:
 * fetch each module's text (prefetched by browser-tests.mjs into this
 * cache), rewrite its relative imports to blob: URLs keyed by rel+token,
 * and import the blob.
 *
 * Two rewrites make blobs behave like real files:
 *   - `import.meta.url` -> the module's real HTTP URL, because app code
 *     does `new URL("../timerWorker.js", import.meta.url)` (main.js/timer.js)
 *     and that throws "Invalid URL" for a blob: base.
 *   - Firebase CDN specifiers -> the test shim URL, mirroring Node's
 *     firebase-cdn-loader.mjs (re-export star). In a Worker there is no
 *     import map, so this rewrite is the only way the shim gets wired in.
 * A cache miss falls back to the plain ?suite= HTTP URL.
 */
const _moduleTextCache = new Map();
export function cacheModuleText(rel, text) {
  _moduleTextCache.set(String(rel).replace(/^\.\//, ""), String(text));
}
export function cachedModuleText(rel) {
  return _moduleTextCache.get(String(rel).replace(/^\.\//, "")) ?? null;
}
const _fbShimUrl = () => `${_effectiveBase()}/tests/v2/firebase-sdk-shim.mjs`;
function _effectiveBase() {
  return baseUrl || (typeof location !== "undefined" ? location.origin : "");
}
function resolveRel(fromRel, spec) {
  const dir = fromRel.includes("/") ? fromRel.slice(0, fromRel.lastIndexOf("/") + 1) : "";
  const parts = (dir + spec).split("/");
  const out = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return out.join("/");
}
/** Real HTTP URL of a module (the base app code resolves relatives against). */
export function httpModuleUrl(rel) {
  return `${_effectiveBase()}/${String(rel).replace(/^\.\//, "")}`;
}
/** URL for `rel` in the fresh graph identified by `token`. */
export function freshModuleUrl(rel, token) {
  const key = String(rel).replace(/^\.\//, "");
  return `${_effectiveBase()}/${key}?suite=${token}`;
}
/** Resolve a relative import specifier from `fromRel`, keeping the token. */
export function resolveModuleUrl(fromRel, spec, token) {
  return freshModuleUrl(resolveRel(String(fromRel).replace(/^\.\//, ""), spec), token);
}
const _blobCache = new Map();
export function blobModuleUrl(rel, token) {
  const key = String(rel).replace(/^\.\//, "");
  const cacheKey = `${key}?suite=${token}`;
  if (_blobCache.has(cacheKey)) return _blobCache.get(cacheKey);
  const text = _moduleTextCache.get(key);
  if (text == null) return freshModuleUrl(key, token);
  _blobCache.set(cacheKey, ""); // cycle guard
  const rewritten = text
    .replace(
      /(from\s+|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g,
      (m, pre, spec) => `${pre}"${blobModuleUrl(resolveRel(key, spec), token)}"`,
    )
    .replace(
      /(from\s+|import\s*\(\s*|import\s+)["']https:\/\/www\.gstatic\.com\/firebasejs\/[^"']+["']/g,
      (m, pre) => `${pre}"${_fbShimUrl()}"`,
    )
    .split("import.meta.url").join(JSON.stringify(httpModuleUrl(key)));
  const url = URL.createObjectURL(new Blob([rewritten], { type: "text/javascript" }));
  _blobCache.set(cacheKey, url);
  return url;
}

/** SHA-256 hex (WebCrypto) — replaces node:crypto's createHash in the browser. */
export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
