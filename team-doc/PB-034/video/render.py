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


def subtitle_cues(start, end, words):
    # Captions follow the narration WAV, with one or two lines per readable cue.
    lines = textwrap.wrap(words, width=39, break_long_words=False, break_on_hyphens=False)
    blocks = ["\n".join(lines[i:i + 2]) for i in range(0, len(lines), 2)]
    weight = sum(len(block) for block in blocks)
    cursor = start
    for block in blocks:
        finish = cursor + (end - start) * len(block) / weight
        yield (cursor, finish, block)
        cursor = finish


def frame(scene, width, height, time):
    picture = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(picture)
    if "file" in scene:
        draw.text((42, 28), scene["title"], font=font(30, True), fill=INK)
        draw.text((width - 42, 42), scene.get("label", ""), anchor="rm", font=font(16, True), fill=MUTED)
        return picture
    phase = 1 - (1 - min(time / 0.84, 1)) ** 3
    offset = int(28 * (1 - phase))
    motion = scene.get("motion", "status")
    if motion == "opening":
        draw.text((90, 193 + offset), scene["title"], fill=INK, font=font(72, True), spacing=3)
        for index, (left, top, fill) in enumerate([(913, 178, LIGHT), (830, 252, "#ffffff")]):
            start_x = left + offset * (2 - index)
            shadow = (start_x + 7, top + 9, start_x + 260, top + 177)
            draw.rounded_rectangle(shadow, radius=24, fill="#d4ddd4")
            draw.rounded_rectangle((start_x, top, start_x + 253, top + 168),
                                   radius=24, fill=fill, outline="#cbdbcf", width=2)
            for line, extent in enumerate((117, 159, 95)):
                y = top + 42 + line * 28
                draw.rounded_rectangle((start_x + 28, y, start_x + 28 + extent, y + 8),
                                       radius=4, fill=("#7ca791" if index == 0 else "#a9bdb1"))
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
        draw.rounded_rectangle((x - 35, y - 35, x + 35, y + 35), radius=17, fill=INK)
        draw.text((x, y - 1), "P", font=font(36, True), fill="white", anchor="mm")
        draw.text((x, y + 90), scene["title"], font=font(65, True), fill=INK, anchor="mm")
        draw.text((x, y + 146), "Reuse facts you’ve checked", font=font(26), fill=MUTED, anchor="mm")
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
        cues = list(subtitle_cues(lead, min(seconds, lead + spoken + 0.14), scene["voice"]))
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
        for highlight in [] if clean else scene.get("highlights", []):
            x, y, w, h = highlight["box"]
            start_at, end_at = highlight["time"]
            highlights += (f"drawbox=x={x}:y={y}:w={w}:h={h}:color=0x006EDB:t=5:"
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
        command("-threads", "1", "-i", str(joined), "-filter_threads", "1",
                "-vf", f"subtitles=captions.srt:force_style='{subtitle_style}'",
                "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-crf", "22", "-threads", "1",
                "-c:a", "copy", "-movflags", "+faststart", str(output), cwd=work)
    print(f"{output} · {seconds:g}s")


if __name__ == "__main__":
    main()
