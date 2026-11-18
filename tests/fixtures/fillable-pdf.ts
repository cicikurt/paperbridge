import { PDFDocument, PDFName, PDFNumber, StandardFonts } from "pdf-lib";

export async function makeFillablePdf() {
  const pdf = await PDFDocument.create();
  // pdf-lib warns with this raw numeric value unless the private worker silences it.
  pdf.catalog.set(
    PDFName.of("PrivateNumericCanary"),
    PDFNumber.of(987654321098765400),
  );
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText("PaperBridge synthetic application", {
    x: 40,
    y: 750,
    size: 20,
    font,
  });
  const form = pdf.getForm();
  const text = (name: string, y: number, value = "", height = 24) => {
    page.drawText(name, { x: 40, y: y + height + 7, size: 11, font });
    const field = form.createTextField(name);
    field.setText(value);
    field.addToPage(page, { x: 40, y, width: 450, height, font });
    return field;
  };
  text("Full name", 675);
  text("Enrollment date", 615);
  text("Student code", 555);
  text("Notes", 420, "", 70).enableMultiline();
  text("Reference", 350, "KEEP-ORIGINAL").enableReadOnly();
  page.drawText("Program", { x: 40, y: 320, size: 11, font });
  const program = form.createDropdown("Program");
  program.addOptions(["Engineering", "Arts"]);
  program.select("Arts");
  program.addToPage(page, { x: 40, y: 285, width: 250, height: 24, font });
  page.drawText("Consent", { x: 75, y: 245, size: 11, font });
  form
    .createCheckBox("Consent")
    .addToPage(page, { x: 40, y: 240, width: 18, height: 18 });
  const attendance = form.createRadioGroup("Attendance");
  for (const [index, option] of ["Online", "Campus"].entries()) {
    const y = 200 - index * 30;
    attendance.addOptionToPage(option, page, {
      x: 40,
      y,
      width: 18,
      height: 18,
    });
    page.drawText(option, { x: 75, y: y + 5, size: 11, font });
  }
  attendance.select("Online");
  return pdf.save();
}
