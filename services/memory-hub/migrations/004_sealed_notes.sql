ALTER TABLE hub.notes ADD COLUMN sealed_body text;
ALTER TABLE hub.notes ADD CONSTRAINT sealed_body_has_no_plaintext
  CHECK (sealed_body IS NULL OR (NOT deleted AND markdown = '' AND facts = '[]'::jsonb));

CREATE TABLE hub.note_protection (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  verifier text NOT NULL
);
GRANT SELECT ON hub.note_protection TO paperbridge_hub;
