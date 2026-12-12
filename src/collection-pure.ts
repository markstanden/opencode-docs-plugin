import { isAbsolute, join, relative, sep } from "node:path";
import { EXCLUDED_AREAS, type LakeProfile } from "./metadata.ts";
import type { Dirent } from "node:fs";

/**
 * The one collection-visibility rule for a root-relative doc path: the
 * path segment that makes it invisible to collection, or null when the path
 * is collected. Knowledge lakes skip the scratch and mirror areas at the
 * top level; every profile skips dot-directories and `node_modules` at any
 * depth. Shared by the collection walk ({@link collectDocPaths}) and the
 * `add` target validation, so a write can never land where collection
 * refuses to look.
 * @param path Root-relative doc path, `/`-separated.
 * @param profile The lake's writing convention.
 * @returns The offending segment, or null when the path is collected.
 */
export function uncollectedSegment(
    path: string,
    profile: LakeProfile,
): string | null {
    const segments = path.split("/");
    const top = segments[0] ?? "";
    if (
        profile === "knowledge" &&
        (EXCLUDED_AREAS as readonly string[]).includes(top)
    ) {
        return top;
    }
    for (const segment of segments) {
        if (segment.startsWith(".") || segment === "node_modules") {
            return segment;
        }
    }
    return null;
}

/** A root-relative path with POSIX separators, as the lake reports it. */
export function posixPath(root: string, path: string): string {
    return relative(root, path).split(sep).join("/");
}

/**
 * Whether a directory is outside the lake's collection rules.
 * @param item The directory entry.
 * @param directory Its parent directory.
 * @param root The lake root.
 * @param profile The lake's writing convention.
 * @param nested Other lake roots nested inside this one.
 * @returns True when the walk should not enter it.
 */
export function skipDirectory(
    item: Dirent,
    directory: string,
    root: string,
    profile: LakeProfile,
    nested: readonly string[],
): boolean {
    const path = join(directory, item.name);
    if (nested.some((other) => isUnder(path, other))) {
        return true;
    }
    return uncollectedSegment(posixPath(root, path), profile) !== null;
}

/**
 * Code-unit string order, matching the default sort but stated explicitly.
 * @param a Left string.
 * @param b Right string.
 * @returns Negative, zero or positive in code-unit order.
 */
export function compareText(a: string, b: string): number {
    if (a < b) {
        return -1;
    }
    if (a > b) {
        return 1;
    }
    return 0;
}

/**
 * Whether `path` is `root` itself or sits beneath it. Only an exact `..` path
 * segment escapes the root — a `..`-prefixed name like `..drafts` does not.
 */
export function isUnder(path: string, root: string): boolean {
    const rest = relative(root, path);
    return (
        rest === "" ||
        (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
    );
}

/** Whether a file name is a README in any case (`README.md`, `readme.md`). */
export function isReadme(name: string): boolean {
    return name.toLowerCase() === "readme.md";
}
