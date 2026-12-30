/**
 * Small dependency-free DOM, HTML parser and CSS selector engine used by the
 * test suite. It intentionally implements only the browser surface that the
 * app and the tests touch.
 */
// Browser support: node:fs is loaded lazily only in Node (below); in the
// browser createFakeDocument() receives already-fetched HTML text.
// Browser/worker detection: also true inside a Web Worker (no window/document
// but importScripts exists), which is where the perf.html app-test suite runs.
const _IS_BROWSER_DOM_EARLY = typeof window !== 'undefined' || typeof document !== 'undefined' || typeof importScripts === 'function';
const readFileSync = _IS_BROWSER_DOM_EARLY ? null : (await import('node:fs')).readFileSync;
// Browser support: createFakeDocument() also serves the harness's
// fetch-backed document in perf.html (no node:fs there). Node path below
// is unchanged.
const IS_BROWSER_DOM = _IS_BROWSER_DOM_EARLY;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
  'meta', 'param', 'source', 'track', 'wbr',
]);

const ENTITY_MAP = {
  amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: '\u00a0',
};

export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, name) => {
    if (ENTITY_MAP[name] !== undefined) return ENTITY_MAP[name];
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const code = Number.parseInt(name.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (name.startsWith('#')) {
      const code = Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

function escapeAttribute(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const kebabToCamel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const camelToKebab = (name) => name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());

function createStyle() {
  const properties = new Map();
  const target = {
    setProperty(name, value, priority = '') {
      const key = String(name);
      const text = value == null ? '' : String(value);
      properties.set(key, { value: text, priority: priority ? String(priority) : '' });
      if (!key.startsWith('--')) target[kebabToCamel(key)] = text;
      return undefined;
    },
    getPropertyValue(name) {
      const key = String(name);
      if (properties.has(key)) return properties.get(key).value;
      const camel = key.startsWith('--') ? key : kebabToCamel(key);
      return target[camel] == null ? '' : String(target[camel]);
    },
    getPropertyPriority(name) {
      return properties.get(String(name))?.priority || '';
    },
    removeProperty(name) {
      const key = String(name);
      const previous = properties.get(key)?.value ?? '';
      properties.delete(key);
      if (!key.startsWith('--')) delete target[kebabToCamel(key)];
      return previous;
    },
  };
  return target;
}

function applyInlineStyle(style, cssText) {
  const text = String(cssText ?? '');
  let start = 0;
  let depth = 0;
  let quote = null;
  const declarations = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ';' && depth === 0) {
      declarations.push(text.slice(start, i));
      start = i + 1;
    }
  }
  declarations.push(text.slice(start));
  for (const declaration of declarations) {
    const colon = declaration.indexOf(':');
    if (colon === -1) continue;
    const name = declaration.slice(0, colon).trim();
    let value = declaration.slice(colon + 1).trim();
    if (!name) continue;
    let priority = '';
    if (/!important\s*$/i.test(value)) {
      value = value.replace(/!important\s*$/i, '').trim();
      priority = 'important';
    }
    style.setProperty(name, value, priority);
  }
}

class FakeTextNode {
  constructor(text, ownerDocument) {
    this.nodeType = 3;
    this.textContent = String(text ?? '');
    this.parentNode = null;
    this.ownerDocument = ownerDocument;
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }
  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.childNodes.indexOf(this);
    if (index !== -1) this.parentNode.childNodes.splice(index, 1);
    this.parentNode = null;
  }
}

