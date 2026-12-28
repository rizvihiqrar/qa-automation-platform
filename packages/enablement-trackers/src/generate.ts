// Writes the made-up sample for a made-up company, Tamarack Row Goods, with seeded problems and boundary cases that must stay clean.
// The same seed always gives the same files. The seed changes the names and the row order, never the problems.
import { toCsv } from './csv.ts';
import { makeRng } from './rng.ts';

export const SAMPLE_AS_OF = '2027-01-08';
export const DEFAULT_SEED = 7;
export const COMPANY = 'Tamarack Row Goods';

export interface Seeded {
  tracker: 'onboarding' | 'close' | 'health';
  kind: 'problem' | 'boundary';
  key: string;
  /** The rule that must fire for a problem, or the rule that must stay quiet for a boundary case. */
  expect: string;
  what: string;
}
export interface Sample {
  files: Record<string, string>;
  seeded: Seeded[];
}

const NAMES = ['Jordan Reyes', 'Priya Nair', 'Marcus Hale', 'Elena Voss', 'Dana Okafor', 'Ravi Menon', 'Sofia Lindqvist', 'Tomas Brandt', 'Amara Osei', 'Liam Castellano', 'Nora Fitzgerald', 'Kenji Aoki', 'Hana Petrova', 'Omar Haddad', 'Isla Brennan', 'Felix Moreau', 'Zara Whitfield', 'Callum Reid'];

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

function onboardingData(names: string[]): Record<string, unknown> {
  const [coach, lead, boss, ...people] = names as [string, string, string, ...string[]];
  const checkins = [1, 7, 30, 60, 90];
  return {
    company: COMPANY,
    skills: [
      { id: 'ticket-triage', name: 'Ticket Triage' }, { id: 'refund-policy', name: 'Refund Policy' }, { id: 'pick-and-pack', name: 'Pick And Pack' },
      { id: 'label-printing', name: 'Label Printing' }, { id: 'invoice-entry', name: 'Invoice Entry' }, { id: 'month-end-basics', name: 'Month-End Basics' },
    ],
    roles: [
      {
        id: 'support-agent', name: 'Support Agent', checkins,
        steps: [
          { id: 'S-SUP-01', title: 'Welcome And Accounts Setup', owner: coach, due_day: 1 },
          { id: 'S-SUP-02', title: 'Read The Support Handbook', owner: coach, due_day: 3 },
          { id: 'S-SUP-03', title: 'Shadow Three Live Chats', owner: lead, due_day: 3 },
          { id: 'S-SUP-04', title: 'Triage Practice Queue', owner: '', due_day: 7 },
          { id: 'S-SUP-05', title: 'Refund Policy Quiz', owner: coach, due_day: 10 },
          { id: 'S-SUP-06', title: 'Handle Tickets With Review', owner: lead, due_day: 30 },
          { id: 'S-SUP-07', title: 'Escalation Walkthrough', owner: coach, due_day: 5 },
        ],
        targets: { 'ticket-triage': 2, 'refund-policy': 2 },
      },
      {
        id: 'warehouse-associate', name: 'Warehouse Associate', checkins: [1, 7, 30, 60],
        steps: [
          { id: 'S-WH-01', title: 'Safety Induction', owner: boss, due_day: 1 },
          { id: 'S-WH-02', title: 'Scanner Training', owner: boss, due_day: 2 },
          { id: 'S-WH-02', title: 'Label Printer Training', owner: lead, due_day: 3 },
          { id: 'S-WH-03', title: 'Pick And Pack Shadowing', owner: lead, due_day: 7 },
          { id: 'S-WH-04', title: 'Solo Pick Shift', owner: boss, due_day: 5 },
          { id: 'S-WH-05', title: 'Cycle Count Practice', owner: lead, due_day: 30 },
        ],
        targets: { 'pick-and-pack': 2, 'label-printing': 1 },
      },
      {
        id: 'billing-clerk', name: 'Billing Clerk', checkins: [1, 7, 30, 90],
        steps: [
          { id: 'S-BIL-01', title: 'Finance Systems Access', owner: boss, due_day: 1 },
          { id: 'S-BIL-02', title: 'Invoice Entry Practice', owner: coach, due_day: 5 },
          { id: 'S-BIL-03', title: 'Credit Note Walkthrough', owner: coach, due_day: 14 },
          { id: 'S-BIL-04', title: 'Month-End Shadowing', owner: boss, due_day: 30 },
        ],
        targets: { 'invoice-entry': 2, 'month-end-basics': 1 },
      },
    ],
    people: [
      { id: 'P-01', name: people[0], role: 'support-agent', steps: { 'S-SUP-01': 'done', 'S-SUP-02': 'done', 'S-SUP-03': 'done', 'S-SUP-04': 'done', 'S-SUP-05': 'doing' }, skills: { 'ticket-triage': 2, 'refund-policy': 2 } },
      { id: 'P-02', name: people[1], role: 'support-agent', steps: { 'S-SUP-01': 'done', 'S-SUP-02': 'done', 'S-SUP-03': 'doing' }, skills: { 'ticket-triage': 2, 'refund-policy': 3 } },
      { id: 'P-03', name: people[2], role: 'support-agent', steps: { 'S-SUP-01': 'done', 'S-SUP-02': 'done' }, skills: { 'ticket-triage': 1, 'refund-policy': 2 } },
      { id: 'P-04', name: people[3], role: 'warehouse-associate', steps: { 'S-WH-01': 'done', 'S-WH-02': 'done', 'S-WH-03': 'doing' }, skills: { 'pick-and-pack': 3, 'label-printing': 2 } },
      { id: 'P-05', name: people[4], role: 'support-agent', steps: { 'S-SUP-01': 'done' }, skills: { 'ticket-triage': 3 } },
      { id: 'P-06', name: people[5], role: 'billing-clerk', steps: { 'S-BIL-01': 'done', 'S-BIL-02': 'done', 'S-BIL-03': 'doing' }, skills: { 'invoice-entry': 2, 'month-end-basics': 1 } },
      { id: 'P-07', name: people[6], role: 'warehouse-associate', steps: { 'S-WH-01': 'done' }, skills: { 'pick-and-pack': 2, 'label-printing': 1 } },
    ],
  };
}

