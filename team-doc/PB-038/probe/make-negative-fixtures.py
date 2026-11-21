import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfWriter
from pypdf.constants import UserAccessPermissions
from pypdf.generic import ArrayObject, DictionaryObject, NameObject, NumberObject, TextStringObject


directory = Path(sys.argv[1])
directory.mkdir(parents=True, exist_ok=True)

if sys.argv[2] == "scan":
    image = Image.new("RGB", (460, 120), "white")
    ImageDraw.Draw(image).text(
        (14, 33), "Scan-only code: 00053", fill="black", font=ImageFont.load_default(22)
    )
    image.save(directory / "scan.png")
    sys.exit(0)


def variant(source="P03-ordinary"):
    return PdfWriter(clone_from=directory / f"{source}.pdf")


def save(name, writer):
    writer.write(directory / f"{name}.pdf")


password = variant()
password.encrypt("pb038-test", "pb038-owner", algorithm="RC4-128")
save("P05-password", password)

restricted = variant()
restricted.encrypt("", "pb038-owner", permissions_flag=UserAccessPermissions.PRINT,
                   algorithm="RC4-128")
save("P05-permissions", restricted)

signature = variant()
sig_field = signature.root_object["/AcroForm"]["/Fields"][0].get_object()
sig_field[NameObject("/FT")] = NameObject("/Sig")
sig_field[NameObject("/T")] = TextStringObject("Unsigned synthetic signature")
for key in ("/V", "/DV", "/DA"):
    sig_field.pop(NameObject(key), None)
save("P05-signature", signature)

activity = variant()
activity.root_object[NameObject("/OpenAction")] = DictionaryObject({
    NameObject("/S"): NameObject("/Named"),
    NameObject("/N"): NameObject("/NextPage"),
})
save("P05-open-action", activity)

visibility = variant("P04-controls")
for reference in visibility.pages[0]["/Annots"]:
    widget = reference.get_object()
    field = widget["/Parent"]
    if field.get("/T") == "Full name":
        widget[NameObject("/F")] = NumberObject(2 | 32)  # Hidden and NoView.
save("P05-visibility", visibility)

source = (directory / "P03-ordinary.pdf").read_bytes()
(directory / "P06-truncated.pdf").write_bytes(source[:160])
(directory / "P06-missing-xref.pdf").write_bytes(source.split(b"\nxref\n", 1)[0])
for name, size in [("below", 8 * 1024 * 1024 - 1), ("above", 8 * 1024 * 1024 + 1)]:
    # Keep xref offsets valid: put the PDF comment immediately before the xref.
    offset = source.index(b"\nxref\n") + 1
    width_increase = len(str(size)) - len(str(offset))
    padding = b"%" + b" " * (size - len(source) - width_increase - 2) + b"\n"
    tail = source[offset:].replace(f"startxref\n{offset}\n".encode(),
                                   f"startxref\n{offset + len(padding)}\n".encode())
    result = source[:offset] + padding + tail
    assert len(result) == size
    (directory / f"P06-bytes-{name}.pdf").write_bytes(result)
