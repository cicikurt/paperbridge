import { factKeyFromLabel } from "./fact-keys.ts";
import type { Entry } from "./library-domain.ts";
import type { SavedFact } from "./store.ts";

type Page = { pageNumber: number; text: string };
type Location = Pick<SavedFact, "page" | "line" | "excerpt">;
type Category = Entry["category"];
export type DocumentGroup = {
  id: string;
  person: { id: string; name: string; source: Location } | undefined;
  title: string;
  category: Category;
  source: Location;
  facts: SavedFact[];
};

const personHeader = /^(?:name|full name|person|姓名|人物)\s*[:：]\s*(.{1,120})$/i;
const sectionHeader = /^(work experience|employment|job|education|academic experience|工作经历|工作|任职经历|教育经历|教育|学习经历)\s*(?:[:：]\s*(.{1,160}))?$/i;
const narrative = /^([\p{Lu}][\p{L}'’.-]+(?: +[\p{Lu}][\p{L}'’.-]+){1,3}) (worked at|works at|studied at|studies at) ([^.!?;]+)[.!]?$/u;
const excludedLine = /\b(?:not|never|example only|hypothetical|fictional)\b|(?:并非|没有|虚构|假设)/i;
const coordinates = ({page, line}: Location) => `${page}:${line}`;
const dateLabels: Record<string, string> = {
  start: "start date", "start date": "start date", 开始: "start date", 开始日期: "start date",
  end: "end date", "end date": "end date", 结束: "end date", 结束日期: "end date",
};

export function proposeDocumentGroups(pages: Page[], candidates: SavedFact[]) {
  const groups: DocumentGroup[] = [];
  const byLocation = new Map<string, DocumentGroup>();
  const owners = new Map<string, NonNullable<DocumentGroup["person"]>>();
  let person: DocumentGroup["person"];
  let section: DocumentGroup | undefined;
  const unassigned: SavedFact[] = [];
  function owner(name: string, source: Location) {
    // Repeated explicit headings can refer to different people with the same name.
    // Narrative sentences share a person only within that consecutive narrative block.
    return { id: coordinates(source), name: name.trim(), source };
  }
  function group(title: string, category: Category, source: Location) {
    const next: DocumentGroup = { id: coordinates(source), person, title, category, source, facts: [] };
    groups.push(next);
    return next;
  }
  function add(target: DocumentGroup, source: Location, label: string, value: string) {
    const key = factKeyFromLabel(label);
    if (key && value.trim()) target.facts.push({ ...source, key, value: value.trim() });
  }
  for (const page of pages) {
    // Page boundaries and unknown headings break implicit ownership.
    person = undefined;
    section = undefined;
    owners.clear();
    for (const [index, excerpt] of page.text.split("\n").entries()) {
      const source = { page: page.pageNumber, line: index + 1, excerpt };
      const text = excerpt.trim().replace(/^#{1,6}\s+/, "");
      if (!text) { owners.clear(); continue; }
      if (text.length > 2000 || excludedLine.test(text)) { person = undefined; section = undefined; owners.clear(); continue; }
      const named = personHeader.exec(text);
      if (named) {
        owners.clear();
        person = owner(named[1]!, source);
        section = group(person.name, "profile", source);
        add(section, source, "name", person.name);
        byLocation.set(coordinates(source), section);
        continue;
      }
      const heading = sectionHeader.exec(text);
      if (heading) {
        owners.clear();
        const category = /education|academic|教育|学习/i.test(heading[1]!) ? "education" : "employment";
        section = group(heading[2]?.trim() || heading[1]!, category, source);
        byLocation.set(coordinates(source), section);
        continue;
      }
      const sentence = narrative.exec(text);
      if (sentence && !/\b(?:or|but|who|while|then)\b/i.test(sentence[3]!)) {
        const name = sentence[1]!;
        const prior = owners.get(name);
        person = prior ?? owner(name, source);
        if (!prior) {
          owners.set(name, person);
          add(group(name, "profile", source), source, "name", name);
        }
        const education = sentence[2]!.startsWith("stud");
        const detail = sentence[3]!.trim();
        const period = /^(.*?) (?:from|between) (\d{4}(?:-\d{2}-\d{2})?) (?:to|and|until) (\d{4}(?:-\d{2}-\d{2})?|present)$/i.exec(detail);
        const organization = period?.[1] || detail;
        if (/\b(?:and|from|between|since|until)\b/i.test(organization)) {
          person = undefined; section = undefined; owners.clear(); continue;
        }
        section = group(organization.slice(0, 160), education ? "education" : "employment", source);
        // Profile and experience can share one evidence line but must have different IDs.
        section.id += ":experience";
        add(section, source, education ? "school" : "company", organization);
        if (period) {
          add(section, source, "start date", period[2]!);
          add(section, source, "end date", period[3]!);
        }
        byLocation.set(coordinates(source), section);
        continue;
      }
      const pair = /^([\p{L}\p{N}][\p{L}\p{N} _().-]{0,57})[:：]\s*(.+)$/u.exec(text);
      if (pair && section && (!excerpt.trim().startsWith("#"))) {
        const label = pair[1]!.trim();
        const value = pair[2]!.trim();
        const anchor = section.category === "employment" && /^(company|employer|公司|单位|雇主)$/i.test(label)
          ? "company" : section.category === "education" && /^(school|university|学校|院校)$/i.test(label) ? "school" : undefined;
        if (anchor) {
          const anchorKey = factKeyFromLabel(anchor);
          if (section.facts.some(fact => fact.key === anchorKey)) {
            section = group(value.slice(0, 160), section.category, source);
          } else if (!section.facts.length && sectionHeader.test(section.title)) {
            section.title = value.slice(0, 160);
            section.source = source;
          }
        }
        add(section, source, anchor ?? (Object.hasOwn(dateLabels, label.toLowerCase()) ? dateLabels[label.toLowerCase()]! : label), value);
        byLocation.set(coordinates(source), section);
        continue;
      }
      person = undefined;
      section = undefined;
      owners.clear();
    }
  }
  const textByPage = new Map(pages.map(page => [page.pageNumber, page.text.split("\n")]));
  for (const fact of candidates) {
    if (textByPage.get(fact.page)?.[fact.line - 1] !== fact.excerpt || !fact.excerpt.includes(fact.value)) continue;
    const target = byLocation.get(coordinates(fact));
    if (!target) { unassigned.push(fact); continue; }
    // Prefer the direct extraction for a labelled or matched line. The flat model can
    // assign an additional label to its value or infer the wrong person from the line.
    if (!target.facts.some(old => old.page === fact.page && old.line === fact.line)) target.facts.push(fact);
  }
  return { groups: groups.filter(item => item.facts.length > 0), unassigned };
}
