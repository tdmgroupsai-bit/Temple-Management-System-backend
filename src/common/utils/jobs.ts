import { Logger } from '@nestjs/common';

const running = new Set<string>();

/**
 * Scheduled-job wrapper (§12.4): skips a run while the previous one is still going, and logs
 * failures instead of crashing the process. Jobs themselves must be idempotent, so a restart
 * mid-run is safe: the next run picks up what is left.
 */
export async function runExclusive(name: string, logger: Logger, job: () => Promise<unknown>): Promise<void> {
  if (running.has(name)) {
    logger.warn(`${name}: previous run still in progress, skipping`);
    return;
  }
  running.add(name);
  try {
    await job();
  } catch (error) {
    logger.error(`${name} failed: ${(error as Error).message}`, (error as Error).stack);
  } finally {
    running.delete(name);
  }
}
