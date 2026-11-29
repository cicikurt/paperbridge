/** Navigation only: move existing elements so their state and event handlers survive. */
export {};
type View = "library" | "import" | "settings";
function initializeShell() {
  const main = document.querySelector<HTMLElement>("main.workspace");
  const vault = document.querySelector<HTMLElement>(".vault-panel");
  const library = document.getElementById("library");
  const documentColumn = document.querySelector<HTMLElement>(".document-column");
  if (!main || !vault || !library || !documentColumn || document.getElementById("app-navigation")) return;
  document.body.classList.add("shell-ready");
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "") => {
    const result = document.createElement(tag); result.textContent = text; result.className = className; return result;
  };
  const views = {} as Record<View, HTMLElement>;
  for (const key of ["library", "import", "settings"] as const) {
    const section = element("section", "", "app-view"); section.id = `app-${key}`;
    section.setAttribute("aria-labelledby", `app-${key}-title`); views[key] = section;
  }
  // Keep moved subtrees connected: later ID/selector lookups must still find their children.
  main.append(views.library, views.import, views.settings);
  const nav = element("nav", "", "app-navigation"); nav.id = "app-navigation"; nav.setAttribute("aria-label", "Main navigation");
  const names: Record<View, string> = { library: "Library", import: "Import", settings: "Settings" };
  const buttons = {} as Record<View, HTMLButtonElement>;
  let current: View = "library";
  const notice = element("p", "", "app-notice"); notice.id = "app-notice"; notice.setAttribute("role", "status"); notice.hidden = true;
  let noticeSource: HTMLElement | undefined;
  function announceHiddenStatus(source: HTMLElement) {
    const owner = source.closest(".app-view");
    if (owner && owner !== views[current] && source.textContent?.trim()) {
      notice.textContent = source.textContent; notice.hidden = false; noticeSource = source;
    } else if (source === noticeSource) { notice.hidden = true; noticeSource = undefined; }
  }
  function navigate(view: View, focus = true) {
    current = view;
    for (const key of ["library", "import", "settings"] as const) {
      views[key].hidden = key !== view;
      if (key === view) buttons[key].setAttribute("aria-current", "page"); else buttons[key].removeAttribute("aria-current");
    }
    document.body.dataset.appView = view;
    if (noticeSource) announceHiddenStatus(noticeSource);
    if (focus) {
      const heading = document.getElementById(`app-${view}-title`)!;
      heading.tabIndex = -1; heading.focus({ preventScroll: true });
      main!.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }
  function action(text: string, view: View, className = "secondary") {
    const result = element("button", text, className); result.type = "button";
    result.addEventListener("click", () => navigate(view)); return result;
  }
  for (const view of ["library", "import", "settings"] as const) {
    const button = action(names[view], view, "app-nav-button"); button.setAttribute("aria-controls", views[view].id);
    button.dataset.view = view;
    buttons[view] = button; nav.append(button);
  }
  function title(view: View, heading: string, description: string) {
    const header = element("header", "", "app-view-heading");
    const h = element("h1", heading); h.id = `app-${view}-title`;
    header.append(h);
    if (description) header.append(element("p", description));
    return header;
  }
  const libraryHeading = title("library", "Library", "");
  const libraryActions = element("div", "", "app-actions");
  const newRecord = element("button", "New record", "secondary");
  newRecord.type = "button";
  newRecord.id = "app-new-record";
  newRecord.addEventListener("click", () => window.dispatchEvent(new Event("paperbridge-new-record")));
  libraryActions.append(action("Import a document", "import", "primary"), newRecord);
  views.library.append(libraryHeading, vault, libraryActions, library);
  const start = element('section','','app-start'); start.setAttribute('aria-label','Offline use');
  const prepare = action('Set up offline use','settings');
  prepare.id = 'app-offline-shortcut';
  prepare.addEventListener('click',()=>{const details=document.querySelector<HTMLDetailsElement>('.offline-setup:not(#pwa-install) details');if(details){details.open=true;details.scrollIntoView({block:'start'});}});
  const offlineStatus=element('p','','app-offline-state');offlineStatus.id='app-offline-state';offlineStatus.setAttribute('role','status');
  const states:Record<string,string>={checking:'Checking offline files…',ready:'Ready for offline extraction',missing:'Library available offline. Download the model for offline extraction.',preparing:'Downloading offline files. Keep PaperBridge open.',error:'Download incomplete. Resume in Settings.',unavailable:'Offline status unavailable. Open Settings for details.'};
  function refreshOffline() {
    const value = document.querySelector<HTMLElement>('.offline-setup:not(#pwa-install)')?.dataset.offlineState ?? 'checking';
    offlineStatus.textContent = states[value] ?? states.checking;
    prepare.textContent = value === 'ready' ? 'Offline settings' : value === 'preparing' ? 'View download progress' : 'Set up offline use';
  }
  start.append(offlineStatus,prepare);
  library.before(start);
  window.addEventListener('paperbridge-offline-state',refreshOffline);refreshOffline();
  const libraryLabel = library.querySelector(".panel-heading h2"); if (libraryLabel) libraryLabel.textContent = "Saved records";
  const importHeading = document.querySelector<HTMLElement>(".workspace-heading");
  if (importHeading) {
    const h = importHeading.querySelector("h1"); if (h) { h.id = "app-import-title"; h.textContent = "Import and review"; }
    views.import.append(importHeading);
  } else views.import.append(title("import", "Import and review", "Review suggested details and select what to keep."));
  const lockedHint = element("p", "Unlock your library to import and save documents.", "app-lock-hint");
  lockedHint.append(action("Unlock library", "library")); views.import.append(lockedHint, documentColumn);
  const updateLockHint = () => {
    const unlocked = document.getElementById("vault-form")?.hidden === true;
    lockedHint.hidden = unlocked;
    libraryActions.hidden = !unlocked;
    library.hidden = !unlocked;
  };
  window.addEventListener("paperbridge-library-view", updateLockHint);
  updateLockHint();
  const sample = document.getElementById("sample");
  const importActions = document.querySelector(".import-actions");
  if (sample && importActions) {
    const examples = element("details", "", "app-examples");
    examples.append(element("summary", "Try a sample"), sample);
    const hint = importActions.querySelector(".hint"); if (hint) examples.append(hint);
    importActions.before(examples);
    // #cancel stays in the original, always visible action area while processing.
  }
  views.settings.append(title("settings", "Settings", "Manage offline use, people, and backups."));
  const guide = element("details", "", "app-backup"); guide.id = "app-journey-guide";
  guide.append(element("summary", "How PaperBridge works"));
  const steps = element("ol");
  for (const text of [
    "Create or unlock your library. Use the same Safari tab or Home Screen app for setup and daily use.",
    "Open PaperBridge once while connected so it can open offline later. For optional model extraction offline, download the model files first.",
    "Import a document and compare suggested details with their source. Confirm the person and experience before saving.",
    "Edit records in Library or restore them from Trash. Use an encrypted backup to move your library.",
  ]) steps.append(element("li", text));
  guide.append(steps);
  function move(selector: string, destination = views.settings) {
    const item = document.querySelector<HTMLElement>(selector); if (item) destination.append(item); return item;
  }
  move(".offline-setup:not(#pwa-install)");
  const model = document.querySelector<HTMLElement>(".model-fields");
  // Keep the live progress and cancellation beside the document, not behind settings.
  if (model) {
    const live = element("section", "", "app-model-progress"); live.setAttribute("aria-label", "Extraction progress");
    const summary = document.getElementById("model-summary"); if (summary) live.append(summary);
    const status = document.getElementById("model-status"); if (status) live.append(status);
    const actions = model.querySelector<HTMLElement>(".model-actions"); if (actions) live.append(actions);
    live.append(element("p", "Recognized labels appear automatically. If a detail in a sentence is missing, use Find more details on this device. The first use downloads about 815 MB.", "hint"));
    const settings = action("Extraction settings", "settings"); settings.addEventListener("click", () => { (model as HTMLDetailsElement).open = true; model.scrollIntoView({ block: "start" }); });
    live.append(settings);
    document.querySelector(".app-review-fields")?.append(live);
  }
  const people = move(".people-editor") as HTMLDetailsElement | undefined;
  if (people) {
    const addPerson = () => {
      const button = action("Add a person", "settings");
      button.addEventListener("click", () => {
        if (!document.getElementById("vault-form")?.hidden) { navigate("library"); document.getElementById("vault-passphrase")?.focus(); return; }
        people.open = true; document.getElementById("person-name")?.focus(); people.scrollIntoView({ block: "start" });
      });
      return button;
    };
    libraryActions.append(addPerson());
    document.querySelector(".entry-import-meta")?.append(addPerson());
    people.append(action("Back to import", "import"));
  }
  const backup = document.getElementById("vault-backup")?.closest("details");
  if (backup) { backup.classList.add("app-backup"); views.settings.append(backup); const reload=document.getElementById("library-reload");if(reload)backup.append(reload); }
  move("#pwa-install");
  if (model) views.settings.append(model);
  views.settings.append(guide);
  move(".experiment-details");
  // Vault messages can originate from backup/restore/person actions on another view.
  const globalMessages = element("div", "", "app-messages");
  const vaultStatus = document.getElementById("vault-status"); if (vaultStatus) globalMessages.append(vaultStatus);
  globalMessages.append(notice);
  const sources = ["status", "model-status"].map(id => document.getElementById(id)).filter((item): item is HTMLElement => !!item);
  for (const source of sources) new MutationObserver(() => announceHiddenStatus(source)).observe(source, { childList: true, subtree: true, characterData: true });
  const savedLink = action("Open library", "library", "secondary app-saved-link"); savedLink.id = "app-view-saved"; savedLink.hidden = true;
  document.querySelector(".save-bar")?.append(savedLink);
  window.addEventListener("paperbridge-record-saved", () => { savedLink.hidden = false; });
  // Do not mistake navigation for completion: the import and its controls stay intact.
  window.addEventListener("paperbridge-library-locked", () => { savedLink.hidden = true; if(vaultStatus) vaultStatus.textContent = ""; navigate("library", false); updateLockHint(); });
  const oldWorkbench = document.querySelector<HTMLElement>(".workbench"); if (oldWorkbench) oldWorkbench.hidden = true;
  main.append(nav, globalMessages, views.library, views.import, views.settings);
  const brand = document.querySelector<HTMLAnchorElement>(".brand");
  if (brand) { brand.href = "#app-library"; brand.addEventListener("click", event => { event.preventDefault(); navigate("library"); }); }
  const skip = document.querySelector<HTMLAnchorElement>(".skip-link"); if (skip) { skip.href = "#app-library-title"; skip.textContent = "Skip to current view"; skip.addEventListener("click", event => { event.preventDefault(); navigate(current); }); }
  navigate("library", false);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializeShell, { once: true });
else initializeShell();
