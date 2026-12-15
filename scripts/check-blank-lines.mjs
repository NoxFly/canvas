// Checks (and with --fix, inserts) a blank line before and after every block:
// control-flow statements, bare blocks, function and class declarations, and class methods.
// Biome keeps blank lines but never adds them, so this rule lives here.
// Usage: node scripts/check-blank-lines.mjs [--fix] [files...] (defaults to the git-tracked sources)

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE_PATTERN = /^(packages|examples|scripts)\/.*\.(ts|js|mjs)$|^[^/]+\.(ts|mjs)$/;
const IGNORED_PATTERN = /(^|\/)(dist|node_modules)\//;

const BLOCK_STATEMENTS = new Set([
    "IfStatement",
    "ForStatement",
    "ForInStatement",
    "ForOfStatement",
    "WhileStatement",
    "DoWhileStatement",
    "SwitchStatement",
    "TryStatement",
    "BlockStatement",
    "LabeledStatement",
    "FunctionDeclaration",
    "ClassDeclaration",
    "StaticBlock",
]);

const EXPORT_WRAPPERS = new Set(["ExportNamedDeclaration", "ExportDefaultDeclaration"]);

const BLANK_LINE_PATTERN = /\n[ \t]*\n/;

/**
 * Unwraps `export` so that an exported function or class counts as a block.
 * @param {any} node
 * @returns {any}
 */
function unwrapExport(node) {
    if (EXPORT_WRAPPERS.has(node.type) && node.declaration) {
        return node.declaration;
    }

    return node;
}

/**
 * @param {any} node
 * @returns {boolean} true for a function or class expression whose body is a block
 */
function hasBlockBody(node) {
    if (!node) {
        return false;
    }

    if (node.type === "ClassExpression") {
        return true;
    }

    const isFunction = node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";

    return isFunction && node.body?.type === "BlockStatement";
}

/**
 * @param {any} node
 * @returns {boolean}
 */
function isBlock(node) {
    const inner = unwrapExport(node);

    if (inner.type === "MethodDefinition" || inner.type === "TSAbstractMethodDefinition") {
        return Boolean(inner.value?.body);
    }

    if (inner.type === "PropertyDefinition") {
        return hasBlockBody(inner.value);
    }

    // `const f = () => { ... };`
    if (inner.type === "VariableDeclaration") {
        return inner.declarations.some(declarator => hasBlockBody(declarator.init));
    }

    // `describe("...", () => { ... });`, `items.forEach(item => { ... });`
    if (inner.type === "ExpressionStatement") {
        const expression = inner.expression.type === "AwaitExpression" ? inner.expression.argument : inner.expression;
        const isCall = expression.type === "CallExpression" || expression.type === "NewExpression";

        return isCall && expression.arguments.some(hasBlockBody);
    }

    return BLOCK_STATEMENTS.has(inner.type);
}

/**
 * Overload signatures stay glued to their implementation.
 * @param {any} node
 * @returns {boolean}
 */
function isOverloadSignature(node) {
    const inner = unwrapExport(node);

    if (inner.type === "TSDeclareFunction") {
        return true;
    }

    const isMethod = inner.type === "MethodDefinition" || inner.type === "TSAbstractMethodDefinition";

    return isMethod && !inner.value?.body;
}

/**
 * @param {any} node
 * @returns {any[] | null}
 */
function statementList(node) {
    switch (node.type) {
        case "Program":
        case "BlockStatement":
        case "StaticBlock":
        case "ClassBody":
        case "TSModuleBlock":
            return node.body;

        case "SwitchCase":
            return node.consequent;

        default:
            return null;
    }
}

/**
 * Returns the offsets after which a line break must be doubled.
 * @param {string} source
 * @param {any} program oxc ESTree program, with UTF-16 offsets
 * @returns {number[]}
 */
export function findMissingBlankLines(source, program) {
    /** @type {Set<number>} */
    const offsets = new Set();

    const requireBlankLine = (previous, next) => {
        const gap = source.slice(previous.end, next.start);

        if (!BLANK_LINE_PATTERN.test(gap)) {
            offsets.add(previous.end);
        }
    };

    const visit = node => {
        if (Array.isArray(node)) {
            for (const child of node) {
                visit(child);
            }

            return;
        }

        if (!node || typeof node !== "object" || typeof node.type !== "string") {
            return;
        }

        const list = statementList(node);

        if (list) {
            for (let i = 0; i < list.length; i++) {
                const current = list[i];

                if (!isBlock(current)) {
                    continue;
                }

                const previous = list[i - 1];
                const next = list[i + 1];

                if (previous && !isOverloadSignature(previous)) {
                    requireBlankLine(previous, current);
                }

                if (next) {
                    requireBlankLine(current, next);
                }
            }
        }

        for (const key in node) {
            const isPosition = key === "start" || key === "end" || key === "type";

            if (!isPosition) {
                visit(node[key]);
            }
        }
    };

    visit(program);

    return [...offsets].sort((a, b) => a - b);
}

/**
 * Inserts a blank line after the line holding each offset (after any trailing comment).
 * @param {string} source
 * @param {number[]} offsets sorted ascending
 * @returns {string}
 */
export function insertBlankLines(source, offsets) {
    let result = source;

    for (let i = offsets.length - 1; i >= 0; i--) {
        const lineEnd = result.indexOf("\n", offsets[i]);

        if (lineEnd === -1) {
            continue;
        }

        result = `${result.slice(0, lineEnd)}\n${result.slice(lineEnd)}`;
    }

    return result;
}

/**
 * @param {string} source
 * @param {number} offset
 * @returns {number} 1-based line number
 */
function lineOf(source, offset) {
    let line = 1;

    for (let i = 0; i < offset; i++) {
        if (source.charCodeAt(i) === 10) {
            line++;
        }
    }

    return line;
}

/**
 * @param {string[]} args
 * @param {(fileName: string, source: string) => any} parse returns the ESTree program
 * @returns {number} the number of missing blank lines left
 */
export function run(args, parse) {
    const fix = args.includes("--fix");
    let files = args.filter(arg => !arg.startsWith("--"));

    if (files.length === 0) {
        const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n");

        files = tracked.filter(file => SOURCE_PATTERN.test(file) && !IGNORED_PATTERN.test(file));
    }

    let missing = 0;

    for (const file of files) {
        const source = readFileSync(file, "utf8");
        const program = parse(file, source);
        const offsets = findMissingBlankLines(source, program);

        if (offsets.length === 0) {
            continue;
        }

        if (fix) {
            writeFileSync(file, insertBlankLines(source, offsets));

            continue;
        }

        missing += offsets.length;

        for (const offset of offsets) {
            const line = lineOf(source, offset);

            console.error(`${file}:${line} missing blank line around a block`);
        }
    }

    return missing;
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
    const { parseSync } = await import("oxc-parser");

    const parse = (fileName, source) => {
        const result = parseSync(fileName, source);

        if (result.errors.length > 0) {
            throw new Error(`${fileName}: ${result.errors[0].message}`);
        }

        return result.program;
    };

    const missing = run(process.argv.slice(2), parse);

    if (missing > 0) {
        console.error(`\n${missing} missing blank line(s). Run: pnpm format`);
        process.exitCode = 1;
    }
}
