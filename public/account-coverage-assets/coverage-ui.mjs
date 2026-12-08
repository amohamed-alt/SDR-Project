import { buildDashboard, getRiyadhDate } from './coverage-model.mjs';

const portal = '145742477';
const dateFormat = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeZone: 'Asia/Riyadh' });
const timeFormat = new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' });
const numberFormat = new Intl.NumberFormat('ar-EG');
const initialReps = [{ id: '31644369', name: 'ماريتا' }, { id: '37624223', name: 'دانيال' }];
const defaults = { totalLimit: 85, newLimit: 60 };
const settingsKey = 'madar.sdr.coverage-settings.v1';
const snapshotKey = 'madar.sdr.coverage-import.v1';
const pageSize = 25;
const $ = (id) => document.getElementById(id);

const stages = {
  new: ['جديد · بدون تواصل', 'info', 'أول محاولة تواصل'],
  no_dial: ['بدون محاولة اتصال', 'info', 'جرّب مكالمة'],
  no_answer: ['لم يرد', 'warn', 'كمّل محاولات الاتصال'],
  no_connect: ['لا توجد مكالمة متصلة', 'warn', 'راجع نتيجة آخر محاولة'],
  connected: ['حصل تواصل', 'good', 'راجع نتيجة التواصل والمتابعة'],
  needs_contact: ['يحتاج كونتاكت آخر', 'warn', 'اختار شخص تاني في الشركة'],
  covered: ['مغطّى', 'good', 'راجع الخطوة المسجّلة'],
  not_interested: ['غير مهتم', 'bad', 'راجع إذا كان الرفض على الشخص أو الشركة'],
  dnc: ['ممنوع التواصل', 'bad', 'راجع قيود التواصل'],
  unknown: ['بيانات ناقصة', '', 'راجع اكتمال سجل الشركة'],
};

