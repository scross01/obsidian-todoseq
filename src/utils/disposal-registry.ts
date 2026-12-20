/**
 * Ordered, idempotent teardown registry.
 *
 * Components register their cleanup when they are created; `disposeAll()`
 * drains the registry in registration order, isolates failures so one broken
 * teardown cannot strand the rest, and returns only after every async
 * disposable has settled.
 */

export interface Disposable {
  dispose(): void | Promise<void>;
}

interface RegistryEntry {
  label: string;
  dispose: () => void | Promise<void>;
}

export class DisposalRegistry {
  private entries: RegistryEntry[] = [];
  private isDisposed = false;

  register(
    label: string,
    disposable: Disposable | (() => void | Promise<void>),
  ): void {
    if (this.isDisposed) {
      throw new Error(`Cannot register "${label}" after disposal`);
    }
    this.entries.push({
      label,
      dispose:
        typeof disposable === 'function'
          ? disposable
          : () => disposable.dispose(),
    });
  }

  async disposeAll(): Promise<void> {
    if (this.isDisposed) return;
    this.isDisposed = true;
    for (const entry of this.entries) {
      try {
        // Await only real async work: synchronous teardowns must all run
        // before the first suspension so timer stops stay synchronous.
        const result: unknown = entry.dispose();
        if (result instanceof Promise) {
          await result;
        }
      } catch (error) {
        console.debug(`[TODOseq] Disposal failed for ${entry.label}`, error);
      }
    }
    this.entries = [];
  }

  get size(): number {
    return this.entries.length;
  }

  get disposed(): boolean {
    return this.isDisposed;
  }
}
