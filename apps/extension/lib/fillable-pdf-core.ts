import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFStream,
  PDFName,
  PDFTextField,
  PDFDropdown,
  PDFRadioGroup,
  PDFCheckBox,
  StandardFonts,
  layoutMultilineText,
  TextAlignment,
  type PDFField,
  type PDFObject,
  type PDFFont,
} from "pdf-lib";
import {
  fillablePdfLimits as limits,
  type FillablePdf,
  type PdfExport,
  type PdfFormField,
  type PdfRequest,
} from "./fillable-pdf-types";

class PdfSafetyError extends Error {}
function fail(message: string): never {
  throw new PdfSafetyError(message);
}
const forbidden = new Set([
  "A",
  "AA",
  "OpenAction",
  "JS",
  "JavaScript",
  "XFA",
  "EmbeddedFiles",
  "EF",
  "FS",
  "AF",
  "ByteRange",
  "Perms",
  "RichMediaContent",
  "RichMediaSettings",
  "3DD",
  "Movie",
  "Sound",
  "Rendition",
  "Ref",
  "OPI",
]);
const forbiddenNames = new Set([
  "JavaScript",
  "Launch",
  "SubmitForm",
  "ImportData",
  "GoToR",
  "GoToE",
  "URI",
  "EmbeddedFile",
  "Filespec",
  "FileAttachment",
  "Sig",
  "RichMedia",
  "Movie",
  "Sound",
  "Screen",
  "3D",
]);

function inspectObjects(doc: PDFDocument) {
  const objects = doc.context.enumerateIndirectObjects();
  if (objects.length > 20_000) fail("PDF object limit exceeded.");
  const seen = new Set<PDFObject>();
  function visit(object: PDFObject | undefined, depth = 0) {
    if (!object || seen.has(object)) return;
    if (depth > 50 || seen.size > 100_000)
      fail("PDF structure is too complex.");
    seen.add(object);
    if (object instanceof PDFName && forbiddenNames.has(object.decodeText()))
      fail(
        "PDF actions, attachments, signatures and multimedia are not supported.",
      );
    if (object instanceof PDFStream) {
      if (
        ["F", "FFilter", "FDecodeParms"].some((key) =>
          object.dict.has(PDFName.of(key)),
        )
      )
        fail("External PDF streams are not supported.");
      visit(object.dict, depth + 1);
    }
    if (object instanceof PDFDict)
      for (const [key, value] of object.entries()) {
        if (forbidden.has(key.decodeText()))
          fail(
            "PDF actions, attachments, XFA and signatures are not supported.",
          );
        visit(value, depth + 1);
      }
    if (object instanceof PDFArray)
      for (const item of object.asArray()) visit(item, depth + 1);
  }
  for (const [, object] of objects) visit(object);
  visit(doc.catalog);
  // Validate the field tree before pdf-lib recursively traverses it.
  const acro = doc.catalog.lookup(PDFName.of("AcroForm"));
  if (!(acro instanceof PDFDict))
    fail("No fillable AcroForm fields. Scanned PDFs are not supported here.");
  const roots = acro.lookup(PDFName.of("Fields"));
  const visited = new Set<PDFObject>();
  function walk(object: PDFObject | undefined, depth = 0) {
    const resolved = doc.context.lookup(object);
    if (
      !(resolved instanceof PDFDict) ||
      visited.has(resolved) ||
      depth > 20 ||
      visited.size > 600
    )
      fail("Invalid or repeated PDF field tree.");
    visited.add(resolved);
    const children = resolved.lookup(PDFName.of("Kids"));
    if (children instanceof PDFArray)
      for (const child of children.asArray()) walk(child, depth + 1);
  }
  if (!(roots instanceof PDFArray)) fail("No fillable AcroForm fields.");
  for (const root of roots.asArray()) walk(root);
}