const kpis = [
  ['total', 'إجمالي الحسابات', '#588d79'], ['newAccount', 'جديد · بدون تواصل', '#5786a2'],
  ['noConnectedCall', 'لا توجد مكالمة متصلة', '#bf8b51'], ['noAnswer', 'لم يرد', '#bf8b51'],
  ['threeTrials', 'وصل لحد المحاولات', '#a56440'], ['needsContact', 'يحتاج كونتاكت آخر', '#a56440'],
  ['fullyCovered', 'مغطّى', '#3f9062'], ['notInterested', 'غير مهتم', '#b06c62'],
];
const queueTypes = {
  followup: ['فولو أب', 'good'], new: ['حساب جديد', 'info'], retry: ['إعادة المحاولة', 'warn'], sourcing: ['البحث عن كونتاكت', 'warn'],
};
const outcomes = {
  connected: 'مكالمة متصلة', no_answer: 'لم يرد', busy: 'مشغول', wrong_number: 'رقم غير صحيح',
  left_voicemail: 'تم ترك رسالة صوتية', voicemail: 'بريد صوتي', not_interested: 'غير مهتم',
  dnc: 'ممنوع التواصل', unknown: 'نتيجة غير مسجّلة', answered: 'تم الرد', meeting_booked: 'اتحجز اجتماع',
};
const reasonText = {
  'Account is marked do not contact.': 'الشركة متعلّمة «ممنوع التواصل».',
  'An account-level decline is recorded.': 'فيه رفض مسجّل على مستوى الشركة.',
  'Account closure is recorded.': 'فيه إغلاق مسجّل على مستوى الشركة.',
  'A connection and a disposition or next step are recorded.': 'فيه تواصل فعلي ونتيجة أو خطوة متابعة مسجّلة.',
  'A connection is recorded. The next step still needs review.': 'فيه تواصل فعلي والخطوة الجاية محتاجة مراجعة.',
  'Call or outreach history is incomplete.': 'تاريخ المكالمات أو التواصل مش كامل.',
  'A CRM workflow has already created a replacement task.': 'أوتوميشن HubSpot جهّز تاسك بديل بالفعل.',
  'An open CRM task is already associated with this account.': 'فيه تاسك مفتوحة بالفعل على الشركة.',
  'The current contact needs to be replaced.': 'الكونتاكت الحالي محتاج يتغيّر.',
  'The current contact needs replacement and no eligible alternative has a phone number.': 'الكونتاكت الحالي محتاج يتغيّر ومفيش بديل مؤهل برقم تليفون.',
  'No outreach is recorded for this account.': 'مفيش تواصل مسجّل على الحساب.',
  'No outreach is recorded and no eligible contact has a phone number.': 'مفيش تواصل مسجّل أو كونتاكت مؤهل برقم تليفون.',
  'No connected call is recorded and an eligible contact is available.': 'مفيش مكالمة متصلة مسجّلة وفيه كونتاكت مؤهل.',
  'Outreach is recorded and no call is logged.': 'فيه تواصل مسجّل ومفيش مكالمة مسجلة.',
  'No eligible contact has a phone number.': 'مفيش كونتاكت مؤهل برقم تليفون.',
  'Review the existing task for a do-not-contact record.': 'راجع التاسك لأن السجل عليه قيد تواصل.',
  'Existing follow-up is overdue.': 'فولو أب مسجّل وميعاده عدى.',
  'Existing follow-up is due today.': 'فولو أب مسجّل ومستحق في يوم العمل المختار.',
  'Existing follow-up has no due date.': 'فولو أب مسجّل من غير ميعاد.',
  'Available for assignment when existing follow-ups leave capacity.': 'متاح للتوزيع لما سعة الفريق تسمح بعد الفولو أب.',
};
const issueText = {
  incomplete_coverage: 'تاريخ التغطية غير مكتمل. السجلات الناقصة بتظهر كبيانات ناقصة.',
  incomplete_tasks: 'بيانات التاسكات غير مكتملة. بنعرض الفولو أب المسجّل والتوزيع المقترح متوقف.',
  stale_tasks: 'بيانات التاسكات قديمة. بنعرض الفولو أب المسجّل والتوزيع المقترح متوقف.',
  unconfigured_reps: 'في SDR لسه محتاج ربط بالـOwner ID في مصدر HubSpot.',
  unmatched_task_owners: 'بعض التاسكات المفتوحة تابعة لمالكين خارج فريق SDR المعروض.',
};
const actionText = {
  'Call another contact': 'كلّم كونتاكت تاني', 'Find another contact': 'دَوّر على كونتاكت تاني',
  'Call new account': 'أول مكالمة للحساب', 'Find a contact for new account': 'هات كونتاكت للحساب الجديد',
  'Retry contact': 'أعد المحاولة', 'Make first call': 'اعمل أول مكالمة', 'Find a contact': 'دَوّر على كونتاكت',
};

const state = {
  snapshot: null, source: '', loadedAt: null, model: null, activeTab: 'accounts', activeRep: '',
  options: getStored(settingsKey) ?? {}, date: getRiyadhDate(), page: 1, queuePage: 1, toastTimer: null,
};

function getStored(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); }
  catch { return null; }
}

function setStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function number(value) { return numberFormat.format(Number(value) || 0); }

function dateText(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(/^\d{11,}$/.test(String(value)) ? Number(value) : value);
  if (!Number.isFinite(date.getTime())) return '—';
  return `${dateFormat.format(date)}${withTime ? ` · ${timeFormat.format(date)}` : ''}`;
}

function asDate(value) {
  if (!value) return '';
  return getRiyadhDate(/^\d{11,}$/.test(String(value)) ? Number(value) : value) || '';
}

function tag(label, style = '') { return `<span class="tag ${style}">${escape(label)}</span>`; }

function crmUrl(type, id) {
  if (!/^\d+$/.test(String(id))) return '';
  const base = `https://app-eu1.hubspot.com/contacts/${portal}`;
  const paths = { account: `${base}/record/0-2`, contact: `${base}/record/0-1`, task: `https://app-eu1.hubspot.com/tasks/${portal}/view/all/task` };
  return `${paths[type]}/${id}`;
}

