// Registered-surface measurement for one arm, with no model call.
//
// Imports the arm's own plugin, runs its setup against a fake context, and
// records the exact native description the host receives plus the schema
// annotation payload the model reads alongside it.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const [armDir, outPath] = process.argv.slice(2);
if (!armDir || !outPath) {
    console.error("usage: surfaces.mts <arm-dir> <out.json>");
    process.exit(2);
}

const requireFromArm = createRequire(join(armDir, "package.json"));
const effectPath = requireFromArm.resolve("effect");
const { Schema: effectSchema } = requireFromArm(effectPath);
const plugin = requireFromArm(join(armDir, "src/index.ts")).default;

interface ToolDefinition {
    name: string;
    description: string;
    input?: unknown;
}

interface NamedSurface {
    name: string;
    description?: string;
}

interface Bucket {
    tools: ToolDefinition[];
    commands: NamedSurface[];
    skills: NamedSurface[];
}

interface Domain<T> {
    hook: () => Promise<{ dispose: () => Promise<void> }>;
    transform: (
        callback: (registry: { add: (definition: T) => void }) => void,
    ) => Promise<void>;
}

const bucket: Bucket = { tools: [], commands: [], skills: [] };
// Why use adapter-surface here: frozen historical fixture script — its helpers stay in place with the retained evidence, not reusable adapter wiring.
const domain = <T,>(target: T[]): Domain<T> => ({
    hook: async () => ({ dispose: async () => {} }),
    transform: async (callback) => {
        callback({ add: (definition) => void target.push(definition) });
    },
});

await plugin.setup({
    options: {},
    location: { directory: armDir },
    tool: domain(bucket.tools),
    command: domain(bucket.commands),
    skill: domain(bucket.skills),
    session: {
        hook: async () => ({ dispose: async () => {} }),
        prompt: async () => {},
    },
});

const native = bucket.tools.find((tool) => tool.name === "docs");
const twin = bucket.tools.find((tool) => tool.name === "docs_search");
if (native === undefined) throw new Error("native docs tool not registered");

const document = effectSchema.toJsonSchemaDocument(native.input);
const found: string[] = [];
const seen = new Set<unknown>();
// Why use adapter-surface here: frozen historical fixture script — its helpers stay in place with the retained evidence, not reusable adapter wiring.
const walk = (node: unknown): void => {
    if (typeof node !== "object" || node === null || seen.has(node)) return;
    seen.add(node);
    if ("description" in node && typeof node.description === "string")
        found.push(node.description);
    for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(walk);
        else walk(value);
    }
};
walk(document.schema);

// Why use adapter-surface here: frozen historical fixture script — its helpers stay in place with the retained evidence, not reusable adapter wiring.
const hash = (text: string): string =>
    createHash("sha256").update(text, "utf8").digest("hex");
const nativeDescription = native.description;
const annotationText = found.join(" ");

const record = {
    armDir,
    nativeChars: [...nativeDescription].length,
    nativeHash: hash(nativeDescription),
    native: nativeDescription,
    twinChars: [...(twin?.description ?? "")].length,
    twinHash: hash(twin?.description ?? ""),
    annotationChars: annotationText.length,
    annotationHash: hash(annotationText),
    combinedChars: nativeDescription.length + annotationText.length,
    toolNames: bucket.tools.map((tool) => tool.name).sort(),
    skillDescriptions: bucket.skills.map((skill) => skill.description),
};
writeFileSync(outPath, `${JSON.stringify(record, null, 2)}\n`);
console.log(
    `${armDir}: native ${record.nativeChars} ${record.nativeHash}; combined ${record.combinedChars}`,
);
