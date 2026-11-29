import { factKeyLabel } from "./fact-keys.ts";
import type { DocumentGroup } from "./document-groups";
import { planGroupedSave, type GroupSelection } from "./group-save";
import type { Person } from "./library-domain";
import { libraryVault, notifyLibraryChanged } from "./library-session";
import type { SavedRecord } from "./store";

const NEW_PERSON = "new-person";
const categories = {profile:"Profile", employment:"Work experience", education:"Education", address:"Address", other:"Other"};
const relationLabels = {self:"Me", other:"Someone else", unknown:"Person to review", example:"Fictional person"};
type Source = Omit<SavedRecord, "id" | "facts" | "savedAt">;
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}
function input(value: string, type = "text") {
  const item = element("input");
  item.type = type;
  item.value = value;
  if (type === "text") item.autocomplete = "off";
  return item;
}
function label(text: string, control: HTMLElement) {
  const item = element("label", text);
  item.append(control);
  return item;
}
function evidence(source: {page: number; line: number; excerpt: string}) {
  const item = element("p", `Page ${source.page}, line ${source.line} · ${source.excerpt}`);
  item.className = "provenance";
  return item;
}

export class GroupReview {
  readonly element = element("section");
  private panel = element("fieldset");
  private switchMode = element("button", "Review individual details");
  private save = element("button", "Save selected records");
  private notice = element("p");
  private comparison = element("section");
  private consent = input("", "checkbox");
  private people: Person[] = [];
  private peopleKey = "";
  private updateOwners: (() => void)[] = [];
  private selections: (() => GroupSelection | undefined)[] = [];
  private source?: Source;
  private version = 0;
  private reviewed = "";
  private busy = false;
  private active = false;
  private unlocked = false;
  private finished = false;
  get saving() { return this.busy; }

