import type { Field, Snapshot } from "@paperbridge/contracts";
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export class FormAdapter {
  readonly pageId = crypto.randomUUID();
  private ids = new WeakMap<Element, string>();
  private controls = new Map<string, Control[]>();
  private touched = new WeakSet<Element>();
  private writing = false;
  private editPass?: string;
  private edits = new Map<
    string,
    { before: string; after: string; signature: string }
  >();
  private changed = (event: Event) => {
    if (!this.writing && event.target instanceof Element)
      this.touched.add(event.target);
  };
  constructor(private doc: Document) {
    doc.addEventListener("input", this.changed, true);
    doc.addEventListener("change", this.changed, true);
  }
  dispose() {
    this.doc.removeEventListener("input", this.changed, true);
    this.doc.removeEventListener("change", this.changed, true);
  }
  begin() {
    this.editPass = undefined;
    this.edits.clear();
  }
  private visible(el: Control) {
    if (
      !el.isConnected ||
      el.disabled ||
      ("readOnly" in el && el.readOnly) ||
      el.closest('[hidden],[inert],[aria-hidden="true"]')
    )
      return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (
        s.display === "none" ||
        s.visibility === "hidden" ||
        s.opacity === "0"
      )
        return false;
    }
    return el.getClientRects().length > 0;
  }
  private label(el: Control) {
    const aria = el
      .getAttribute("aria-labelledby")
      ?.split(/\s+/)
      .map((id) => this.doc.getElementById(id)?.textContent ?? "")
      .join(" ");
    const label = el.labels?.[0]?.cloneNode(true) as Element | undefined;
    label
      ?.querySelectorAll("input,select,textarea,button")
      .forEach((e) => e.remove());
    return (aria || label?.textContent || el.getAttribute("aria-label") || "")
      .trim()
      .slice(0, 300);
  }
  private value(els: Control[]) {
    return els[0] instanceof HTMLInputElement && els[0].type === "radio"
      ? (els.find((e) => (e as HTMLInputElement).checked)?.value ?? "")
      : els[0]!.value;
  }
  scan(): Snapshot {
    this.controls.clear();
    const fields: Field[] = [];
    const warnings: string[] = [];
    const used = new Set<Control>();
    const all = Array.from(
      this.doc.querySelectorAll<Control>("input,select,textarea"),
    );
    for (const el of all) {
      if (used.has(el) || !this.visible(el)) continue;
      const type =
        el instanceof HTMLSelectElement
          ? "select"
          : el instanceof HTMLTextAreaElement
            ? "textarea"
            : el.type;
      if (
        !["text", "email", "date", "select", "radio", "textarea"].includes(
          type,
        ) ||
        (el instanceof HTMLSelectElement && el.multiple)
      )
        continue;
      let group = [el];
      if (type === "radio") {
        if (!el.getAttribute("name")) continue;
        group = all.filter(
          (e) =>
            e instanceof HTMLInputElement &&
            e.type === "radio" &&
            e.name === (el as HTMLInputElement).name &&
            e.form === el.form,
        );
        if (group.some((e) => !this.visible(e))) continue;
      }
      group.forEach((e) => used.add(e));
      const label =
        type === "radio"
          ? el
              .closest("fieldset")
              ?.querySelector("legend")
              ?.textContent?.trim() || this.label(el)
          : this.label(el);
      if (!label) continue;
      let id = this.ids.get(el);
      if (!id) {
        id = crypto.randomUUID();
        this.ids.set(el, id);
      }
      const options =
        el instanceof HTMLSelectElement
          ? Array.from(el.options)
              .filter((o) => !o.disabled && !o.closest("optgroup[disabled]"))
              .map((o) => ({ value: o.value, label: o.text }))
          : type === "radio"
            ? group.map((e) => ({ value: e.value, label: this.label(e) }))
            : [];
      const details = {
        label,
        type,
        options,
        required: el.required,
        maxLength: "maxLength" in el ? el.maxLength : -1,
        pattern: el.getAttribute("pattern") ?? "",
        min: el.getAttribute("min") ?? "",
        max: el.getAttribute("max") ?? "",
      };
      const signature = JSON.stringify(details);
      fields.push({
        id,
        ...details,
        type: type as Field["type"],
        value: this.value(group),
        signature,
        touched: group.some((e) => this.touched.has(e)),
      });
      this.controls.set(id, group);
      if (fields.length >= 60) {
        warnings.push("Only the first 60 fields were inspected.");
        break;
      }
    }
    if (this.doc.querySelector("iframe"))
      warnings.push("Embedded frames are not inspected.");
    if (this.doc.querySelector('[role="combobox"],[contenteditable="true"]'))
      warnings.push("Custom controls are not supported.");
    return {
      pageId: this.pageId,
      url: this.doc.location.href,
      fields,
      warnings,
    };
  }
  private set(els: Control[], value: string) {
    this.writing = true;
    try {
      for (const el of els) {
        const radio = el instanceof HTMLInputElement && el.type === "radio";
        const proto =
          el instanceof HTMLInputElement
            ? HTMLInputElement.prototype
            : el instanceof HTMLSelectElement
              ? HTMLSelectElement.prototype
              : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(
          proto,
          radio ? "checked" : "value",
        )!.set!.call(el, radio ? el.value === value : value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } finally {
      this.writing = false;
    }
  }
  async apply(id: string, expected: string, value: string, signature: string, passId?: string) {
    const field = this.scan().fields.find((f) => f.id === id);
    const els = this.controls.get(id);
    if (
      !field ||
      !els ||
      field.touched ||
      field.value !== expected ||
      field.signature !== signature
    )
      throw new Error("STALE");
    if (
      (field.type === "select" || field.type === "radio") &&
      field.options.filter((o) => o.value === value).length !== 1
    )
      throw new Error("INVALID_INPUT");
    if (field.maxLength >= 0 && value.length > field.maxLength)
      throw new Error("REJECTED");
    if (field.type !== "radio") {
      // Validate in a detached, inert document before the website can observe a
      // value. Copy only constraints, never inline handlers/custom elements.
      const inert = this.doc.implementation.createHTMLDocument();
      const original = els[0]!;
      const probe = inert.createElement(
        original.tagName.toLowerCase(),
      ) as Control;
      for (const attribute of [
        "type",
        "required",
        "min",
        "max",
        "minlength",
        "maxlength",
        "step",
        "pattern",
        "multiple",
      ]) {
        if (original.hasAttribute(attribute))
          probe.setAttribute(attribute, original.getAttribute(attribute)!);
      }
      if (field.type === "select")
        for (const option of field.options) {
          const node = inert.createElement("option");
          node.value = option.value;
          probe.append(node);
        }
      probe.value = value;
      if (probe.value !== value || !probe.validity.valid)
        throw new Error("REJECTED");
    }
    this.set(els, value);
    // Give controlled components a render turn before reporting success.
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (
      els.some(
        (e) => !e.isConnected || !this.visible(e) || this.touched.has(e),
      ) ||
      this.value(els) !== value ||
      els.some((e) => !e.validity.valid)
    ) {
      if (this.value(els) === value && !els.some((e) => this.touched.has(e)))
        this.set(els, expected);
      throw new Error("REJECTED");
    }
    // Replace the previous undo batch only after this pass has a verified write.
    if (this.editPass !== passId) {
      this.begin();
      this.editPass = passId;
    }
    this.edits.set(id, { before: expected, after: value, signature });
    return true;
  }
  undo() {
    const snapshot = this.scan();
    let restored = 0;
    let skipped = 0;
    for (const [id, edit] of this.edits) {
      const field = snapshot.fields.find((f) => f.id === id);
      const els = this.controls.get(id);
      if (
        !field ||
        !els ||
        field.touched ||
        field.value !== edit.after ||
        field.signature !== edit.signature
      ) {
        skipped++;
        continue;
      }
      this.set(els, edit.before);
      if (this.value(els) === edit.before) restored++;
      else skipped++;
    }
    this.begin();
    return { restored, skipped };
  }
}
