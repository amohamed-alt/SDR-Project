const RIYADH_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
});

const CONNECTED = new Set(['connected', 'meeting_booked']);
const FAILED_CALL = new Set(['no_answer', 'busy', 'voicemail', 'wrong_number', 'live_message']);
const NON_COMPLETED = new Set([
  'scheduled', 'queued', 'ringing', 'connecting', 'in_progress', 'initiated',
  'pending', 'canceled', 'cancelled', 'failed', 'abandoned',
]);
const FINISHED_TASK = new Set(['completed', 'complete', 'done', 'closed', 'canceled', 'cancelled']);
const ATTEMPT_SIGNALS = { attempt_1_no_reply: 1, attempt_2_no_reply: 2, attempt_3_no_reply: 3 };

const STAGE_LABELS = {
  covered: 'Fully covered',
  not_interested: 'Not interested',
  dnc: 'Do not contact',
  connected: 'Connected',
  needs_contact: 'Get another contact',
  no_answer: 'No answer',
  no_connect: 'No connected call',
  new: 'New / not contacted',
  no_dial: 'No call logged',
  unknown: 'Coverage unknown',
};

const ACTION_PRIORITY = { alternate: 10, source: 15, retry: 20, first_call: 25, new: 30 };

function token(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function idOf(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function timestamp(value) {
  if (value == null || value === '') return NaN;
  if (typeof value === 'string' && /^\d{12,13}$/.test(value)) return Number(value);
  return new Date(value).getTime();
}

export function getRiyadhDate(value = new Date()) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value) ? value : '';
  }
  const time = timestamp(value);
  if (!Number.isFinite(time)) return '';
  const parts = Object.fromEntries(RIYADH_DATE.formatToParts(time).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function integerSetting(value, fallback, min = 0) {
  if (value === '' || value == null) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min ? parsed : fallback;
}

function sortText(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), 'en', { numeric: true });
}

function latestFirst(a, b) {
  return (timestamp(b.at) || 0) - (timestamp(a.at) || 0) || sortText(a.id, b.id);
}

function uniqueRows(rows, richness = () => 0) {
  const found = new Map();
  for (const row of asArray(rows)) {
    if (!row || typeof row !== 'object') continue;
    const key = idOf(row.id);
    if (!key) continue;
    const existing = found.get(key);
    if (!existing || richness(row) > richness(existing)) found.set(key, row);
  }
  return [...found.values()];
}

function callOutcome(value) {
  const outcome = token(value);
  if (outcome === 'left_voicemail') return 'voicemail';
  if (outcome === 'left_live_message') return 'live_message';
  if (outcome === 'no_reply') return 'no_answer';
  return CONNECTED.has(outcome) || FAILED_CALL.has(outcome) ? outcome : 'unknown';
}

function callRichness(call) {
  return Number(!NON_COMPLETED.has(token(call.status))) * 8
    + Number(callOutcome(call.outcome) !== 'unknown') * 4
    + Number(Boolean(idOf(call.contactId))) * 2 + Number(Boolean(call.at));
}

function openTasksFor(snapshot) {
  const tasks = uniqueRows(snapshot.tasks, (task) => {
    const updatedAt = timestamp(task.updatedAt);
    if (Number.isFinite(updatedAt)) return updatedAt;
    return Number(Boolean(task.accountId)) * 4 + Number(Boolean(task.ownerId)) * 2 + Number(Boolean(task.contactId));
  });
  return tasks.filter((task) => !FINISHED_TASK.has(token(task.status)));
}

function accountByContact(accounts) {
  const byContact = new Map();
  for (const account of accounts) {
    for (const contact of uniqueRows(account.contacts)) {
      const contactId = idOf(contact.id);
      byContact.set(contactId, byContact.has(contactId) ? null : account);
    }
  }
  return byContact;
}

