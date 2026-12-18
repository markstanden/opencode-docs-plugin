import { EXCLUDED_AREAS, type LakeProfile } from "./metadata.ts";
import { isAbsolutePath, joinPath, relativePath } from "./path-pure.ts";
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
    return relativePath(root, path).replaceAll("\\", "/");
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
    const path = joinPath(directory, item.name);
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
    const rest = relativePath(root, path);
    return (
        rest === "" ||
        (rest !== ".." &&
            !rest.startsWith("../") &&
            !rest.startsWith("..\\") &&
            !isAbsolutePath(rest))
    );
}

/** Whether a file name is a README in any case (`README.md`, `readme.md`). */
export function isReadme(name: string): boolean {
    return name.toLowerCase() === "readme.md";
}

/** Whether a walk entry is a collectable Markdown file under the profile. */
export function isCollectableDoc(
    item: Dirent,
    root: string,
    path: string,
    profile: LakeProfile,
): boolean {
    return (
        item.isFile() &&
        !item.isSymbolicLink() &&
        item.name.endsWith(".md") &&
        uncollectedSegment(posixPath(root, path), profile) === null
    );
}

/**
 * Directory names the fallback README walk never enters, for a project outside
 * a git work tree (inside one, `.gitignore` decides; dot-directories are always
 * skipped). Kept to dependencies and build output — the usual noise — rather
 * than every convention going.
 */
export const README_EXCLUDED_DIRS = [
    "node_modules",
    "dist",
    "build",
    "coverage",
    "target",
    "vendor",
    "__pycache__",
] as const;

/** Whether a README walk skips this directory name. */
export function isExcludedReadmeDirectory(name: string): boolean {
    return (
        name.startsWith(".") ||
        (README_EXCLUDED_DIRS as readonly string[]).includes(name)
    );
}

/** Whether a directory entry is a README file, never a link or a special. */
export function isReadmeEntry(item: Dirent): boolean {
    return item.isFile() && isReadme(item.name);
}
