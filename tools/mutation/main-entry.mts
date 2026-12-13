/**
 * Symlink-aware "was I launched directly?" detection for the bundle's CLIs.
 *
 * Node canonicalises `import.meta.url` (symlinks resolved) but leaves
 * `process.argv[1]` as typed, so an entry reached through the
 * `~/.config/opencode` install symlink would never match without comparing
 * the real path too — a CLI invoked that way would silently do nothing and
 * exit 0. Deliberately local rather than the repo-root helper: this layer is
 * delivered through that symlink, and a relative hop out of the layer would
 * resolve against the symlink target, not the repo root.
 */

import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Whether `entry` (typically `process.argv[1]`) is the module at `metaUrl`,
 * resolving symlinks so the `~/.config/opencode` install matches.
 *
 * @param entry The script path being executed, if any.
 * @param metaUrl The calling module's `import.meta.url`.
 * @returns `true` when the current module is the entry point.
 */
export function isMainEntry(
    entry: string | undefined,
    metaUrl: string,
): boolean {
    if (!entry) {
        return false;
    }
    try {
        if (metaUrl === pathToFileURL(resolve(entry)).href) {
            return true;
        }
        return metaUrl === pathToFileURL(realpathSync(entry)).href;
    } catch {
        return false;
    }
}
