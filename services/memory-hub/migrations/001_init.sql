CREATE TABLE hub.hub_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    vault_epoch bigint NOT NULL DEFAULT 0 CHECK (vault_epoch >= 0),
    last_change_seq bigint NOT NULL DEFAULT 0 CHECK (last_change_seq >= 0)
);
INSERT INTO hub.hub_state DEFAULT VALUES;

CREATE TABLE hub.devices (
    device_id varchar(128) PRIMARY KEY CHECK (device_id <> ''),
    display_name varchar(128) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);

CREATE TABLE hub.notes (
    note_id varchar(128) PRIMARY KEY CHECK (note_id <> ''),
    revision bigint NOT NULL CHECK (revision >= 1),
    deleted boolean NOT NULL,
    markdown text NOT NULL CHECK (char_length(markdown) <= 100000),
    facts jsonb NOT NULL CHECK (jsonb_typeof(facts) = 'array'),
    updated_by varchar(128) NOT NULL REFERENCES hub.devices(device_id),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (NOT deleted OR (markdown = '' AND facts = '[]'::jsonb))
);

CREATE TABLE hub.receipts (
    op_id varchar(128) PRIMARY KEY CHECK (op_id <> ''),
    device_id varchar(128) NOT NULL REFERENCES hub.devices(device_id),
    vault_epoch bigint NOT NULL CHECK (vault_epoch >= 0),
    request_digest text NOT NULL,
    result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hub.change_log (
    change_seq bigint PRIMARY KEY CHECK (change_seq >= 1),
    vault_epoch bigint NOT NULL CHECK (vault_epoch >= 0),
    note_id varchar(128) NOT NULL REFERENCES hub.notes(note_id),
    note_revision bigint NOT NULL CHECK (note_revision >= 1),
    change_type text NOT NULL CHECK (change_type IN ('upsert', 'delete')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (vault_epoch, note_id, note_revision)
);
CREATE INDEX change_log_epoch_seq_idx ON hub.change_log (vault_epoch, change_seq);

CREATE TABLE hub.conflicts (
    conflict_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    op_id varchar(128) NOT NULL UNIQUE REFERENCES hub.receipts(op_id),
    device_id varchar(128) NOT NULL REFERENCES hub.devices(device_id),
    vault_epoch bigint NOT NULL CHECK (vault_epoch >= 0),
    note_id varchar(128) NOT NULL REFERENCES hub.notes(note_id),
    base_revision bigint NOT NULL CHECK (base_revision >= 0),
    current_revision bigint NOT NULL CHECK (current_revision >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz
);
CREATE INDEX conflicts_open_note_idx ON hub.conflicts (note_id) WHERE resolved_at IS NULL;

GRANT SELECT ON hub.schema_migrations TO paperbridge_hub;
