-- Only the previous Worker needs a policy lifetime. Preserve existing installations.
UPDATE service_config
SET value_json = json_insert(value_json, '$.allowanceTtlMs', 1800000),
    updated_at = unixepoch() * 1000
WHERE key = 'policy' AND json_type(value_json, '$.allowanceTtlMs') IS NULL;
