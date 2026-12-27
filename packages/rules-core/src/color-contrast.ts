import { allElements, attr, defineRule, type CodemodResult, type FixContext } from "verifa11y-core";

type RGB = [number, number, number];

function rgb(value: string | undefined): RGB | null {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value ?? "")?.[1];
  if (hex) {
    const pairs = hex.length === 3 ? Array.from(hex, (c) => c + c) : hex.match(/../g)!;
    return pairs.map((pair) => Number.parseInt(pair, 16)) as RGB;
  }
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value ?? "");
  return match ? match.slice(1).map(Number) as RGB : null;
}

function luminance(color: RGB): number {
  const [r, g, b] = color.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: RGB, b: RGB): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function nearestColor(foreground: RGB, background: RGB, ratio: number): string | null {
  for (let step = 1; step <= 255; step++) {
    const candidates = [0, 255].map((endpoint) =>
      foreground.map((c) => Math.round(c + (endpoint - c) * step / 255)) as RGB);
    const candidate = candidates.find((candidate) => contrast(candidate, background) >= ratio);
    if (candidate) return "#" + candidate.map((c) => c.toString(16).padStart(2, "0")).join("");
  }
  return null;
}

const HEX = "#(?:[a-fA-F0-9]{6}|[a-fA-F0-9]{3})";

function declaration(ctx: FixContext): { before: string; value: string } | null {
  if (!ctx.element || !ctx.startTag || ctx.element.childNodes.some((node) => node.nodeName !== "#text")) return null;
  const location = ctx.element.sourceCodeLocation?.attrs?.style;
  const source = location && ctx.src.slice(location.startOffset, location.endOffset);
  const style = source && /^style\s*=\s*(["'])(.*?)\1$/is.exec(source)?.[2];
  if (!style || !/^[\w\s:;#().%,-]+$/.test(style)) return null;
  const colors = [...style.matchAll(/(?:^|;)\s*color\s*:\s*([^;]+?)(?=\s*(?:;|$))/gi)];
  if (colors.length !== 1) return null;
  const color = colors[0]!;
  const value = color[1]!;
  if (new RegExp(`^${HEX}$`).test(value)) return { before: color[0], value };

  const token = /^var\((--[a-zA-Z_][\w-]*)\)$/.exec(value)?.[1];
  if (!token || ctx.src.split(token).length !== 3) return null;
  const elements = allElements(ctx.parsed);
  if (elements.some((el) => el.tagName === "link" && /\bstylesheet\b/i.test(attr(el, "rel") ?? ""))) return null;
  const definition = new RegExp(`(?:^|;)\\s*${token}\\s*:\\s*(${HEX})(?=\\s*(?:;|$))`);
  const local = definition.exec(style);
  if (local) return { before: local[0], value: local[1]! };
  for (const el of elements) {
    if (el.tagName !== "style") continue;
    const block = el.childNodes[0];
    if (block?.nodeName !== "#text" || !("value" in block) || !/^\s*:root\s*\{[^{}]*\}\s*$/.test(block.value)) continue;
    const body = block.value.slice(block.value.indexOf("{") + 1, block.value.lastIndexOf("}"));
    if (!/^[\w\s:;#-]+$/.test(body)) continue;
    const match = definition.exec(body);
    if (match) return { before: match[0], value: match[1]! };
  }
  return null;
}

function fix(ctx: FixContext): CodemodResult | null {
  const { context, checks } = ctx.finding;
  const background = rgb(context.solidBackground);
  const foreground = rgb(context.computedStyle.color);
  const info = checks.find((check) => check.id === "color-contrast")?.data as
    { bgColor?: string; fgColor?: string; expectedContrastRatio?: number | string; shadowColor?: string } | undefined;
  const ratio = Number(String(info?.expectedContrastRatio).replace(/:1$/, ""));
  if (!background || !foreground || info?.shadowColor || ![3, 4.5].includes(ratio) ||
      String(rgb(info?.bgColor)) !== String(background) || String(rgb(info?.fgColor)) !== String(foreground)) return null;
  const edit = declaration(ctx);
  if (!edit || String(rgb(edit.value)) !== String(foreground)) return null;
  const candidate = nearestColor(foreground, background, ratio + 0.02);
  if (!candidate) return null;
  return {
    before: edit.before,
    after: edit.before.slice(0, -edit.value.length) + candidate,
    rationale: `Adjusted the text color against the measured solid background to reach ${ratio}:1.`,
  };
}

export const colorContrast = defineRule({
  id: "color-contrast",
  version: "1.1.0",
  axe: "color-contrast",
  wcag: ["1.4.3"],
  level: 2,
  tier: 0,
  confidence: "high",
  description: "Text must have sufficient contrast against its background.",
  declines: ["complex backgrounds, inherited foregrounds, shared tokens and colors without a local hex declaration"],
  fix,
  guidance: [
    "Use the measured background and required contrast ratio from the audit.",
    "Prefer adjusting an existing CSS custom property when its usages and their backgrounds are known.",
    "Preserve the hue where possible. If different consumers need different colors, use a dedicated text color instead of changing a shared token.",
  ].join("\n"),
});
