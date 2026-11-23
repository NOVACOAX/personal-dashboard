# pd_native

The phone app's Android code: `pd/usage` (UsageStatsManager screen time) and `pd/health` (Health Connect). It is a
local plugin rather than code in `MainActivity` so the WorkManager background engine registers the channels too.
