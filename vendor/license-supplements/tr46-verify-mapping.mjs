// Reproduce the pinned tr46 0.0.3 generator. Inputs are local; no network or writes.
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";
import console from "node:console";

const expectedSource =
  "5e9f5929130b713e698162ac5b60a99ccfb831606686b1c50777cd920b55dee2";
const expectedMapping =
  "b6b39724dca9011113a08d9d6910204062b58169e98952acdfbd19bf2c31bbff";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const [sourcePath, mappingPath] = process.argv.slice(2);
if (!sourcePath || !mappingPath || process.argv.length !== 4) {
  throw new Error(
    "Usage: node tr46-verify-mapping.mjs <IdnaMappingTable-8.0.0.txt> <installed lib/mappingTable.json>",
  );
}
for (const path of [sourcePath, mappingPath]) {
  const info = await stat(path);
  if (!info.isFile() || info.size > 2_000_000)
    throw new Error("Input must be a file below 2 MB");
}
const source = await readFile(sourcePath);
const installed = await readFile(mappingPath);
if (hash(source) !== expectedSource)
  throw new Error("Historical Unicode source hash differs");
if (hash(installed) !== expectedMapping)
  throw new Error("Published tr46 mapping hash differs");
const rows = [];
for (const line of source.toString("utf8").split("\n")) {
  const cells = line
    .split("#")[0]
    .split(";")
    .map((cell) => cell.trim());
  if (cells.length === 1) continue;
  const range = cells[0].split("..");
  cells[0] = [parseInt(range[0], 16), parseInt(range[1] || range[0], 16)];
  if (cells[2] !== undefined) {
    let mapping = cells[2].split(" ");
    if (mapping[0] === "") mapping = [];
    cells[2] = mapping.map((point) => parseInt(point, 16));
  }
  rows.push(cells);
}
const generated = Buffer.from(JSON.stringify(rows));
if (!generated.equals(installed))
  throw new Error("Generator output does not match installed mapping");
console.log(
  JSON.stringify({
    exactMatch: true,
    rows: rows.length,
    bytes: generated.length,
    sha256: hash(generated),
  }),
);
