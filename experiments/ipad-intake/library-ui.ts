import { libraryVault, lockLibrary, notifyLibraryChanged } from "./library-session";
import { createEntry, updateEntry, deleteEntry, restoreEntry, importLegacy, libraryLimits, type Entry, type LibraryState, type Person } from "./library-domain";
import { loadRecords, manualSourceLabel, storageKey, type SavedRecord } from "./store";
import { factKeyFromLabel, factKeyLabel } from "./fact-keys";
import { compareImport } from "./import-comparison";
import { LibraryOnboarding, newOnboardingLibrary, finishOnboarding } from "./onboarding";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const categories = {profile:"Profile",employment:"Work experience",education:"Education",address:"Address",other:"Other"};
const relations = {self:"Me",other:"Someone else",example:"Fictional person",unknown:"Person to review"};
function personOptionText(person: Person) {
  const relation = relations[person.relation];
  return person.name === relation ? person.name : `${person.name} · ${relation}`;
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const element = document.createElement(tag); element.textContent = text; element.className = cls; return element;
}
function input(label: string, value: string, type = "text") {
  const wrapper = node("label", label); const control = document.createElement("input"); control.type = type; control.value = value; wrapper.append(control); return {wrapper,control};
}
function button(text: string, action: () => void | Promise<void>, cls = "secondary") {
  const b = node("button",text,cls); b.type = "button";
  b.onclick = async () => { b.disabled = true; try {await action();} catch(e) {message(e);} finally {b.disabled = false;} }; return b;
}
function message(value: unknown) {
  const messages:Record<string,string>={VAULT_UNLOCK_FAILED:"Could not unlock. Check the passphrase. If restoring, also check the backup file.",VAULT_LOCKED:"Unlock your library to continue.",VAULT_CONFLICT:"The library changed. Reload it and review the latest version.",VAULT_CONFLICT_OR_LOCKED:"The library is locked or has changed. Your existing records are intact.",ENTRY_CONFLICT:"This record changed elsewhere. Reload it before saving your edit.",INVALID_LIBRARY_OR_LIMIT:"Check date order, duplicate fields, and empty values. Each record supports 50 fields and 50 saved revisions.",PASSPHRASE_LENGTH_12_TO_1024:"Use a library passphrase of 12 to 1,024 characters.",VAULT_REPLACED:"The library was replaced. Unlock it again."};
  $("vault-status").textContent = value instanceof Error ? (messages[value.message]??`Could not complete the action: ${value.message}. Your existing records are intact.`) : String(value);
}
function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text],{type:"application/json"}));
  const a = node("a"); a.href = url; a.download = name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),10000);
}

