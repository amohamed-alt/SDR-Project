import { createJournaledTask, FollowupTaskError, taskIntentExists } from "./rm-task-journal.ts";
import { contactOwnerProblem } from "./ownership-rules.ts";
import { hasWorkContact } from "./work-contact.ts";
import { hasCompanyTransition } from "./workspace-trials.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";

type Crm = Pick<typeof import("./hubspot.ts"),
  "getPropertyDefinitions" | "activityLink" | "activityIds" | "batchRead" | "createActivityOnce" | "readActivity"> &
  Partial<Pick<typeof import("./hubspot.ts"), "HubSpotApiError">>;
type Lookup = (owner: SdrKey, taskId: string) => Promise<WorkspaceTask | null>;
type Note = { taskId: string; contactId: string; companyId: string; body: string; confirm: true; whatsappActivityId?: string };
const fields = ["hs_note_body", "hubspot_owner_id", "hs_timestamp"];

// HubSpot note bodies support rich text. Only our own line breaks may be markup.
function noteHtml(text: string) {
  return text.trim().replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replace(/\r\n?|\n/g, "<br>");
}

export async function saveWorklistNote(
  owner: SdrKey, input: Note, crm: Crm, lookup: Lookup, directory = "/app/data/worklist-notes",
) {
  const { taskId, contactId, companyId } = input;
  if (input.confirm !== true || !input.body.trim() || input.body.length > 4000)
    throw new FollowupTaskError("Confirm a note of up to 4,000 characters.", 400);
  const ownerId = SDR_OWNERS[owner].ownerId;
  // A communication ID comes only from the verified activity receipt. Keeping
  // it in the note lets us find the exact note after a lost create response.
  const activityId = input.whatsappActivityId;
  if (activityId !== undefined && !/^[1-9]\d{0,19}$/.test(activityId))
    throw new FollowupTaskError("Verify the WhatsApp activity before saving.", 409);
  const body = noteHtml(activityId ? "WhatsApp · Internal comment · #" + activityId + "\n" + input.body : input.body);
  const task = await lookup(owner, taskId);
  if (!task || task.id !== taskId || task.owner !== owner || task.contactId !== contactId ||
      task.companyId !== companyId || !hasWorkContact(task) ||
      !["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status))
    throw new FollowupTaskError("The task, contact or company changed. Refresh your worklist.");

  const automatic = !!companyId && await hasCompanyTransition(task);
  const [contacts, companies, linked] = await Promise.all([
    crm.batchRead("contacts", [contactId], ["sdr_owner", "associatedcompanyid", ...(task.contactOnly || automatic ? ["hubspot_owner_id"] : [])]),
    companyId ? crm.batchRead("companies", [companyId], ["sdr_owner"]) : [],
    companyId ? crm.activityIds("contacts", contactId, "companies") : undefined,
  ]);
  const person = contacts[0], company = companies[0];
  if (contacts.length !== 1 || person?.id !== contactId || person.archived ||
      (person.properties.associatedcompanyid && person.properties.associatedcompanyid !== companyId) ||
      (task.contactOnly ? contactOwnerProblem(owner, person) :
        (person.properties.sdr_owner !== ownerId && (!automatic || person.properties.associatedcompanyid !== companyId ||
          contactOwnerProblem(owner,person))) || !linked?.includes(companyId) ||
        companies.length !== 1 || company?.id !== companyId || company.archived ||
        (company.properties.sdr_owner && company.properties.sdr_owner !== ownerId)))
    throw new FollowupTaskError("Check the contact's owner and company in HubSpot before saving.");

  const links: { id: string; typeId: number }[] = [];
  // A double-click, reopened tab or lost response must not create two notes.
  // The journal persists hashes and a record ID, never the text.
  const payload = { ownerId, taskId, contactId, companyId, body };
  const key = activityId ? "whatsapp-note/" + activityId : JSON.stringify(payload);
  let recovered: string | undefined;
  const journal = await createJournaledTask({
    directory, key, lockKey: contactId, payload,
    recoverAfterCheck: activityId ? () => recovered : undefined,
    releaseOnRejectedPost: activityId ? crm.HubSpotApiError : undefined,
    async check() {
      const [defs, contactLink, companyLink] = await Promise.all([
        crm.getPropertyDefinitions("notes", fields), crm.activityLink("notes", "contacts"),
        companyId ? crm.activityLink("notes", "companies") : undefined,
      ]);
      if (!fields.every(name => defs.some(d => d.name === name && !d.archived && !d.calculated &&
          !d.modificationMetadata?.readOnlyValue)) || contactLink === companyLink)
        throw new FollowupTaskError("HubSpot note fields or associations could not be verified.", 502);
      links.push({ id: contactId, typeId: contactLink });
      if (companyLink !== undefined) links.push({ id: companyId, typeId: companyLink });
      const fresh = await lookup(owner, taskId);
      if (!fresh || fresh.owner !== owner || fresh.id !== taskId || fresh.contactId !== contactId ||
          fresh.companyId !== companyId || !hasWorkContact(fresh) || fresh.status !== task.status)
        throw new FollowupTaskError("The task changed. Refresh before saving.");
      if (activityId && await taskIntentExists(directory,key)) {
        const ids = await crm.activityIds("contacts",contactId,"notes");
        const rows = ids.length ? await crm.batchRead("notes",ids,fields) : [];
        const matches = rows.filter(row => !row.archived && row.properties.hubspot_owner_id === ownerId &&
          row.properties.hs_note_body?.replace(/<br\s*\/?>/gi, "<br>") === body);
        if (matches.length === 1 && ids.length === rows.length && ids.every(id => rows.some(row => row.id === id)))
          recovered = matches[0].id;
      }
    },
    create: () => crm.createActivityOnce("notes", {
      hs_note_body: body, hubspot_owner_id: ownerId, hs_timestamp: new Date().toISOString(),
    }, links),
    async verify(id) {
      const row = await crm.readActivity("notes", id, fields);
      const people = row.associations?.contacts?.results;
      const accounts = row.associations?.companies?.results;
      if (row.id !== id || row.archived || !row.properties.hs_timestamp ||
          row.properties.hubspot_owner_id !== ownerId ||
          row.properties.hs_note_body?.replace(/<br\s*\/?>/gi, "<br>") !== body ||
          !people?.some(r => r.id === contactId) ||
          (companyId ? !accounts?.some(r => r.id === companyId) : people.length !== 1 || accounts?.length))
        throw new FollowupTaskError("Check the HubSpot timeline. The note or its links could not be confirmed.", 502);
      return row;
    },
  }).catch(error => {
    if (error instanceof FollowupTaskError && !/task creation|task create|task ID|meeting/i.test(error.message))
      throw error;
    throw new FollowupTaskError("Note not confirmed. Check the HubSpot timeline before retrying.", 502);
  });
  return { verified: true, noteId: journal.task.id, reused: journal.reused };
}
