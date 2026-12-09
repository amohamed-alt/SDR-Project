import { RM_REPORTING_START } from '@/lib/rm-reporting-period';
import { peekRmWorkspace } from '@/lib/rm-journey';
import { buildRmFirstView, type RmFirstView } from '@/lib/rm-first-view';

const PREVIEW_READ_LIMIT_MS = 50;

export async function readRmFirstView(to: string, rmId?: string): Promise<RmFirstView | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const saved = await Promise.race([
      peekRmWorkspace(RM_REPORTING_START, to),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), PREVIEW_READ_LIMIT_MS); }),
    ]);
    return saved ? { ...buildRmFirstView(saved.data, rmId), stale: saved.cache.stale } : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
