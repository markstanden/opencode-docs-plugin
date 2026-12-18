/**
 * Filesystem port and its `node:fs` adapter.
 *
 * Thin wiring only: the file reads, writes, metadata probes, directory walks
 * and exclusive-open publication primitives the plugin helpers depend on.
 */

import {
    appendFileSync,
    closeSync,
    existsSync as nodeExistsSync,
    lstatSync as nodeLstatSync,
    mkdirSync,
    openSync,
    readFileSync,
    readdirSync,
    realpathSync as nodeRealpathSync,
    renameSync as nodeRenameSync,
    statSync,
    unlinkSync as nodeUnlinkSync,
    writeFileSync,
    writeSync as nodeWriteSync,
} from "node:fs";
import type { Dirent } from "node:fs";

/** The type predicates a path metadata probe exposes. */
export interface PathStats {
    /** Whether the path is a regular file. */
    readonly isFile: boolean;
    /** Whether the path is a directory. */
    readonly isDirectory: boolean;
    /** Whether the path itself is a symbolic link. */
    readonly isSymbolicLink: boolean;
}

/** The filesystem capability the plugin helpers depend on. */
export interface FileSystem {
    /** Whether a path exists. */
    existsSync(input: { path: string }): boolean;
    /** Metadata for a path without following a symbolic link. */
    lstatSync(input: { path: string }): PathStats;
    /** The modification time of a path in Unix milliseconds. */
    mtimeMs(input: { path: string }): number;
    /** Directory entries with file-type predicates. */
    list(input: { path: string }): Dirent[];
    /** Read a file as UTF-8 text. */
    readText(input: { path: string }): string;
    /** Write a file as UTF-8 text, truncating an existing file. */
    writeText(input: { path: string; text: string }): void;
    /** Append UTF-8 text to a file, creating it when absent. */
    appendText(input: { path: string; text: string }): void;
    /** Create a directory; its parent must already exist. */
    makeDirectory(input: { path: string }): void;
    /** Create a directory, including any missing parents. */
    makeDirectoryRecursive(input: { path: string }): void;
    /** Resolve a path to its canonical absolute form. */
    realpathSync(input: { path: string }): string;
    /** Exclusively create a file and return its open descriptor. */
    openExclusive(input: { path: string }): number;
    /** Close an open descriptor. */
    close(input: { fd: number }): void;
    /** Write bytes through an open descriptor. */
    writeSync(input: {
        fd: number;
        buffer: Uint8Array;
        offset: number;
        length: number;
    }): number;
    /** Rename a path within its filesystem. */
    renameSync(input: { from: string; to: string }): void;
    /** Remove one path. */
    unlinkSync(input: { path: string }): void;
}

/**
 * Report whether a path exists.
 *
 * @param input The path to check.
 * @param input.path Path to test.
 * @returns True when the path exists.
 */
export function existsSync({ path }: { path: string }): boolean {
    return nodeExistsSync(path);
}

/**
 * Read metadata for a path without following a symbolic link.
 *
 * @param input The path to inspect.
 * @param input.path Path to inspect.
 * @returns The type predicates for the path.
 */
export function lstatSync({ path }: { path: string }): PathStats {
    const stats = nodeLstatSync(path);
    return {
        isFile: stats.isFile(),
        isDirectory: stats.isDirectory(),
        isSymbolicLink: stats.isSymbolicLink(),
    };
}

/**
 * Read the modification time of a path.
 *
 * @param input The path to inspect.
 * @param input.path Path to inspect.
 * @returns The modification time in Unix milliseconds.
 */
export function mtimeMs({ path }: { path: string }): number {
    return statSync(path).mtimeMs;
}

/**
 * Read a directory's entries with file-type predicates.
 *
 * @param input The directory to read.
 * @param input.path Directory path.
 * @returns The directory entries.
 */
export function list({ path }: { path: string }): Dirent[] {
    return readdirSync(path, { withFileTypes: true });
}

/**
 * Read a file as UTF-8 text.
 *
 * @param input The file to read.
 * @param input.path File path.
 * @returns The file's UTF-8 content.
 */
export function readText({ path }: { path: string }): string {
    return readFileSync(path, "utf8");
}

/**
 * Write a file as UTF-8 text.
 *
 * @param input The file to write.
 * @param input.path File path.
 * @param input.text Content to store.
 */
export function writeText({
    path,
    text,
}: {
    path: string;
    text: string;
}): void {
    writeFileSync(path, text);
}

/**
 * Append UTF-8 text to a file.
 *
 * @param input The file to append to.
 * @param input.path File path.
 * @param input.text Content to append.
 */
export function appendText({
    path,
    text,
}: {
    path: string;
    text: string;
}): void {
    appendFileSync(path, text, "utf8");
}

/**
 * Create a directory; its parent must already exist.
 *
 * @param input The directory to create.
 * @param input.path Directory path.
 */
export function makeDirectory({ path }: { path: string }): void {
    mkdirSync(path);
}

/**
 * Create a directory, including any missing parents.
 *
 * @param input The directory to create.
 * @param input.path Directory path.
 */
export function makeDirectoryRecursive({ path }: { path: string }): void {
    mkdirSync(path, { recursive: true });
}

/**
 * Resolve a path to its canonical absolute form.
 *
 * @param input The path to resolve.
 * @param input.path Path to resolve.
 * @returns The canonical path.
 */
export function realpathSync({ path }: { path: string }): string {
    return nodeRealpathSync(path);
}

/**
 * Exclusively create a file and return its open descriptor.
 *
 * @param input The file to create.
 * @param input.path File path.
 * @returns The open descriptor.
 */
export function openExclusive({ path }: { path: string }): number {
    return openSync(path, "wx");
}

/**
 * Close an open descriptor.
 *
 * @param input The descriptor to close.
 * @param input.fd Open descriptor.
 */
export function close({ fd }: { fd: number }): void {
    closeSync(fd);
}

/**
 * Write bytes through an open descriptor.
 *
 * @param input The write request.
 * @param input.fd Open descriptor.
 * @param input.buffer Bytes to write.
 * @param input.offset Offset into the buffer.
 * @param input.length Number of bytes to write.
 * @returns The number of bytes written.
 */
export function writeSync({
    fd,
    buffer,
    offset,
    length,
}: {
    fd: number;
    buffer: Uint8Array;
    offset: number;
    length: number;
}): number {
    return nodeWriteSync(fd, buffer, offset, length);
}

/**
 * Rename a path within its filesystem.
 *
 * @param input The rename request.
 * @param input.from Existing path.
 * @param input.to Destination path.
 */
export function renameSync({ from, to }: { from: string; to: string }): void {
    nodeRenameSync(from, to);
}

/**
 * Remove one path.
 *
 * @param input The path to remove.
 * @param input.path Path to unlink.
 */
export function unlinkSync({ path }: { path: string }): void {
    nodeUnlinkSync(path);
}

/** The `node:fs`-backed FileSystem adapter. */
export const nodeFs = {
    existsSync,
    lstatSync,
    mtimeMs,
    list,
    readText,
    writeText,
    appendText,
    makeDirectory,
    makeDirectoryRecursive,
    realpathSync,
    openExclusive,
    close,
    writeSync,
    renameSync,
    unlinkSync,
} satisfies FileSystem;
