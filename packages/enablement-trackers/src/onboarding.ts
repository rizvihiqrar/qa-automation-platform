// A640 Onboarding path and skills tracker: role-based learning paths, a check-in plan and a skills matrix.
// Reads one JSON file and says what is wrong with the paths and who is below the skill target for their role.
import { asArray, asId, asObject, asText, asWhole, InputError, onlyKeys, own, parseJson, type Finding } from './validate.ts';

export const REQUIRED_CHECKINS = [1, 7, 30, 60, 90] as const;
export const MAX_LEVEL = 3;
export type StepStatus = 'todo' | 'doing' | 'done';
const STATUSES: readonly string[] = ['todo', 'doing', 'done'];

export interface Skill {
  id: string;
  name: string;
}
export interface Step {
  id: string;
  title: string;
  owner: string;
  dueDay: number;
}
export interface Role {
  id: string;
  name: string;
  checkins: number[];
  steps: Step[];
  targets: Map<string, number>;
}
export interface Person {
  id: string;
  name: string;
  role: string;
  steps: Map<string, StepStatus>;
  skills: Map<string, number>;
}
export interface Onboarding {
  company: string;
  skills: Skill[];
  roles: Role[];
  people: Person[];
}

function unique<T extends { id: string }>(items: T[], what: string): void {
  const seen = new Set<string>();
  for (const i of items) {
    if (seen.has(i.id)) throw new InputError(`${what} "${i.id}" appears twice.`);
    seen.add(i.id);
  }
}

export function parseOnboarding(text: string, label = 'the onboarding file'): Onboarding {
  const root = asObject(parseJson(text, label), label);
  onlyKeys(root, ['company', 'skills', 'roles', 'people'], label);
  const company = asText(own(root, 'company'), `${label}: company`);
  const skills = asArray(own(root, 'skills'), `${label}: skills`, 100).map((s, i): Skill => {
    const o = asObject(s, `${label}: skill ${i + 1}`);
    onlyKeys(o, ['id', 'name'], `${label}: skill ${i + 1}`);
    return { id: asId(own(o, 'id'), `${label}: skill ${i + 1} id`), name: asText(own(o, 'name'), `${label}: skill ${i + 1} name`) };
  });
  unique(skills, 'The skill');
  const skillIds = new Set(skills.map((s) => s.id));
  const roles = asArray(own(root, 'roles'), `${label}: roles`, 100).map((r, i): Role => {
    const where = `${label}: role ${i + 1}`;
    const o = asObject(r, where);
    onlyKeys(o, ['id', 'name', 'checkins', 'steps', 'targets'], where);
    const id = asId(own(o, 'id'), `${where} id`);
    const checkins = asArray(own(o, 'checkins'), `${where} (${id}) checkins`, 50).map((d, k) => asWhole(d, `${where} (${id}) check-in ${k + 1}`, 1, 365));
    const steps = asArray(own(o, 'steps'), `${where} (${id}) steps`, 200).map((s, k): Step => {
      const sw = `${where} (${id}) step ${k + 1}`;
      const so = asObject(s, sw);
      onlyKeys(so, ['id', 'title', 'owner', 'due_day'], sw);
      return {
        id: asId(own(so, 'id'), `${sw} id`),
        title: asText(own(so, 'title'), `${sw} title`),
        owner: asText(own(so, 'owner'), `${sw} owner`, { required: false }),
        dueDay: asWhole(own(so, 'due_day'), `${sw} due_day`, 1, 365),
      };
    });
    const targetObj = asObject(own(o, 'targets'), `${where} (${id}) targets`);
    const targets = new Map<string, number>();
    for (const k of Object.keys(targetObj)) {
      if (!skillIds.has(k)) throw new InputError(`${where} (${id}) targets the skill "${k}", which is not in the skills list.`);
      targets.set(k, asWhole(own(targetObj, k), `${where} (${id}) target for ${k}`, 0, MAX_LEVEL));
    }
    return { id, name: asText(own(o, 'name'), `${where} name`), checkins, steps, targets };
  });
  unique(roles, 'The role');
  const people = asArray(own(root, 'people'), `${label}: people`, 1000).map((p, i): Person => {
    const where = `${label}: person ${i + 1}`;
    const o = asObject(p, where);
    onlyKeys(o, ['id', 'name', 'role', 'steps', 'skills'], where);
    const id = asId(own(o, 'id'), `${where} id`);
    const roleId = asId(own(o, 'role'), `${where} (${id}) role`);
    const role = roles.find((r) => r.id === roleId);
    if (!role) throw new InputError(`${where} (${id}) has the role "${roleId}", which is not in the roles list.`);
    const stepObj = asObject(own(o, 'steps') ?? {}, `${where} (${id}) steps`);
    const steps = new Map<string, StepStatus>();
    for (const k of Object.keys(stepObj)) {
      if (!role.steps.some((s) => s.id === k)) throw new InputError(`${where} (${id}) has a status for the step "${k}", which is not on the ${roleId} path.`);
      const v = own(stepObj, k);
      if (typeof v !== 'string' || !STATUSES.includes(v)) throw new InputError(`${where} (${id}) step ${k}: the status must be todo, doing or done.`);
      steps.set(k, v as StepStatus);
    }
    const skillObj = asObject(own(o, 'skills') ?? {}, `${where} (${id}) skills`);
    const levels = new Map<string, number>();
    for (const k of Object.keys(skillObj)) {
      if (!skillIds.has(k)) throw new InputError(`${where} (${id}) rates the skill "${k}", which is not in the skills list.`);
      levels.set(k, asWhole(own(skillObj, k), `${where} (${id}) level for ${k}`, 0, MAX_LEVEL));
    }
    return { id, name: asText(own(o, 'name'), `${where} name`), role: roleId, steps, skills: levels };
  });
  unique(people, 'The person');
  return { company, skills, roles, people };
}

