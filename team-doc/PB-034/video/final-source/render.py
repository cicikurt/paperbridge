"""Render the editable PaperBridge timeline to MP4 and synchronized English captions."""

import argparse
import json
import os
from functools import lru_cache
from pathlib import Path
import subprocess
import tempfile
import textwrap
import wave

from PIL import Image, ImageDraw, ImageFont
from imageio_ffmpeg import get_ffmpeg_exe
from launch_graphics import backdrop, launch_frame
from postproduction import export_edit_tracks


ROOT = Path(__file__).resolve().parent
BG = "#f4f5f0"
INK = "#17382e"
MUTED = "#486257"
LIGHT = "#dbefe4"
FONTS = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"


@lru_cache(maxsize=12)
def font(size, bold=False):
    configured = os.environ.get("PB_VIDEO_BOLD_FONT" if bold else "PB_VIDEO_FONT")
    candidates = [configured, str(FONTS / ("segoeuib.ttf" if bold else "segoeui.ttf")),
                  "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"]
    for candidate in filter(None, candidates):
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


def command(*args, **kwargs):
    return subprocess.run([get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y", *args],
                          check=True, **kwargs)


def stamp(seconds):
    milliseconds = round(seconds * 1000)
    hours, remainder = divmod(milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    return f"{hours:02d}:{minutes:02d}:{remainder // 1000:02d},{remainder % 1000:03d}"


def speech_length(path):
    with wave.open(str(path)) as sound:
        return sound.getnframes() / sound.getframerate()


def subtitle_cues(start, end, words, blocks=None):
    # Captions follow the narration WAV, with one or two lines per readable cue.
    if blocks is None:
        lines = textwrap.wrap(words, width=39, break_long_words=False, break_on_hyphens=False)
        blocks = ["\n".join(lines[i:i + 2]) for i in range(0, len(lines), 2)]
    weight = sum(len(block) for block in blocks)
    cursor = start
    for block in blocks:
        finish = cursor + (end - start) * len(block) / weight
        yield (cursor, finish, block)
        cursor = finish


def guide_frame(scene, width, height, time):
    picture = backdrop(width, height).copy()
    draw = ImageDraw.Draw(picture)
    draw.text((66, 66), scene["label"], font=font(19, True), fill="#a6d5b9")
    draw.text((62, 112), scene["title"], font=font(58, True), fill="#f6f9f2")

    steps = scene["steps"]
    current = max(index for index, step in enumerate(steps) if time >= step["at"])
    gutter = 24
    card_width = (width - 132 - 2 * gutter) // 3
    for index, step in enumerate(steps):
        x = 66 + index * (card_width + gutter)
        y = 263
        active = index == current
        surface = "#c9edda" if active else "#243f34"
        heading = "#122d21" if active else "#e8f3ec"
        detail = "#284d3c" if active else "#c3d7cf"
        draw.rounded_rectangle((x, y, x + card_width, y + 217), radius=20, fill=surface)
        draw.rounded_rectangle((x + 24, y + 29, x + 71, y + 34), radius=2, fill=detail)
        draw.text((x + 24, y + 68), step["heading"], font=font(31, True), fill=heading)
        lines = textwrap.fill(step["detail"], width=25)
        draw.multiline_text((x + 24, y + 122), lines, font=font(25), fill=detail, spacing=7)
    if scene.get("note"):
        draw.text((66, 540), scene["note"], font=font(23), fill="#dcece1")
    return picture


def data_paths_frame(width, height, time):
    picture = backdrop(width, height).copy()
    draw = ImageDraw.Draw(picture)
    draw.text((66, 58), "On-device matching and public lookup", font=font(44, True), fill="#f4f9f3")
    draw.text((66, 122), "Both paths use Firebase AI Logic with App Check",
              font=font(24), fill="#b8dccc")

    lanes = [
        (66, "PERSONAL DETAILS", "On this device", "Field label and saved personal details",
         "Chrome model suggests a match", "Review and approve before filling", 4.25, 13.2),
        (655, "PUBLIC FORM QUESTIONS", "In the cloud", "Only the public question you approve",
         "Gemini explains the requirement", "No saved details or form answers", 13.2, 24),
    ]
    for x, label, title, data, model, result, start, end in lanes:
        focused = start <= time < end
        draw.rounded_rectangle((x, 180, x + 559, 564), radius=22,
                               fill="#1c4237", outline="#a8e5b1" if focused else "#5e8977",
                               width=4 if focused else 2)
        draw.text((x + 29, 206), label, font=font(19, True), fill="#abd9bf")
        draw.text((x + 28, 239), title, font=font(39, True), fill="#f4f9f3")
        for y, line in [(328, data), (414, model), (500, result)]:
            draw.rounded_rectangle((x + 28, y, x + 531, y + 48), radius=9, fill="#254b3d")
            draw.text((x + 44, y + 8), line, font=font(24, y == 414), fill="#eff8f3")
            if y < 500:
                center = x + 280
                draw.line((center, y + 54, center, y + 73), width=2, fill="#a8c6b8")
                draw.polygon([(center - 5, y + 68), (center + 5, y + 68), (center, y + 76)],
                             fill="#a8c6b8")
    return picture


def device_sync_frame(width, height, comparing):
    picture = backdrop(width, height).copy()
    draw = ImageDraw.Draw(picture)
    if comparing:
        title = "What if the edits disagree?"
        detail = "Example · Both devices change the same email address"
        cards = [
            (66, 558, "Edited in Chrome", "alex.work@example.test"),
            (656, 558, "Edited on Android", "alex.home@example.test"),
        ]
        footer = "Review both versions. You decide what to keep."
    else:
        title = "Share saved records between devices"
        detail = "You approve each record before it syncs."
        cards = [
            (66, 350, "Chrome", "Saves on this device"),
            (465, 350, "Your computer", "Optional Memory Hub · Docker"),
            (864, 350, "Android", "Saves on this device"),
        ]
        footer = "Original files stay where you imported them."

    draw.text((66, 58), title, font=font(47, True), fill="#f4f9f3")
    draw.text((66, 128), detail, font=font(28), fill="#b8dccc")
    for x, card_width, heading, value in cards:
        center = x + card_width // 2
        draw.rounded_rectangle((x, 220, x + card_width, 452), radius=22,
                               fill="#1c4237", outline="#84bd9e", width=3)
        draw.text((center, 300), heading, font=font(36, True), fill="#f4f9f3", anchor="mm")
        draw.text((center, 366), value, font=font(32 if comparing else 22),
                  fill="#cdf0db", anchor="mm")
    if not comparing:
        for x in (440, 839):
            draw.text((x, 336), "↔", font=font(31, True), fill="#a8e5b1", anchor="mm")

    draw.text((width // 2, 526), footer, font=font(29, True), fill="#dcece1", anchor="mm")
    return picture


def platform_frame(width, height):
    picture = backdrop(width, height).copy()
    draw = ImageDraw.Draw(picture)
    draw.rounded_rectangle((84, 272, 248, 398), radius=14, outline="#abd9bf", width=4)
    draw.rounded_rectangle((108, 291, 224, 379), radius=5, outline="#638b77", width=3)
    draw.text((284, 256), "iPad", font=font(74, True), fill="#f4f9f3")
    draw.text((288, 351), "iPadOS · PaperBridge Web App", font=font(27), fill="#b8dccc")
    return picture


def frame(scene, width, height, time):
    motion = scene.get("motion", "status")
    if motion in ("launch-problem", "launch-title"):
        return launch_frame(scene, width, height, time, font)
    if motion == "guide":
        return guide_frame(scene, width, height, time)
    if motion == "data-paths":
        return data_paths_frame(width, height, time)
    if motion == "device-sync":
        return device_sync_frame(width, height, time >= scene["compareAt"])
    if motion == "platform-bridge":
        return platform_frame(width, height)
    stage_dark = scene.get("stageDark")
    picture = backdrop(width, height).copy() if stage_dark else Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(picture)
    if "file" in scene:
        draw.text((42, 26), scene["title"], font=font(32, True),
                  fill="#eff8f3" if stage_dark else INK)
        draw.text((width - 42, 42), scene.get("label", ""), anchor="rm",
                  font=font(16, True), fill="#b4dec5" if stage_dark else MUTED)
        return picture
    phase = 1 - (1 - min(time / 0.84, 1)) ** 3
    offset = int(28 * (1 - phase))
    if motion == "opening":
        draw.rounded_rectangle((76, 95, 118, 137), radius=11, fill=INK)
        draw.text((97, 115), "P", font=font(24, True), fill="white", anchor="mm")
        draw.text((132, 98), "PaperBridge", fill=INK, font=font(27, True))
        draw.multiline_text((73, 215 + offset), scene["title"],
                            fill=INK, font=font(55, True), spacing=9)
        draw.text((77, 401 + offset), scene["label"], fill=MUTED, font=font(25))
        cards = [
            (164, "ON YOUR DEVICE", "Saved detail", "Check where it came from."),
            (339, "FOR THE FORM", "Suggested value", "Choose whether to fill it."),
        ]
        for index, (top, label, title, detail) in enumerate(cards):
            y = top + offset
            active = index == int(time >= 5)
            fill = LIGHT if active else "#ffffff"
            draw.rounded_rectangle((830, y, 1201, y + 139), radius=19, fill=fill,
                                   outline="#cbdbcf", width=2)
            draw.text((855, y + 20), label, font=font(15, True), fill=MUTED)
            draw.text((855, y + 44), title, font=font(30, True), fill=INK)
            draw.text((855, y + 91), detail, font=font(20), fill=MUTED)
        draw.line((1016, 306 + offset, 1016, 332 + offset), fill="#55776a", width=3)
        draw.polygon([(1009, 328 + offset), (1023, 328 + offset), (1016, 336 + offset)],
                     fill="#55776a")
    elif motion == "architecture":
        draw.text((76, 92 + offset), scene["title"], fill=INK, font=font(54, True))
        draw.text((78, 172 + offset), scene["label"], fill=MUTED, font=font(25))
        gutter = 28
        card_width = (width - 152 - gutter) // 2
        for index, lane in enumerate(scene["lanes"]):
            x = 76 + index * (card_width + gutter)
            y = 251 + offset
            fill = LIGHT if index == 0 else "#ffffff"
            draw.rounded_rectangle((x, y, x + card_width, y + 257), radius=22,
                                   fill=fill, outline="#c6d9cc", width=2)
            draw.text((x + 28, y + 30), lane["mode"], fill=MUTED, font=font(19, True))
            draw.text((x + 28, y + 68), lane["title"], fill=INK, font=font(36, True))
            draw.multiline_text((x + 28, y + 136), lane["flow"], fill=INK,
                                font=font(23), spacing=10)
        draw.text((78, 558 + offset), scene["note"], fill=MUTED, font=font(23, True))
    elif motion == "closing":
        x, y = width // 2, 254 + offset
        draw.rounded_rectangle((x - 35, y - 35, x + 35, y + 35), radius=17, fill=LIGHT if stage_dark else INK)
        draw.text((x, y - 1), "P", font=font(36, True), fill=INK if stage_dark else "white", anchor="mm")
        draw.text((x, y + 90), scene["title"], font=font(65, True), fill="#eff8f3" if stage_dark else INK, anchor="mm")
        draw.text((x, y + 146), "Reuse details you’ve checked", font=font(26), fill="#b4dec5" if stage_dark else MUTED, anchor="mm")
        if scene.get("note"):
            draw.text((x, y + 205), scene["note"], font=font(22), fill="#b4dec5", anchor="mm")
        fade = scene.get("fadeOut", 0)
        if fade and time > scene["seconds"] - fade:
            opacity = min(1, (scene["seconds"] - time) / fade)
            picture = Image.blend(Image.new("RGB", picture.size, "black"), picture, opacity)
    else:
        draw.rounded_rectangle((width // 2 - 38, 225, width // 2 + 38, 301), radius=22, fill=LIGHT)
        draw.text((width // 2, 265), "…", font=font(41, True), fill=INK, anchor="mm")
        draw.text((width // 2, 366 + offset), scene["title"],
                  font=font(49, True), fill=INK, anchor="mm")
    return picture


def render_scene(scene, destination, work, canvas, *, clean=False):
    width, height, fps = canvas
    seconds = scene["seconds"]
    voice_path = ROOT / "media" / f"{scene['id']}.wav"
    lead = scene.get("voiceStart", 0.45)
    track = work / f"{scene['id']}-audio.wav"
    cues = []
    if "voice" in scene:
        if not voice_path.is_file():
            raise FileNotFoundError(f"Missing narration: {voice_path}")
        spoken = speech_length(voice_path)
        if lead + spoken + 0.18 > seconds:
            raise ValueError(f"Scene {scene['id']} speech needs {lead + spoken + 0.18:.2f}s, has {seconds}s")
        delay = round(lead * 1000)
        command("-i", str(voice_path), "-af", f"adelay={delay}:all=1,apad",
                "-t", str(seconds), "-ar", "48000", "-ac", "2", str(track))
        cues = scene.get("timedCaptions")
        if cues is None:
            cues = list(subtitle_cues(lead, min(seconds, lead + spoken + 0.14),
                                      scene["voice"], scene.get("captions")))
    else:
        command("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                "-t", str(seconds), str(track))
    frames = round(seconds * fps)
    audio = ["-an"] if clean else ["-map", "1:a", "-c:a", "aac", "-b:a", "128k"]
    encode = ["-map", "0:v", *audio, "-t", str(seconds),
              "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
              "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "1", str(destination)]
    if "file" in scene:
        source = ROOT / scene["file"]
        if not source.is_file():
            raise FileNotFoundError(f"Missing verified clip: {source}")
        top = work / f"{scene['id']}-frame.png"
        frame(scene, width, height, seconds).save(top)
        start = str(scene.get("clipStart", 0))
        take = str(scene.get("clipSeconds", seconds))
        crop = ""
        if "crop" in scene:
            crop = "crop=" + ":".join(str(value) for value in scene["crop"]) + ","
        highlights = ""
        for x, y, w, h, *fill in scene.get("redactions", []):
            color = fill[0] if fill else "0x303638"
            highlights += f"drawbox=x={x}:y={y}:w={w}:h={h}:color={color}:t=fill,"
        for highlight in [] if clean else scene.get("highlights", []):
            x, y, w, h = highlight["box"]
            start_at, end_at = highlight["time"]
            stroke = highlight.get("stroke", 5)
            highlights += (f"drawbox=x={x}:y={y}:w={w}:h={h}:color=0x006EDB:t={stroke}:"
                           f"enable='between(t,{start_at},{end_at})',")
        # Time overlays after holding the last frame so their end times still apply.
        stage_height = scene.get("stageHeight", height - 170)
        stage = (f"[2:v]trim=duration={take},setpts=PTS-STARTPTS,{crop}fps={fps},"
                 f"tpad=stop_mode=clone:stop_duration={seconds},{highlights}"
                 f"scale={width - 68}:{stage_height}:force_original_aspect_ratio=decrease[shot];"
                 f"[0:v][shot]overlay=(W-w)/2:74:shortest=1[v]")
        encode[1] = "[v]"
        command("-threads", "1", "-loop", "1", "-framerate", str(fps), "-i", str(top),
                "-i", str(track), "-threads", "1", "-ss", start, "-i", str(source),
                "-filter_complex_threads", "1", "-filter_complex", stage, *encode)
    else:
        # Stream frames into the encoder instead of storing an image sequence.
        args = [get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y",
                "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{width}x{height}",
                "-framerate", str(fps), "-i", "pipe:0", "-i", str(track), *encode]
        with subprocess.Popen(args, stdin=subprocess.PIPE) as render:
            for index in range(frames):
                render.stdin.write(frame(scene, width, height, index / fps).tobytes())
            render.stdin.close()
            if render.wait():
                raise RuntimeError(f"Failed to render scene {scene['id']}")
    return cues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--timeline", type=Path, default=ROOT / "timeline.json")
    parser.add_argument("--output", type=Path, default=ROOT / "PaperBridge-review.mp4")
    parser.add_argument("--clean", action="store_true",
                        help="Export muted picture with no added highlights or burned-in captions.")
    parser.add_argument("--edit-tracks", action="store_true",
                        help="Also export aligned narration, markers and Premiere XML beside the clean picture.")
    options = parser.parse_args()
    if options.edit_tracks and not options.clean:
        parser.error("--edit-tracks requires --clean")
    timeline = json.loads(options.timeline.read_text(encoding="utf-8-sig"))
    canvas = (timeline["width"], timeline["height"], timeline["fps"])
    seconds = sum(scene["seconds"] for scene in timeline["scenes"])
    if seconds > 180:
        raise ValueError(f"Demo is {seconds}s; target at most 180s")
    output = options.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    captions = output.with_suffix(".en.srt")
    segments = []
    cues = []
    elapsed = 0
    with tempfile.TemporaryDirectory(prefix="pb-render-", dir=output.parent) as directory:
        work = Path(directory)
        for scene in timeline["scenes"]:
            destination = work / f"{scene['id']}.mp4"
            scene_cues = render_scene(scene, destination, work, canvas, clean=options.clean)
            cues.extend((elapsed + start, elapsed + end, text) for start, end, text in scene_cues)
            segments.append(f"file '{destination.name}'")
            elapsed += scene["seconds"]
            print(f"Rendered {scene['id']} ({elapsed:g}/{seconds:g}s)", flush=True)
        listing = work / "segments.txt"
        listing.write_text("\n".join(segments) + "\n", encoding="utf-8")
        captions.write_text("\n\n".join(f"{index}\n{stamp(start)} --> {stamp(end)}\n{text}"
                                      for index, (start, end, text) in enumerate(cues, 1)) + "\n",
                            encoding="utf-8")
        if options.clean:
            command("-f", "concat", "-safe", "1", "-i", str(listing),
                    "-c", "copy", "-movflags", "+faststart", str(output))
            if options.edit_tracks:
                export_edit_tracks(timeline, work, output)
            print(f"{output} · {seconds:g}s")
            return
        if cues:
            (work / "captions.srt").write_bytes(captions.read_bytes())
        else:
            command("-f", "concat", "-safe", "1", "-i", str(listing),
                    "-c", "copy", "-movflags", "+faststart", str(output))
            print(f"{output} · {seconds:g}s")
            return
        joined = work / "joined.mp4"
        command("-f", "concat", "-safe", "1", "-i", str(listing), "-c", "copy", str(joined))
        subtitle_style = ("FontName=Arial,FontSize=15,PrimaryColour=&H00FFFFFF,"
                          "OutlineColour=&H00283125,BorderStyle=3,Outline=3,Shadow=0,MarginV=13")
        opening_music = timeline.get("openingMusic")
        music_input = ["-i", str((ROOT / opening_music).resolve())] if opening_music else []
        audio = [
            "-filter_complex", "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[mix]",
            "-map", "0:v:0", "-map", "[mix]", "-c:a", "aac", "-b:a", "160k",
        ] if music_input else ["-c:a", "copy"]
        command("-threads", "1", "-i", str(joined), *music_input, "-filter_threads", "1",
                "-vf", f"subtitles=captions.srt:force_style='{subtitle_style}'",
                "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-crf", "22", "-threads", "1",
                *audio, "-movflags", "+faststart", str(output), cwd=work)
    print(f"{output} · {seconds:g}s")


if __name__ == "__main__":
    main()
