import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FormAdapter } from "../apps/extension/lib/dom";
let adapter: FormAdapter;
beforeEach(() => {
  const rect = new DOMRect();
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue(
    Object.assign([rect], { item: () => rect }),
  );
  document.body.innerHTML = '<label>Name<input id="target"></label>';
  adapter = new FormAdapter(document);
});
afterEach(() => adapter.dispose());

it("does not write into an identical-looking replacement node using an old field grant", async () => {
  const field = adapter.scan().fields[0];
  document.querySelector("input")!.outerHTML = '<input id="target">';
  const observed = vi.fn();
  document.addEventListener("input", observed, { once: true });
  await expect(
    adapter.apply(field.id, "", "Private value", field.signature),
  ).rejects.toThrow("STALE");
  expect(document.querySelector("input")!.value).toBe("");
  expect(observed).not.toHaveBeenCalled();
  document.removeEventListener("input", observed);
});
it.each(["hidden", "inert", "aria-hidden", "opacity", "display", "visibility"])(
  "rejects %s introduced after preview before any value event",
  async (kind) => {
    const field = adapter.scan().fields[0];
    const label = document.querySelector("label")!;
    if (kind === "opacity") label.style.opacity = "0";
    else if (kind === "display") label.style.display = "none";
    else if (kind === "visibility") label.style.visibility = "hidden";
    else label.setAttribute(kind, kind === "aria-hidden" ? "true" : "");
    const observed = vi.fn();
    label.addEventListener("input", observed);
    await expect(
      adapter.apply(field.id, "", "Private value", field.signature),
    ).rejects.toThrow("STALE");
    expect(observed).not.toHaveBeenCalled();
    expect(document.querySelector("input")!.value).toBe("");
  },
);
it("does not report success when the website replaces a node during readback", async () => {
  const field = adapter.scan().fields[0];
  document.querySelector("input")!.addEventListener(
    "input",
    () => {
      document.querySelector("input")!.outerHTML =
        '<input id="target" value="Website replacement">';
    },
    { once: true },
  );
  await expect(
    adapter.apply(field.id, "", "Private value", field.signature),
  ).rejects.toThrow("REJECTED");
  expect(document.querySelector("input")!.value).toBe("Website replacement");
  expect(adapter.undo()).toEqual({ restored: 0, skipped: 0 });
});
it("conditional undo preserves values when field meaning changes without an input event", async () => {
  const field = adapter.scan().fields[0];
  await adapter.apply(field.id, "", "Alex", field.signature);
  document.querySelector("label")!.firstChild!.textContent =
    "Different meaning";
  expect(adapter.undo()).toEqual({ restored: 0, skipped: 1 });
  expect(document.querySelector("input")!.value).toBe("Alex");
});