export class LibraryUI {
  state: LibraryState | undefined;
  records: SavedRecord[] = [];
  ready = false;
  private opened: string | undefined;
  private refreshSerial = 0;
  private dirty = false;
  private search = "";
  private editor = document.createElement("section");
  private newRecordDialog = node("dialog", "", "entry-editor new-record-dialog");
  private vaultExists: boolean | undefined;
  private onboarding: LibraryOnboarding;
  private importApproval = "";
  private importReview = node("section", "", "entry-import-meta");
  constructor() {
    this.newRecordDialog.setAttribute("aria-labelledby", "new-record-title");
    this.newRecordDialog.addEventListener("close", () => {
      if (!this.newRecordDialog.open) this.newRecordDialog.replaceChildren();
    });
    document.body.append(this.newRecordDialog);
    window.addEventListener("paperbridge-new-record", () => this.openNewRecord());
    const panel = node("section","","panel vault-panel"); panel.setAttribute("aria-label","Encrypted library");
    panel.innerHTML = `<div class="panel-heading"><h2>Library access</h2><span id="vault-lock-state" class="meta">Locked</span></div>
      <div class="vault-controls"><form id="vault-form"><label for="vault-passphrase">Library passphrase (at least 12 characters)</label><input id="vault-passphrase" type="password" minlength="12" autocomplete="current-password" required><label id="vault-confirm-label" for="vault-passphrase-confirm" hidden>Confirm passphrase<input id="vault-passphrase-confirm" type="password" minlength="12" autocomplete="new-password" disabled></label><button id="vault-open" type="submit" disabled>Checking library…</button></form>
      <button id="vault-lock" type="button" hidden>Lock library</button><p id="vault-status" role="status">Records are encrypted on this device. Keep a backup and remember your passphrase.</p>
      <details><summary>Backup and restore</summary><p>An encrypted backup contains your records and edit history. Keep it in Files. Restoring requires the original passphrase.</p>
      <button id="vault-backup" type="button" disabled>Download encrypted backup</button>
      <label for="vault-restore-file">Choose an encrypted backup<input id="vault-restore-file" type="file" accept="application/json,.json"></label>
      <label for="vault-restore-pass">Backup passphrase<input id="vault-restore-pass" type="password" autocomplete="off"></label>
      <button id="vault-restore" type="button">Restore backup</button>
      <p id="legacy-status"></p><button id="vault-migrate" type="button" disabled>Import older local records</button><button id="vault-remove-legacy" type="button" disabled>Remove the old unencrypted copy</button></details></div>`;
    document.querySelector(".workbench")!.before(panel);
    this.onboarding = new LibraryOnboarding({ save: async (revision, choice) => {
      const next = await libraryVault.transact(revision, draft => finishOnboarding(draft, choice));
      await this.refresh();
      if (choice.kind === "person") $<HTMLSelectElement>("entry-person").value = next.people.at(-1)!.id;
      notifyLibraryChanged();
      message(choice.kind === "skip" ? "You can add a person later from Library." : "Saved your preference on this device.");
    } });
    panel.querySelector(".vault-controls")!.append(this.onboarding.element);
    $("vault-form").onsubmit = async e => {
      e.preventDefault(); const pass = $<HTMLInputElement>("vault-passphrase"); const b=$<HTMLButtonElement>("vault-open"); b.disabled=true;
      try {
        const exists = await libraryVault.exists();
        if (exists !== this.vaultExists) { await this.configureVaultMode(); message("Library access changed. Try again using the current prompt."); return; }
        const confirmation = $<HTMLInputElement>("vault-passphrase-confirm");
        if (!exists && pass.value !== confirmation.value) { message("Passphrases do not match. Enter them again."); confirmation.focus(); return; }
        const secret=pass.value; pass.value=""; confirmation.value="";
        if(exists) await libraryVault.unlock(secret); else await libraryVault.create(secret,newOnboardingLibrary());
        this.vaultExists = true;
        await this.refresh(); await this.configureVaultMode(); notifyLibraryChanged();
        message(exists ? "Library unlocked." : "Library created. Set a preference or start importing.");
      }
      catch(e){message(e);} finally {b.disabled=false;}
    };
    $("vault-lock").onclick=()=>{if((this.dirty || document.body.dataset.importDirty === "true") && !confirm("Locking will discard unsaved imports and edits. Lock anyway?"))return;lockLibrary();};
    $("vault-backup").onclick=()=>void libraryVault.exportEncrypted().then(text=>{download(text,"paperbridge-encrypted-library.json");message("Backup downloaded. Confirm it is saved in Files.");}).catch(message);
    $("vault-restore").onclick=async()=>{
      const file=$<HTMLInputElement>("vault-restore-file").files?.[0]; const pass=$<HTMLInputElement>("vault-restore-pass");
      if(!file)return message("Choose a backup file first.");
      if(file.size>24*1024*1024)return message("This backup is too large to open.");
      if(!confirm("Replace this device’s library with the selected backup? Back up your current library first."))return;
      try{const secret=pass.value;pass.value="";await libraryVault.restoreEncrypted(await file.text(),secret,this.state?.revision);this.opened=undefined;this.dirty=false;await this.refresh();await this.configureVaultMode();notifyLibraryChanged();message("Backup restored.");}catch(e){message(e);}
    };
    $("vault-migrate").onclick=async()=>{try{
      const legacy=loadRecords(localStorage); if(!legacy.length)return message("No older records to import.");
      const imported=importLegacy(legacy); const state=await libraryVault.read();
      await libraryVault.transact(state.revision,draft=>{
        for(const p of imported.people)if(!draft.people.some(x=>x.id===p.id))draft.people.push(p);
        for(const entry of imported.entries){
          const existing=draft.entries.find(x=>x.id===entry.id);
          if(existing){const original=existing.history[0]??existing;if(original.source.digest!==entry.source.digest||JSON.stringify(original.facts)!==JSON.stringify(entry.facts))throw Error("An older record has the same ID and different content. The saved record was kept.");}
          else draft.entries.push(entry);
        }
      }); await this.refresh();notifyLibraryChanged();message("Older records imported. Review the people and dates before removing the old copy.");
    }catch(e){message(e);}};
    $("vault-remove-legacy").onclick=async()=>{try{
      const legacy=importLegacy(loadRecords(localStorage)); const state=await libraryVault.read();
      if(legacy.entries.some(e=>!state.entries.some(x=>{const original=x.history[0]??x;return x.id===e.id&&original.source.digest===e.source.digest&&JSON.stringify(original.facts)===JSON.stringify(e.facts);})))throw Error("Some older records were not imported. The old copy was kept.");
      if(confirm("Remove the old unencrypted copy? The encrypted library will remain.")){localStorage.removeItem(storageKey);message("Old unencrypted copy removed.");await this.refresh();}
    }catch(e){message(e);}};
    $("saved").after(this.editor);
    const search = input("Search records", "", "search");
    search.control.id = "library-search";
    search.control.placeholder = "Search people, files, or details";
    search.control.oninput = () => { this.search = search.control.value; if(this.state)this.render(); };
    $("saved").before(search.wrapper);
    const reload = button("Reload library",async()=>{if(this.dirty&&!confirm("Reload the library and discard unsaved edits?"))return;this.dirty=false;this.opened=undefined;this.editor.replaceChildren();await this.refresh();message("Library refreshed.");});
    reload.id="library-reload";$("vault-lock").after(reload);
    const meta=node("fieldset","","entry-import-meta");
    meta.innerHTML=`<legend>Choose a person and record</legend><p class="hint">Save separate records for different people or periods. For example, save each job as its own record.</p>
      <label for="entry-person">Person<select id="entry-person"></select></label>
      <label for="entry-title">Record title<input id="entry-title" maxlength="160" placeholder="e.g. Research assistant, 2022–2024"></label>
      <label for="entry-category">Category<select id="entry-category">${Object.entries(categories).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></label>
      <div class="entry-dates"><label for="entry-start">Start date (optional)<input id="entry-start" type="date"></label><label for="entry-end">End date (optional)<input id="entry-end" type="date"></label></div>
      <label class="consent"><input id="entry-current" type="checkbox">This record is current</label>`;
    document.querySelector(".manual-fields")?.after(meta);
    this.importReview.id = "import-comparison"; this.importReview.hidden = true;
    meta.after(this.importReview);
    const resetComparison = () => { this.importApproval=""; this.importReview.replaceChildren(); this.importReview.hidden=true; };
    document.addEventListener("input", event => {
      const target=event.target as HTMLElement;
      if(target.closest(".entry-import-meta,#candidates") && !this.importReview.contains(target)) resetComparison();
    });
    $("file").addEventListener("change",resetComparison);
    window.addEventListener("paperbridge-library-locked",resetComparison);
    const people=node("details","","people-editor");people.innerHTML=`<summary>Add a person</summary><form id="person-form"><label for="person-name">Display name<input id="person-name" maxlength="120" required></label><label for="person-relation">Relationship<select id="person-relation" required><option value="">Choose a person</option>${Object.entries(relations).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></label><button type="submit">Save person</button></form>`;
    document.querySelector(".vault-controls")!.append(people);
    $("person-form").onsubmit=async e=>{e.preventDefault();try{
      const name=$<HTMLInputElement>("person-name").value.trim(); const relation=$<HTMLSelectElement>("person-relation").value as Person["relation"];
      const state=await libraryVault.read();const id=crypto.randomUUID();
      await libraryVault.transact(state.revision,d=>{d.people.push({id,name,relation});});await this.refresh();$<HTMLSelectElement>("entry-person").value=id;$<HTMLInputElement>("person-name").value="";$<HTMLSelectElement>("person-relation").value="";people.open=false;notifyLibraryChanged();message("Person added. Select the details that belong to this person.");
    }catch(e){message(e);}};
    $("entry-current").onchange=()=>{if($<HTMLInputElement>("entry-current").checked)$<HTMLInputElement>("entry-end").value="";};
    document.querySelector(".export-area")?.remove(); document.querySelector(".clear-area")?.remove();
    const caption=document.querySelector(".library-caption");if(caption)caption.textContent="Saved records keep their source and edit history.";
    window.addEventListener("paperbridge-library-changed",()=>void this.refresh());
    window.addEventListener("paperbridge-library-locked",()=>{this.refreshSerial++;this.state=undefined;this.records=[];this.ready=false;this.dirty=false;this.opened=undefined;this.search="";$<HTMLInputElement>("library-search").value="";this.editor.replaceChildren();$("saved").replaceChildren();
      this.newRecordDialog.close();
      $<HTMLSelectElement>("entry-person").replaceChildren(new Option("Choose a person",""));
      for(const id of ["entry-title","entry-start","entry-end","person-name","vault-passphrase","vault-passphrase-confirm","vault-restore-pass"])$<HTMLInputElement>(id).value="";
      $<HTMLInputElement>("entry-current").checked=false;
      $<HTMLSelectElement>("person-relation").value="";
      this.updateControls();});
    window.addEventListener("beforeunload",e=>{if(this.dirty){e.preventDefault();e.returnValue="";}});
    void this.refresh();
    void this.configureVaultMode();
  }
  private async configureVaultMode() {
    try {
      this.vaultExists = await libraryVault.exists();
      const creating = !this.vaultExists;
      $("vault-open").textContent = creating ? "Create library" : "Unlock library";
      $<HTMLInputElement>("vault-passphrase").autocomplete = creating ? "new-password" : "current-password";
      $("vault-confirm-label").hidden = !creating;
      const confirmation = $<HTMLInputElement>("vault-passphrase-confirm");
      confirmation.disabled = !creating; confirmation.required = creating;
      $<HTMLButtonElement>("vault-open").disabled = false;
    } catch { message("Could not open the library. Reload and try again. Saved records are intact."); }
  }
  private updateControls(){
    this.onboarding.render(this.ready ? this.state : undefined);
    $("vault-form").hidden=this.ready;$("vault-lock").hidden=!this.ready;
    $("vault-lock-state").textContent=this.ready?"Unlocked":"Locked";
    for(const id of ["vault-backup","vault-migrate","vault-remove-legacy"])$<HTMLButtonElement>(id).disabled=!this.ready;
    $("library-count").textContent=String(this.records.length);
    const peoplePanel=document.querySelector<HTMLElement>(".people-editor");if(peoplePanel)peoplePanel.hidden=!this.ready;
    for(const control of document.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLButtonElement>(".entry-import-meta input,.entry-import-meta select,.entry-import-meta button"))control.disabled=!this.ready;
    window.dispatchEvent(new Event("paperbridge-library-view"));
  }
  async refresh(){
    const serial=++this.refreshSerial;
    try{const state=await libraryVault.read();if(serial!==this.refreshSerial)return;this.state=state;this.ready=true;
      this.records=state.entries.filter(e=>!e.deleted).map(e=>({id:e.id,sourceLabel:e.source.kind === "manual" ? manualSourceLabel : e.title,digest:e.source.digest,kind:e.source.kind,savedAt:e.updatedAt,facts:e.facts.map(({key,value,excerpt,page,line})=>({key,value,excerpt,page,line}))}));
      const selector=$<HTMLSelectElement>("entry-person");const before=selector.value;selector.replaceChildren(new Option("Choose a person",""));for(const p of state.people)selector.add(new Option(personOptionText(p),p.id));selector.value=before;
      this.render();
    }catch{if(serial!==this.refreshSerial)return;const wasOpen=this.ready;this.ready=false;this.state=undefined;this.records=[];if(wasOpen)lockLibrary();$("saved").replaceChildren(node("p","Unlock your library to continue.","empty"));}
    try{$("legacy-status").textContent=localStorage.getItem(storageKey)?"Older unencrypted records are available to import. Check the imported records before removing the old copy.":"No older records on this site.";}catch{$("legacy-status").textContent="Could not check for older records.";}
    this.updateControls();
  }
  private openNewRecord() {
    const dialog = this.newRecordDialog;
    if (!this.ready || !this.state || dialog.open) return;
    const people = this.state.people;
    const firstPerson = people.length === 0;
    const heading = node("h3", "New record");
    heading.id = "new-record-title";
    const form = node("form");
    const title = input("Record title", "");
    title.control.required = true;
    title.control.maxLength = 160;
    const personLabel = node("label", "Person");
    const person = node("select");
    if (firstPerson) person.add(new Option("Me", ""));
    else {
      person.required = true;
      person.add(new Option("Choose a person", ""));
      for (const owner of people) person.add(new Option(personOptionText(owner), owner.id));
      person.value = (people.length === 1 ? people[0] : people.find(owner => owner.relation === "self"))?.id ?? "";
    }
    personLabel.append(person);

    const fields = node("div");
    const issue = node("p", "", "hint");
    issue.setAttribute("role", "alert");
    const save = node("button", "Save record", "primary");
    save.type = "submit";
    let saving = false;
    let dirty = false;
    const rows: { group: HTMLFieldSetElement; name: HTMLInputElement; value: HTMLInputElement; remove: HTMLButtonElement }[] = [];
    const add = node("button", "Add field", "secondary");
    add.type = "button";
    add.onclick = () => addRow(true);
    function updateFieldControls() {
      add.disabled = rows.length >= libraryLimits.facts;
      rows.forEach(({ group, remove }, index) => {
        group.querySelector("legend")!.textContent = `Field ${index + 1}`;
        remove.setAttribute("aria-label", `Remove field ${index + 1}`);
        remove.hidden = rows.length < 2;
      });
    }
    function addRow(focus = false) {
      if (rows.length >= libraryLimits.facts) return;
      const group = node("fieldset");
      const name = input("Field name", "");
      name.control.required = true;
      name.control.maxLength = 58;
      name.control.placeholder = "e.g. Availability";
      const value = input("Value", "");
      value.control.required = true;
      value.control.maxLength = 2000;
      const remove = button("Remove", () => {
        const index = rows.findIndex(row => row.group === group);
        rows.splice(index, 1);
        group.remove();
        updateFieldControls();
        (rows[index] ?? rows[index - 1])?.name.focus();
      }, "quiet");
      group.append(node("legend"), name.wrapper, value.wrapper, remove);
      fields.append(group);
      rows.push({ group, name: name.control, value: value.control, remove });
      updateFieldControls();
      if (focus) name.control.focus();
    }
    function cancel() {
      if (!saving && (!dirty || confirm("Discard this unsaved record?"))) dialog.close();
    }
    dialog.oncancel = event => { event.preventDefault(); cancel(); };
    form.oninput = () => { dirty = true; issue.textContent = ""; };
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving) return;
      const recordTitle = title.control.value.trim();
      if (!recordTitle) {
        issue.textContent = "Enter a record title.";
        title.control.focus();
        return;
      }
      const facts: Entry["facts"] = [];
      const keys = new Set<string>();
      for (const row of rows) {
        const key = factKeyFromLabel(row.name.value);
        if (!key || keys.has(key)) {
          issue.textContent = key ? "This field name is already in the record." : "Use a field name such as Availability or Phone number.";
          row.name.focus();
          return;
        }
        const value = row.value.value.trim();
        if (!value) {
          issue.textContent = "Enter a value for this field.";
          row.value.focus();
          return;
        }
        keys.add(key);
        facts.push({ id: crypto.randomUUID(), key, value, extractedValue: value, excerpt: "", page: 0, line: 0 });
      }
      save.disabled = saving = true;
      try {
        const id = crypto.randomUUID();
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
        const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
        const state = await libraryVault.read();
        await libraryVault.transact(state.revision, draft => {
          let personId = person.value;
          if (firstPerson) {
            personId = draft.people.find(owner => owner.relation === "self")?.id ?? crypto.randomUUID();
            if (!draft.people.some(owner => owner.id === personId)) draft.people.push({ id: personId, name: "Me", relation: "self" });
          }
          return createEntry(draft, {
            id, personId, title: recordTitle, category: "profile", startDate: "", endDate: "", current: false,
            facts, source: { label: manualSourceLabel, digest, kind: "manual" }, updatedAt: new Date().toISOString(),
          });
        });
        dialog.close();
        this.search = $<HTMLInputElement>("library-search").value = "";
        notifyLibraryChanged();
        await this.refresh();
        message("Record saved on this device.");
        document.querySelector<HTMLButtonElement>(`#saved button[data-entry-id="${id}"]`)?.focus();
      } catch {
        issue.textContent = "Could not save this record. Check that the library is unlocked and try again.";
      } finally {
        save.disabled = saving = false;
      }
    };
    addRow();
    const actions = node("div", "", "new-record-actions");
    actions.append(save, button("Cancel", cancel));
    form.append(title.wrapper, personLabel, fields, add, issue, actions);
    dialog.replaceChildren(heading, node("p", "These fields will be marked Entered by you.", "hint"), form);
    dialog.showModal();
    title.control.focus();
  }
  async saveImported(record: SavedRecord, originals: string[]){
    const state=await libraryVault.read();const personId=$<HTMLSelectElement>("entry-person").value;
    if(!personId)throw Error("Choose a person before saving. If needed, add a person to review later.");
    const title=$<HTMLInputElement>("entry-title").value.trim() || record.sourceLabel;
    const category=$<HTMLSelectElement>("entry-category").value as Entry["category"];
    const startDate=$<HTMLInputElement>("entry-start").value,endDate=$<HTMLInputElement>("entry-end").value,current=$<HTMLInputElement>("entry-current").checked;
    const signature=JSON.stringify(record.facts.map(f=>[f.key,f.value,f.excerpt,f.page,f.line]));
    if(state.entries.some(e=>!e.deleted&&e.personId===personId&&e.title===title&&e.category===category&&e.startDate===startDate&&e.endDate===endDate&&e.current===current&&e.source.digest===record.digest&&JSON.stringify(e.facts.map(f=>[f.key,f.value,f.excerpt,f.page,f.line]))===signature))return;
    const scope={personId,title,category,startDate,endDate,current};
    const differences=compareImport(state,scope,record);
    const approval=JSON.stringify([state.revision,scope,record.digest,record.facts]);
    if(differences.length && (this.importApproval!==approval || !this.importReview.querySelector<HTMLInputElement>("input")?.checked)) {
      this.importApproval=approval; this.importReview.replaceChildren(); this.importReview.hidden=false;
      const heading=node("h3","Compare with saved records before saving"); heading.tabIndex=-1;
      this.importReview.append(heading,node("p","These records overlap in person, category, and dates. Saving keeps both records separate."));
      const list=node("div");
      for(const item of differences) {
        const row=node("p"); row.textContent=`${factKeyLabel(item.key)} · ${item.kind==='same'?'Same value':'Different value'}  · Saved record: ${item.title}(${item.source})\nSaved: ${item.previous}\nNew: ${item.incoming}`; row.style.whiteSpace="pre-wrap";list.append(row);
      }
      this.importReview.append(list);
      const label=node("label","Keep as a separate record after review", "consent"); const check=node("input");check.type="checkbox";check.id="import-comparison-consent";label.prepend(check);
      this.importReview.append(label,node("p","To correct a saved record, edit it in Library. To keep both, confirm the comparison and save again."));
      heading.focus(); heading.scrollIntoView({block:"start"});
      throw Error("Review matching records before saving.");
    }
    await libraryVault.transact(state.revision,draft=>createEntry(draft,{id:crypto.randomUUID(),title,category,personId,startDate,endDate,current,source:{label:record.sourceLabel,digest:record.digest,kind:record.kind},facts:record.facts.map((f,i)=>({...f,id:crypto.randomUUID(),extractedValue:originals[i]??f.value})),updatedAt:new Date().toISOString()}));
    this.importApproval="";this.importReview.replaceChildren();this.importReview.hidden=true;
    await this.refresh();notifyLibraryChanged();
  }
  private render(){
    const state=this.state!; const list=$("saved");list.replaceChildren();
    const query=this.search.trim().toLocaleLowerCase();
    const entries=state.entries.filter(e=>!e.deleted && (!query || [e.title,e.source.label,e.startDate,e.endDate,state.people.find(p=>p.id===e.personId)?.name,...e.facts.flatMap(f=>[factKeyLabel(f.key),f.value])].join(" ").toLocaleLowerCase().includes(query)));
    if(!entries.length)list.append(node("p",query?"No matching records. Try a person, file name, or keyword.":"No saved records yet. Create a record or import a document.","empty"));
    for(const entry of entries){
      const person=state.people.find(p=>p.id===entry.personId)!;const card=node("article","","saved-record");
      card.append(node("h3",entry.title),node("p",`${personOptionText(person)} · ${categories[entry.category]}`,"record-meta"),node("p",`${entry.startDate||"Start date unknown"} — ${entry.current?"Present":entry.endDate||"End date unknown"}  · Version  ${entry.revision}`,"record-meta"));
      const editButton = button("View and edit",()=>{if(this.dirty&&!confirm("Discard unsaved edits?"))return;this.open(entry,true);});
      editButton.dataset.entryId = entry.id;
      const actions = node("div", "", "saved-record-actions");
      actions.append(editButton);
      if (entry.source.kind === "manual") card.append(node("p", manualSourceLabel, "record-meta"));
      if (entry.source.kind === "hub") card.append(node("p","Local copy of a shared record","record-meta"));
      actions.append(button(entry.source.kind === "hub" ? "Delete local copy" : "Move to Trash",async()=>{
        const discard = this.opened === entry.id && this.dirty ? "Unsaved edits to this record will be discarded." : "";
        if(!confirm(`Move “${entry.title}” to Trash on this device? ${discard} Previous versions and downloaded backups remain.`))return;
        const latest=await libraryVault.read();await libraryVault.transact(latest.revision,d=>deleteEntry(d,entry.id,entry.revision,new Date().toISOString()));
        if(this.opened===entry.id){this.opened=undefined;this.dirty=false;this.editor.replaceChildren();}
        await this.refresh();notifyLibraryChanged();message("Moved to Trash.");
      },"quiet"));
      card.append(actions);
      list.append(card);
    }
    const deleted=state.entries.filter(e=>e.deleted);if(deleted.length){const section=node("details");section.append(node("summary",`Trash ·  ${deleted.length}  records`));for(const e of deleted){section.append(node("p",`${e.title}`),button("Restore record",async()=>{
        if(!confirm("Restore this record to your library?"))return;
        const latest=await libraryVault.read();await libraryVault.transact(latest.revision,d=>restoreEntry(d,e.id,e.revision,new Date().toISOString()));await this.refresh();notifyLibraryChanged();message("Record restored.");
      }));}list.append(section);}
    if(this.opened&&!this.dirty){const entry=state.entries.find(e=>e.id===this.opened&&!e.deleted);if(entry)this.open(entry);else this.editor.replaceChildren();}
  }
  private open(entry: Entry, focus = false){
    this.opened=entry.id;this.dirty=false;this.editor.replaceChildren();this.editor.className="entry-editor";
    const manual = entry.source.kind === "manual";
    const heading=node("h3",`Edit ${entry.title}`);this.editor.append(heading,node("p",manual
      ? "Changes keep the originally entered values and previous version."
      : "Your changes keep the original values, excerpts, and previous version.","hint"));
    const form=node("form");const title=input("Record title",entry.title);title.control.required=true;title.control.maxLength=160;
    const personLabel=node("label","Person");const person=node("select");for(const p of this.state!.people)person.add(new Option(personOptionText(p),p.id));person.value=entry.personId;personLabel.append(person);
    const categoryLabel=node("label","Category");const category=node("select");for(const [k,v]of Object.entries(categories))category.add(new Option(v,k));category.value=entry.category;categoryLabel.append(category);
    const start=input("Start date",entry.startDate,"date"),end=input("End date",entry.endDate,"date"),current=input("Current","","checkbox");current.control.checked=entry.current;current.control.onchange=()=>{if(current.control.checked)end.control.value="";};
    form.append(title.wrapper,personLabel,categoryLabel,start.wrapper,end.wrapper,current.wrapper);
    const facts=entry.facts.map(f=>{
      const row=node("fieldset");row.append(node("legend","Record details"));const label=input("Field name",factKeyLabel(f.key));const value=input("Value",f.value);label.control.maxLength=58;value.control.maxLength=2000;
      const source = manual ? manualSourceLabel : entry.source.kind === "hub" ? `Shared source: ${f.excerpt}` : `${entry.source.label}  · Page ${f.page}, line ${f.line}: ${f.excerpt}`;
      row.append(label.wrapper,value.wrapper,node("p",`${manual ? "Originally entered" : "Originally extracted"}: ${f.extractedValue}`,"hint"),node("p",source,"provenance"));const keep=input("Keep this detail","","checkbox");keep.control.checked=true;row.append(keep.wrapper);form.append(row);return {f,label:label.control,value:value.control,keep:keep.control};
    });
    const save=node("button","Save changes");save.type="submit";form.append(save);form.oninput=()=>{this.dirty=true;};
    form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{
      const updated=facts.filter(x=>x.keep.checked).map(x=>{const key=factKeyFromLabel(x.label.value);if(!key)throw Error("Enter a valid field name.");return {...x.f,key,value:x.value.value.trim()};});
      const state=await libraryVault.read();await libraryVault.transact(state.revision,d=>updateEntry(d,entry.id,entry.revision,{title:title.control.value.trim(),personId:person.value,category:category.value as Entry["category"],startDate:start.control.value,endDate:end.control.value,current:current.control.checked,facts:updated,updatedAt:new Date().toISOString()}));
      this.dirty=false;await this.refresh();notifyLibraryChanged();message("Changes saved on this device.");
    }catch(e){message(e);}finally{save.disabled=false;}};
    this.editor.append(form,button("Close editor",()=>{if(this.dirty&&!confirm("Discard unsaved edits?"))return;this.dirty=false;this.opened=undefined;this.editor.replaceChildren();
      [...document.querySelectorAll<HTMLButtonElement>("#saved button[data-entry-id]")].find(button=>button.dataset.entryId===entry.id)?.focus();
    }));
    const history=node("details");history.append(node("summary",`Version history ·  ${entry.history.length}  previous versions`));
    for(const version of [...entry.history].reverse()){const section=node("article");section.append(node("h4",`Version ${version.revision} · ${version.updatedAt}`),node("p",`${version.title} · ${version.startDate||"?"} — ${version.endDate||"?"}`));for(const fact of version.facts)section.append(node("p",`${factKeyLabel(fact.key)}: ${fact.value}`));history.append(section);}this.editor.append(history);
    if(focus){heading.tabIndex=-1;heading.focus({preventScroll:true});heading.scrollIntoView({block:"start",behavior:"instant"});}
  }
}
