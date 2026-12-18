/**
 * Pure path arithmetic for the declared pure modules.
 *
 * Mirrors the platform `node:path` operations those modules use without a
 * runtime built-in dependency: absolute and relative paths, joining, containment
 * segments and basenames. Separator handling follows the paths themselves so
 * the helpers stay pure.
 */

interface ParsedPath {
    readonly root: string;
    readonly segments: readonly string[];
}

/** Pick the separator the supplied paths use. */
function separatorFor(...paths: readonly string[]): string {
    const windows = paths.some(
        (path) =>
            /^[A-Za-z]:[\\/]/.test(path) ||
            (path.includes("\\") && !path.startsWith("/")),
    );
    return windows ? "\\" : "/";
}

/** Whether a string addresses a Windows drive path. */
function isDrivePath(path: string): boolean {
    return (
        path.length >= 2 && path[1] === ":" && /[A-Za-z]/.test(path.slice(0, 1))
    );
}

/** Split a path into its root marker and remaining text. */
function takeRoot(path: string, sep: string): { root: string; rest: string } {
    if (sep !== "\\") {
        return path.startsWith("/")
            ? { root: "/", rest: path.replace(/^\/+/, "") }
            : { root: "", rest: path };
    }
    if (isDrivePath(path)) {
        return { root: `${path.slice(0, 2)}\\`, rest: path.slice(2) };
    }
    if (path.startsWith("\\\\")) {
        return { root: "\\\\", rest: path.replace(/^\\+/, "") };
    }
    if (path.startsWith("\\")) {
        return { root: "\\", rest: path.replace(/^\\+/, "") };
    }
    return { root: "", rest: path };
}

/** Append one normalised path segment. */
function pushSegment(segments: string[], segment: string, root: string): void {
    if (segment === "" || segment === ".") {
        return;
    }
    if (segment === "..") {
        const last = segments[segments.length - 1];
        if (last !== undefined && last !== "..") {
            segments.pop();
        } else if (root === "") {
            segments.push("..");
        }
        return;
    }
    segments.push(segment);
}

/** Normalise the path's text into segments. */
function parseSegments(rest: string, sep: string, root: string): string[] {
    const segments: string[] = [];
    for (const segment of rest.split(sep === "\\" ? /[\\/]/ : "/")) {
        pushSegment(segments, segment, root);
    }
    return segments;
}

/** Parse one path into its root marker and normalised segments. */
function parsePath(path: string, sep: string): ParsedPath {
    const { root, rest } = takeRoot(path, sep);
    return { root, segments: parseSegments(rest, sep, root) };
}

/** Render a parsed path back to a platform string. */
function renderPath({ root, segments }: ParsedPath, sep: string): string {
    const body = segments.join(sep);
    if (root === "") {
        return body === "" ? "." : body;
    }
    return `${root}${body}`;
}

/** Whether a path is absolute under an explicit separator. */
function isAbsoluteWithSep(path: string, sep: string): boolean {
    if (sep === "\\") {
        return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\");
    }
    return path.startsWith("/");
}

/**
 * Whether a path is absolute on the separator convention it carries.
 *
 * @param path The path to test.
 * @returns True when the path starts at a root or drive.
 */
export function isAbsolutePath(path: string): boolean {
    return isAbsoluteWithSep(path, separatorFor(path));
}

/**
 * Join path parts and normalise `.` and `..` segments.
 *
 * @param parts The path parts to join.
 * @returns The normalised joined path.
 */
export function joinPath(...parts: readonly string[]): string {
    const sep = separatorFor(...parts);
    const combined = parts.filter((part) => part !== "").join(sep);
    if (combined === "") {
        return ".";
    }
    return renderPath(parsePath(combined, sep), sep);
}

/** Resolve a path relative to a base under an explicit separator. */
function relativeWithSep(from: string, to: string, sep: string): string {
    const source = parsePath(from, sep);
    const target = parsePath(to, sep);
    if (source.root !== target.root) {
        return renderPath(target, sep);
    }
    let common = 0;
    while (
        common < source.segments.length &&
        common < target.segments.length &&
        source.segments[common] === target.segments[common]
    ) {
        common += 1;
    }
    const result: string[] = [];
    for (let index = common; index < source.segments.length; index += 1) {
        result.push("..");
    }
    for (const segment of target.segments.slice(common)) {
        result.push(segment);
    }
    return result.join(sep);
}

/**
 * Resolve a path relative to a base, matching `path.relative` for the base and
 * target roots the pure helpers compare.
 *
 * @param from The base path.
 * @param to The target path.
 * @returns The relative path, empty when the paths resolve alike.
 */
export function relativePath(from: string, to: string): string {
    return relativeWithSep(from, to, separatorFor(from, to));
}

/**
 * Resolve a path relative to a base with POSIX separators.
 *
 * @param from The base path.
 * @param to The target path.
 * @returns The relative path with `/` separators.
 */
export function relativePosixPath(from: string, to: string): string {
    const sep = separatorFor(from, to);
    const relative = relativeWithSep(from, to, sep);
    return sep === "\\" ? relative.replaceAll("\\", "/") : relative;
}

/**
 * Whether `path` is `root` itself or sits beneath it.
 *
 * @param path The path to test.
 * @param root The candidate root.
 * @returns True when the path is the root or descends from it.
 */
export function isUnderPath(path: string, root: string): boolean {
    const sep = separatorFor(root, path);
    const rest = relativeWithSep(root, path, sep);
    return (
        rest === "" ||
        (rest !== ".." &&
            !rest.startsWith(`..${sep}`) &&
            !isAbsoluteWithSep(rest, sep))
    );
}

/**
 * Whether `path` is outside `root` or is the root itself.
 *
 * @param root The root path.
 * @param path The path to test.
 * @returns True when the path is not strictly beneath the root.
 */
export function escapesRootPath(root: string, path: string): boolean {
    const sep = separatorFor(root, path);
    const rest = relativeWithSep(root, path, sep);
    return (
        rest === "" ||
        rest === ".." ||
        rest.startsWith(`..${sep}`) ||
        isAbsoluteWithSep(rest, sep)
    );
}

/** Whether a character is a Windows path separator. */
function isWindowsSeparator(character: string | undefined): boolean {
    return character === "\\" || character === "/";
}

/** The final segment of a Windows-style path. */
function basenameWindows(path: string): string {
    let end = path.length;
    while (end > 0 && isWindowsSeparator(path[end - 1])) {
        end -= 1;
    }
    if (end === 0 || /^[A-Za-z]:$/.test(path.slice(0, end))) {
        return "";
    }
    let start = end;
    while (start > 0 && !isWindowsSeparator(path[start - 1])) {
        start -= 1;
    }
    return path.slice(start, end);
}

/** The final segment of a POSIX-style path. */
function basenamePosix(path: string): string {
    let end = path.length;
    while (end > 0 && path[end - 1] === "/") {
        end -= 1;
    }
    if (end === 0) {
        return "";
    }
    let start = end;
    while (start > 0 && path[start - 1] !== "/") {
        start -= 1;
    }
    return path.slice(start, end);
}

/**
 * The final path segment, ignoring trailing separators.
 *
 * @param path The path to inspect.
 * @returns The final segment, or empty for a root or empty path.
 */
export function basenamePath(path: string): string {
    return separatorFor(path) === "\\"
        ? basenameWindows(path)
        : basenamePosix(path);
}