function contactCoverage(contact, calls, threshold, asOf, ownerId) {
  const outreach = token(contact.outreachOutcome);
  const signal = token(contact.followupSignal);
  const lastDial = calls.find((call) => call.direction !== 'inbound');
  const lastConnected = calls.findIndex((call) => CONNECTED.has(call.outcome));
  const callsSinceConnection = lastConnected < 0 ? calls : calls.slice(0, lastConnected);
  const attempts = calls.filter((call) => call.direction !== 'inbound').length;
  const unsuccessfulAttempts = callsSinceConnection.filter((call) => call.direction !== 'inbound' && FAILED_CALL.has(call.outcome)).length;
  const workflowAttempts = ATTEMPT_SIGNALS[outreach] ?? 0;
  const notInterested = signal.startsWith('not_interested') || outreach.startsWith('not_interested');
  const dnc = contact.dnc === true || outreach === 'do_not_contact' || signal === 'do_not_contact';
  const replaced = outreach === 'replacement_task_created';
  const threeTrials = Math.max(unsuccessfulAttempts, workflowAttempts) >= threshold;
  const wrongNumber = lastDial?.outcome === 'wrong_number';
  const wantsReplacement = signal === 'get_another_contact' || outreach === 'needs_sourcing';
  const noFollowup = signal === 'no_follow_up' || signal === 'no_followup';
  const leadStatus = token(contact.leadStatus);
  const belongsToOwner = !idOf(contact.ownerId) || idOf(contact.ownerId) === idOf(ownerId);
  const lastContacted = getRiyadhDate(contact.lastContacted ?? null);
  return {
    ...contact,
    attempts,
    unsuccessfulAttempts,
    workflowAttempts,
    lastDialAt: lastDial?.at ?? null,
    connected: lastConnected >= 0,
    replied: outreach === 'replied_connected',
    hasOutreach: Boolean(outreach || signal || calls.length || (lastContacted && lastContacted <= asOf)),
    notInterested,
    dnc,
    replaced,
    threeTrials,
    wrongNumber,
    wantsReplacement,
    noFollowup,
    eligible: Boolean(contact.hasPhone) && belongsToOwner && !dnc && !notInterested && !replaced && !threeTrials && !wrongNumber && !wantsReplacement && !noFollowup && !['unqualified', 'bad_timing'].includes(leadStatus),
  };
}

