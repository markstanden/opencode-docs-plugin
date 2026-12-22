/**
 * Pure git environment filtering shared by the git probes.
 *
 * The defined gate's scratch copy lends the checkout's GIT_DIR/GIT_WORK_TREE;
 * probes rooted at a specific directory must not be redirected to that checkout.
 */

/**
 * Copy an environment without inherited git repository context.
 *
 * @param env The environment to copy.
 * @returns A copy without git repository discovery variables.
 */
export function withoutGitContext(
    env: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
    const copy = { ...env };
    for (const name of [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    ]) {
        delete copy[name];
    }
    return copy;
}
