import type { Fact } from "@paperbridge/contracts";

export interface ExtractedExisting {
  noteId: string;
  fact: Fact;
  shared: boolean;
}

export interface ExtractedConflict {
  key: Fact["key"];
  existing: ExtractedExisting[];
  incoming: Fact[];
}

export interface ExtractedChoice {
  key: Fact["key"];
  factId: string;
  revision: string;
}

export interface ExtractedSaveResult {
  saved: number;
  conflicts: ExtractedConflict[];
}

export function extractionRevision(existing: ExtractedExisting[]) {
  return JSON.stringify(
    existing
      .map(({ noteId, fact, shared }) =>
        JSON.stringify([noteId, fact, shared]),
      )
      .sort(),
  );
}
