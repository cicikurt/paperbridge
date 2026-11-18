GRANT SELECT, UPDATE ON hub.hub_state TO paperbridge_hub;
GRANT SELECT, INSERT, UPDATE ON hub.notes TO paperbridge_hub;
GRANT SELECT, INSERT ON hub.receipts, hub.change_log, hub.conflicts TO paperbridge_hub;
GRANT USAGE ON SEQUENCE hub.conflicts_conflict_id_seq TO paperbridge_hub;
GRANT UPDATE (device_id) ON hub.devices, hub.device_credentials TO paperbridge_hub;