function createClassList(element) {
  const tokens = () => (element.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  const write = (list) => element.setAttribute('class', list.join(' '));
  return {
    add(...names) {
      const list = tokens();
      for (const name of names) {
        const value = String(name);
        if (value && !list.includes(value)) list.push(value);
      }
      write(list);
    },
    remove(...names) {
      const removeSet = new Set(names.map(String));
      write(tokens().filter((token) => !removeSet.has(token)));
    },
    toggle(name, force) {
      const value = String(name);
      const present = tokens().includes(value);
      const next = force === undefined ? !present : Boolean(force);
      if (next && !present) this.add(value);
      if (!next && present) this.remove(value);
      return next;
    },
    contains(name) {
      return tokens().includes(String(name));
    },
    item(index) {
      return tokens()[index] ?? null;
    },
    get length() {
      return tokens().length;
    },
    toString() {
      return element.getAttribute('class') || '';
    },
    [Symbol.iterator]() {
      return tokens()[Symbol.iterator]();
    },
  };
}

/* ------------------------------------------------------------------ */
/* CSS selector matching                                              */
/* ------------------------------------------------------------------ */

const selectorListCache = new Map();
const compoundCache = new Map();

function splitTopLevel(text, separator) {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[' || ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ']' || ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === separator && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function parseComplexSelector(selector) {
  const parts = [];
  let i = 0;
  const readCompound = () => {
    let text = '';
    let bracketDepth = 0;
    let parenDepth = 0;
    let quote = null;
    while (i < selector.length) {
      const ch = selector[i];
      if (quote) {
        text += ch;
        i += 1;
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        text += ch;
        i += 1;
        continue;
      }
      if (ch === '[') bracketDepth += 1;
      if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      if (ch === '(') parenDepth += 1;
      if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      if (bracketDepth === 0 && parenDepth === 0 && (/\s/.test(ch) || ch === '>')) break;
      text += ch;
      i += 1;
    }
    return text;
  };

  while (i < selector.length) {
    while (i < selector.length && /\s/.test(selector[i])) i += 1;
    if (i >= selector.length) break;
    if (selector[i] === '>') {
      // handled after compound below
      i += 1;
      continue;
    }
    const compound = readCompound();
    if (!compound) {
      i += 1;
      continue;
    }
    let combinator = parts.length === 0 ? null : ' ';
    while (i < selector.length && /\s/.test(selector[i])) i += 1;
    if (selector[i] === '>') {
      combinator = '>';
      i += 1;
      while (i < selector.length && /\s/.test(selector[i])) i += 1;
    }
    parts.push({ compound: parseCompoundSelector(compound), combinator });
  }
  return parts;
}

function parseSelectorList(selector) {
  const key = String(selector ?? '').trim();
  if (selectorListCache.has(key)) return selectorListCache.get(key);
  const list = splitTopLevel(key, ',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map(parseComplexSelector);
  selectorListCache.set(key, list);
  return list;
}

function parseCompoundSelector(compound) {
  if (compoundCache.has(compound)) return compoundCache.get(compound);
  const tokens = [];
  let i = 0;
  const text = compound;
  if (text[i] === '*') {
    tokens.push({ type: 'any' });
    i += 1;
  } else if (/[a-zA-Z]/.test(text[i] || '')) {
    let name = '';
    while (i < text.length && /[\w:-]/.test(text[i])) {
      name += text[i];
      i += 1;
    }
    tokens.push({ type: 'tag', name: name.toUpperCase() });
  }
  while (i < text.length) {
    const ch = text[i];
    if (ch === '#') {
      i += 1;
      let id = '';
      while (i < text.length && /[\w:-]/.test(text[i])) {
        id += text[i];
        i += 1;
      }
      tokens.push({ type: 'id', value: id });
    } else if (ch === '.') {
      i += 1;
      let cls = '';
      while (i < text.length && /[\w:-]/.test(text[i])) {
        cls += text[i];
        i += 1;
      }
      tokens.push({ type: 'class', value: cls });
    } else if (ch === '[') {
      i += 1;
      let depth = 1;
      let quote = null;
      let body = '';
      while (i < text.length && depth > 0) {
        const c = text[i];
        if (quote) {
          body += c;
          if (c === quote) quote = null;
        } else if (c === '"' || c === "'") {
          quote = c;
          body += c;
        } else if (c === '[') {
          depth += 1;
          body += c;
        } else if (c === ']') {
          depth -= 1;
          if (depth > 0) body += c;
        } else {
          body += c;
        }
        i += 1;
      }
      const match = body.match(/^\s*([^\s~|^$*!=]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?\s*$/);
      if (match) {
        tokens.push({
          type: 'attr',
          name: match[1],
          operator: match[2] || null,
          value: match[3] ?? match[4] ?? match[5] ?? null,
        });
      }
    } else if (ch === ':') {
      i += 1;
      let name = '';
      while (i < text.length && /[\w-]/.test(text[i])) {
        name += text[i];
        i += 1;
      }
      if (text[i] === '(') {
        i += 1;
        let depth = 1;
        let args = '';
        while (i < text.length && depth > 0) {
          const c = text[i];
          if (c === '(') depth += 1;
          if (c === ')') {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              break;
            }
          }
          args += c;
          i += 1;
        }
        tokens.push({ type: 'pseudo', name: name.toLowerCase(), args });
      } else {
        tokens.push({ type: 'pseudo', name: name.toLowerCase(), args: null });
      }
    } else {
      // Unsupported token, skip it.
      i += 1;
    }
  }
  compoundCache.set(compound, tokens);
  return tokens;
}

function matchesCompound(element, tokens) {
  if (!element || element.nodeType !== 1) return false;
  for (const token of tokens) {
    if (token.type === 'any') continue;
    if (token.type === 'tag') {
      if (element.tagName !== token.name) return false;
    } else if (token.type === 'id') {
      if (element.id !== token.value) return false;
    } else if (token.type === 'class') {
      if (!element.classList.contains(token.value)) return false;
    } else if (token.type === 'attr') {
      if (!element.hasAttribute(token.name)) return false;
      if (token.operator) {
        const actual = element.getAttribute(token.name) ?? '';
        const expected = token.value ?? '';
        if (token.operator === '=' && actual !== expected) return false;
        if (token.operator === '*=' && !actual.includes(expected)) return false;
        if (token.operator === '^=' && !actual.startsWith(expected)) return false;
        if (token.operator === '$=' && !actual.endsWith(expected)) return false;
        if (token.operator === '~=' && !actual.split(/\s+/).includes(expected)) return false;
        if (token.operator === '|=' && !(actual === expected || actual.startsWith(expected + '-'))) return false;
      }
    } else if (token.type === 'pseudo') {
      if (token.name === 'checked') {
        if (!element.checked) return false;
      } else if (token.name === 'not') {
        if (matchesSelector(element, token.args || '')) return false;
      } else if (token.name === 'disabled') {
        if (!element.disabled) return false;
      } else {
        return false;
      }
    }
  }
  return true;
}

function matchesComplex(element, parts) {
  const matchAt = (index, node) => {
    if (!node || node.nodeType !== 1) return false;
    if (!matchesCompound(node, parts[index].compound)) return false;
    if (index === 0) return true;
    const combinator = parts[index].combinator;
    if (combinator === '>') {
      return matchAt(index - 1, node.parentElement);
    }
    let ancestor = node.parentElement;
    while (ancestor) {
      if (matchAt(index - 1, ancestor)) return true;
      ancestor = ancestor.parentElement;
    }
    return false;
  };
  return matchAt(parts.length - 1, element);
}

export function matchesSelector(element, selector) {
  const list = parseSelectorList(selector);
  for (const parts of list) {
    if (parts.length && matchesComplex(element, parts)) return true;
  }
  return false;
}

function queryDescendants(root, selector, includeSelf = false) {
  const list = parseSelectorList(selector);
  const results = [];
  const matches = (element) => list.some((parts) => parts.length && matchesComplex(element, parts));
  const visit = (node) => {
    if (node.nodeType !== 1) return;
    if (matches(node)) results.push(node);
    for (const child of node.childNodes) {
      if (child.nodeType === 1) visit(child);
    }
  };
  if (includeSelf) {
    visit(root);
  } else {
    for (const child of root.childNodes) {
      if (child.nodeType === 1) visit(child);
    }
  }
  return results;
}

/* ------------------------------------------------------------------ */
/* Elements and document                                              */
/* ------------------------------------------------------------------ */

export class FakeElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this.nodeName = this.tagName;
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.style = createStyle();
    this._listeners = new Map();
    this._rawHTML = null;
    this._value = undefined;
    this._checked = false;
    this.disabled = false;
    this.inert = false;
    this.scrollTop = 0;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.validationMessage = '';
    this._offsetWidth = 0;
    this._offsetHeight = 0;
    this.offsetTop = 0;
    this.offsetLeft = 0;
    this._rect = null;
    this._animations = [];
    this._resize = null;
    this.classList = createClassList(this);
    this.dataset = new Proxy({}, {
      get: (_, property) => {
        if (typeof property !== 'string') return undefined;
        const attr = 'data-' + camelToKebab(property);
        return this.hasAttribute(attr) ? this.getAttribute(attr) : undefined;
      },
      set: (_, property, value) => {
        if (typeof property !== 'string') return false;
        this.setAttribute('data-' + camelToKebab(property), String(value));
        return true;
      },
      deleteProperty: (_, property) => {
        if (typeof property === 'string') this.removeAttribute('data-' + camelToKebab(property));
        return true;
      },
      has: (_, property) => typeof property === 'string'
        && this.hasAttribute('data-' + camelToKebab(property)),
    });
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1);
  }

  get nextElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    const index = siblings.indexOf(this);
    for (let i = index + 1; i < siblings.length; i += 1) {
      if (siblings[i].nodeType === 1) return siblings[i];
    }
    return null;
  }

  get isConnected() {
    let node = this;
    while (node) {
      if (node === this.ownerDocument?.documentElement) return true;
      node = node.parentNode;
    }
    return false;
  }

  get id() {
    return this.getAttribute('id') || '';
  }
  set id(value) {
    this.setAttribute('id', String(value));
  }

  get className() {
    return this.getAttribute('class') || '';
  }
  set className(value) {
    this.setAttribute('class', String(value ?? ''));
  }

  get innerHTML() {
    if (this._rawHTML !== null) return this._rawHTML;
    return this.childNodes.map(serializeNode).join('');
  }
  set innerHTML(html) {
    const text = String(html ?? '');
    this._rawHTML = text;
    this.childNodes = [];
    const nodes = parseHtmlFragment(text, this.ownerDocument);
    for (const node of nodes) {
      this.appendChild(node, { raw: true });
    }
  }

  get textContent() {
    return this.childNodes.map(nodeText).join('');
  }
  set textContent(value) {
    this._rawHTML = null;
    this.childNodes = [];
    this.appendChild(new FakeTextNode(String(value ?? ''), this.ownerDocument), { raw: true });
  }

  get innerText() {
    return this.textContent;
  }
  set innerText(value) {
    this.textContent = value;
  }

  get value() {
    if (this._value !== undefined) return String(this._value);
    if (this.tagName === 'SELECT') {
      const options = this.querySelectorAll('option');
      const selected = options.find((option) => option.hasAttribute('selected')) || options[0];
      if (!selected) return '';
      return selected.getAttribute('value') ?? selected.textContent;
    }
    if (this.tagName === 'TEXTAREA') return this.textContent;
    return this.getAttribute('value') ?? '';
  }
  set value(next) {
    this._value = String(next ?? '');
  }

  get checked() {
    return this._checked;
  }
  set checked(next) {
    this._checked = Boolean(next);
  }

  get offsetWidth() {
    return this._offsetWidth;
  }
  set offsetWidth(value) {
    this._offsetWidth = Number(value) || 0;
  }
  get offsetHeight() {
    return this._offsetHeight;
  }
  set offsetHeight(value) {
    this._offsetHeight = Number(value) || 0;
  }

  get rows() {
    if (this.tagName !== 'TABLE') return [];
    return queryDescendants(this, 'tr');
  }
  get cells() {
    if (this.tagName !== 'TR') return [];
    return this.children.filter((child) => child.tagName === 'TD' || child.tagName === 'TH');
  }

  setAttribute(name, value) {
    const key = String(name);
    const text = String(value ?? '');
    this.attributes.set(key, text);
    if (key === 'style') applyInlineStyle(this.style, text);
    if (key === 'checked') this._checked = true;
    if (key === 'disabled') this.disabled = true;
  }

  getAttribute(name) {
    const key = String(name);
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(String(name));
  }

  removeAttribute(name) {
    const key = String(name);
    this.attributes.delete(key);
    if (key === 'checked') this._checked = false;
    if (key === 'disabled') this.disabled = false;
  }

  appendChild(node, options = {}) {
    if (node.nodeType === 11) {
      for (const child of [...node.childNodes]) this.appendChild(child, options);
      return node;
    }
    if (node.parentNode) {
      const index = node.parentNode.childNodes.indexOf(node);
      if (index !== -1) node.parentNode.childNodes.splice(index, 1);
    }
    node.parentNode = this;
    node.ownerDocument = this.ownerDocument;
    this.childNodes.push(node);
    if (!options.raw) this._rawHTML = null;
    return node;
  }

  insertBefore(node, reference) {
    if (!reference) return this.appendChild(node);
    if (node.parentNode) node.remove();
    const index = this.childNodes.indexOf(reference);
    node.parentNode = this;
    node.ownerDocument = this.ownerDocument;
    if (index === -1) this.childNodes.push(node);
    else this.childNodes.splice(index, 0, node);
    this._rawHTML = null;
    return node;
  }

  prepend(node) {
    if (node.parentNode) node.remove();
    node.parentNode = this;
    node.ownerDocument = this.ownerDocument;
    this.childNodes.unshift(node);
    this._rawHTML = null;
    return node;
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) this.childNodes.splice(index, 1);
    node.parentNode = null;
    this._rawHTML = null;
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  insertAdjacentHTML(position, html) {
    const where = String(position).toLowerCase();
    const nodes = parseHtmlFragment(String(html ?? ''), this.ownerDocument);
    if (where === 'beforebegin' && this.parentNode) {
      for (const node of nodes) {
        this.parentNode.insertBefore(node, this);
      }
    } else if (where === 'beforeend' || where === 'afterbegin') {
      if (where === 'afterbegin') {
        nodes.reverse();
        for (const node of nodes) this.prepend(node);
      } else {
        for (const node of nodes) this.appendChild(node);
      }
    } else if (where === 'afterend' && this.parentNode) {
      const siblings = this.parentNode.childNodes;
      const index = siblings.indexOf(this);
      let offset = 1;
      for (const node of nodes) {
        node.parentNode = this.parentNode;
        node.ownerDocument = this.ownerDocument;
        siblings.splice(index + offset, 0, node);
        offset += 1;
      }
      this.parentNode._rawHTML = null;
    }
  }

  querySelector(selector) {
    const results = queryDescendants(this, selector, false);
    return results[0] || null;
  }

  querySelectorAll(selector) {
    return queryDescendants(this, selector, false);
  }

  matches(selector) {
    return matchesSelector(this, selector);
  }

  closest(selector) {
    let node = this;
    while (node && node.nodeType === 1) {
      if (matchesSelector(node, selector)) return node;
      node = node.parentElement;
    }
    return null;
  }

  addEventListener(type, listener) {
    if (typeof listener !== 'function') return;
    const key = String(type);
    if (!this._listeners.has(key)) this._listeners.set(key, []);
    const list = this._listeners.get(key);
    if (!list.includes(listener)) list.push(listener);
  }

  removeEventListener(type, listener) {
    const list = this._listeners.get(String(type));
    if (!list) return;
    const index = list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  }

  dispatchEvent(event) {
    const evt = typeof event === 'string' ? { type: event } : event;
    if (!evt.target) evt.target = this;
    const listeners = [...(this._listeners.get(evt.type) || [])];
    const inline = this['on' + evt.type];
    if (typeof inline === 'function' && !listeners.includes(inline)) {
      listeners.unshift(inline);
    }
    if (!evt.preventDefault) {
      evt.preventDefault = function preventDefault() { this.defaultPrevented = true; };
    }
    if (!evt.stopPropagation) {
      evt.stopPropagation = function stopPropagation() { this._stopped = true; };
    }
    for (const listener of listeners) {
      evt.currentTarget = this;
      listener.call(this, evt);
      if (evt._stopped) break;
    }
    if (!evt._stopped && evt.bubbles && this.parentNode) {
      this.parentNode.dispatchEvent(evt);
    }
    return !evt.defaultPrevented;
  }

  click() {
    this.dispatchEvent({
      type: 'click',
      target: this,
      bubbles: true,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this._stopped = true; },
    });
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  blur() {}

  setCustomValidity(message) {
    this.validationMessage = String(message ?? '');
  }

  reportValidity() {
    this._reportedValidity = true;
    return !this.validationMessage;
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  select() {}

  getBoundingClientRect() {
    if (this._rect) {
      const rect = this._rect;
      return {
        x: rect.x ?? rect.left ?? 0,
        y: rect.y ?? rect.top ?? 0,
        left: rect.left ?? 0,
        top: rect.top ?? 0,
        width: rect.width ?? ((rect.right ?? 0) - (rect.left ?? 0)),
        height: rect.height ?? ((rect.bottom ?? 0) - (rect.top ?? 0)),
        right: rect.right ?? ((rect.left ?? 0) + (rect.width ?? 0)),
        bottom: rect.bottom ?? ((rect.top ?? 0) + (rect.height ?? 0)),
        toJSON() { return this; },
      };
    }
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: this._offsetWidth,
      height: this._offsetHeight,
      right: this._offsetWidth,
      bottom: this._offsetHeight,
      toJSON() { return this; },
    };
  }

  animate(keyframes, options) {
    const animation = {
      keyframes,
      options,
      cancelled: false,
      cancel() { this.cancelled = true; },
      finished: Promise.resolve(),
      addEventListener() {},
    };
    animation.finished = Promise.resolve(animation);
    this._animations.push(animation);
    return animation;
  }

  getAnimations() {
    return [...this._animations];
  }

  getElementsByTagName(tag) {
    const upper = String(tag).toUpperCase();
    return queryDescendants(this, '*', false).filter((el) => upper === '*' || el.tagName === upper);
  }
}

