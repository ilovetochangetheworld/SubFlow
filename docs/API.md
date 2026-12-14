# SubFlow HTTP API · beta

Same-origin JSON. POST requires the exact configured Origin and Content-Type: application/json. The login endpoint returns an HttpOnly SameSite=Strict cookie for up to 8 hours; it is Secure on HTTPS. Cookies and tokens must never appear in logs. Error bodies use `{error:string}`; typical statuses: 400 validation/failed import, 401 unauthorized, 403 origin mismatch, 404 unknown path/token, 405 wrong method, 429 rate limit, 500 redacted internal error.

|Method|Path|Body / result|
|---|---|---|
|GET|/api/session|{authenticated,remoteEnabled}; public|
|GET|/api/demo|{input}; synthetic subscription, public|
|GET|/api/templates|Template name → ordered preset strings; public|
|POST|/api/login|{password} → session metadata|
|POST|/api/logout|{} → session metadata; clears session|
|GET|/api/state|Workspace projection; requires login, as do all subsequent /api/* endpoints|
|POST|/api/convert|{input,settings?} → temporary projection with the active workspace catalog. No network or persistence.|
|POST|/api/export|{} for saved configuration, or {input,settings?,catalogRevision?} for temporary data → {yaml}. Contains credentials.|
|POST|/api/sources|{name,kind:"local" or "remote",input,refreshMinutes?} → updated workspace. Remote input must be an approved HTTPS URL.|
|POST|/api/sources/:id/refresh|{} → updated workspace; remote only. A 400 can record failure status without changing prior nodes.|
|POST|/api/sources/:id/schedule|{minutes:0 or 60 or 360 or 1440} → updated workspace; remote only. 0 disables automatic refresh.|
|POST|/api/sources/:id/toggle|{} → updated workspace|
|POST|/api/sources/:id/remove|{} → updated workspace|
|POST|/api/settings|Entire Settings object → updated workspace|
|POST|/api/rule-catalog|{revision,enabled,rules} → updated workspace. Replaces all catalog rules and increments revision; initial revision is 0.|
|POST|/api/publications|{name} → {url}; one-time response. Refetch state for ID.|
|POST|/api/publications/:id/rotate|{} → {url}; old URL invalidated.|
|POST|/api/publications/:id/remove|{} → updated workspace.|
|GET|/s/:token|Bearer access, no cookie required. Returns live application/yaml download; no caching.|

Settings: `{filter:string,prefix:string,group:string,template:"balanced"|"global"|"direct",rules:Rule[]}`. Default group Proxy. Rule object: `{type:"DOMAIN"|"DOMAIN-SUFFIX"|"DOMAIN-KEYWORD"|"IP-CIDR",value:string,target:"DIRECT"|"REJECT"|"PROXY"}`. Up to 200 custom rules. The filter searches the original display label or upstream hostname (case-insensitive substring). Ordered manual rules precede the ordered, enabled administrator catalog, then the preset. Catalog cap is 200 separate entries; duplicate match keys are rejected, enable requires at least one rule. A stale revision or invalid candidate leaves the last good catalog intact. Temporary convert returns the catalog revision used; send it as catalogRevision to temporary export to prevent stale preview/download mismatch. For saved parameters, stale or concurrent updates should be followed by a fresh workspace read. The write transaction checks revision against the service-side snapshot; the API does not supply optimistic client drafts.

Workspace projection: source and publication summaries (ID, name, timestamp, node count; sources also carry kind and enabled; remote summaries carry refreshMinutes, lastAttemptAt, refreshStatus (never, ok, error), and nextRefreshAt (null when paused/off)), settings, ruleCatalog (revision, enabled, updatedAt, rules), masked node summaries (name, server placeholder, port, network, TLS flag, sourceId), warnings, masked YAML, count and duplicateCount. Never use masked YAML as an operational export. Human-entered labels, filters and rules can still contain sensitive text; do not put secrets in them. POST bodies should not be persisted by middleware. Data updates are accepted atomically; updates leaving an existing publication with no usable nodes are refused.

Input: one vmess://Base64(JSON) URI per line or Base64-encoded list. Classic VMess JSON v2; TCP, WebSocket, and gRPC with a simple service name in path; optional TLS, distinct SNI and WebSocket Host, selected ALPN/fingerprints. Unsupported extension fields and transports are rejected with a line diagnostic. YAML import, provider scripts, remote rule feeds, catalog rollback and anonymous administration are not provided. Scheduling is single-instance, with a 30-second poll and bounded serial attempts; remote network safety is identical to manual refresh.
