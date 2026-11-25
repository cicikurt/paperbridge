import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { FormAdapter } from "../apps/extension/lib/dom";
let adapter: FormAdapter;
beforeEach(() => {
  const rect = new DOMRect();
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue(
    Object.assign([rect], { item: (index: number) => (index === 0 ? rect : null) }),
  );
  document.body.innerHTML = "";
  adapter = new FormAdapter(document);
});
afterEach(() => adapter.dispose());
it("normalizes visible native controls without collecting hidden/private controls", () => {
  document.body.innerHTML =
    '<label>Name<input></label><label hidden>Hidden<input></label><label>Password<input type="password"></label><label>Disabled<input disabled></label><label>Read only<input readonly></label><label>Major<select><option value="cs">Computer Science</option></select></label>';
  expect(adapter.scan().fields.map((f) => f.label)).toEqual(["Name", "Major"]);
});
it("groups radio values and detects dynamic fields", () => {
  document.body.innerHTML =
    '<fieldset><legend>Status</legend><label><input name="s" type="radio" value="a">A</label><label><input name="s" type="radio" value="b">B</label></fieldset>';
  const s = adapter.scan();
  expect(s.fields).toHaveLength(1);
  expect(s.fields[0].options).toHaveLength(2);
  document.body.insertAdjacentHTML("beforeend", "<label>School<input></label>");
  expect(adapter.scan().fields).toHaveLength(2);
});
it("does not overwrite a field changed since scanning", async () => {
  document.body.innerHTML = "<label>Name<input></label>";
  const f = adapter.scan().fields[0];
  document.querySelector("input")!.value = "User";
  await expect(adapter.apply(f.id, "", "AI", f.signature)).rejects.toThrow(
    "STALE",
  );
});
it("applies and reads back then restores unchanged values", async () => {
  document.body.innerHTML = "<label>Name<input></label>";
  const f = adapter.scan().fields[0];
  await adapter.apply(f.id, "", "Alex", f.signature);
  expect(document.querySelector("input")!.value).toBe("Alex");
  expect(adapter.undo()).toEqual({ restored: 1, skipped: 0 });
  expect(document.querySelector("input")!.value).toBe("");
});
it("undoes only the latest successful fill batch, even when it wrote several fields", async () => {
  document.body.innerHTML =
    '<label>Name<input></label><label>Email<input type="email"></label><label>School<input></label>';
  const [name, email, school] = adapter.scan().fields;
  await adapter.apply(name.id, "", "Alex", name.signature, "first");
  await adapter.apply(email.id, "", "alex@example.test", email.signature, "second");
  await adapter.apply(school.id, "", "Example University", school.signature, "second");

  expect(adapter.undo()).toEqual({ restored: 2, skipped: 0 });
  expect([...document.querySelectorAll("input")].map((input) => input.value)).toEqual(["Alex", "", ""]);
  expect(adapter.undo()).toEqual({ restored: 0, skipped: 0 });
});
it.each(["constraint rejection", "controlled readback rejection"])(
  "keeps the last successful undo batch after %s in a new fill",
  async (reason) => {
    document.body.innerHTML = '<label>Name<input></label><label>Email<input type="email"></label>';
    const [name, email] = adapter.scan().fields;
    const [nameInput, emailInput] = document.querySelectorAll("input");
    await adapter.apply(name.id, "", "Alex", name.signature, "first");
    const rejectDuringReadback = reason === "controlled readback rejection";
    if (rejectDuringReadback) emailInput.addEventListener("input", () => { emailInput.value = ""; });
    const value = rejectDuringReadback ? "alex@example.test" : "invalid-email";

    await expect(adapter.apply(email.id, "", value, email.signature, "second")).rejects.toThrow("REJECTED");
    expect(emailInput.value).toBe("");
    expect(adapter.undo()).toEqual({ restored: 1, skipped: 0 });
    expect(nameInput.value).toBe("");
  },
);
it("undo preserves later user edits even if value returns to the written value", async () => {
  document.body.innerHTML = "<label>Name<input></label>";
  const f = adapter.scan().fields[0];
  await adapter.apply(f.id, "", "Alex", f.signature);
  document
    .querySelector("input")!
    .dispatchEvent(new Event("input", { bubbles: true }));
  expect(adapter.undo()).toEqual({ restored: 0, skipped: 1 });
});
it("a controlled component rejecting the input is never reported successful", async () => {
  document.body.innerHTML = "<label>Name<input></label>";
  const input = document.querySelector("input")!;
  input.addEventListener("input", () => {
    input.value = "";
  });
  const f = adapter.scan().fields[0];
  await expect(adapter.apply(f.id, "", "Alex", f.signature)).rejects.toThrow(
    "REJECTED",
  );
});
it("invalid values fail native constraints and are restored", async () => {
  document.body.innerHTML = '<label>Email<input type="email"></label>';
  const f = adapter.scan().fields[0];
  await expect(
    adapter.apply(f.id, "", "not-email", f.signature),
  ).rejects.toThrow("REJECTED");
  expect(document.querySelector("input")!.value).toBe("");
});
it.each([
  ["email", 'type="email"', "not-email"],
  ["date", 'type="date" min="2026-01-01"', "2025-01-01"],
  ["pattern", 'pattern="[A-Z]{3}"', "abc"],
  ["length", 'maxlength="2"', "long"],
])(
  "rejects %s violations without exposing the value to page events",
  async (_name, attributes, value) => {
    document.body.innerHTML = `<label>Value<input ${attributes}></label>`;
    const input = document.querySelector("input")!;
    const observed: string[] = [];
    input.addEventListener("input", () => observed.push(input.value));
    const f = adapter.scan().fields[0];
    await expect(adapter.apply(f.id, "", value, f.signature)).rejects.toThrow();
    expect(observed).toEqual([]);
    expect(input.value).toBe("");
  },
);
