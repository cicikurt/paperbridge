#!/bin/sh
(
set -eu

PB_MIGRATE_PASSWORD="$(cat /run/secrets/pb_migrate_password)"
PB_HUB_PASSWORD="$(cat /run/secrets/pb_hub_password)"
cr="$(printf '\r')"
PB_MIGRATE_PASSWORD="${PB_MIGRATE_PASSWORD%"$cr"}"
PB_HUB_PASSWORD="${PB_HUB_PASSWORD%"$cr"}"
test -n "$PB_MIGRATE_PASSWORD"
test -n "$PB_HUB_PASSWORD"
export PB_MIGRATE_PASSWORD PB_HUB_PASSWORD

psql --no-psqlrc --quiet --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 <<'SQL'
\getenv db_name POSTGRES_DB
\getenv migrate_password PB_MIGRATE_PASSWORD
\getenv hub_password PB_HUB_PASSWORD
BEGIN;
CREATE ROLE paperbridge_migrate LOGIN PASSWORD :'migrate_password';
CREATE ROLE paperbridge_hub LOGIN PASSWORD :'hub_password';
REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db_name" TO paperbridge_migrate, paperbridge_hub;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA hub AUTHORIZATION paperbridge_migrate;
GRANT USAGE ON SCHEMA hub TO paperbridge_hub;
COMMIT;
SQL
)
