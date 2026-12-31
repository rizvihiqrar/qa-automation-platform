// Eight checks on a role-assignments file. JSON in, findings out: no Azure account and no network.

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'AR-1', title: 'Nobody holds Owner all the time (standing), except listed break-glass accounts' },
  { id: 'AR-2', title: 'Roles go to groups or service principals, not to people' },
  { id: 'AR-3', title: 'Break-glass accounts are listed, with a reason, an owner, an alert and a recent test' },
  { id: 'AR-4', title: 'Only listed break-glass accounts are left out of the other rules' },
  { id: 'AR-5', title: 'The last access review is under 90 days old' },
  { id: 'AR-6', title: 'No assignment is past its end date' },
  { id: 'AR-7', title: 'Blast radius: no one can change more resource groups than the limit, and every scope is a known one' },
  { id: 'AR-8', title: 'Least privilege: each assignment states what it needs, and its role gives no more' },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const asObj = (v: unknown): Obj => (isObj(v) ? v : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export class AccessFileError extends Error {}

export interface Assignment {
  id: string;
  principalType: string;
  principal: string;
  role: string;
  scope: string;
  mode: string;
  expires: string | null;
  breakGlass: boolean;
  needs: string;
}

export interface BreakGlass {
  name: string;
  reason: string;
  owner: string;
  excludedFrom: string[];
  alertOnUse: boolean;
  lastTested: string | null;
}

export interface Model {
  snapshotDate: string | null;
  lastAccessReview: string | null;
  reviewIntervalDays: number;
  resourceGroups: string[];
  maxBlastRadius: number;
  breakGlass: BreakGlass[];
  assignments: Assignment[];
}

// A date is YYYY-MM-DD and a real calendar day, or it is not a date.
export function parseDay(s: unknown): number | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) return null;
  return Math.round(t / 86400000);
}

export function parseAccessFile(text: string, source = 'file'): Model {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new AccessFileError(`${source}: not valid JSON (${(e as Error).message})`);
  }
  if (!isObj(raw)) throw new AccessFileError(`${source}: the top level must be an object`);
  if (!Array.isArray(raw.assignments)) throw new AccessFileError(`${source}: no assignments list`);
  const assignments = raw.assignments.map((a, i): Assignment => {
    const o = asObj(a);
    const p = asObj(o.principal);
    if (str(p.name) === '' || str(o.role) === '') throw new AccessFileError(`${source}: assignment ${i + 1} needs a principal name and a role`);
    return {
      id: str(o.id) || `#${i + 1}`,
      principalType: str(p.type),
      principal: str(p.name),
      role: str(o.role),
      scope: str(o.scope),
      mode: str(o.mode) || 'active',
      expires: typeof o.expires === 'string' ? o.expires : null,
      breakGlass: o.breakGlass === true,
      needs: str(o.needs).toLowerCase(),
    };
  });
  const breakGlass = asArr(raw.breakGlassAccounts).map((b): BreakGlass => {
    const o = asObj(b);
    return {
      name: str(o.name),
      reason: str(o.reason),
      owner: str(o.owner),
      excludedFrom: asArr(o.excludedFrom).map(str),
      alertOnUse: o.alertOnUse === true,
      lastTested: typeof o.lastTested === 'string' ? o.lastTested : null,
    };
  });
  const interval = raw.reviewIntervalDays;
  if (interval !== undefined && (typeof interval !== 'number' || !Number.isInteger(interval) || interval < 1)) throw new AccessFileError(`${source}: reviewIntervalDays must be a whole number of days, 1 or more`);
  const radius = raw.maxBlastRadius;
  if (radius !== undefined && (typeof radius !== 'number' || !Number.isInteger(radius) || radius < 1)) throw new AccessFileError(`${source}: maxBlastRadius must be a whole number of resource groups, 1 or more`);
  return {
    snapshotDate: typeof raw.snapshotDate === 'string' ? raw.snapshotDate : null,
    lastAccessReview: typeof raw.lastAccessReview === 'string' ? raw.lastAccessReview : null,
    reviewIntervalDays: interval ?? MAX_REVIEW_DAYS,
    resourceGroups: asArr(raw.resourceGroups).map(str).filter((x) => x !== ''),
    maxBlastRadius: radius ?? MAX_BLAST_RADIUS,
    breakGlass,
    assignments,
  };
}

