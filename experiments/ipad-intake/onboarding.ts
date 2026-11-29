import { emptyLibrary, validateLibrary, type LibraryState } from "./library-domain.ts";

export function newOnboardingLibrary(): LibraryState {
  const state = emptyLibrary();
  state.sync.onboarding = { version: 1, status: "pending" };
  return state;
}
export function needsOnboarding(state: LibraryState): boolean {
  const marker = state.sync.onboarding as { version?: unknown; status?: unknown } | undefined;
  return marker?.version === 1 && marker.status === "pending" && state.people.length === 0 && state.entries.length === 0;
}
export type OnboardingChoice = { kind: "skip" } | { kind: "person"; name: string; relation: "self" | "other" | "unknown" };
/** A person is a local grouping label, not a confirmed fact or synchronization permission. */
export function finishOnboarding(state: LibraryState, choice: OnboardingChoice, personId = crypto.randomUUID()): LibraryState {
  validateLibrary(state);
  if (!needsOnboarding(state)) throw new Error("ONBOARDING_CHANGED");
  const next = structuredClone(state);
  if (choice.kind === "person") {
    if (!["self", "other", "unknown"].includes(choice.relation) || typeof choice.name !== "string" || choice.name.trim().length > 120)
      throw new Error("ONBOARDING_INVALID");
    const defaults = { self: "Me", other: "Someone else", unknown: "Person to review" };
    next.people.push({ id: personId, name: choice.name.trim() || defaults[choice.relation], relation: choice.relation });
  } else if (choice.kind !== "skip") throw new Error("ONBOARDING_INVALID");
  next.sync.onboarding = { version: 1, status: choice.kind === "skip" ? "skipped" : "completed" };
  return validateLibrary(next);
}

interface OnboardingHost {
  save(revision: number, choice: OnboardingChoice): Promise<void>;
}
export class LibraryOnboarding {
  readonly element: HTMLElement;
  private state: LibraryState | undefined;
  private busy = false;
  private epoch = 0;
  private readonly host: OnboardingHost;
  constructor(host: OnboardingHost) {
    this.host = host;
    this.element = document.createElement("section");
    this.element.id = "onboarding-panel";
    this.element.hidden = true;
    this.element.setAttribute("aria-labelledby", "onboarding-title");
    this.element.innerHTML = `<h3 id="onboarding-title">Who are these records for?</h3>
<p>Choose who you usually organize records for. You can change the person on each import.</p>
<form id="onboarding-form"><label for="onboarding-name">Display name (optional)</label><input id="onboarding-name" maxlength="120" autocomplete="off">
<label for="onboarding-relation">Person</label><select id="onboarding-relation" required><option value="">Choose a person</option><option value="self">Me</option><option value="other">Someone else</option><option value="unknown">Not sure yet</option></select>
<button id="onboarding-save" type="submit">Save preference</button><button id="onboarding-skip" type="button" class="secondary">Skip for now</button></form>
<p id="onboarding-status" role="status"></p>`;
    this.get<HTMLFormElement>("onboarding-form").onsubmit = event => {
      event.preventDefault();
      void this.submit({ kind: "person", name: this.get<HTMLInputElement>("onboarding-name").value,
        relation: this.get<HTMLSelectElement>("onboarding-relation").value as "self" | "other" | "unknown" });
    };
    this.get<HTMLButtonElement>("onboarding-skip").onclick = () => void this.submit({ kind: "skip" });
  }
  private get<T extends HTMLElement>(id: string): T { return this.element.querySelector(`#${id}`) as T; }
  render(state: LibraryState | undefined) {
    this.state = state;
    this.element.hidden = !state || !needsOnboarding(state);
    if (this.element.hidden) {
      this.epoch++;
      this.get<HTMLInputElement>("onboarding-name").value = "";
      this.get<HTMLSelectElement>("onboarding-relation").value = "";
      this.get("onboarding-status").textContent = "";
    }
  }
  private async submit(choice: OnboardingChoice) {
    if (this.busy || !this.state) return;
    const revision = this.state.revision, epoch = this.epoch;
    this.busy = true;
    for (const control of this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input,select,button")) control.disabled = true;
    try { await this.host.save(revision, choice); }
    catch {
      if (epoch === this.epoch && !this.element.hidden)
        this.get("onboarding-status").textContent = "Could not save your preference. Try again or skip for now.";
    } finally {
      this.busy = false;
      for (const control of this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input,select,button")) control.disabled = false;
    }
  }
}