function crmLink(type, id, label) {
  const url = crmUrl(type, id);
  return url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>` : '';
}

function configuredReps() {
  const reps = state.options.reps?.length ? state.options.reps : state.snapshot?.reps?.length ? state.snapshot.reps : initialReps;
  return reps.filter((rep) => rep?.id && rep?.name).slice(0, 3).map((rep) => ({ ...defaults, ...rep, id: String(rep.id) }));
}

function coverageModel() {
  if (!state.snapshot) return null;
  return buildDashboard(state.snapshot, {
    asOf: state.date,
    attemptThreshold: state.options.attemptThreshold || 3,
    reps: configuredReps(),
  });
}

function updateDataStatus(message = '', warning = false) {
  const notice = $('data-note');
  notice.dataset.state = warning ? 'warning' : 'ready';
  const timestamp = state.snapshot?.generatedAt || state.snapshot?.asOf || state.loadedAt;
  const sourceLabel = state.source === 'live' ? 'آخر قراءة من HubSpot' : 'لقطة مستوردة في المتصفح';
  const incomplete = state.snapshot && (state.snapshot.coverageComplete === false || state.snapshot.tasksComplete === false);
  const sourceText = state.snapshot ? `${sourceLabel} · ${dateText(timestamp, true)} · معاينة فقط${incomplete ? ' · بعض البيانات غير مكتملة' : ''}` : '';
  $('data-status').textContent = [sourceText, message].filter(Boolean).join(' · ');
  notice.dataset.state = (warning || incomplete) ? 'warning' : 'ready';
}

function ensureSnapshot(value) {
  const snapshot = value?.snapshot || value;
  if (!snapshot || !Array.isArray(snapshot.accounts) || !Array.isArray(snapshot.tasks)) {
    throw new Error('الملف لازم يحتوي على accounts وtasks كقوائم.');
  }
  if (snapshot.schemaVersion != null && Number(snapshot.schemaVersion) !== 1) {
    throw new Error('إصدار الملف غير مدعوم.');
  }
  if (snapshot.portalId != null && String(snapshot.portalId) !== portal) {
    throw new Error('رقم بوابة HubSpot في الملف مختلف عن بوابة الفريق.');
  }
  return snapshot;
}

function setSnapshot(snapshot, source) {
  state.snapshot = ensureSnapshot(snapshot);
  state.source = source;
  state.loadedAt = new Date();
  state.page = 1;
  state.queuePage = 1;
  refreshModel();
  updateDataStatus();
}

async function loadFromHubSpot() {
  if (state.loading) return;
  state.loading = true;
  $('refresh-button').disabled = true;
  updateDataStatus('جاري التحديث من HubSpot…');
  try {
    const response = await fetch('/api/coverage/snapshot', { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    setSnapshot(payload, 'live');
  } catch {
    if (state.source === 'live' && state.snapshot) {
      state.snapshot = { ...state.snapshot, stale: true };
      refreshModel();
    }
    updateDataStatus(state.snapshot ? 'القراءة الجديدة غير متاحة دلوقتي. البيانات المعروضة من آخر تحميل.' : 'القراءة من HubSpot غير متاحة دلوقتي. استورد لقطة JSON لعرض الحسابات.', true);
  } finally {
    state.loading = false;
    $('refresh-button').disabled = false;
  }
}

function renderOptions() {
  const status = $('status-filter');
  const statusValue = status.value;
  const labels = kpis.filter(([key]) => key !== 'total').concat([['dnc', 'ممنوع التواصل'], ['unknown', 'بيانات ناقصة']]);
  status.innerHTML = `<option value="">كل الحالات</option>${labels.map(([key, name]) => `<option value="${key}">${escape(name)}</option>`).join('')}`;
  if (Array.from(status.options).some((option) => option.value === statusValue)) status.value = statusValue;
  const rep = $('rep-filter');
  const repValue = rep.value;
  rep.innerHTML = '<option value="">كل الفريق</option><option value="unassigned">بدون SDR</option>' + configuredReps().map((item) => `<option value="${escape(item.id)}">${escape(item.name)}</option>`).join('');
  if (Array.from(rep.options).some((option) => option.value === repValue)) rep.value = repValue;
}

function refreshModel() {
  state.model = coverageModel();
  renderOptions();
  renderKpis();
  renderAccounts();
  renderQueue();
  renderIssues();
}

function renderKpis() {
  const active = $('status-filter').value || 'total';
  $('overview').innerHTML = kpis.map(([key, label, color]) => (
    `<button class="kpi" type="button" data-kpi="${key}" aria-pressed="${key === active}"><span>${label}</span><strong>${state.model ? number(state.model.metrics?.[key]) : '—'}</strong><i style="--kpi-color:${color}" aria-hidden="true"></i></button>`
  )).join('');
}

function ownerName(ownerId) {
  return configuredReps().find((rep) => rep.id === String(ownerId))?.name ?? '—';
}

function accountOwner(row) { return row.sdrOwnerId || row.assignedOwnerId || row.ownerId || ''; }

function stageInfo(row) { return stages[row.stage] || [row.label || 'بيانات ناقصة', '', 'راجع سجل الشركة']; }

function nextActionText(row) {
  if (row.stage === 'dnc' || row.coverageReason === 'A CRM workflow has already created a replacement task.') return reasonText[row.coverageReason] || stageInfo(row)[2];
  if (row.openTasks?.length) return 'راجع التاسك المفتوحة';
  return actionText[row.nextAction?.label] || stageInfo(row)[2];
}

function empty(title, details) { return `<div class="empty"><strong>${escape(title)}</strong>${escape(details)}</div>`; }

function renderAccounts() {
  if (!state.model) {
    $('account-list').innerHTML = empty('مفيش بيانات معروضة', 'بعد تحميل لقطة HubSpot تقدر تراجع التغطية وتفلتر الحسابات.');
    return;
  }
  const query = $('search').value.trim().toLocaleLowerCase();
  const filter = $('status-filter').value;
  const rep = $('rep-filter').value;
  const rows = state.model.accounts.filter((row) => {
    const hit = !query || `${row.name ?? ''} ${row.domain ?? ''}`.toLocaleLowerCase().includes(query);
    const owner = accountOwner(row);
    const matchesRep = !rep || (rep === 'unassigned' ? !owner : String(owner) === rep);
    const matchesStatus = !filter || row.flags?.[filter] || row.stage === filter;
    return hit && matchesRep && matchesStatus;
  });
  if (!rows.length) {
    $('account-list').innerHTML = empty('مفيش حسابات مطابقة', 'راجع الفلاتر أو غيّر كلمة البحث.');
    return;
  }
  const pages = Math.ceil(rows.length / pageSize);
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * pageSize;
  const body = rows.slice(start, start + pageSize).map((row) => {
    const [label, color] = stageInfo(row);
    const location = [row.domain, row.country].filter(Boolean).join(' · ');
    return `<tr><td class="account-cell"><button class="account-open" type="button" data-account="${escape(row.id)}">${escape(row.name || row.domain || 'شركة بدون اسم')}</button><bdi class="sub">${escape(location)}</bdi></td>
      <td>${tag(label, color)}</td><td>${escape(ownerName(accountOwner(row)))}</td><td class="number">${number(row.attempts)} / ${number(row.connectedCalls)}</td><td>${escape(dateText(row.lastCallAt))}</td>
      <td class="action-cell">${escape(nextActionText(row))}</td></tr>`;
  }).join('');
  $('account-list').innerHTML = `<div class="table-meta"><span>${number(rows.length)} حساب</span><span>عرض ${number(start + 1)}–${number(Math.min(rows.length, start + pageSize))}</span></div>
    <div class="table-wrap" tabindex="0" aria-label="جدول تغطية الحسابات"><table class="account-table"><thead><tr><th scope="col">الشركة</th><th scope="col">الحالة</th><th scope="col">SDR</th><th scope="col">محاولات / متصلة</th><th scope="col">آخر مكالمة</th><th scope="col">الخطوة الجاية</th></tr></thead><tbody>${body}</tbody></table></div>
    ${pages > 1 ? `<div class="pagination"><button type="button" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''}>السابق</button><span>${number(state.page)} من ${number(pages)}</span><button type="button" data-page="${state.page + 1}" ${state.page >= pages ? 'disabled' : ''}>التالي</button></div>` : ''}`;
}

function renderQueue() {
  const reps = state.model?.reps || configuredReps().map((rep) => ({ ...rep, tasks: [] }));
  if (!reps.some((rep) => String(rep.id) === state.activeRep)) state.activeRep = String(reps[0]?.id ?? '');
  const cards = reps.map((rep) => {
    const active = String(rep.id) === state.activeRep;
    const tasks = rep.tasks || [];
    const followups = tasks.filter((task) => task.type === 'followup' && task.queueStatus !== 'unscheduled');
    const newAccounts = rep.newAccounts || [];
    return `<article class="rep-card${active ? ' active' : ''}"><button type="button" data-rep="${escape(rep.id)}" aria-pressed="${active}"><span class="rep-title"><span class="avatar" aria-hidden="true">${escape(rep.name.slice(0, 1))}</span>${escape(rep.name)}</span></button>
      ${rep.unconfigured ? '<p class="sub">في انتظار الربط بـHubSpot</p>' : `<dl><div><dt>فولو أب مستحق</dt><dd>${state.model ? number(followups.length) : '—'}</dd></div><div><dt>جديد مقترح</dt><dd>${state.model ? number(newAccounts.length) : '—'}</dd></div><div><dt>سعة متبقية</dt><dd>${state.model ? number(rep.remainingCapacity) : '—'}</dd></div></dl>`}</article>`;
  });
  if (reps.length < 3) cards.push('<article class="rep-card pending"><button type="button" id="add-third"><span class="rep-title"><span class="avatar" aria-hidden="true">أ</span>أحمد</span></button><p>في انتظار الربط بـHubSpot</p></article>');
  $('rep-cards').innerHTML = cards.join('');
  const rep = reps.find((item) => String(item.id) === state.activeRep);
  if (!state.model || !rep) {
    $('queue-list').innerHTML = empty('قائمة العمل مستنية البيانات', 'حمّل لقطة HubSpot عشان تظهر المتابعات والحسابات المقترحة.');
    return;
  }
  const tasks = rep.tasks || [];
  const held = rep.readyNewItems || [];
  if (rep.unconfigured) {
    $('queue-list').innerHTML = empty(`قائمة ${rep.name} في انتظار الربط بـHubSpot`, 'التوزيع يبدأ لما حسابه يظهر في مصدر HubSpot.');
    return;
  }
  if (!tasks.length) {
    $('queue-list').innerHTML = empty(`مفيش مهام معروضة لـ${rep.name}`, 'جرّب تاريخ تاني أو راجع نطاق البيانات المستوردة.');
    return;
  }
  const pages = Math.ceil(tasks.length / pageSize);
  state.queuePage = Math.min(state.queuePage, pages);
  const start = (state.queuePage - 1) * pageSize;
  const body = tasks.slice(start, start + pageSize).map((task) => {
    const [label, color] = queueTypes[task.type] ?? ['مراجعة', ''];
    const isFollowup = task.type === 'followup';
    const isLate = isFollowup && task.dueAt && asDate(task.dueAt) < state.date;
    const accountLabel = task.account === 'Unlinked account' ? 'شركة غير مرتبطة' : typeof task.account === 'string' ? task.account : task.account?.name;
    const contactLabel = typeof task.contact === 'string' ? task.contact : task.contact?.name;
    const account = task.accountId ? `<button class="account-open" type="button" data-account="${escape(task.accountId)}">${escape(accountLabel || 'عرض الشركة')}</button>` : escape(accountLabel || '—');
    const taskLink = isFollowup ? crmLink('task', task.id, 'افتح التاسك') : crmLink('account', task.accountId, 'افتح الشركة');
    return `<tr><td>${tag(task.blocked ? 'مراجعة قبل التواصل' : label, task.blocked ? 'bad' : color)}</td><td>${account}<span class="sub">${escape(contactLabel || '')}</span></td>
      <td>${escape(actionText[task.subject] || task.subject || '—')}</td><td>${escape(dateText(task.dueAt, isFollowup))}${isLate ? '<span class="sub late">متأخر</span>' : ''}</td><td>${escape(reasonText[task.reason] || task.reason || '')}</td><td>${taskLink || '—'}</td></tr>`;
  }).join('');
  const unscheduled = tasks.filter((task) => task.type === 'followup' && task.queueStatus === 'unscheduled').length;
  const queueNotes = [rep.overCapacity ? `المتابعات المحمية أعلى من السعة بـ${number(rep.overCapacity)} مهمة.` : '', unscheduled ? `${number(unscheduled)} مهمة من غير ميعاد.` : '', rep.upcomingFollowups ? `${number(rep.upcomingFollowups)} مهمة بعد يوم العمل المختار.` : ''].filter(Boolean).join(' ');
  const heldBody = held.map((task) => `<li><button class="account-open" type="button" data-account="${escape(task.accountId)}">${escape(task.account || 'عرض الشركة')}</button><span class="sub">${escape(actionText[task.subject] || task.subject)}</span></li>`).join('');
  $('queue-list').innerHTML = `<div class="queue-list-header"><h3>قائمة ${escape(rep.name)} <span class="sub">${number(tasks.length)} مهمة أو اقتراح</span></h3><button type="button" id="export-queue">تنزيل CSV</button></div>
    ${queueNotes ? `<div class="queue-hint" role="status">${escape(queueNotes)}</div>` : ''}
    ${held.length ? `<details class="held"><summary>${number(held.length)} حساب جديد جاهز في انتظار السعة</summary><p>الحسابات دي تظهر كاقتراحات لما يبقى فيه مكان بعد الفولو أب المحمي.</p><ul>${heldBody}</ul></details>` : ''}
    <div class="table-wrap" tabindex="0" aria-label="قائمة عمل SDR"><table class="queue-table"><thead><tr><th scope="col">النوع</th><th scope="col">الشركة / الكونتاكت</th><th scope="col">المهمة</th><th scope="col">موعد الاستحقاق</th><th scope="col">سبب الظهور</th><th scope="col">HubSpot</th></tr></thead><tbody>${body}</tbody></table></div>
    ${pages > 1 ? `<div class="pagination"><button type="button" data-queue-page="${state.queuePage - 1}" ${state.queuePage <= 1 ? 'disabled' : ''}>السابق</button><span>${number(state.queuePage)} من ${number(pages)}</span><button type="button" data-queue-page="${state.queuePage + 1}" ${state.queuePage >= pages ? 'disabled' : ''}>التالي</button></div>` : ''}`;
}

function renderIssues() {
  const issues = [...(state.model?.issues || []), ...(Array.isArray(state.snapshot?.warnings) ? state.snapshot.warnings : [])];
  $('data-quality').hidden = !issues.length;
  $('quality-issues').innerHTML = issues.map((issue) => `<li>${escape(issueText[issue.code] || issue.message || issue)}${issue.count != null ? ` (${number(issue.count)})` : ''}</li>`).join('');
  const scope = state.snapshot?.scope;
  $('data-scope').textContent = typeof scope === 'string' ? scope : (scope?.description || 'الأرقام بتتغيّر حسب الشركات والمكالمات والتاسكات الموجودة في اللقطة المعروضة.');
}

function showAccount(id) {
  const row = state.model?.accounts.find((account) => String(account.id) === String(id));
  if (!row) {
    const url = crmUrl('account', id);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const [label, color] = stageInfo(row);
  const contact = row.preferredContact;
  const tasks = row.openTasks || [];
  const latest = row.lastOutcome;
  const links = [crmLink('account', row.id, 'افتح الشركة في HubSpot'), crmLink('contact', contact?.id, 'افتح الكونتاكت')].filter(Boolean);
  const overview = [
    ['المسؤول', ownerName(accountOwner(row))], ['المحاولات / المتصلة', `${number(row.attempts)} / ${number(row.connectedCalls)}`],
    ['آخر مكالمة', dateText(row.lastCallAt, true)], ['آخر نتيجة', outcomes[latest] || latest || '—'],
    ['الخطوة الجاية', nextActionText(row)], ['الكونتاكت المقترح', contact?.name || contact?.fullName || '—'],
  ];
  $('account-detail').innerHTML = `<h2 id="account-dialog-title">${escape(row.name || row.domain || 'شركة بدون اسم')}</h2><p><bdi>${escape([row.domain, row.country].filter(Boolean).join(' · '))}</bdi> ${tag(label, color)}</p>${row.coverageReason ? `<p>${escape(reasonText[row.coverageReason] || row.coverageReason)}</p>` : ''}
    <dl class="detail-grid">${overview.map(([title, value]) => `<div><dt>${title}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
    ${tasks.length ? `<strong>المهام المفتوحة</strong><ul class="detail-list">${tasks.slice(0, 12).map((task) => `<li>${crmLink('task', task.id, task.subject || 'مهمة') || escape(task.subject || 'مهمة')} · ${escape(dateText(task.dueAt, true))}</li>`).join('')}</ul>` : ''}
    <div class="detail-links">${links.join('')}</div>`;
  $('account-dialog').showModal();
}

function showSettings(focusThird = false) {
  const reps = configuredReps();
  $('attempt-threshold').value = state.options.attemptThreshold || 3;
  $('settings-error').textContent = '';
  $('rep-settings').innerHTML = Array.from({ length: 3 }, (_, index) => {
    const rep = reps[index] || { id: '', name: '', ...defaults };
    const ownerLabel = `Owner ID ${number(index + 1)}`;
    return `<fieldset><legend>${index === 2 && !rep.name ? 'أحمد · في انتظار الربط' : escape(rep.name)}</legend><div class="rep-form-row">
      <label>الاسم<input name="name-${index}" value="${escape(rep.name)}" maxlength="60" autocomplete="off"></label>
      <label>${ownerLabel}<input name="id-${index}" dir="ltr" value="${escape(rep.id)}" maxlength="24" inputmode="numeric" pattern="[0-9]+" autocomplete="off"></label>
      <label>السعة اليومية<input name="total-${index}" type="number" min="0" max="300" value="${escape(rep.totalLimit ?? rep.maxTasks ?? defaults.totalLimit)}" required></label>
      <label>أقصى حسابات جديدة<input name="new-${index}" type="number" min="0" max="300" value="${escape(rep.newLimit ?? rep.maxNewAccounts ?? defaults.newLimit)}" required></label></div></fieldset>`;
  }).join('');
  $('settings-dialog').showModal();
  if (focusThird) $('settings-form').elements.namedItem('name-2').focus();
}

function saveSettings(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const reps = [];
  const errors = [];
  for (let index = 0; index < 3; index += 1) {
    const id = String(form.get(`id-${index}`)).trim();
    const name = String(form.get(`name-${index}`)).trim();
    const totalLimit = Number(form.get(`total-${index}`));
    const newLimit = Number(form.get(`new-${index}`));
    if (!id && !name) continue;
    if (reps.some((rep) => rep.id === id)) errors.push('الـOwner ID لازم يكون مختلف لكل SDR.');
    if (!id || !name) errors.push('لكل SDR استخدم الاسم والـOwner ID مع بعض.');
    if (newLimit > totalLimit) errors.push('حد الحسابات الجديدة لازم يكون في حدود السعة اليومية.');
    reps.push({ id, name, totalLimit, newLimit });
  }
  if (!reps.length) errors.push('ضيف SDR واحد على الأقل.');
  if (errors.length) { $('settings-error').textContent = [...new Set(errors)].join(' '); return; }
  state.options = { reps, attemptThreshold: Number($('attempt-threshold').value) };
  const persisted = setStored(settingsKey, state.options);
  state.page = 1;
  refreshModel();
  $('settings-dialog').close();
  toast(persisted ? 'اتحفظت إعدادات التوزيع في المتصفح.' : 'اتطبقت الإعدادات للجلسة الحالية. التخزين المحلي غير متاح.');
}

function csvField(value) {
  const normalized = String(value ?? '');
  const safe = /^[\s\u200B-\u200D]*[=+\-@]/.test(normalized) ? `'${normalized}` : normalized;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportQueue() {
  const rep = state.model?.reps.find((item) => String(item.id) === state.activeRep);
  if (!rep || !rep.tasks?.length) return;
  const lines = [['SDR', 'Type', 'Company', 'Company ID', 'Contact', 'Contact ID', 'Task', 'Due at', 'Reason', 'HubSpot']];
  for (const task of rep.tasks) {
    lines.push([rep.name, task.type, task.account?.name || task.account, task.accountId, task.contact?.name || task.contact,
      task.contactId, task.subject, task.dueAt, task.reason, crmUrl(task.type === 'followup' ? 'task' : 'account', task.type === 'followup' ? task.id : task.accountId)]);
  }
  const blob = new Blob(['\uFEFF', lines.map((line) => line.map(csvField).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sdr-queue-${rep.id}-${state.date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

function showTab(tab, focus = false) {
  state.activeTab = tab;
  for (const name of ['accounts', 'queue']) {
    const selected = name === tab;
    const button = $(`${name}-tab`);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`${name}-panel`).hidden = !selected;
    if (selected && focus) button.focus();
  }
}

$('overview').addEventListener('click', (event) => {
  const button = event.target.closest('[data-kpi]');
  if (!button) return;
  $('status-filter').value = button.dataset.kpi === 'total' ? '' : button.dataset.kpi;
  state.page = 1;
  showTab('accounts', true);
  renderKpis();
  renderAccounts();
});

for (const tab of ['accounts', 'queue']) {
  $(`${tab}-tab`).addEventListener('click', () => showTab(tab));
  $(`${tab}-tab`).addEventListener('keydown', (event) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    showTab(event.key === 'Home' ? 'accounts' : event.key === 'End' ? 'queue' : (tab === 'accounts' ? 'queue' : 'accounts'), true);
  });
}

function redrawFiltered() { state.page = 1; renderKpis(); renderAccounts(); }
$('search').addEventListener('input', redrawFiltered);
$('status-filter').addEventListener('change', redrawFiltered);
$('rep-filter').addEventListener('change', redrawFiltered);
$('reset-filters').addEventListener('click', () => {
  for (const id of ['search', 'status-filter', 'rep-filter']) $(id).value = '';
  redrawFiltered();
  $('search').focus();
});
$('accounts-panel').addEventListener('click', (event) => {
  const account = event.target.closest('[data-account]');
  if (account) showAccount(account.dataset.account);
  const page = event.target.closest('[data-page]');
  if (page) { state.page = Number(page.dataset.page); renderAccounts(); $('account-list').querySelector('.table-wrap')?.focus(); }
});
$('queue-panel').addEventListener('click', (event) => {
  const rep = event.target.closest('[data-rep]');
  const account = event.target.closest('[data-account]');
  if (rep) { state.activeRep = rep.dataset.rep; state.queuePage = 1; renderQueue(); $('rep-cards').querySelector('[aria-pressed="true"]')?.focus(); }
  const page = event.target.closest('[data-queue-page]');
  if (page) { state.queuePage = Number(page.dataset.queuePage); renderQueue(); $('queue-list').querySelector('.table-wrap')?.focus(); }
  if (account) showAccount(account.dataset.account);
  if (event.target.closest('#add-third')) showSettings(true);
  if (event.target.closest('#export-queue')) exportQueue();
});
$('settings-button').addEventListener('click', () => showSettings());
$('close-settings').addEventListener('click', () => $('settings-dialog').close());
$('settings-form').addEventListener('submit', saveSettings);
$('refresh-button').addEventListener('click', loadFromHubSpot);
$('import-button').addEventListener('click', () => $('snapshot-file').click());
$('snapshot-file').addEventListener('change', async (event) => {
  const input = event.currentTarget;
  const [file] = input.files || [];
  if (!file) return;
  try {
    const data = ensureSnapshot(JSON.parse(await file.text()));
    setSnapshot(data, 'import');
    const persisted = setStored(snapshotKey, data);
    toast(persisted ? 'اتحمّلت اللقطة واتحفظت في المتصفح.' : 'اتحمّلت اللقطة للجلسة الحالية. التخزين المحلي غير متاح.');
  } catch (error) {
    toast(error instanceof SyntaxError ? 'اتأكد إن الملف بصيغة JSON سليمة.' : error.message);
  } finally { input.value = ''; }
});
$('queue-date').value = state.date;
$('queue-date').addEventListener('change', (event) => {
  state.date = event.currentTarget.value || getRiyadhDate();
  event.currentTarget.value = state.date;
  state.page = 1;
  state.queuePage = 1;
  refreshModel();
});

const imported = getStored(snapshotKey);
if (imported) {
  try { setSnapshot(imported, 'import'); }
  catch { refreshModel(); }
} else {
  refreshModel();
}
loadFromHubSpot();
