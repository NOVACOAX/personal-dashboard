-- YouTube watches that are the account holder's are now marked owner 'mine' (server/insights/watching.ts).
-- Every owner stored before this was the account holder's, so all of them move over.
UPDATE "event" SET "data" = jsonb_set("data", '{owner}', '"mine"')
WHERE "source" = 'youtube' AND "data"->>'owner' IS NOT NULL AND "data"->>'owner' <> 'mine';