function nodeText(node) {
  if (node.nodeType === 3) return node.textContent;
  if (node.nodeType === 1) return node.childNodes.map(nodeText).join('');
  if (node.nodeType === 11) return node.childNodes.map(nodeText).join('');
  return '';
}

function serializeNode(node) {
  if (node.nodeType === 3) return escapeText(node.textContent);
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  const attrs = [...node.attributes.entries()]
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('');
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
  return `<${tag}${attrs}>${node.childNodes.map(serializeNode).join('')}</${tag}>`;
}

/* ------------------------------------------------------------------ */
/* HTML fragment parser                                               */
/* ------------------------------------------------------------------ */

function parseAttributes(source) {
  const attrs = [];
  let i = 0;
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i])) i += 1;
    if (i >= source.length) break;
    if (source[i] === '/') {
      i += 1;
      continue;
    }
    let name = '';
    while (i < source.length && !/[\s=/>]/.test(source[i])) {
      name += source[i];
      i += 1;
    }
    if (!name) {
      i += 1;
      continue;
    }
    while (i < source.length && /\s/.test(source[i])) i += 1;
    let value = '';
    if (source[i] === '=') {
      i += 1;
      while (i < source.length && /\s/.test(source[i])) i += 1;
      if (source[i] === '"' || source[i] === "'") {
        const quote = source[i];
        i += 1;
        const start = i;
        while (i < source.length && source[i] !== quote) i += 1;
        value = source.slice(start, i);
        if (source[i] === quote) i += 1;
      } else {
        const start = i;
        while (i < source.length && !/[\s>]/.test(source[i])) i += 1;
        value = source.slice(start, i);
      }
    }
    attrs.push([name.toLowerCase(), decodeEntities(value)]);
  }
  return attrs;
}