function closeRows(names: string[]): Array<Record<string, string | number>> {
  const [dana, ravi, priya, marcus, elena] = names as [string, string, string, string, string];
  const t = (id: string, name: string, owner: string, due: number, deps: string, status: string): Record<string, string | number> => ({ id, name, owner, due_day: due, depends_on: deps, status });
  return [
    t('C-01', 'Cut Off Sales Ledger', dana, 1, '', 'done'),
    t('C-02', 'Cut Off Purchases Ledger', ravi, 1, '', 'done'),
    t('C-03', 'Post Payroll Journal', elena, 2, 'C-01', 'done'),
    t('C-04', 'Post Depreciation', marcus, 2, 'C-02', 'done'),
    t('C-05', 'Reconcile Bank Accounts', priya, 4, 'C-03', 'todo'),
    t('C-06', 'Reconcile Inventory Count', '', 8, 'C-04', 'todo'),
    t('C-07', 'Accrue Utilities', marcus, 6, 'C-04', 'doing'),
    t('C-08', 'Review Intercompany A', dana, 7, 'C-09', 'todo'),
    t('C-09', 'Review Intercompany B', dana, 7, 'C-08', 'todo'),
    t('C-10', 'Review Prepaid Schedule', ravi, 7, 'C-03', 'todo'),
    t('C-11', 'Reconcile Receivables', priya, 10, 'C-07', 'todo'),
    t('C-12', 'Review Receivables Aging', elena, 9, 'C-11', 'todo'),
    t('C-13', 'Prepare Tax Provisions', elena, 9, 'C-05', 'todo'),
    t('C-14', 'Prepare Fixed Asset Roll', marcus, 9, 'C-99', 'todo'),
    t('C-15', 'Review Payables Aging', priya, 9, '', 'todo'),
    t('C-16', 'Check Expense Accruals', ravi, 8, 'C-15', 'todo'),
    t('C-17', 'Draft Management Report', dana, 10, 'C-12', 'todo'),
    t('C-18', 'Write Variance Commentary', ravi, 10, 'C-13;C-14', 'todo'),
    t('C-19', 'Hold Close Review Meeting', elena, 11, 'C-17;C-18;C-16', 'todo'),
    t('C-20', 'Controller Sign-Off', dana, 12, 'C-19', 'todo'),
  ];
}

const QUESTIONS = [
  ['Q-1', 'Is every step of the process written down where the team can find it?', 'New people learn the process by asking around, and the answers differ.', 'Write the steps in one page and put the link in the team channel.'],
  ['Q-2', 'Does one named person own the process?', 'Nobody decides when the process changes, so problems wait.', 'Name one owner and write the name at the top of the process page.'],
  ['Q-3', 'Can a new person do the process within their first month?', 'The process depends on knowledge that is not shared.', 'Pick one task and write a short training note for it this week.'],
  ['Q-4', 'Do you measure how long the process takes?', 'Nobody can say whether it is getting better or worse.', 'Write down the start and end time of the next 10 runs.'],
  ['Q-5', 'Do mistakes get written down with their cause?', 'The same mistakes come back because nothing is learned from them.', 'Start a short list of mistakes with one line on the cause of each.'],
  ['Q-6', 'Is there a backup person for each step?', 'One absence stops the process.', 'Name a backup for the step with the fewest people who can do it.'],
  ['Q-7', 'Do you review the process at least once a year?', 'The process drifts away from how the work is really done.', 'Put a yearly review in the calendar with the owner and two others.'],
  ['Q-8', 'Do the people who use the output say it is useful?', 'The work may be going to waste, or to the wrong people.', 'Ask two users what they do with the output and what is missing.'],
] as const;

function questionsData(): Record<string, unknown> {
  return { title: 'Process Health Check', questions: QUESTIONS.map(([id, text, means, next]) => ({ id, text, means_if_no: means, next_step: next })) };
}

