"""Extract the two AI success scenes from the verified Chrome v4 recording."""

import argparse
from hashlib import file_digest
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from imageio_ffmpeg import get_ffmpeg_exe


# Source and timecodes are recorded in ../VALIDATION-2026-11-22.md.
SOURCE_SHA256 = "77b7dc8cd0c6682dd5de69cebae31892235b4e3f7c14621e432d2f0ee64150de"
TAKES = (
    ("PB-005-on-device.mp4", 0, 84),
    ("PB-007-public-enrollment.mp4", 84, 29),
)


def prepare_takes(source: Path, output: Path) -> None:
    with source.open("rb") as recording:
        if file_digest(recording, "sha256").hexdigest() != SOURCE_SHA256:
            raise ValueError(
                "Recording does not match the verified 2:03 Chrome v4 source. "
                "Check the filename and SHA-256 in VALIDATION-2026-11-22.md."
            )

    if output.exists():
        raise FileExistsError(f"Output already exists: {output}")
    ffmpeg = get_ffmpeg_exe()
    with TemporaryDirectory(prefix="pb-chrome-v4-", dir=output.parent) as temporary:
        clips = Path(temporary) / "clips"
        clips.mkdir()

        for filename, start, duration in TAKES:
            # Re-encode for frame-accurate cuts. Retain the full capture,
            # existing burned-in captions, and the original audio if present.
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin",
                    "-ss", str(start), "-i", str(source), "-t", str(duration),
                    "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1",
                    "-map_chapters", "-1", "-c:v", "libx264", "-preset", "fast",
                    "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "aac",
                    "-b:a", "160k", "-movflags", "+faststart", str(clips / filename),
                ],
                check=True,
            )

        clips.rename(output)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="PaperBridge-Chrome-v4-demo.mp4")
    parser.add_argument("output", type=Path, help="New directory for the two MP4 clips")
    args = parser.parse_args()
    try:
        prepare_takes(args.source.resolve(), args.output.resolve())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