export function parseHtmlFragment(html, ownerDocument) {
  const root = new FakeElement('fragment', ownerDocument);
  const stack = [root];
  const text = String(html ?? '');
  let i = 0;
  const current = () => stack[stack.length - 1];
  const appendText = (value) => {
    if (!value) return;
    current().appendChild(new FakeTextNode(decodeEntities(value), ownerDocument), { raw: true });
  };

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) {
      appendText(text.slice(i));
      break;
    }
    if (lt > i) appendText(text.slice(i, lt));
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      i = end === -1 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith('<!', lt) || text.startsWith('<?', lt)) {
      const end = text.indexOf('>', lt + 2);
      i = end === -1 ? text.length : end + 1;
      continue;
    }
    if (text.startsWith('</', lt)) {
      const end = text.indexOf('>', lt + 2);
      if (end === -1) break;
      const name = text.slice(lt + 2, end).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s -= 1) {
        if (stack[s].tagName.toLowerCase() === name) {
          stack.length = s;
          break;
        }
      }
      i = end + 1;
      continue;
    }
    // Start tag: scan to the matching '>' outside quotes.
    let j = lt + 1;
    let quote = null;
    while (j < text.length) {
      const ch = text[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= text.length) {
      appendText(text.slice(lt));
      break;
    }
    let tagContent = text.slice(lt + 1, j).trim();
    let selfClosing = false;
    if (tagContent.endsWith('/')) {
      selfClosing = true;
      tagContent = tagContent.slice(0, -1).trim();
    }
    const nameMatch = tagContent.match(/^([a-zA-Z][\w:-]*)/);
    if (!nameMatch) {
      appendText(text.slice(lt, j + 1));
      i = j + 1;
      continue;
    }
    const tagName = nameMatch[1];
    const attrSource = tagContent.slice(nameMatch[0].length);
    const element = new FakeElement(tagName, ownerDocument);
    for (const [name, value] of parseAttributes(attrSource)) {
      element.setAttribute(name, value);
    }
    current().appendChild(element, { raw: true });
    if (!selfClosing && !VOID_TAGS.has(tagName.toLowerCase())) {
      stack.push(element);
    }
    i = j + 1;
  }
  // Detach from the temporary root so callers can move nodes freely.
  const nodes = [...root.childNodes];
  root.childNodes = [];
  for (const node of nodes) node.parentNode = null;
  return nodes;
}

