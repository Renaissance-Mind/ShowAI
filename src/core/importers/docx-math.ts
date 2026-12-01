import katex from "katex";
import { child, elements, textOf, type XmlElement } from "./xml";

class UnsupportedMath extends Error {}

const literal: Record<string, string> = {
  "\\": "\\backslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "%": "\\%",
  "&": "\\&",
  "#": "\\#",
  _: "\\_",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "−": "-",
};
const escape = (text: string) =>
  text.replace(/[\\{}$%&#_^~−]/g, (char) => literal[char]);
const nary: Record<string, string> = {
  "∑": "\\sum",
  "∏": "\\prod",
  "∐": "\\coprod",
  "∫": "\\int",
  "∬": "\\iint",
  "∭": "\\iiint",
  "∮": "\\oint",
  "⋃": "\\bigcup",
  "⋂": "\\bigcap",
  "⋁": "\\bigvee",
  "⋀": "\\bigwedge",
};
const delimiters: Record<string, string> = {
  "": ".",
  "(": "(",
  ")": ")",
  "[": "[",
  "]": "]",
  "{": "\\{",
  "}": "\\}",
  "|": "|",
  "│": "|",
  "‖": "\\Vert",
  "∥": "\\Vert",
  "⌈": "\\lceil",
  "⌉": "\\rceil",
  "⌊": "\\lfloor",
  "⌋": "\\rfloor",
  "⟨": "\\langle",
  "⟩": "\\rangle",
  "〈": "\\langle",
  "〉": "\\rangle",
};
const accents: Record<string, string> = {
  "\u0302": "\\hat",
  "\u0303": "\\tilde",
  "\u0304": "\\bar",
  "\u0307": "\\dot",
  "\u0308": "\\ddot",
  "\u20d7": "\\vec",
  "\u0306": "\\breve",
  "\u030c": "\\check",
};
const alphabets: Record<string, string> = {
  script: "\\mathcal",
  fraktur: "\\mathfrak",
  "double-struck": "\\mathbb",
  "sans-serif": "\\mathsf",
  monospace: "\\mathtt",
};

function lookup(
  table: Record<string, string>,
  value: string,
  node: XmlElement,
) {
  if (!Object.hasOwn(table, value)) throw new UnsupportedMath(node.name);
  return table[value];
}

// Keep presentation properties out of the operands. Unknown expression children
// must reach the fallback, including children nested inside a supported object.
function operands(node: XmlElement) {
  return elements(node).filter(
    (item) =>
      item.name !== node.name + "Pr" &&
      item.name !== "m:argPr" &&
      item.name !== "m:ctrlPr" &&
      item.name !== "w:rPr",
  );
}

function argumentsOf(node: XmlElement, ...names: string[]): string[] {
  const args = operands(node);
  if (
    args.length !== names.length ||
    args.some((part, i) => part.name !== "m:" + names[i])
  )
    throw new UnsupportedMath(node.name);
  return args.map(latex);
}

function repeated(node: XmlElement, name: string) {
  const args = operands(node);
  if (!args.length || args.some((part) => part.name !== name))
    throw new UnsupportedMath(node.name);
  return args.map(latex);
}

const scriptBase = (base: string) =>
  /^[a-z0-9]$/i.test(base) ? base : `{${base}}`;

function latex(node: XmlElement): string {
  const props = child(node, node.name + "Pr");
  const setting = (name: string, fallback: string) => {
    const property = child(props, "m:" + name);
    return property ? (property.attrs["m:val"] ?? "") : fallback;
  };
  const enabled = (name: string) =>
    !["0", "off", "false"].includes(setting(name, "off"));
  switch (node.name) {
    case "m:t":
    case "w:t":
      if (elements(node).length) throw new UnsupportedMath(node.name);
      return escape(textOf(node));
    case "m:r": {
      let value = operands(node).map(latex).join("");
      if (enabled("nor")) return `\\text{${value}}`;
      const alphabet = setting("scr", "roman");
      if (alphabet !== "roman")
        value = `${lookup(alphabets, alphabet, node)}{${value}}`;
      const style = setting("sty", "i");
      if (style === "b") return `\\mathbf{${value}}`;
      if (style === "bi") return `\\boldsymbol{${value}}`;
      if (style === "p" && /[a-z]/i.test(value) && !value.includes("\\"))
        return `\\mathrm{${value}}`;
      return value;
    }
    case "m:oMath":
    case "m:e":
    case "m:num":
    case "m:den":
    case "m:sub":
    case "m:sup":
    case "m:deg":
    case "m:lim":
    case "m:fName":
      return operands(node).map(latex).join("");
    case "m:f": {
      const [num, den] = argumentsOf(node, "num", "den");
      switch (setting("type", "bar")) {
        case "bar":
          return `\\frac{${num}}{${den}}`;
        case "noBar":
          return `\\genfrac{}{}{0pt}{}{${num}}{${den}}`;
        case "lin":
        case "skw":
          return `{${num}}/{${den}}`;
        default:
          throw new UnsupportedMath(node.name);
      }
    }
    case "m:sSub": {
      const [base, sub] = argumentsOf(node, "e", "sub");
      return `${scriptBase(base)}_{${sub}}`;
    }
    case "m:sSup": {
      const [base, sup] = argumentsOf(node, "e", "sup");
      return `${scriptBase(base)}^{${sup}}`;
    }
    case "m:sSubSup": {
      const [base, sub, sup] = argumentsOf(node, "e", "sub", "sup");
      return `${scriptBase(base)}_{${sub}}^{${sup}}`;
    }
    case "m:rad": {
      const [degree, base] = child(node, "m:deg")
        ? argumentsOf(node, "deg", "e")
        : ["", ...argumentsOf(node, "e")];
      const index = degree.includes("]") ? `{${degree}}` : degree;
      return `\\sqrt${index && !enabled("degHide") ? `[${index}]` : ""}{${base}}`;
    }
    case "m:d": {
      const begin = lookup(delimiters, setting("begChr", "("), node);
      const end = lookup(delimiters, setting("endChr", ")"), node);
      const args = repeated(node, "m:e");
      const separator =
        args.length > 1 ? lookup(delimiters, setting("sepChr", "|"), node) : "";
      return `\\left${begin} ${args.join(`\\middle${separator} `)}\\right${end} `;
    }
    case "m:nary": {
      const [lower, upper, base] = argumentsOf(node, "sub", "sup", "e");
      const operator = lookup(nary, setting("chr", "∫"), node);
      const limit = setting("limLoc", "");
      return (
        operator +
        (limit === "undOvr"
          ? "\\limits"
          : limit === "subSup"
            ? "\\nolimits"
            : "") +
        (lower && !enabled("subHide") ? `_{${lower}}` : "") +
        (upper && !enabled("supHide") ? `^{${upper}}` : "") +
        " " +
        base
      );
    }
    case "m:func": {
      const [name, base] = argumentsOf(node, "fName", "e");
      const plain = /^\\mathrm\{([a-z]+)\}$/i.exec(name)?.[1] ?? name;
      return /^[a-z]+$/i.test(plain)
        ? `\\operatorname{${plain}}{${base}}`
        : `{${name}}{${base}}`;
    }
    case "m:limLow":
    case "m:limUpp": {
      const [base, limit] = argumentsOf(node, "e", "lim");
      return `\\${node.name === "m:limLow" ? "underset" : "overset"}{${limit}}{${base}}`;
    }
    case "m:acc":
    case "m:bar": {
      const [base] = argumentsOf(node, "e");
      const command =
        node.name === "m:acc"
          ? lookup(accents, setting("chr", "\u0302"), node)
          : setting("pos", "top") === "top"
            ? "\\overline"
            : "\\underline";
      return `${command}{${base}}`;
    }
    case "m:m":
      return `\\begin{matrix}${repeated(node, "m:mr").join("\\\\")}\\end{matrix}`;
    case "m:mr":
      return repeated(node, "m:e").join("&");
    case "m:eqArr":
      return `\\begin{gathered}${repeated(node, "m:e").join("\\\\")}\\end{gathered}`;
    default:
      throw new UnsupportedMath(node.name);
  }
}

export function officeMath(node: XmlElement, display: boolean) {
  try {
    const source = latex(node).trim();
    if (!source) throw new UnsupportedMath(node.name);
    katex.renderToString(source, {
      displayMode: display,
      throwOnError: true,
      strict: false,
      trust: false,
      output: "mathml",
    });
    return { latex: source };
  } catch (error) {
    if (error instanceof UnsupportedMath) return { unsupported: error.message };
    if (error instanceof katex.ParseError) return { unsupported: node.name };
    throw error;
  }
}
