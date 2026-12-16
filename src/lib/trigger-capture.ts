import type { Channel } from './outreach-copy.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import { triggerStamp, type TriggerStamp } from './trigger-snapshot.ts'
import { SDR_OWNERS } from './sdr-owners.ts'
import { marketCode } from './outreach-copy.ts'
import { readHiringReview } from './hiring-review.ts'

type Target = {taskId:string; contactId:string; companyId?:string; channel:Channel; body:string}

// Capture immediately after a confirmed activity using the task that passed the
// existing sender checks. No new CRM/network requests. A failed source must never
// turn a confirmed send into a retry or authorize a suppressed opener.
export async function captureTrigger(owner:string, target:Target, task:WorkspaceTask | null | undefined, at:number, root?:string): Promise<TriggerStamp | undefined> {
  if (!task || task.owner !== owner || !Object.hasOwn(SDR_OWNERS,owner) ||
      !task.companyId || !task.contactId || task.id !== target.taskId ||
      task.companyId !== target.companyId || task.contactId !== target.contactId) return
  try {
    const review = await readHiringReview(task.companyId,root)
    if (review && review.status !== 'released') {
      return {version:1,product:SDR_OWNERS[task.owner].brand,market:marketCode(task.country),proof:'missing'}
    }
    const hiring = task.hiring ?? await (await import('./task-hiring.ts')).cachedTaskHiring(task,root,at)
    return triggerStamp({...task,hiring},target.channel,target.body,at)
  } catch {
    console.warn('Trigger evidence could not be confirmed.')
    return {version:1,product:SDR_OWNERS[task.owner].brand,market:marketCode(task.country),proof:'missing'}
  }
}