export class FakeDocument {
  constructor(html = '') {
    this.nodeType = 9;
    this._listeners = new Map();
    this.activeElement = null;
    this.documentElement = new FakeElement('html', this);
    this.head = new FakeElement('head', this);
    this.body = new FakeElement('body', this);
    this.documentElement.appendChild(this.head, { raw: true });
    this.documentElement.appendChild(this.body, { raw: true });
    if (html) this.loadHtml(html);
  }

  loadHtml(html) {
    const nodes = parseHtmlFragment(html, this);
    const htmlRoot = nodes.find((node) => node.nodeType === 1 && node.tagName === 'HTML');
    if (htmlRoot) {
      this.documentElement = htmlRoot;
      htmlRoot.ownerDocument = this;
      this.head = htmlRoot.children.find((el) => el.tagName === 'HEAD') || this.head;
      this.body = htmlRoot.children.find((el) => el.tagName === 'BODY') || this.body;
    } else {
      this.documentElement.childNodes = [];
      this.head = new FakeElement('head', this);
      this.body = new FakeElement('body', this);
      this.documentElement.appendChild(this.head, { raw: true });
      this.documentElement.appendChild(this.body, { raw: true });
      for (const node of nodes) this.body.appendChild(node, { raw: true });
    }
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }

  createTextNode(text) {
    return new FakeTextNode(text, this);
  }