export const TEST_INTERVAL_DAYS = 180;
const LOOKALIKE = /(break[-_ ]?glass|emergency|firecall)/i;
const OWNER_ROLES = new Set(['owner', 'user access administrator']);
const NOT_A_PERSON = new Set(['group', 'serviceprincipal', 'managedidentity']);
export const MAX_REVIEW_DAYS = 90;
export const MAX_BLAST_RADIUS = 2; // the most resource groups one principal may change, whatever the file says
// Roles that only read. Any other role is treated as one that can change things, so an unfamiliar role is never a free pass.
const READ_ONLY_ROLES = new Set(['reader', 'cost management reader', 'monitoring reader', 'billing reader', 'security reader', 'log analytics reader']);
// Roles that can hand out access to others.
const GRANTING_ROLES = new Set(['owner', 'user access administrator', 'role based access control administrator']);
const SUB_SCOPE = /^\/subscriptions\/[^/]+$/i;
const RG_SCOPE = /^\/subscriptions\/[^/]+\/resourcegroups\/([^/]+)$/i;

function fail(list: string[], ok: string): { pass: boolean; detail: string } {
  return list.length === 0 ? { pass: true, detail: ok } : { pass: false, detail: list.join('; ') };
}

// today is a YYYY-MM-DD day. The checks never read the clock, so the same file gives the same answer.
export function checkAccess(model: Model, today: string): Finding[] {
  const todayN = parseDay(today);
  if (todayN === null) throw new AccessFileError(`today must be a date like 2026-12-30, not "${today}"`);
  const listed = new Set(model.breakGlass.map((b) => b.name.toLowerCase()));
  const isListedBreakGlass = (a: Assignment): boolean => listed.has(a.principal.toLowerCase());
  const results: Record<string, { pass: boolean; detail: string }> = {};
  const label = (a: Assignment): string => `${a.id} ${a.principal} (${a.role})`;
  const rest = model.assignments.filter((a) => !isListedBreakGlass(a));

  results['AR-1'] = fail(
    rest.filter((a) => OWNER_ROLES.has(a.role.toLowerCase()) && a.mode.toLowerCase() !== 'eligible').map((a) => `${label(a)} is a standing ${a.role}`),
    rest.some((x) => OWNER_ROLES.has(x.role.toLowerCase())) ? `${rest.filter((x) => OWNER_ROLES.has(x.role.toLowerCase())).length} Owner-level assignment${rest.filter((x) => OWNER_ROLES.has(x.role.toLowerCase())).length === 1 ? ' is' : 's are'} eligible only (activated when needed)` : 'no Owner-level assignments apart from break-glass',
  );
  results['AR-2'] = fail(
    rest.filter((a) => !NOT_A_PERSON.has(a.principalType.toLowerCase())).map((a) => `${label(a)} ${a.principalType === '' ? 'has no principal type, so it cannot be shown to be a group' : `is given to a ${a.principalType.toLowerCase() === 'user' ? 'person' : `principal of type ${a.principalType}`}`}`),
    `${rest.length} assignment${rest.length === 1 ? '' : 's'} go to groups or service principals`,
  );

  const bgProblems: string[] = [];
  const names = model.breakGlass.map((b) => b.name.toLowerCase());
  const distinct = new Set(names).size;
  if (distinct < 2) bgProblems.push(`${distinct} break-glass account${distinct === 1 ? '' : 's'} listed, at least 2 are needed so one lockout cannot lose access`);
  for (const n of new Set(names.filter((x, i) => names.indexOf(x) !== i))) bgProblems.push(`${n} is listed more than once`);
  for (const b of model.breakGlass) {
    const bad: string[] = [];
    if (b.reason === '') bad.push('no reason');
    if (b.owner === '') bad.push('no owner');
    if (!b.alertOnUse) bad.push('no alert when it is used');
    if (!b.excludedFrom.includes('conditional-access')) bad.push('not excluded from conditional access on purpose');
    const tested = parseDay(b.lastTested);
    if (tested === null) bad.push('never tested');
    else if (todayN - tested > TEST_INTERVAL_DAYS) bad.push(`last tested ${todayN - tested} days ago (limit ${TEST_INTERVAL_DAYS})`);
    if (bad.length > 0) bgProblems.push(`${b.name || '(no name)'}: ${bad.join(', ')}`);
  }
  results['AR-3'] = fail(bgProblems, `${model.breakGlass.length} break-glass accounts listed and tested`);

  const people = new Set(model.assignments.map((a) => a.principal.toLowerCase()));
  const unlisted = [
    ...model.assignments.filter((a) => (a.breakGlass || (LOOKALIKE.test(a.principal) && !NOT_A_PERSON.has(a.principalType.toLowerCase()))) && !isListedBreakGlass(a)).map((a) => `${label(a)} looks like a break-glass account but is not in the list`),
    ...model.breakGlass.filter((b) => b.name !== '' && !people.has(b.name.toLowerCase())).map((b) => `${b.name} is listed but holds no assignment`),
  ];
  results['AR-4'] = fail(unlisted, 'the exclusions cover only the listed accounts');

  const reviewed = parseDay(model.lastAccessReview);
  const days = reviewed === null ? null : todayN - reviewed;
  const limit = Math.min(model.reviewIntervalDays, MAX_REVIEW_DAYS); // the file may be stricter than 90 days, never looser
  results['AR-5'] = reviewed === null
    ? { pass: false, detail: 'no valid date for the last access review' }
    : days! < 0
      ? { pass: false, detail: `the last review (${model.lastAccessReview}) is in the future` }
      : days! >= limit
        ? { pass: false, detail: `the last review was ${days} days ago (limit: under ${limit})` }
        : { pass: true, detail: `the last review was ${days} days ago` };

  results['AR-6'] = fail(
    model.assignments.flatMap((a) => {
      if (a.expires === null) return [];
      const end = parseDay(a.expires);
      if (end === null) return [`${label(a)}: end date "${a.expires}" is not a date`];
      return end < todayN ? [`${label(a)} ended ${a.expires} and is still listed`] : [];
    }),
    'no assignment is past its end date',
  );

  // AR-7 blast radius: the resource groups a principal can change right now. Eligible assignments only count once activated, and AR-1 already limits those.
  const groups = model.resourceGroups.map((g) => g.toLowerCase());
  const reach = new Map<string, Set<string>>();
  const scopeProblems: string[] = [];
  for (const a of rest) {
    const sub = SUB_SCOPE.test(a.scope);
    const rg = RG_SCOPE.exec(a.scope)?.[1]?.toLowerCase();
    if (!sub && (rg === undefined || !groups.includes(rg))) {
      scopeProblems.push(`${label(a)} has the scope "${a.scope}", which is not the subscription or a listed resource group`);
      continue;
    }
    if (READ_ONLY_ROLES.has(a.role.toLowerCase()) || a.mode.toLowerCase() === 'eligible') continue;
    const set = reach.get(a.principal.toLowerCase()) ?? new Set<string>();
    for (const g of sub ? groups : [rg!]) set.add(g);
    reach.set(a.principal.toLowerCase(), set);
  }
  const radius = Math.min(model.maxBlastRadius, MAX_BLAST_RADIUS); // the file may be stricter than the rule, never looser
  const wide = [...reach.entries()].filter(([, set]) => set.size > radius).map(([who, set]) => `${who} can change ${set.size} of ${groups.length} resource groups (limit ${radius})`);
  results['AR-7'] = fail([...scopeProblems, ...(groups.length === 0 ? ['no resourceGroups list, so the reach of a subscription-wide role cannot be counted'] : []), ...wide], `no principal can change more than ${radius} of ${groups.length} resource groups`);

  // AR-8 least privilege: the role must not give more than the stated need.
  const lp: string[] = [];
  for (const a of rest) {
    const reads = READ_ONLY_ROLES.has(a.role.toLowerCase());
    if (a.needs !== 'read' && a.needs !== 'write') lp.push(`${label(a)} does not say whether it needs read or write`);
    else if (a.needs === 'read' && !reads) lp.push(`${label(a)} needs only read but holds a role that can change things`);
    if (a.principalType.toLowerCase() === 'serviceprincipal' && GRANTING_ROLES.has(a.role.toLowerCase())) lp.push(`${label(a)} is a service principal that can hand out access`);
  }
  results['AR-8'] = fail(lp, `${rest.length} assignment${rest.length === 1 ? '' : 's'} give no more than they need`);

  return RULES.map((r) => ({ ...r, ...results[r.id]! }));
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id} ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} rules passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