  constructor(
    private readonly onMode: (grouped: boolean) => void,
    private readonly onDirty: () => void,
    private readonly onSaved: (message: string) => void,
    private readonly onBusy: () => void,
  ) {
    this.element.id = "group-review";
    this.element.hidden = true;
    this.notice.setAttribute("role", "status");
    this.save.id = "group-save";
    this.save.type = this.switchMode.type = "button";
    this.switchMode.className = "secondary";
    this.switchMode.onclick = () => this.mode(this.panel.hidden);
    this.save.onclick = () => void this.commit();
    this.panel.addEventListener("input", event => {
      if (event.target === this.consent) return;
      this.clearComparison();
      this.onDirty();
    });
    this.element.append(this.switchMode, this.panel);
  }
  private clearComparison() {
    this.comparison.replaceChildren();
    this.consent.checked = false;
    this.reviewed = "";
  }
  private mode(grouped: boolean) {
    this.panel.hidden = !grouped;
    this.switchMode.textContent = grouped ? "Review individual details" : "Review suggested groups";
    this.onMode(grouped);
  }
  reset() {
    this.version++;
    this.source = undefined;
    this.finished = false;
    this.selections = [];
    this.updateOwners = [];
    this.clearComparison();
    this.panel.replaceChildren();
    this.element.hidden = true;
    this.mode(false);
  }
  setContext(people: Person[], active: boolean, unlocked: boolean) {
    this.active = active;
    this.unlocked = unlocked;
    const key = JSON.stringify(people);
    if (this.peopleKey !== key) {
      this.peopleKey = key;
      this.people = people;
      this.updateOwners.forEach(update => update());
      this.clearComparison();
    }
    this.controls();
  }
  private controls() {
    this.panel.disabled = this.active || this.busy || !this.unlocked || this.finished;
    this.switchMode.disabled = this.active || this.busy;
  }
  offer(source: Source, groups: DocumentGroup[], unassigned: number) {
    if (!groups.length || this.source) return;
    this.source = source;
    this.element.hidden = false;
    this.notice.textContent = "";
    this.panel.append(element("legend", "Review by person and experience"));
    this.panel.append(element("p", "Confirm each person and record you want to save. Choose carefully when two people have the same name."));
    if (unassigned) this.panel.append(element("p", `Review  ${unassigned}  details without a clear group under Review individual details.`));
    else this.panel.append(element("p", "Use Review individual details to add anything the groups missed."));
    const people = new Map<string, DocumentGroup[]>();
    for (const group of groups) {
      const id = group.person?.id ?? group.id;
      const items = people.get(id) ?? [];
      items.push(group);
      people.set(id, items);
    }
    const names = [...people.values()].map(items => items[0]?.person?.name.toLowerCase());
    for (const [id, items] of people) {
      const name = items[0]?.person?.name.toLowerCase();
      this.addPerson(id, items, source.kind, !!name && names.filter(value => value === name).length === 1);
    }
    this.panel.append(this.comparison, this.notice, this.save);
    const autoOpen = groups.length > 1;
    this.mode(autoOpen);
    this.controls();
    if (autoOpen && document.body.dataset.appView === "import" && document.activeElement?.closest("#candidates")) {
      const legend = this.panel.querySelector("legend")!;
      legend.tabIndex = -1;
      legend.focus();
    }
  }
  private addPerson(id: string, groups: DocumentGroup[], kind: Source["kind"], uniqueName: boolean) {
    const person = groups[0]!.person;
    const section = element("section");
    section.className = "group-person";
    section.append(element("h3", person?.name ?? "Person needs review"));
    if (person) section.append(evidence(person.source));
    const owner = element("select");
    const name = input(person?.name ?? "");
    name.maxLength = 120;
    const nameLabel = label("New person’s name", name);
    let initialized = false;
    const update = () => {
      const previous = owner.value;
      const eligible = this.people.filter(item => kind === "sample" ? item.relation === "example" : item.relation !== "example");
      owner.replaceChildren(new Option("Choose a person", ""), new Option("Add a new person", NEW_PERSON));
      for (const item of eligible) owner.add(new Option(`${item.name} · ${relationLabels[item.relation]}`, item.id));
      const nameInLibrary = eligible.some(item => item.name.trim().toLowerCase() === person?.name.toLowerCase());
      if (initialized && previous !== NEW_PERSON)
        owner.value = [...owner.options].some(option => option.value === previous) ? previous : "";
      else if (uniqueName && !nameInLibrary) owner.value = NEW_PERSON;
      else owner.value = "";
      initialized = true;
      nameLabel.hidden = owner.value !== NEW_PERSON;
      if (previous && previous !== owner.value)
        section.querySelectorAll<HTMLInputElement>(".group-approval").forEach(check => { check.checked = false; });
    };
    this.updateOwners.push(update);
    update();
    owner.onchange = () => { nameLabel.hidden = owner.value !== NEW_PERSON; };
    section.addEventListener("input", event => {
      if (event.target === owner || event.target === name)
        section.querySelectorAll<HTMLInputElement>(".group-approval").forEach(check => { check.checked = false; });
    });
    section.append(label("Choose a saved person", owner), nameLabel);
    for (const group of groups) this.addGroup(section, group, {
      selected: () => owner.value,
      proposed: () => ({owner: `new:${id}`, newName: name.value}),
    });
    this.panel.append(section);
  }
  private addGroup(section: HTMLElement, group: DocumentGroup, owner: {
    selected: () => string;
    proposed: () => {owner: string; newName: string};
  }) {
    const card = element("fieldset");
    card.className = "group-record";
    card.append(element("legend", `${categories[group.category]} · ${group.title}`), evidence(group.source));
    const title = input(group.title);
    title.maxLength = 160;
    const category = element("select");
    for (const [key, value] of Object.entries(categories)) category.add(new Option(value, key));
    category.value = group.category;
    const dateValue = (key: string) => {
      const values = [...new Set(group.facts.filter(fact => fact.key === key).map(fact => fact.value))];
      if (values.length !== 1) return "";
      const value = values[0]!;
      const date = new Date(value + "T00:00:00Z");
      return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) &&
        date.toISOString().startsWith(value + "T") ? value : "";
    };
    const startDate = dateValue("custom:start date");
    const endDate = dateValue("custom:end date");
    const reversed = startDate && endDate && startDate > endDate;
    const start = input(reversed ? "" : startDate, "date");
    const end = input(reversed ? "" : endDate, "date");
    const current = input("", "checkbox");
    const approved = input("", "checkbox");
    approved.className = "group-approval";
    current.onchange = () => { if (current.checked) end.value = ""; end.disabled = current.checked; };
    const meta = element("div");
    meta.className = "group-meta";
    meta.append(label("Record title", title), label("Category", category), label("Start date", start),
      label("End date", end), label("Current", current));
    card.append(meta);
    const counts = new Map<string, number>();
    for (const fact of group.facts) counts.set(fact.key, (counts.get(fact.key) ?? 0) + 1);
    if ([...counts.values()].some(count => count > 1))
      card.append(element("p", "Values for this field disagree. Check the source and select one value."));
    const fields = group.facts.map(fact => {
      const include = input("", "checkbox");
      include.checked = counts.get(fact.key) === 1;
      const value = input(fact.value);
      value.maxLength = 2000;
      const line = element("div");
      line.className = "group-fact";
      line.append(label(`Keep  ${factKeyLabel(fact.key)}`, include), label(" value", value), evidence(fact));
      card.append(line);
      return {include, value, fact};
    });
    card.append(label("I checked the person, dates, and details for this record", approved));
    card.addEventListener("input", event => { if (event.target !== approved) approved.checked = false; });
    this.selections.push(() => {
      if (!approved.checked) return;
      if (!owner.selected()) throw Error("Choose a person for each selected record.");
      return {
        ...(owner.selected() === NEW_PERSON ? owner.proposed() : {owner: owner.selected()}),
        title: title.value.trim(), category: category.value as GroupSelection["category"],
        startDate: start.value, endDate: end.value, current: current.checked,
        facts: fields.filter(field => field.include.checked).map(({fact, value}) => ({
          ...fact, extractedValue: fact.value, value: value.value.trim(),
        })),
      };
    });
    section.append(card);
  }
  private async commit() {
    if (!this.source || !this.unlocked || this.active || this.busy || this.finished) return;
    const version = this.version;
    this.busy = true;
    this.controls();
    this.onBusy();
    try {
      const selections = this.selections.flatMap(select => select() ?? []);
      const state = await libraryVault.read();
      if (version !== this.version) return;
      if (JSON.stringify(state.people) !== this.peopleKey) {
        this.setContext(state.people, this.active, this.unlocked);
        notifyLibraryChanged();
        this.notice.textContent = "The people in Library changed. Review each person before saving.";
        return;
      }
      const plan = planGroupedSave(state, selections, {...this.source, savedAt: new Date().toISOString()});
      const stamp = JSON.stringify([state.revision, selections]);
      if (plan.differences.length && (this.reviewed !== stamp || !this.consent.checked)) {
        this.clearComparison();
        this.reviewed = stamp;
        const title = element("h3", "Compare with saved records");
        this.comparison.append(title);
        for (const item of plan.differences) this.comparison.append(element("p",
          `${item.title} (${item.source}) · ${factKeyLabel(item.key)} · Saved: ${item.previous} · New: ${item.incoming}`));
        this.comparison.append(label("Keep as a separate record after review", this.consent));
        this.notice.textContent = "Confirm and save again to keep both records.";
        title.tabIndex = -1;
        title.focus();
        return;
      }
      if (plan.added) {
        await libraryVault.transact(state.revision, () => plan.state);
        if (version !== this.version) return;
        notifyLibraryChanged();
      }
      this.finished = true;
      const message = `Saved ${plan.added} ${plan.added === 1 ? "record" : "records"} on this device.${plan.duplicates ? ` Skipped ${plan.duplicates} ${plan.duplicates === 1 ? "duplicate" : "duplicates"}.` : ""}`;
      this.notice.textContent = message;
      this.onSaved(message);
    } catch (error) {
      if (version === this.version) this.notice.textContent = error instanceof Error ? error.message : "Could not save. Check the review and try again.";
    } finally {
      this.busy = false;
      this.controls();
      this.onBusy();
    }
  }
}