  createRange() {
    const range = {
      _node: null,
      selectNodeContents(node) { this._node = node; },
      getBoundingClientRect() {
        const content = this._node ? nodeText(this._node) : '';
        return {
          x: 0, y: 0, left: 0, top: 0,
          width: content.length * 8,
          height: 16,
          right: content.length * 8,
          bottom: 16,
        };
      },
    };
    return range;
  }

  getElementById(id) {
    const wanted = String(id);
    const visit = (node) => {
      if (node.nodeType !== 1) return null;
      if (node.getAttribute('id') === wanted) return node;
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    return visit(this.documentElement);
  }

  querySelector(selector) {
    return queryDescendants(this.documentElement, selector, true)[0] || null;
  }

  querySelectorAll(selector) {
    return queryDescendants(this.documentElement, selector, true);
  }

  getElementsByTagName(tag) {
    return queryDescendants(this.documentElement, '*', true)
      .filter((el) => tag === '*' || el.tagName === String(tag).toUpperCase());
  }

  addEventListener(type, listener) {
    if (typeof listener !== 'function') return;
    const key = String(type);
    if (!this._listeners.has(key)) this._listeners.set(key, []);
    const list = this._listeners.get(key);
    if (!list.includes(listener)) list.push(listener);
  }

  removeEventListener(type, listener) {
    const list = this._listeners.get(String(type));
    if (!list) return;
    const index = list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  }

  dispatchEvent(event) {
    const evt = typeof event === 'string' ? { type: event } : event;
    if (!evt.target) evt.target = this;
    const listeners = [...(this._listeners.get(evt.type) || [])];
    for (const listener of listeners) {
      evt.currentTarget = this;
      listener.call(this, evt);
      if (evt._stopped) break;
    }
    return !evt.defaultPrevented;
  }
}

export function createFakeDocument(htmlPath) {
  if (IS_BROWSER_DOM) {
    // perf.html loads index.html separately (fetch) and passes the text;
    // a path here in the browser is treated as already-resolved HTML text
    // by the harness, so there is nothing to read.
    return new FakeDocument(typeof htmlPath === 'string' ? htmlPath : '');
  }
  const html = htmlPath ? readFileSync(htmlPath, 'utf8') : '';
  return new FakeDocument(html);
}

export function createComputedStyle() {
  return (element) => {
    const style = element?.style || createStyle();
    return new Proxy(style, {
      get(target, property) {
        if (property === 'getPropertyValue') {
          return (name) => target.getPropertyValue(name);
        }
        if (property === 'getPropertyPriority') {
          return (name) => target.getPropertyPriority(name);
        }
        if (property === 'fontSize') return target.fontSize || '16px';
        if (property === 'display') return target.display ?? '';
        if (property === 'backgroundColor') return target.backgroundColor || '';
        if (typeof property === 'string' && target[property] !== undefined) {
          return typeof target[property] === 'function' ? target[property].bind(target) : target[property];
        }
        return '';
      },
    });
  };
}
