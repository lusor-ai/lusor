import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const PKG = resolve(import.meta.dir, "..");

const LINE_RULES = [
  { rule: "issue id", pattern: /\b(?:STL|KNOW|INT|RAM)-\d+/i },
  { rule: "ruling", pattern: /operator (?:ruling|\d{4}-)/i },
  { rule: "review id", pattern: /review-\d+/i },
];
const CODE = /\.(?:[cm]?[jt]sx?)$/;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s*)(["'])([^"'\n]+)\1/gm;
const CLOUD = /agent-service|(?:^|\/)private\//;
const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

type Finding = { file: string; line: number; rule: string; text: string };

function importProblem(file: string, spec: string): string | undefined {
  if (CLOUD.test(spec)) return "cloud import";
  if (spec.startsWith("/") || /^file:/i.test(spec)) return "absolute import";
  if (spec.startsWith(".") && relative(PKG, resolve(dirname(file), spec)).startsWith("..")) {
    return "import from outside the package";
  }
}

function checkFile(file: string): Finding[] {
  const rel = relative(PKG, file);
  const text = readFileSync(file, "utf8");
  const found: Finding[] = [];
  text.split("\n").forEach((line, i) => {
    for (const { rule, pattern } of LINE_RULES) {
      if (pattern.test(line)) found.push({ file: rel, line: i + 1, rule, text: line.trim() });
    }
  });
  if (CODE.test(file)) {
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[2]!;
      const rule = importProblem(file, spec);
      const line = text.slice(0, m.index).split("\n").length;
      if (rule) found.push({ file: rel, line, rule, text: spec });
    }
  }
  if (rel === "package.json") {
    const pkg = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
    for (const field of DEP_FIELDS) {
      for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
        if (CLOUD.test(name) || CLOUD.test(spec)) {
          found.push({ file: rel, line: 0, rule: "cloud dependency", text: `${field}.${name}: ${spec}` });
        }
      }
    }
  }
  return found;
}

const files = (readdirSync(PKG, { recursive: true }) as string[])
  .filter((f) => !f.split(/[\\/]/).includes("node_modules"))
  .map((f) => join(PKG, f))
  .filter((f) => statSync(f).isFile());

const findings = files.flatMap(checkFile);
for (const f of findings) console.log(`check: ${f.file}:${f.line}: ${f.rule}: ${f.text}`);
console.log(`check: ${files.length} files, ${findings.length} findings`);

process.exit(findings.length > 0 ? 1 : 0);