function assessAccount(account, snapshot, openTasks, asOf, threshold) {
  const calls = uniqueRows(account.calls, callRichness)
    .filter((call) => {
      const date = getRiyadhDate(call.at ?? null);
      return !NON_COMPLETED.has(token(call.status)) && (!date || date <= asOf);
    })
    .map((call) => ({ ...call, direction: token(call.direction), outcome: callOutcome(call.outcome) }))
    .filter((call) => call.outcome !== 'unknown' || Boolean(call.at) || token(call.status) === 'completed')
    .sort(latestFirst);

  const callsByContact = new Map();
  for (const call of calls) {
    const contactId = idOf(call.contactId);
    if (!contactId) continue;
    if (!callsByContact.has(contactId)) callsByContact.set(contactId, []);
    callsByContact.get(contactId).push(call);
  }

  const contacts = uniqueRows(account.contacts).map((contact) => contactCoverage(contact, callsByContact.get(idOf(contact.id)) ?? [], threshold, asOf, account.ownerId));
  const eligible = contacts.filter((contact) => contact.eligible);
  const outboundCalls = calls.filter((call) => call.direction !== 'inbound');
  const connectedCalls = calls.filter((call) => CONNECTED.has(call.outcome));
  const latestCall = calls[0];
  const latestDial = outboundCalls[0];
  const latestConnect = connectedCalls[0];
  const explicitClose = account.closed === true;
  const dnc = account.dnc === true;
  const notInterested = account.notInterested === true || token(account.outreachOutcome).startsWith('not_interested') || contacts.some((contact) => contact.notInterested);
  const accountDeclined = account.notInterested === true || token(account.outreachOutcome).startsWith('not_interested');
  const pendingReplacement = contacts.some((contact) => contact.replaced);
  const threeTrials = contacts.some((contact) => contact.threeTrials);
  const needsContact = threeTrials || contacts.some((contact) => contact.wantsReplacement || contact.wrongNumber || contact.notInterested || contact.dnc);
  const connected = Boolean(latestConnect) || contacts.some((contact) => contact.replied);
  const lastContacted = getRiyadhDate(account.lastContacted ?? null);
  const touched = Boolean(calls.length || (lastContacted && lastContacted <= asOf) || contacts.some((contact) => contact.hasOutreach));
  const historyComplete = account.coverageComplete ?? (snapshot.coverageComplete === true);
  const connectedContact = contacts.find((contact) => idOf(contact.id) === idOf(latestConnect?.contactId))
    ?? contacts.find((contact) => contact.replied);
  const loggedNextStep = account.nextStepRecorded === true || Boolean(account.nextStep)
    || latestConnect?.outcome === 'meeting_booked' || Boolean(connectedContact?.noFollowup)
    || openTasks.some((task) => !task.contactId || !connectedContact || idOf(task.contactId) === idOf(connectedContact.id));

  const flags = {
    newAccount: historyComplete && !touched && !explicitClose && !accountDeclined && !dnc,
    noConnectedCall: historyComplete && connectedCalls.length === 0,
    noAnswer: outboundCalls.some((call) => call.outcome === 'no_answer'),
    threeTrials,
    fullyCovered: !dnc && (explicitClose || accountDeclined || (connected && loggedNextStep)),
    notInterested,
    dnc,
    needsContact: !connected && needsContact && !dnc && !explicitClose && !accountDeclined,
    unknown: !historyComplete && !connected && !dnc && !explicitClose && !accountDeclined,
    noDial: historyComplete && touched && outboundCalls.length === 0 && !connected,
  };

  let stage = 'unknown';
  if (dnc) stage = 'dnc';
  else if (accountDeclined) stage = 'not_interested';
  else if (flags.fullyCovered) stage = 'covered';
  else if (connected) stage = 'connected';
  else if (flags.unknown) stage = 'unknown';
  else if (notInterested) stage = 'not_interested';
  else if (flags.needsContact || pendingReplacement) stage = 'needs_contact';
  else if (latestDial?.outcome === 'no_answer') stage = 'no_answer';
  else if (outboundCalls.length > 0) stage = 'no_connect';
  else if (flags.newAccount) stage = 'new';
  else if (flags.noDial) stage = 'no_dial';

  const leastWorked = [...eligible].sort((a, b) => Number(a.hasOutreach) - Number(b.hasOutreach)
    || Math.max(a.attempts, a.workflowAttempts) - Math.max(b.attempts, b.workflowAttempts)
    || sortText(a.name, b.name) || sortText(a.id, b.id));
  const currentContact = eligible.find((contact) => idOf(contact.id) === idOf(latestDial?.contactId));
  let preferredContact = currentContact ?? leastWorked[0] ?? null;
  let nextAction = null;

  if (!dnc && !explicitClose && !accountDeclined && !connected && historyComplete && !pendingReplacement) {
    if (flags.needsContact) {
      preferredContact = leastWorked.find((contact) => !contact.hasOutreach && ['', 'new'].includes(token(contact.leadStatus))) ?? null;
      nextAction = preferredContact
        ? { type: 'retry', key: 'alternate', label: 'Call another contact', reason: 'The current contact needs to be replaced.' }
        : { type: 'sourcing', key: 'source', label: 'Find another contact', reason: 'The current contact needs replacement and no eligible alternative has a phone number.' };
    } else if (flags.newAccount) {
      nextAction = preferredContact
        ? { type: 'new', key: 'new', label: 'Call new account', reason: 'No outreach is recorded for this account.' }
        : { type: 'sourcing', key: 'new', label: 'Find a contact for new account', reason: 'No outreach is recorded and no eligible contact has a phone number.' };
    } else if (preferredContact) {
      nextAction = outboundCalls.length
        ? { type: 'retry', key: 'retry', label: 'Retry contact', reason: 'No connected call is recorded and an eligible contact is available.' }
        : { type: 'retry', key: 'first_call', label: 'Make first call', reason: 'Outreach is recorded and no call is logged.' };
    } else if (touched) {
      nextAction = { type: 'sourcing', key: 'source', label: 'Find a contact', reason: 'No eligible contact has a phone number.' };
    }
  }

  let coverageReason = null;
  if (dnc) coverageReason = 'Account is marked do not contact.';
  else if (accountDeclined) coverageReason = 'An account-level decline is recorded.';
  else if (explicitClose) coverageReason = 'Account closure is recorded.';
  else if (flags.fullyCovered) coverageReason = 'A connection and a disposition or next step are recorded.';
  else if (connected) coverageReason = 'A connection is recorded. The next step still needs review.';
  else if (flags.unknown) coverageReason = 'Call or outreach history is incomplete.';
  else if (pendingReplacement) coverageReason = 'A CRM workflow has already created a replacement task.';
  else if (openTasks.length) coverageReason = 'An open CRM task is already associated with this account.';
  else coverageReason = nextAction?.reason ?? null;

  return {
    ...account, contacts, calls, stage, label: STAGE_LABELS[stage], flags, historyComplete,
    attempts: outboundCalls.length, connectedCalls: connectedCalls.length, lastCallAt: latestCall?.at ?? null,
    lastOutcome: latestCall?.outcome ?? null, preferredContact, openTasks, nextAction, coverageReason,
  };
}