export interface PersonProgress {
  person: Person;
  role: Role;
  total: number;
  done: number;
  doing: number;
  percent: number;
  gaps: Array<{ skill: string; level: number; target: number; rated: boolean }>;
}
export interface CheckinCell {
  role: string;
  day: number;
  planned: boolean;
}
export interface OnboardingResult {
  data: Onboarding;
  findings: Finding[];
  progress: PersonProgress[];
  checkinPlan: CheckinCell[];
  stepCount: number;
}

export function checkOnboarding(data: Onboarding): OnboardingResult {
  const findings: Finding[] = [];
  const places = new Map<string, string[]>();
  for (const role of data.roles) {
    role.steps.forEach((s, i) => {
      const list = places.get(s.id) ?? [];
      list.push(role.id);
      places.set(s.id, list);
      if (s.owner === '') findings.push({ rule: 'missing-owner', key: s.id, message: `Step ${s.id} "${s.title}" on the ${role.id} path has no owner.` });
      const prev = role.steps[i - 1];
      if (prev && s.dueDay < prev.dueDay) findings.push({ rule: 'due-out-of-order', key: s.id, message: `Step ${s.id} is due on day ${s.dueDay}, but the step before it on the ${role.id} path, ${prev.id}, is due on day ${prev.dueDay}.` });
    });
  }
  for (const [id, where] of places) if (where.length > 1) findings.push({ rule: 'duplicate-step-id', key: id, message: `The step id ${id} is used ${where.length} times (${[...new Set(where)].join(', ')}).` });
  const checkinPlan: CheckinCell[] = [];
  for (const role of data.roles) {
    for (const day of REQUIRED_CHECKINS) {
      const planned = role.checkins.includes(day);
      checkinPlan.push({ role: role.id, day, planned });
      if (!planned) findings.push({ rule: 'missing-checkin', key: `${role.id} ${day}`, message: `The ${role.id} path has no check-in on day ${day}.` });
    }
  }
  const progress: PersonProgress[] = [];
  for (const person of data.people) {
    const role = data.roles.find((r) => r.id === person.role) as Role;
    const ids = [...new Set(role.steps.map((s) => s.id))];
    const done = ids.filter((id) => person.steps.get(id) === 'done').length;
    const doing = ids.filter((id) => person.steps.get(id) === 'doing').length;
    const gaps: PersonProgress['gaps'] = [];
    for (const skill of data.skills) {
      const target = role.targets.get(skill.id);
      if (target === undefined) continue;
      const level = person.skills.get(skill.id) ?? 0;
      if (level < target) {
        const rated = person.skills.has(skill.id);
        gaps.push({ skill: skill.id, level, target, rated });
        findings.push({ rule: 'skill-gap', key: `${person.id} ${skill.id}`, message: `${person.name} (${person.id}) is at level ${level}${rated ? '' : ' (not rated)'} for ${skill.id}; the ${role.id} target is ${target}.` });
      }
    }
    progress.push({ person, role, total: ids.length, done, doing, percent: ids.length === 0 ? 0 : Math.round((done * 100) / ids.length), gaps });
  }
  return { data, findings, progress, checkinPlan, stepCount: data.roles.reduce((n, r) => n + r.steps.length, 0) };
}
