/**
 * The glob dialect of the area map (C2). Anchored; `*` is one path segment, `**` any depth (zero too),
 * `{a,b}` alternatives. Every other character, including `(`, `)`, `[`, `]` and `.`, is literal.
 */
const SPECIAL = /[.*+?^${}()|[\]\\]/g;
const esc = (s: string): string => s.replace(SPECIAL, "\\$&");

function body(glob: string): string {
  let re = "";
  let i = 0;
  while (i < glob.length) {
    const c = glob[i] as string;
    if (c === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") {
        re += "(?:.*/)?"; // `**/`: any directories, or none
        i += 3;
      } else {
        re += ".*";
        i += 2;
      }
    } else if (c === "*") {
      re += "[^/]*";
      i += 1;
    } else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end < 0) throw new Error(`unclosed { in glob ${glob}`);
      re += `(?:${glob
        .slice(i + 1, end)
        .split(",")
        .map(body)
        .join("|")})`;
      i = end + 1;
    } else {
      re += esc(c);
      i += 1;
    }
  }
  return re;
}

export function globToRegExp(glob: string): RegExp {
  return new RegExp(`^${body(glob)}$`);
}

const cache = new Map<string, RegExp>();

export function matchGlob(glob: string, path: string): boolean {
  let re = cache.get(glob);
  if (!re) {
    re = globToRegExp(glob);
    cache.set(glob, re);
  }
  return re.test(path);
}