export function buildCoverage(snapshot = {}, options = {}) {
  const asOf = getRiyadhDate(options.asOf) || getRiyadhDate();
  const threshold = integerSetting(options.attemptThreshold, 3, 1);
  const accounts = uniqueRows(snapshot.accounts);
  const byContact = accountByContact(accounts);
  const tasksByAccount = new Map();
  for (const task of openTasksFor(snapshot)) {
    const primaryId = idOf(task.accountId) || idOf(byContact.get(idOf(task.contactId))?.id);
    const accountIds = new Set([primaryId, ...asArray(task.otherAccountIds).map(idOf)]);
    accountIds.delete('');
    for (const accountId of accountIds) {
      if (!tasksByAccount.has(accountId)) tasksByAccount.set(accountId, []);
      tasksByAccount.get(accountId).push(task);
    }
  }
  return accounts.map((account) => assessAccount(account, snapshot, tasksByAccount.get(idOf(account.id)) ?? [], asOf, threshold));
}

function repWithSettings(rep, settings) {
  const newLimit = integerSetting(settings?.newLimit ?? settings?.maxNewAccounts, integerSetting(rep.newLimit ?? rep.maxNewAccounts, 5));
  const totalLimit = integerSetting(settings?.totalLimit ?? settings?.maxTasks, integerSetting(rep.totalLimit ?? rep.maxTasks, 20));
  return { ...rep, id: idOf(rep.id), totalLimit, newLimit, maxTasks: totalLimit, maxNewAccounts: newLimit };
}

function queueReps(snapshot, incoming) {
  const options = uniqueRows(incoming);
  const byId = new Map(options.map((rep) => [idOf(rep.id), rep]));
  const sourceReps = uniqueRows(snapshot.reps);
  const sourceIds = new Set(sourceReps.map((rep) => idOf(rep.id)));
  const merged = sourceReps.map((rep) => repWithSettings(rep, byId.get(idOf(rep.id))));
  for (const rep of options) {
    if (!sourceIds.has(idOf(rep.id))) merged.push(repWithSettings({ ...rep, unconfigured: true }, rep));
  }
  return merged;
}

function followupItem(task, account, asOf) {
  const dueDate = getRiyadhDate(task.dueAt ?? null);
  const queueStatus = !dueDate ? 'unscheduled' : dueDate < asOf ? 'overdue' : 'due';
  const contact = account?.contacts.find((contact) => idOf(contact.id) === idOf(task.contactId));
  const blocked = Boolean(account?.flags.dnc || contact?.dnc);
  const reason = blocked ? 'Review the existing task for a do-not-contact record.' : {
    overdue: 'Existing follow-up is overdue.',
    due: 'Existing follow-up is due today.',
    unscheduled: 'Existing follow-up has no due date.',
  }[queueStatus];
  return {
    id: idOf(task.id), accountId: idOf(task.accountId), account: account?.name ?? task.account ?? 'Unlinked account',
    contactId: idOf(task.contactId), contact: contact?.name ?? task.contact ?? '', ownerId: idOf(task.ownerId),
    subject: task.subject || 'Existing follow-up', dueAt: task.dueAt ?? null, dueDate, type: 'followup',
    priority: { overdue: 1, due: 2, unscheduled: 3 }[queueStatus], queueStatus, reason, blocked,
  };
}

function prospectingItem(account, ownerId, asOf) {
  const next = account.nextAction;
  const contact = account.preferredContact;
  return {
    id: `${ownerId}:${idOf(account.id)}:${next.key}`, accountId: idOf(account.id), account: account.name,
    contactId: idOf(contact?.id), contact: contact?.name ?? '', ownerId,
    subject: next.label, dueAt: asOf, dueDate: asOf, type: next.type, action: next.key,
    priority: ACTION_PRIORITY[next.key], queueStatus: 'suggested', reason: next.reason,
    newAccount: account.flags.newAccount, blocked: false,
  };
}

function taskSort(a, b) {
  return a.priority - b.priority || sortText(a.dueDate, b.dueDate) || sortText(a.account, b.account) || sortText(a.id, b.id);
}

