/**
 * DisposalRegistry: ordered, isolated, idempotent teardown.
 */

import { DisposalRegistry } from '../src/utils/disposal-registry';

describe('DisposalRegistry', () => {
  it('disposes in registration order', async () => {
    const registry = new DisposalRegistry();
    const calls: string[] = [];
    registry.register('first', () => calls.push('first'));
    registry.register('second', { dispose: () => calls.push('second') });
    registry.register('third', () => calls.push('third'));

    await registry.disposeAll();

    expect(calls).toEqual(['first', 'second', 'third']);
  });

  it('awaits async disposables in order', async () => {
    const registry = new DisposalRegistry();
    const calls: string[] = [];
    registry.register('slow', async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      calls.push('slow');
    });
    registry.register('fast', () => calls.push('fast'));

    await registry.disposeAll();

    expect(calls).toEqual(['slow', 'fast']);
  });

  it('continues after a disposable throws and logs it', async () => {
    const registry = new DisposalRegistry();
    const debug = jest
      .spyOn(console, 'debug')
      .mockImplementation(() => undefined);
    const later = jest.fn();
    registry.register('broken', () => {
      throw new Error('boom');
    });
    registry.register('later', later);

    await expect(registry.disposeAll()).resolves.toBeUndefined();

    expect(later).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith(
      expect.stringContaining('broken'),
      expect.any(Error),
    );
    debug.mockRestore();
  });

  it('runs each disposable once when disposeAll is called twice', async () => {
    const registry = new DisposalRegistry();
    const disposable = jest.fn();
    registry.register('once', disposable);

    await registry.disposeAll();
    await registry.disposeAll();

    expect(disposable).toHaveBeenCalledTimes(1);
    expect(registry.disposed).toBe(true);
  });

  it('reports the number of pending registrations', async () => {
    const registry = new DisposalRegistry();
    expect(registry.size).toBe(0);

    registry.register('a', () => undefined);
    registry.register('b', () => undefined);
    expect(registry.size).toBe(2);

    await registry.disposeAll();
    expect(registry.size).toBe(0);
  });
});