const answerSet = (process: string, by: string, a: string[]): Record<string, unknown> => ({ process, answered_by: by, answers: Object.fromEntries(QUESTIONS.map((q, i) => [q[0], a[i]])) });

export function generateSample(seed = DEFAULT_SEED): Sample {
  const rng = makeRng(seed);
  const names = rng.shuffle(NAMES);
  const onboarding = onboardingData(names);
  const rows = rng.shuffle(closeRows(names.slice(3)));
  const calendar = {
    company: COMPANY, close_start: '2026-12-29', signoff: 'C-20',
    holidays: [{ date: '2026-12-31', name: 'Lantern Eve' }, { date: '2027-01-01', name: 'Founders Day' }],
  };
  const files: Record<string, string> = {
    'onboarding.json': json(onboarding),
    'close-tasks.csv': toCsv(['id', 'name', 'owner', 'due_day', 'depends_on', 'status'], rows).replace(/\r\n/g, '\n'),
    'close-calendar.json': json(calendar),
    'health-questions.json': json(questionsData()),
    'health-answers.json': json(answerSet('Returns Handling', names[3] as string, ['yes', 'no', 'sometimes', 'no', 'yes', 'no', 'sometimes', 'yes'])),
    'health-answers-boundary.json': json(answerSet('Dispatch Planning', names[4] as string, ['yes', 'no', 'yes', 'sometimes', 'yes', 'no', 'yes', 'sometimes'])),
  };
  const seeded: Seeded[] = [
    { tracker: 'onboarding', kind: 'problem', key: 'S-SUP-04', expect: 'missing-owner', what: 'a support step with no owner' },
    { tracker: 'onboarding', kind: 'problem', key: 'S-SUP-07', expect: 'due-out-of-order', what: 'due on day 5, after a step due on day 30' },
    { tracker: 'onboarding', kind: 'problem', key: 'S-WH-04', expect: 'due-out-of-order', what: 'due on day 5, after a step due on day 7' },
    { tracker: 'onboarding', kind: 'problem', key: 'S-WH-02', expect: 'duplicate-step-id', what: 'the same step id on two warehouse steps' },
    { tracker: 'onboarding', kind: 'problem', key: 'billing-clerk 60', expect: 'missing-checkin', what: 'the billing path has no day 60 check-in' },
    { tracker: 'onboarding', kind: 'problem', key: 'warehouse-associate 90', expect: 'missing-checkin', what: 'the warehouse path has no day 90 check-in' },
    { tracker: 'onboarding', kind: 'problem', key: 'P-03 ticket-triage', expect: 'skill-gap', what: 'level 1 against a target of 2' },
    { tracker: 'onboarding', kind: 'problem', key: 'P-05 refund-policy', expect: 'skill-gap', what: 'refund policy never rated, so level 0 against a target of 2' },
    { tracker: 'onboarding', kind: 'boundary', key: 'S-SUP-03', expect: 'due-out-of-order', what: 'due on the same day as the step before it, which is in order' },
    { tracker: 'onboarding', kind: 'boundary', key: 'P-02 ticket-triage', expect: 'skill-gap', what: 'level 2 against a target of 2, exactly at target' },
    { tracker: 'close', kind: 'problem', key: 'C-14 C-99', expect: 'missing-dependency', what: 'waits for a task that is not in the file' },
    { tracker: 'close', kind: 'problem', key: 'C-08 C-09', expect: 'circular-dependency', what: 'two review tasks wait for each other' },
    { tracker: 'close', kind: 'problem', key: 'C-12 C-11', expect: 'due-before-dependency', what: 'due on business day 9, before the task it waits for, due on day 10' },
    { tracker: 'close', kind: 'problem', key: 'C-16 C-15', expect: 'due-before-dependency', what: 'due on business day 8, before the task it waits for, due on day 9' },
    { tracker: 'close', kind: 'problem', key: 'C-06', expect: 'missing-owner', what: 'a close task with no owner' },
    { tracker: 'close', kind: 'problem', key: 'C-05', expect: 'overdue', what: 'due on business day 4 (2027-01-05), not started on 2027-01-08' },
    { tracker: 'close', kind: 'problem', key: 'C-07', expect: 'overdue', what: 'due on business day 6 (2027-01-07), still in progress on 2027-01-08' },
    { tracker: 'close', kind: 'boundary', key: 'C-10', expect: 'overdue', what: 'due on business day 7, which is 2027-01-08, the as-of date, so not yet overdue' },
    { tracker: 'health', kind: 'problem', key: 'Returns Handling', expect: 'too-many-no', what: 'exactly 3 no answers flags the process' },
    { tracker: 'health', kind: 'boundary', key: 'Dispatch Planning', expect: 'too-many-no', what: 'exactly 2 no answers does not flag the process' },
  ];
  return { files, seeded };
}

export const problemCount = (seeded: readonly Seeded[]): number => seeded.filter((s) => s.kind === 'problem').length;
