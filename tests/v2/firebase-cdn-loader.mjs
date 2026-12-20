/**
 * Test-only Node ESM loader hook. It makes `import('https://www.gstatic.com/firebasejs/...')`
 * inside production `src/io/firebase.js` resolve to the dependency-free test shim, so the real
 * production adapter can run in Node without npm packages and without any SDK parameter in src/.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SHIM_URL = pathToFileURL(path.join(import.meta.dirname, 'firebase-sdk-shim.mjs')).href;
const FIREBASE_CDN_RE = /^https:\/\/www\.gstatic\.com\/firebasejs\//;

export async function resolve(specifier, context, nextResolve) {
  if (FIREBASE_CDN_RE.test(specifier)) {
    return { url: specifier, shortCircuit: true };
  }

  // Tests load legacy modules with a cache-busting `?suite=<token>` query so each test gets a
  // fresh module graph. Propagate that token to their relative local imports as well, otherwise
  // shared dependencies (progress-morph.js, progress-indicators.js, ...) would stay cached and
  // keep listeners/state from the first test environment.
  if (
    context.parentURL &&
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL.startsWith('file:')
  ) {
    const parentUrl = new URL(context.parentURL);
    const token = parentUrl.searchParams.get('suite');
    if (token) {
      const resolved = await nextResolve(specifier, context);
      if (resolved.url.startsWith('file:')) {
        const url = new URL(resolved.url);
        if (!url.searchParams.has('suite')) url.searchParams.set('suite', token);
        return { ...resolved, url: url.href };
      }
      return resolved;
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (FIREBASE_CDN_RE.test(url)) {
    return {
      url,
      format: 'module',
      shortCircuit: true,
      source: 'export * from ' + JSON.stringify(SHIM_URL) + ';\n',
    };
  }
  return nextLoad(url, context);
}
