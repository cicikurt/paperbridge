// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFName, PDFString, PDFArray, PDFDict } from "pdf-lib";
import {
  inspectFillablePdf,
  exportFillablePdf,
} from "../apps/extension/lib/fillable-pdf";
import { makeTextPdf } from "./fixtures/text-pdf";

async function fixture(mutate?: (doc: PDFDocument) => void | Promise<void>) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const form = doc.getForm();
  for (const [index, name] of [
    "Account",
    "Date",
    "Existing",
    "Read only",
  ].entries()) {
    const field = form.createTextField(name);
    field.addToPage(page, {
      x: 30,
      y: 700 - index * 50,
      width: 300,
      height: 30,
    });
  }
  form.getTextField("Existing").setText("Original value");
  form.getTextField("Read only").setText("Protected");
  form.getTextField("Read only").enableReadOnly();
  const dropdown = form.createDropdown("Course");
  dropdown.addOptions(["Mathematics", "Computer Science"]);
  dropdown.addToPage(page, { x: 30, y: 400, width: 300, height: 30 });
  const radio = form.createRadioGroup("Status");
  radio.addOptionToPage("Student", page, {
    x: 30,
    y: 350,
    width: 20,
    height: 20,
  });
  radio.addOptionToPage("Alumni", page, {
    x: 70,
    y: 350,
    width: 20,
    height: 20,
  });
  form
    .createCheckBox("Confirm")
    .addToPage(page, { x: 30, y: 300, width: 20, height: 20 });
  const notes = form.createTextField("Notes");
  notes.enableMultiline();
  notes.addToPage(page, { x: 30, y: 100, width: 500, height: 120 });
  await mutate?.(doc);
  return new File([new Uint8Array(await doc.save())], "form.pdf", {
    type: "application/pdf",
  });
}
async function exportEdits(
  file: File,
  edits: { name: string; value: string | boolean }[],
) {
  const info = await inspectFillablePdf(file);
  return exportFillablePdf(file, info.digest, edits);
}
describe("local fillable PDF copies with real pdf-lib bytes", () => {
  it("keeps source immutable and unselected/read-only fields intact; reopens selected fields and appearances", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Network forbidden"));
    const file = await fixture();
    const original = new Uint8Array(await file.arrayBuffer());
    const info = await inspectFillablePdf(file);
    expect(info.fields).toHaveLength(8);
    expect(info.fields.find((f) => f.name === "Read only")?.editable).toBe(
      false,
    );
    const edits = [
      { name: "Account", value: "001234567" },
      { name: "Date", value: "01/02/2026" },
      { name: "Course", value: "Computer Science" },
      { name: "Status", value: "Student" },
      { name: "Confirm", value: true },
      {
        name: "Notes",
        value: "A long statement with multiple words.\nA second explicit line.",
      },
    ];
    const out = await exportFillablePdf(file, info.digest, edits);
    expect(out.fileName).toBe("form-filled.pdf");
    expect(out.verifiedFieldNames).toEqual(edits.map((edit) => edit.name));
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(original);
    const reopened = await PDFDocument.load(out.bytes);
    const form = reopened.getForm();
    expect(form.getTextField("Account").getText()).toBe("001234567");
    expect(form.getTextField("Date").getText()).toBe("01/02/2026");
    expect(form.getTextField("Existing").getText()).toBe("Original value");
    expect(form.getTextField("Read only").getText()).toBe("Protected");
    expect(form.getDropdown("Course").getSelected()).toEqual([
      "Computer Science",
    ]);
    expect(form.getRadioGroup("Status").getSelected()).toBe("Student");
    expect(form.getCheckBox("Confirm").isChecked()).toBe(true);
    for (const field of form
      .getFields()
      .filter((f) => out.verifiedFieldNames.includes(f.getName()))) {
      for (const widget of field.acroField.getWidgets())
        expect(widget.dict.lookup(PDFName.of("AP"))).toBeInstanceOf(PDFDict);
    }
    expect(network).not.toHaveBeenCalled();
  });
  it("explicit overwrite is possible, but no edits and duplicate/unknown targets fail", async () => {
    const file = await fixture();
    expect(
      (
        await PDFDocument.load(
          (
            await exportEdits(file, [
              { name: "Existing", value: "New explicit value" },
            ])
          ).bytes,
        )
      )
        .getForm()
        .getTextField("Existing")
        .getText(),
    ).toBe("New explicit value");
    for (const edits of [
      [],
      [
        { name: "Account", value: "a" },
        { name: "Account", value: "b" },
      ],
      [{ name: "Missing", value: "a" }],
      [{ name: "Read only", value: "changed" }],
    ])
      await expect(exportEdits(file, edits)).rejects.toThrow();
  });
  it("rejects changed source digest and pre-aborted work", async () => {
    const file = await fixture();
    await expect(
      exportFillablePdf(file, "0".repeat(64), [
        { name: "Account", value: "001" },
      ]),
    ).rejects.toThrow("changed");
    const controller = new AbortController();
    controller.abort();
    await expect(
      inspectFillablePdf(file, { signal: controller.signal }),
    ).rejects.toThrow();
  });
  it.each(["中文", "🙂", "x".repeat(1000), "a\nb", "a\rb"])(
    "rejects unsupported/unfittable text without truncation: %s",
    async (value) => {
      const file = await fixture();
      await expect(
        exportEdits(file, [{ name: "Account", value }]),
      ).rejects.toThrow();
      expect(
        (await inspectFillablePdf(file)).fields.find(
          (f) => f.name === "Account",
        )?.value,
      ).toBe("");
    },
  );
  it("enforces MaxLen and exact dropdown/radio/checkbox types", async () => {
    const file = await fixture((doc) =>
      doc.getForm().getTextField("Account").setMaxLength(3),
    );
    for (const edit of [
      { name: "Account", value: "0001" },
      { name: "Course", value: "Invented" },
      { name: "Status", value: "Invented" },
      { name: "Confirm", value: "true" },
    ])
      await expect(exportEdits(file, [edit])).rejects.toThrow();
  });
  it.each(["OpenAction", "AA", "XFA", "EmbeddedFiles", "EF", "ByteRange"])(
    "rejects unsafe %s dictionaries including nested direct objects",
    async (key) => {
      const file = await fixture((doc) =>
        doc.catalog.set(
          PDFName.of("PrivateNested"),
          doc.context.obj({ nested: { [key]: "unsafe" } }),
        ),
      );
      await expect(inspectFillablePdf(file)).rejects.toThrow(
        /actions|XFA|signatures/,
      );
    },
  );
  it("rejects JavaScript actions on widgets, signature fields and embedded files", async () => {
    for (const mutate of [
      (doc: PDFDocument) =>
        doc
          .getForm()
          .getTextField("Account")
          .acroField.getWidgets()[0]
          .dict.set(
            PDFName.of("A"),
            doc.context.obj({
              S: "JavaScript",
              JS: PDFString.of("app.alert('bad')"),
            }),
          ),
      (doc: PDFDocument) =>
        doc
          .getForm()
          .getTextField("Account")
          .acroField.dict.set(PDFName.of("FT"), PDFName.of("Sig")),
      async (doc: PDFDocument) => {
        await doc.attach(new Uint8Array([1, 2, 3]), "payload.txt");
      },
    ])
      await expect(inspectFillablePdf(await fixture(mutate))).rejects.toThrow();
  });
  it("rejects encrypted, damaged, empty-form and over-limit documents", async () => {
    await expect(
      inspectFillablePdf(
        new File([makeTextPdf([["Name: test"]], true)], "encrypted.pdf"),
      ),
    ).rejects.toThrow();
    await expect(
      inspectFillablePdf(new File(["%PDF-1.7 broken"], "bad.pdf")),
    ).rejects.toThrow();
    await expect(
      inspectFillablePdf(new File([makeTextPdf([["Scan only"]])], "scan.pdf")),
    ).rejects.toThrow("No fillable");
    await expect(
      inspectFillablePdf(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.pdf"),
      ),
    ).rejects.toThrow("5 MiB");
    await expect(
      inspectFillablePdf(
        await fixture((doc) => {
          for (let i = 0; i < 20; i++) doc.addPage();
        }),
      ),
    ).rejects.toThrow("20 pages");
    await expect(
      inspectFillablePdf(
        await fixture((doc) => {
          for (let i = 0; i < 53; i++)
            doc.getForm().createTextField(`extra${i}`);
        }),
      ),
    ).rejects.toThrow("60 fillable");
  });
  it("rejects duplicate names, orphan widgets and duplicate page references", async () => {
    for (const mutate of [
      (doc: PDFDocument) =>
        doc
          .getForm()
          .getTextField("Date")
          .acroField.dict.set(PDFName.of("T"), PDFString.of("Account")),
      (doc: PDFDocument) => {
        const list = doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
        list.remove(0);
      },
      (doc: PDFDocument) => {
        const list = doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
        list.push(list.get(0));
      },
      (doc: PDFDocument) => {
        doc
          .getForm()
          .acroForm.dict.lookup(PDFName.of("Fields"), PDFArray)
          .remove(0);
      },
    ])
      await expect(inspectFillablePdf(await fixture(mutate))).rejects.toThrow(
        /Duplicate|widget/,
      );
  });
  it("password/hidden fields cannot be edited", async () => {
    const file = await fixture((doc) => {
      doc.getForm().getTextField("Account").enablePassword();
      doc.getForm().getTextField("Date").acroField.getWidgets()[0].setFlags(2);
    });
    const info = await inspectFillablePdf(file);
    expect(
      info.fields
        .filter((f) => ["Account", "Date"].includes(f.name))
        .every((f) => !f.editable),
    ).toBe(true);
    await expect(
      exportEdits(file, [{ name: "Account", value: "secret" }]),
    ).rejects.toThrow();
  });
  it("does not corrupt dropdown export values with different display labels", async () => {
    const file = await fixture((doc) =>
      doc
        .getForm()
        .getDropdown("Course")
        .acroField.setOptions([
          {
            value: PDFString.of("cs"),
            display: PDFString.of("Computer Science"),
          },
        ]),
    );
    expect(
      (await inspectFillablePdf(file)).fields.find(
        (field) => field.name === "Course",
      )?.editable,
    ).toBe(false);
    await expect(
      exportEdits(file, [{ name: "Course", value: "Computer Science" }]),
    ).rejects.toThrow("not editable");
  });
  it("rejects external stream files and reference XObjects", async () => {
    for (const mutate of [
      (doc: PDFDocument) => {
        doc.context.register(
          doc.context.stream(new Uint8Array(), {
            F: PDFString.of("https://attacker.invalid"),
          }),
        );
      },
      (doc: PDFDocument) => {
        doc.catalog.set(
          PDFName.of("PrivateNested"),
          doc.context.obj({ Ref: { F: PDFString.of("external.pdf") } }),
        );
      },
    ])
      await expect(inspectFillablePdf(await fixture(mutate))).rejects.toThrow();
  });
  it("rejects off-page widgets rather than claiming invisible filled output is verified", async () => {
    await expect(
      inspectFillablePdf(
        await fixture((doc) => doc.getPage(0).setCropBox(0, 0, 100, 100)),
      ),
    ).rejects.toThrow("visible page bounds");
    await expect(
      inspectFillablePdf(
        await fixture((doc) => {
          doc.getPage(0).setCropBox(0, 0, 1000, 1000);
          doc
            .getForm()
            .getTextField("Account")
            .acroField.getWidgets()[0]
            .setRectangle({ x: 700, y: 700, width: 100, height: 30 });
        }),
      ),
    ).rejects.toThrow("visible page bounds");
  });
});
