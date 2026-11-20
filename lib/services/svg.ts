import "server-only";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { optimize, type CustomPlugin } from "svgo";
import { MAX_BYTES, type Encoding } from "@/lib/validation";

/** Thrown for unusable SVGs. The service maps it to a generic 400. */
export class SvgRejectedError extends Error {}

export const SVG_REJECTED_MESSAGE = "This SVG can't be used. Please export it as a plain SVG (no scripts or DTD).";
export const SVG_BLANK_MESSAGE =
  "This SVG has nothing the app can display. It may use images or text boxes that are removed for safety.";
const MAX_ELEMENTS = 50_000;

// Elements that actually draw something. An SVG whose cleaned output has none of them would be a blank picture.
const DRAWING_ELEMENT = /<(path|rect|circle|ellipse|line|polyline|polygon|text|use)[\s>/]/;

/**
 * US-17: the cleaner silently removes elements it does not allow (<image>, <foreignObject>, ...). If nothing drawable
 * is left the result is a blank picture, and every such SVG of the same size would fingerprint the same, so different
 * pictures would be refused as "already in your gallery". Callers refuse blank results instead of storing them.
 */
export function hasDrawableContent(cleaned: Buffer): boolean {
  return DRAWING_ELEMENT.test(cleaned.toString("utf8"));
}

const ALLOWED_ELEMENTS = new Set([
  "svg", "g", "defs", "symbol", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "textPath", "linearGradient", "radialGradient", "stop", "pattern", "clipPath", "mask", "marker",
  "filter", "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting",
  "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR",
  "feGaussianBlur", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight", "feSpecularLighting",
  "feSpotLight", "feTile", "feTurbulence", "title", "desc", "style",
]);

const ALLOWED_NS_ATTRS = new Set(["xmlns", "xmlns:xlink", "xlink:href", "xml:space"]);

/** Values are compared after dropping whitespace/control chars and lowercasing (defeats "java\tscript:"). */
function isDangerousValue(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  const v = value.replace(/[\s\u0000-\u001f]+/g, "").toLowerCase();
  if (v.includes("javascript:") || v.includes("vbscript:") || v.includes("data:") || v.includes("@import") || v.includes("expression(")) return true;
  // every url( must be a local fragment reference: url(#id), url('#id'), url("#id")
  return /url\((?!["']?#)/.test(v);
}

type Node = { type: string; name?: string; attributes?: Record<string, string>; children?: Node[]; value?: string };

/** svgo plugin: removes everything not on the allowlist. Must run last. */
const sanitizeAllowlist: CustomPlugin = {
  name: "sanitizeAllowlist",
  fn: () => ({
    root: {
      enter(root: Node) {
        const el = root.children?.find((c) => c.type === "element");
        if (!el || el.name !== "svg") throw new SvgRejectedError("root is not <svg>");
      },
    },
    element: {
      enter(node: Node, parent: Node) {
        if (!node.name || !ALLOWED_ELEMENTS.has(node.name)) {
          parent.children = (parent.children ?? []).filter((c) => c !== node);
          return;
        }
        const attrs = node.attributes ?? {};
        for (const [name, value] of Object.entries(attrs)) {
          const lower = name.toLowerCase();
          let ok = true;
          if (lower.startsWith("on")) ok = false;
          else if (name.includes(":")) ok = ALLOWED_NS_ATTRS.has(name);
          else if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) ok = false;
          if (ok && (lower === "href" || lower === "xlink:href") && !value.trim().startsWith("#")) ok = false;
          if (ok && lower !== "xmlns" && lower !== "xmlns:xlink" && isDangerousValue(value)) ok = false;
          if (!ok) delete attrs[name];
        }
        if (node.name === "style") {
          const css = (node.children ?? []).map((c) => c.value ?? "").join("");
          if (isDangerousValue(css)) node.children = [];
        }
      },
    },
  }),
};

/** Reject DTDs, sanitise, minify. Returns the cleaned SVG text. */
export function sanitizeSvg(input: Buffer): Buffer {
  const text = input.toString("utf8");
  if (/<!\s*(doctype|entity)/i.test(text)) throw new SvgRejectedError("DTD not allowed");
  if ((text.match(/<[a-zA-Z]/g)?.length ?? 0) > MAX_ELEMENTS) throw new SvgRejectedError("too many elements");
  let out: string;
  try {
    out = optimize(text, { multipass: true, plugins: ["preset-default", "removeScripts", sanitizeAllowlist] }).data;
  } catch (e) {
    if (e instanceof SvgRejectedError) throw e;
    throw new SvgRejectedError("unparseable SVG");
  }
  const buf = Buffer.from(out, "utf8");
  if (buf.length === 0 || buf.length > MAX_BYTES || !/^\s*<svg[\s>/]/.test(out)) throw new SvgRejectedError("empty or oversized result");
  return buf;
}

export function compress(payload: Buffer): { data: Buffer; encoding: Encoding } {
  const br = brotliCompressSync(payload, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_SIZE_HINT]: payload.length,
    },
  });
  return br.length < payload.length ? { data: br, encoding: "br" } : { data: payload, encoding: "raw" };
}

/** Decode a stored payload; the output is capped to defeat decompression bombs / tampered rows. */
export function decode(buf: Buffer, encoding: string, sizeBytes: number): Buffer {
  if (encoding === "raw") return buf;
  if (encoding === "br") return brotliDecompressSync(buf, { maxOutputLength: Math.min(sizeBytes, MAX_BYTES) });
  throw new Error("Unknown encoding");
}
