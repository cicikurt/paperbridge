import hashlib
import json
import sys
from pathlib import Path

from pypdf import PdfReader


def sha256(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def read_form(file):
    reader = PdfReader(file)
    fields = reader.get_fields()
    values = {name: str(field.get("/V", "")) for name, field in fields.items()}
    widgets = []
    for page_number, page in enumerate(reader.pages, 1):
        for reference in page.get("/Annots", []):
            widget = reference.get_object()
            if widget.get("/Subtype") != "/Widget":
                continue
            parent = widget.get("/Parent", widget).get_object()
            appearance = widget.get("/AP", {}).get("/N")
            appearance = appearance.get_object() if appearance is not None else None
            appearance_hash = None
            if hasattr(appearance, "get_data"):
                content = appearance.get_data()
                appearance_names = ["stream"] if content else []
                appearance_hash = hashlib.sha256(content).hexdigest()
            else:
                appearance_names = sorted(appearance.keys()) if appearance else []
            widgets.append({"name": str(parent["/T"]), "page": page_number,
                            "value": str(widget.get("/V", parent.get("/V", ""))),
                            "appearance": appearance_names, "appearanceSha256": appearance_hash,
                            "state": str(widget.get("/AS", ""))})
    return values, widgets


edits = {
    "name": ("P03-ordinary", "Full name", "Avery After"),
    "code": ("P03-ordinary", "Student code", "00073"),
    "multiline": ("P04-controls", "Notes", "First line\nSecond line"),
    "dropdown": ("P04-controls", "Program", "ENG"),
    "checkbox": ("P04-controls", "Consent", "/Yes"),
    "radio": ("P04-controls", "Attendance", "/1"),
    "repeated": ("P04-controls", "Student code", "00073"),
    "long": ("P04-controls", "Full name", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"),
    "glyph": ("P04-controls", "Full name", "Avery 漢 ☃"),
}

fixtures = Path(sys.argv[1])
for file in sorted(fixtures.glob("*.pdf")):
    print(json.dumps({"fixture": file.name, "sha256": sha256(file), "bytes": file.stat().st_size}))

for directory in map(Path, sys.argv[2:]):
    observations = {}
    if (directory / "results.jsonl").is_file():
        observations = {row.get("step"): row for row in map(json.loads, (directory / "results.jsonl").read_bytes().splitlines())
                        if row.get("step") in edits}
    for name, (fixture, field, value) in edits.items():
        file = directory / f"{name}.pdf"
        if not file.exists():
            if name in observations:
                print(json.dumps({"engine": directory.name, "edit": name, "error": observations[name].get("error")}))
            continue
        expected, source_widgets = read_form(fixtures / f"{fixture}.pdf")
        expected[field] = value
        actual, widgets = read_form(file)
        shape = [(widget["page"], widget["name"]) for widget in widgets]
        fields_match = actual == expected
        widget_values_match = all(widget["value"] == expected.get(widget["name"]) for widget in widgets)
        widget_layout_match = shape == [(widget["page"], widget["name"]) for widget in source_widgets]
        updated = [widget for widget in widgets if widget["name"] == field]
        if widget_layout_match:
            for old, new in zip(source_widgets, widgets):
                if new["name"] == field:
                    new["appearanceChanged"] = (new["appearanceSha256"], new["state"]) != (
                        old["appearanceSha256"], old["state"])
        appearance_objects_present = bool(updated) and all(widget["appearance"] for widget in updated)
        print(json.dumps({"engine": directory.name, "edit": name, "expected": value,
                          "actual": actual.get(field), "fieldsMatch": fields_match,
                          "widgetValuesMatch": widget_values_match, "widgetLayoutMatch": widget_layout_match,
                          "appearanceObjectsPresent": appearance_objects_present,
                          "widgets": updated, "sha256": sha256(file)}))
