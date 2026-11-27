"""Export PaperBridge editing tracks and regenerate Premiere media links."""

import argparse
import csv
import json
from pathlib import Path
import wave
from xml.etree import ElementTree as xml


def scene_ranges(timeline):
    start = 0
    for scene in timeline["scenes"]:
        end = start + scene["seconds"]
        yield scene, start, end
        start = end


def markers(timeline):
    for scene, start, end in scene_ranges(timeline):
        yield scene["id"], "scene", scene["title"].replace("\n", " "), start, end, ("",) * 4
        for index, highlight in enumerate(scene.get("highlights", []), 1):
            begin, finish = highlight["time"]
            label = highlight.get("label", f"Highlight {index}")
            yield scene["id"], "highlight", label, start + begin, start + finish, highlight["box"]


def elements(parent, **fields):
    for name, value in fields.items():
        xml.SubElement(parent, name).text = str(value)


def add_rate(parent, fps):
    elements(xml.SubElement(parent, "rate"), ntsc="FALSE", timebase=fps)


def write_premiere(timeline, picture, narration, output):
    fps = timeline["fps"]
    duration = round(sum(scene["seconds"] for scene in timeline["scenes"]) * fps)
    root = xml.Element("xmeml", version="5")
    sequence = xml.SubElement(root, "sequence", id="paperbridge-review")
    elements(sequence, name="PaperBridge editable review", duration=duration)
    add_rate(sequence, fps)
    elements(xml.SubElement(sequence, "timecode"),
             string="00:00:00:00", frame=0, displayformat="NDF")
    add_rate(sequence.find("timecode"), fps)
    media = xml.SubElement(sequence, "media")

    for kind, path in (("video", picture), ("audio", narration)):
        stream = xml.SubElement(media, kind)
        settings = ({"width": timeline["width"], "height": timeline["height"],
                     "anamorphic": "FALSE", "pixelaspectratio": "square",
                     "fielddominance": "none"} if kind == "video"
                    else {"depth": 16, "samplerate": 48000})
        elements(xml.SubElement(xml.SubElement(stream, "format"), "samplecharacteristics"),
                 **settings)
        track = xml.SubElement(stream, "track")
        for index, (scene, start, end) in enumerate(scene_ranges(timeline)):
            first = round(start * fps)
            last = round(end * fps)
            clip = xml.SubElement(track, "clipitem", id=f"{kind}-clip-{index + 1}")
            elements(clip, name=scene["title"].replace("\n", " "), enabled="TRUE",
                     duration=duration, start=first, end=last, **{"in": first, "out": last})
            add_rate(clip, fps)
            file = xml.SubElement(clip, "file", id=f"{kind}-master")
            if index == 0:
                uri = path.resolve(strict=True).as_uri().replace("file:///", "file://localhost/", 1)
                elements(file, name=path.name, pathurl=uri, duration=duration)
                add_rate(file, fps)
                source = xml.SubElement(xml.SubElement(file, "media"), kind)
                elements(xml.SubElement(source, "samplecharacteristics"), **settings)
                if kind == "audio":
                    elements(source, channelcount=2)
            elements(xml.SubElement(clip, "sourcetrack"), mediatype=kind, trackindex=1)
        elements(track, enabled="TRUE", locked="FALSE")

    for scene_id, kind, label, start, end, _ in markers(timeline):
        elements(xml.SubElement(sequence, "marker"), name=label,
                 comment=f"{scene_id} {kind}", **{"in": round(start * fps), "out": round(end * fps)})
    xml.indent(root)
    output.write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n' +
                       xml.tostring(root, encoding="utf-8") + b"\n")


def export_edit_tracks(timeline, work, picture):
    narration = picture.with_name("PaperBridge-narration.wav")
    with wave.open(str(narration), "wb") as master:
        master.setparams((2, 2, 48000, 0, "NONE", "not compressed"))
        for scene, _, _ in scene_ranges(timeline):
            with wave.open(str(work / f"{scene['id']}-audio.wav"), "rb") as take:
                if (take.getnchannels(), take.getsampwidth(), take.getframerate()) != (2, 2, 48000):
                    raise ValueError(f"Unexpected PCM format in {scene['id']}")
                master.writeframes(take.readframes(take.getnframes()))

    fps = timeline["fps"]
    with picture.with_name("PaperBridge-markers.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["scene", "kind", "label", "start_sec", "end_sec", "start_frame", "end_frame",
                         "x", "y", "width", "height"])
        for scene_id, kind, label, start, end, box in markers(timeline):
            writer.writerow([scene_id, kind, label, f"{start:.3f}", f"{end:.3f}",
                             round(start * fps), round(end * fps), *box])
    voice_lines = []
    for scene, start, end in scene_ranges(timeline):
        if scene.get("voice"):
            voice_lines.append(f"{scene['id']} | {start + scene.get('voiceStart', 0.45):.2f}s–{end:g}s\n"
                               f"{scene['voice']}")
    picture.with_name("PaperBridge-voice-script.txt").write_text(
        "\n\n".join(voice_lines) + "\n", encoding="utf-8"
    )
    write_premiere(timeline, picture, narration, picture.with_name("PaperBridge-Premiere.xml"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("timeline", type=Path)
    parser.add_argument("picture", type=Path)
    parser.add_argument("narration", type=Path)
    parser.add_argument("xml", type=Path)
    args = parser.parse_args()
    data = json.loads(args.timeline.read_text(encoding="utf-8-sig"))
    write_premiere(data, args.picture, args.narration, args.xml)