export function buildQueue(snapshot = {}, coverage = null, options = {}) {
  const asOf = getRiyadhDate(options.asOf) || getRiyadhDate();
  const accounts = coverage ?? buildCoverage(snapshot, options);
  const byAccount = new Map(accounts.map((account) => [idOf(account.id), account]));
  const byContact = accountByContact(accounts);
  const openTasks = openTasksFor(snapshot);
  const accountsWithOpenTask = new Set(accounts.filter((account) => account.openTasks.length).map((account) => idOf(account.id)));
  const taskFeedReady = snapshot.tasksComplete === true && snapshot.stale !== true && snapshot.tasksStale !== true;

  return queueReps(snapshot, options.reps).map((rep) => {
    const assignedTasks = openTasks.filter((task) => idOf(task.ownerId) === rep.id);
    const followups = [];
    let upcomingFollowups = 0;
    for (const task of assignedTasks) {
      const date = getRiyadhDate(task.dueAt ?? null);
      if (date && date > asOf) {
        upcomingFollowups++;
        continue;
      }
      const account = byAccount.get(idOf(task.accountId)) ?? byContact.get(idOf(task.contactId));
      followups.push(followupItem({ ...task, accountId: task.accountId || account?.id }, account, asOf));
    }
    followups.sort(taskSort);

    const candidates = taskFeedReady && !rep.unconfigured
      ? accounts.filter((account) => idOf(account.ownerId) === rep.id && account.nextAction && !accountsWithOpenTask.has(idOf(account.id)))
        .map((account) => prospectingItem(account, rep.id, asOf)).sort(taskSort)
      : [];
    const available = Math.max(0, rep.totalLimit - followups.length);
    const newCandidates = candidates.filter((entry) => entry.newAccount).slice(0, rep.newLimit);
    const newAccounts = newCandidates.slice(0, available);
    const readyNewItems = newCandidates.slice(newAccounts.length).map((entry) => ({
      ...entry,
      queueStatus: 'held',
      reason: 'Available for assignment when existing follow-ups leave capacity.',
    }));
    const existingAccounts = candidates.filter((entry) => !entry.newAccount).slice(0, available - newAccounts.length);
    const tasks = [...followups, ...existingAccounts, ...newAccounts];
    return {
      ...rep, tasks, followups, newAccounts, readyNewItems, upcomingFollowups,
      remainingCapacity: Math.max(0, rep.totalLimit - tasks.length),
      overCapacity: Math.max(0, followups.length - rep.totalLimit),
    };
  });
}

export function buildDashboard(snapshot = {}, options = {}) {
  const asOf = getRiyadhDate(options.asOf) || getRiyadhDate();
  const accounts = buildCoverage(snapshot, { ...options, asOf });
  const reps = buildQueue(snapshot, accounts, { ...options, asOf });
  const metrics = { total: accounts.length };
  for (const flag of ['newAccount', 'noConnectedCall', 'noAnswer', 'threeTrials', 'fullyCovered', 'notInterested', 'dnc', 'needsContact', 'unknown', 'noDial']) {
    metrics[flag] = accounts.filter((account) => account.flags[flag]).length;
  }
  metrics.followups = reps.reduce((total, rep) => total + rep.followups.length, 0);
  metrics.newQueued = reps.reduce((total, rep) => total + rep.newAccounts.length, 0);
  metrics.newReady = reps.reduce((total, rep) => total + rep.readyNewItems.length, 0);
  metrics.totalQueued = reps.reduce((total, rep) => total + rep.tasks.length, 0);

  const issues = [];
  const incomplete = accounts.filter((account) => !account.historyComplete).length;
  if (snapshot.coverageComplete !== true || incomplete) {
    issues.push({ code: 'incomplete_coverage', count: incomplete, message: 'The snapshot has incomplete coverage history. Missing records are treated as unknown.' });
  }
  if (snapshot.tasksComplete !== true) {
    issues.push({ code: 'incomplete_tasks', message: 'The task snapshot is incomplete. Existing follow-ups are shown and prospecting suggestions are paused.' });
  }
  if (snapshot.stale === true || snapshot.tasksStale === true) {
    issues.push({ code: 'stale_tasks', message: 'The task snapshot is stale. Existing follow-ups are shown and prospecting suggestions are paused.' });
  }
  const unconfigured = reps.filter((rep) => rep.unconfigured).length;
  if (unconfigured) issues.push({ code: 'unconfigured_reps', count: unconfigured, message: 'An SDR slot still needs a CRM owner.' });
  const repIds = new Set(reps.map((rep) => rep.id));
  const unmatchedTasks = openTasksFor(snapshot).filter((task) => !repIds.has(idOf(task.ownerId))).length;
  if (unmatchedTasks) issues.push({ code: 'unmatched_task_owners', count: unmatchedTasks, message: 'Open tasks with owners outside the SDR roster are omitted from its queues.' });
  return { asOf, accounts, reps, metrics, issues };
}
