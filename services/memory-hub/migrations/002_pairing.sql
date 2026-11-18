CREATE TABLE hub.pairing_codes (
    code_digest varchar(64) PRIMARY KEY CHECK (code_digest ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes')
);

CREATE TABLE hub.device_credentials (
    device_id varchar(128) PRIMARY KEY REFERENCES hub.devices(device_id),
    token_digest varchar(64) NOT NULL UNIQUE CHECK (token_digest ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT (statement_timestamp() + interval '30 days'),
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days')
);

GRANT SELECT, UPDATE (consumed_at) ON hub.pairing_codes TO paperbridge_hub;
GRANT SELECT, INSERT ON hub.device_credentials TO paperbridge_hub;
GRANT SELECT, INSERT ON hub.devices TO paperbridge_hub;