function describe(field: PDFField): PdfFormField {
  const base: PdfFormField = {
    name: field.getName(),
    kind: "unsupported",
    value: "",
    options: [],
    readOnly: field.isReadOnly(),
    editable: true,
  };
  if (!base.name || base.name.length > 300)
    fail("Invalid or oversized PDF field name.");
  if (field instanceof PDFTextField) {
    base.kind = "text";
    base.multiline = field.isMultiline();
    base.maxLength = field.getMaxLength();
    if (
      field.isPassword() ||
      field.isFileSelector() ||
      field.isRichFormatted() ||
      field.isCombed()
    )
      base.reason =
        "Password, file-selector, rich-text and combed fields are not editable.";
    else base.value = field.getText() ?? "";
  } else if (field instanceof PDFDropdown) {
    base.kind = "select";
    base.options = field.getOptions();
    base.value = field.getSelected()[0] ?? "";
    if (field.isMultiselect() || field.getSelected().length > 1)
      base.reason = "Multiselect fields are not supported.";
    if (
      field.acroField
        .getOptions()
        .some(
          (option) =>
            option.display &&
            option.display.decodeText() !== option.value.decodeText(),
        )
    )
      base.reason =
        "Dropdowns with different display and export values are not supported.";
  } else if (field instanceof PDFRadioGroup) {
    base.kind = "radio";
    base.options = field.getOptions();
    base.value = field.getSelected() ?? "";
  } else if (field instanceof PDFCheckBox) {
    base.kind = "checkbox";
    base.value = field.isChecked();
  } else base.reason = "Unsupported field type.";
  if (
    base.options.length > 100 ||
    base.options.some((v) => v.length > 300) ||
    new Set(base.options).size !== base.options.length ||
    (typeof base.value === "string" && base.value.length > limits.characters)
  )
    fail("PDF field content exceeds supported limits.");
  const widgets = field.acroField.getWidgets();
  if (!widgets.length || widgets.length > 20)
    base.reason = "Field has no supported visible widget.";
  for (const widget of widgets) {
    const r = widget.getRectangle();
    const rotation = widget.getAppearanceCharacteristics()?.getRotation() ?? 0;
    if (
      ![r.x, r.y, r.width, r.height].every(Number.isFinite) ||
      r.width < 8 ||
      r.height < 8 ||
      rotation !== 0 ||
      (widget.getFlags() & 35) !== 0
    )
      base.reason = "Hidden, rotated or invalid field widget is not editable.";
  }
  if (base.readOnly) base.reason = "Read-only field.";
  base.editable = !base.reason;
  return base;
}
function verifyWidgets(doc: PDFDocument, fields: PDFField[]) {
  const expected = new Set<PDFDict>();
  for (const field of fields)
    for (const widget of field.acroField.getWidgets()) {
      if (expected.has(widget.dict))
        fail("Ambiguous or repeated field widget.");
      expected.add(widget.dict);
    }
  const observed = new Set<PDFDict>();
  for (const page of doc.getPages()) {
    const crop = page.getCropBox();
    const media = page.getMediaBox();
    if (
      ![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) ||
      crop.width <= 0 ||
      crop.height <= 0
    )
      fail("Invalid page bounds.");
    if (
      ![media.x, media.y, media.width, media.height].every(Number.isFinite) ||
      media.width <= 0 ||
      media.height <= 0
    )
      fail("Invalid page bounds.");
    const annots = page.node.lookup(PDFName.of("Annots"));
    if (annots === undefined) continue;
    if (!(annots instanceof PDFArray)) fail("Invalid page annotations.");
    for (const entry of annots.asArray()) {
      const annotation = doc.context.lookup(entry);
      if (!(annotation instanceof PDFDict)) fail("Invalid page annotation.");
      const subtype = annotation.lookup(PDFName.of("Subtype"));
      if (!(subtype instanceof PDFName) || subtype.decodeText() !== "Widget")
        continue;
      if (!expected.has(annotation) || observed.has(annotation))
        fail("Orphan or repeated page widget.");
      const owner = annotation.lookup(PDFName.of("P"));
      if (owner !== undefined && owner !== page.node)
        fail("Widget page ownership is inconsistent.");
      const widget = fields
        .flatMap((field) => field.acroField.getWidgets())
        .find((candidate) => candidate.dict === annotation)!;
      const rect = widget.getRectangle();
      if (
        rect.x < crop.x ||
        rect.y < crop.y ||
        rect.x + rect.width > crop.x + crop.width ||
        rect.y + rect.height > crop.y + crop.height ||
        rect.x < media.x ||
        rect.y < media.y ||
        rect.x + rect.width > media.x + media.width ||
        rect.y + rect.height > media.y + media.height
      )
        fail("Field widget falls outside the visible page bounds.");
      observed.add(annotation);
    }
  }
  if (observed.size !== expected.size)
    fail("A field widget is absent from the page tree.");
}
async function load(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > limits.bytes)
    fail("PDF must be nonempty and at most 5 MiB.");
  const decode = new TextDecoder("latin1");
  if (
    !decode.decode(bytes.subarray(0, 8)).startsWith("%PDF-") ||
    !/%%EOF\s*$/.test(decode.decode(bytes.subarray(-1024)))
  )
    fail("Damaged PDF: header or end marker missing.");
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: false,
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  if (doc.isEncrypted) fail("Encrypted PDFs are not supported.");
  if (doc.getPageCount() < 1 || doc.getPageCount() > limits.pages)
    fail("PDF must contain 1 to 20 pages.");
  inspectObjects(doc);
  const fields = doc.getForm().getFields();
  if (!fields.length || fields.length > limits.fields)
    fail("PDF must contain 1 to 60 fillable fields.");
  const descriptions = fields.map(describe);
  if (new Set(descriptions.map((f) => f.name)).size !== descriptions.length)
    fail("Duplicate PDF field names are not supported.");
  verifyWidgets(doc, fields);
  return { doc, fields, descriptions };
}
function fit(field: PDFTextField | PDFDropdown, value: string, font: PDFFont) {
  // Explicitly reject unsupported glyphs before writing, instead of substitution.
  try {
    font.encodeText(value.replace(/\n/g, ""));
  } catch {
    fail(
      "Selected text uses an unsupported font character. No copy was exported.",
    );
  }
  if (
    !(field instanceof PDFTextField && field.isMultiline()) &&
    /[\r\n]/.test(value)
  )
    fail("Single-line fields cannot contain line breaks.");
  for (let size = 12; size >= 8; size--) {
    const fits = field.acroField.getWidgets().every((widget) => {
      const r = widget.getRectangle();
      const border = widget.getBorderStyle()?.getWidth() ?? 0;
      const width = r.width - 2 * (border + 2),
        height = r.height - 2 * (border + 2);
      if (!(width > 0 && height > 0) || !Number.isFinite(border) || border < 0)
        return false;
      if (field instanceof PDFTextField && field.isMultiline()) {
        const layout = layoutMultilineText(value, {
          alignment: TextAlignment.Left,
          fontSize: size,
          font,
          bounds: { x: 0, y: 0, width, height },
        });
        return (
          layout.lines.length * layout.lineHeight <= height &&
          layout.lines.every((line) => line.width <= width)
        );
      }
      return (
        font.widthOfTextAtSize(value, size) <= width &&
        font.heightAtSize(size) <= height
      );
    });
    if (fits) {
      field.setFontSize(size);
      for (const widget of field.acroField.getWidgets())
        widget.setDefaultAppearance(`0 g\n/${font.name} ${size} Tf`);
      return;
    }
  }
  fail(
    "Selected text does not fit at a readable size. Shorten it explicitly; nothing was truncated or exported.",
  );
}
export async function processFillablePdf(
  request: PdfRequest,
): Promise<FillablePdf | PdfExport> {
  try {
    const { bytes, fileName, edits, expectedDigest } = request;
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (expectedDigest !== undefined && digest !== expectedDigest)
      fail("Source PDF changed. Inspect and select fields again.");
    const { doc, fields, descriptions } = await load(bytes);
    if (edits === undefined)
      return {
        fileName,
        digest,
        pageCount: doc.getPageCount(),
        fields: descriptions,
        warnings: [
          "Review the downloaded copy in your PDF viewer. No submission or signature is performed.",
        ],
      };
    if (
      !expectedDigest ||
      !Array.isArray(edits) ||
      !edits.length ||
      edits.length > limits.fields ||
      new Set(edits.map((edit) => edit.name)).size !== edits.length
    )
      fail("Choose distinct fields explicitly before exporting.");
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const edit of edits) {
      const index = descriptions.findIndex((field) => field.name === edit.name);
      const descriptor = descriptions[index],
        field = fields[index];
      if (!descriptor?.editable || !field)
        fail("Selected field is not editable.");
      if (field instanceof PDFCheckBox) {
        if (typeof edit.value !== "boolean")
          fail("Checkbox value must be explicitly true or false.");
        if (edit.value) field.check();
        else field.uncheck();
        field.updateAppearances();
      } else {
        if (
          typeof edit.value !== "string" ||
          edit.value.length > limits.characters ||
          Array.from(edit.value).some((character) => {
            const code = character.charCodeAt(0);
            return (code < 32 && code !== 10) || code === 127;
          })
        )
          fail("Invalid or oversized selected value.");
        if (field instanceof PDFTextField) {
          if (
            descriptor.maxLength !== undefined &&
            edit.value.length > descriptor.maxLength
          )
            fail(
              "Selected text exceeds the PDF field limit. Nothing was truncated.",
            );
          fit(field, edit.value, font);
          field.setText(edit.value);
          field.updateAppearances(font);
        } else if (
          field instanceof PDFDropdown ||
          field instanceof PDFRadioGroup
        ) {
          if (!descriptor.options.includes(edit.value))
            fail("Select an existing PDF option.");
          if (field instanceof PDFDropdown) {
            fit(field, edit.value, font);
            field.select(edit.value);
            field.updateAppearances(font);
          } else {
            field.select(edit.value);
            field.updateAppearances();
          }
        } else fail("Unsupported selected field.");
      }
    }
    const output = await doc.save({ updateFieldAppearances: false });
    const reopened = await load(output);
    if (reopened.descriptions.length !== descriptions.length)
      fail("Saved PDF verification failed.");
    for (const before of descriptions) {
      const after = reopened.descriptions.find(
        (field) => field.name === before.name,
      );
      const edit = edits.find((field) => field.name === before.name);
      if (!after || after.value !== (edit ? edit.value : before.value))
        fail(
          "Saved PDF values did not match the selected edits. No copy was exported.",
        );
    }
    for (const field of reopened.fields.filter((field) =>
      edits.some((edit) => edit.name === field.getName()),
    )) {
      for (const widget of field.acroField.getWidgets()) {
        const ap = widget.dict.lookup(PDFName.of("AP"));
        if (!(ap instanceof PDFDict) || !ap.lookup(PDFName.of("N")))
          fail("Saved PDF appearance verification failed.");
      }
    }
    return {
      bytes: output,
      fileName: `${fileName.replace(/\.pdf$/i, "")}-filled.pdf`,
      verifiedFieldNames: edits.map((edit) => edit.name),
    };
  } catch (error) {
    if (error instanceof PdfSafetyError) throw error;
    throw new Error(
      "Damaged, encrypted or unsupported PDF. No copy was exported.",
      { cause: error },
    );
  }
}
