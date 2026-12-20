import type { App } from 'obsidian';
import type { Task } from '../types/task';
import type { TaskDependencyManager } from './task-dependency-manager';
import type { TaskStateManager } from './task-state-manager';
import type { TaskUpdateCoordinator } from './task-update-coordinator';
import type { TaskWriter } from './task-writer';
import {
  parseDependencyReference,
  parseDependencyValue,
} from '../utils/task-properties';

/**
 * Outcome of a context-menu identity action. The menu and the command palette
 * share these so the notice text lives in one place.
 */
export type IdentityActionResult =
  | { status: 'success'; message: string }
  | { status: 'failed'; message: string };

export interface IdentityActionDeps {
  writer: TaskWriter;
  app: App;
  taskStateManager?: TaskStateManager | null;
  dependencyManager?: TaskDependencyManager | null;
  coordinator?: TaskUpdateCoordinator | null;
}

/**
 * Copy the task's ID, creating and saving one first when it has none.
 * A saved ID that cannot reach the clipboard still counts as success: the
 * identity exists in the note and only the copy failed.
 */
export async function copyTaskId(
  writer: TaskWriter,
  task: Task,
): Promise<IdentityActionResult> {
  const result = await writer.ensureTaskId(task);
  if (result.status !== 'success' || !result.identity) {
    return {
      status: 'failed',
      message: result.reason ?? 'Failed to create a task ID',
    };
  }
  try {
    await navigator.clipboard.writeText(result.identity);
    return { status: 'success', message: 'Task ID copied' };
  } catch {
    return {
      status: 'success',
      message: 'Task ID saved, but copying to the clipboard failed',
    };
  }
}

/**
 * Copy a link to the task's block anchor, creating and saving one first when
 * it has none. Anchors only exist on Markdown task lines.
 */
export async function copyTaskAnchor(
  writer: TaskWriter,
  task: Task,
): Promise<IdentityActionResult> {
  const anchorSupported =
    !task.isTableTask &&
    !task.path.toLowerCase().endsWith('.org') &&
    task.sourceFormat !== 'org' &&
    task.sourceFormat !== 'code-comment';
  if (!anchorSupported) {
    return {
      status: 'failed',
      message: 'Block anchors are available for Markdown tasks only',
    };
  }
  const result = await writer.ensureBlockAnchor(task);
  if (result.status !== 'success' || !result.link) {
    return {
      status: 'failed',
      message: result.reason ?? 'Failed to create a block anchor',
    };
  }
  try {
    await navigator.clipboard.writeText(result.link);
    return { status: 'success', message: 'Task anchor link copied' };
  } catch {
    return {
      status: 'success',
      message: 'Anchor saved, but copying to the clipboard failed',
    };
  }
}

/**
 * Read the clipboard and return the one dependency reference it holds, or null
 * when it does not hold exactly one ID or file-qualified block link that
 * resolves to exactly one collected task.
 */
export async function findClipboardDependency(
  deps: IdentityActionDeps,
  task: Task,
): Promise<string | null> {
  let text: string;
  try {
    text = (await navigator.clipboard.readText()).trim();
  } catch {
    return null;
  }
  if (!text) return null;
  const parsed = parseDependencyValue(text, 'markdown');
  if (parsed.references.length !== 1 || parsed.issues.length > 0) {
    return null;
  }
  const reference = parsed.references[0];
  const dependency = parseDependencyReference(reference, 'markdown');
  if (dependency.kind !== 'id' && dependency.kind !== 'markdown-anchor') {
    return null;
  }
  return resolveDependencyTargets(deps, reference, task).length === 1
    ? reference
    : null;
}

/**
 * Add the clipboard's dependency reference as a blocker. Callers may pass a
 * reference captured when the menu opened so a clipboard change between open
 * and click cannot redirect the action.
 */
export async function addBlockerFromClipboard(
  deps: IdentityActionDeps,
  task: Task,
  reference?: string,
): Promise<IdentityActionResult> {
  const coordinator = deps.coordinator;
  if (!coordinator) {
    return {
      status: 'failed',
      message: 'Dependency updates are not ready yet',
    };
  }
  const captured = reference ?? (await findClipboardDependency(deps, task));
  if (
    !captured ||
    resolveDependencyTargets(deps, captured, task).length !== 1
  ) {
    return {
      status: 'failed',
      message: 'Dependency does not resolve to exactly one task',
    };
  }
  const result = await coordinator.updateTaskDependency(task, 'add', [
    captured,
  ]);
  if (result.status !== 'applied') {
    return {
      status: 'failed',
      message:
        result.status === 'failed' && result.reason
          ? result.reason
          : 'Failed to add the blocker',
    };
  }
  return { status: 'success', message: 'Blocker added' };
}

/**
 * The collected tasks a dependency reference names: an ID match, or a
 * file-qualified block link resolved through Obsidian's link cache.
 */
function resolveDependencyTargets(
  deps: IdentityActionDeps,
  reference: string,
  task: Task,
): Task[] {
  const tasks = deps.taskStateManager?.getTasks() ?? [];
  const dependency = parseDependencyReference(reference, 'markdown');
  if (dependency.kind === 'id') {
    return tasks.filter((candidate) => candidate.id === dependency.id);
  }
  if (dependency.kind === 'markdown-anchor') {
    const destination = deps.app.metadataCache.getFirstLinkpathDest(
      dependency.path,
      task.path,
    );
    return tasks.filter(
      (candidate) =>
        candidate.path === destination?.path &&
        candidate.embedReference === `^${dependency.anchor}`,
    );
  }
  return [];
}
