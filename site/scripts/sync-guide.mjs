// Builds the guide pages of the site from docs/guide/, which is the only source. See STYLE.md.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const site = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(site, "..");
const source = join(repo, "docs", "guide");
const content = join(site, "src", "content", "docs");

const GITHUB = "https://github.com/ChiragVenkateshaiah/orthrus";
const BASE = "/orthrus/docs"; // `base` in astro.config.mjs, then docs/.
const TOP = "getting-started"; // Keeps its URL outside guide/.
const ORDER = ["tui", "run", "mini", "sessions", "files", "service", "paths", "uninstall"]; // A page that is not named here comes after these.

function fail(message) {
  console.error(`sync-guide: ${message}`);
  process.exit(1);
}

const pagePath = (name) => (name === TOP ? name : `guide/${name}`);

function rewrite(target, file, names) {
  if (target.startsWith("#") || target.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
    return target;
  }
  const [, path, anchor = ""] = target.match(/^([^#]*)(#.*)?$/);
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    fail(`${file}: bad % escape in link target: ${target}`);
  }
  const full = resolve(source, decoded);
  const inRepo = relative(repo, full).split(sep).join("/");
  if (inRepo.startsWith("..") || !existsSync(full)) fail(`${file}: no such link target: ${target}`);
  const name = names.find((candidate) => full === join(source, `${candidate}.md`));
  return name ? `${BASE}/${pagePath(name)}/${anchor}` : `${GITHUB}/blob/main/${inRepo}${anchor}`;
}

// A code span, a link or image target, or a reference definition.
const TOKEN = /(`+)[\s\S]*?(?<!`)\1(?!`)|(!?\[(?:`[^`]*`|[^\]`])*\]\()([^)\s]+)|(^ {0,3}\[[^\]]+\]:[ \t]*)(\S+)/gm;

function rewriteProse(text, file, names) {
  return text.replace(TOKEN, (match, ticks, open, target, label, defined) => {
    if (ticks) return match;
    // Also an image inside a link, such as a badge.
    const images = [...match.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)];
    if (images.some((image) => !/^https?:/.test(image[1]))) {
      fail(`${file}: relative images are not supported`);
    }
    return open ? open + rewrite(target, file, names) : label + rewrite(defined, file, names);
  });
}

/** Splits off the H1 and rewrites links and shell fences. Code is otherwise left as it is. */
function convert(markdown, file, names) {
  const out = [];
  let prose = [];
  let fence;
  let title;
  const flush = () => {
    if (prose.length) out.push(rewriteProse(prose.join("\n"), file, names));
    prose = [];
  };
  for (const line of markdown.split(/\r?\n/)) {
    const marker = line.match(/^\s*(`{3,}|~{3,})\s*(.*)$/);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2]) fence = undefined;
      out.push(line);
    } else if (marker) {
      flush();
      fence = marker[1];
      const shell = /^(sh|bash|shell|zsh|console)\b/.test(marker[2]) && !/\btitle=/.test(marker[2]);
      out.push(shell ? `${line.trimEnd()} title="Terminal"` : line);
    } else if (title === undefined && /^# /.test(line)) {
      title = line
        .slice(2)
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[`*]/g, "")
        .trim();
    } else if (line.trim() === "") {
      flush();
      out.push(line);
    } else {
      prose.push(line);
    }
  }
  flush();
  if (!title) fail(`${file}: no H1 heading, so the page has no title`);
  return { title, body: out.join("\n").replace(/^\n+/, "") };
}

rmSync(join(content, "guide"), { recursive: true, force: true });
rmSync(join(content, `${TOP}.md`), { force: true });

if (!existsSync(source)) fail(`no folder ${source}`);
const entries = readdirSync(source, { withFileTypes: true });
// Anything else would be left out of the site without a word.
const other = entries.find((entry) => !entry.isFile() || !entry.name.endsWith(".md"));
if (other) fail(`docs/guide/${other.name}: only .md files directly in docs/guide/ become pages`);
const names = entries.map((entry) => entry.name.slice(0, -3)).sort();
if (names.length === 0) fail(`no Markdown files in ${source}`);

mkdirSync(join(content, "guide"), { recursive: true });
for (const name of names) {
  const file = `docs/guide/${name}.md`;
  const { title, body } = convert(readFileSync(join(source, `${name}.md`), "utf8"), file, names);
  const order = ORDER.indexOf(name) + 1;
  const frontmatter = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `editUrl: ${GITHUB}/edit/main/${file}`,
    ...(order ? ["sidebar:", `  order: ${order}`] : []),
    "---",
  ].join("\n");
  writeFileSync(join(content, `${pagePath(name)}.md`), `${frontmatter}\n\n${body}`);
}
