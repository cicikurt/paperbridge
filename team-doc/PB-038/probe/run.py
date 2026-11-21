import argparse
import json
import subprocess
from pathlib import Path


parser = argparse.ArgumentParser()
parser.add_argument("--adb", required=True)
parser.add_argument("--serial", required=True)
parser.add_argument("--engine", choices=("framework", "pdfbox"), required=True)
parser.add_argument("directory", type=Path)
args = parser.parse_args()
package = f"com.paperbridge.pb038.{args.engine}"
runner = "FrameworkProbe" if args.engine == "framework" else "PdfBoxProbe"
adb = [args.adb, "-s", args.serial]
directory = args.directory / args.serial / args.engine
directory.mkdir(parents=True, exist_ok=True)

subprocess.run(adb + ["install", "-r", str(args.directory / f"{args.engine}.apk")], check=True)
run = subprocess.check_output(adb + ["shell", "am", "instrument", "-w", "-r",
                                    f"{package}/com.paperbridge.pb038.{runner}"], timeout=180)
(directory / "instrumentation.txt").write_bytes(run)
print(run.decode("utf-8", errors="replace"))
if b"PB-038 probe completed." not in run:
    raise SystemExit("Instrumentation did not finish")


def get_file(name):
    data = subprocess.check_output(adb + ["exec-out", "run-as", package, "cat", f"files/{name}"])
    (directory / name).write_bytes(data)
    return data


result = get_file("results.jsonl")
for row in map(json.loads, result.splitlines()):
    if "pdf" in row.get("result", {}):
        get_file(row["result"]["pdf"])
print(directory)
