# Guide: read-only look at Cloud Run and Upstash

Nothing here changes anything. Do not paste secret values; paste names only. Commands are my best knowledge of the gcloud syntax and have not been run against your project; if a flag errors, send me the error text.

## A. Find who owns the n8n project
The n8n URL is `n8n-67295956827.africa-south1.run.app`, so the project NUMBER is 67295956827. Your current gcloud account does not see it, so it belongs to another Google account (or an organisation you are not in).
1. In the browser, open https://console.cloud.google.com/run?project=67295956827 while signed in to each Google account you use (check the work account too). The account that shows the service "n8n" is the owner. If none does, ask whoever set it up.
2. In that account, note the project ID (a name such as `something-123456`, not the number).

## B. Cloud Run: what to read (console is fine; gcloud below)
Console: Cloud Run -> n8n -> Revisions/Containers tab. Or, signed in with `gcloud auth login`:
```
gcloud projects list --filter="projectNumber=67295956827"
gcloud run services describe n8n --region africa-south1 --project PROJECT_ID \
  --format="yaml(spec.template.metadata.annotations,spec.template.spec.containerConcurrency,spec.template.spec.timeoutSeconds,spec.template.spec.containers[0].resources,spec.template.spec.volumes,spec.template.spec.containers[0].volumeMounts)"
gcloud run services describe n8n --region africa-south1 --project PROJECT_ID \
  --format="value(spec.template.spec.containers[0].env[].name)"
```
The last command prints only variable NAMES. For `NODE_ENV` and `N8N_FORMDATA_FILE_SIZE_MAX` look in the console (Containers -> Variables) and send only those two values if present. Never send API keys, tokens, `N8N_ENCRYPTION_KEY`, or database URLs.

Send me: memory limit, CPU limit, concurrency, max-instances and min-instances (in the annotations: `autoscaling.knative.dev/maxScale`, `minScale`), request timeout, CPU allocation (annotation `run.googleapis.com/cpu-throttling`: "false" = always allocated), any volumes (a mounted bucket or disk means `/tmp` may not be RAM), and whether `NODE_ENV=production`.

## What each answer means
| Answer | Meaning for audio |
|---|---|
| No volume mounted | `/tmp` is the in-memory filesystem: leaked upload files use RAM. Keep body limits and a memory cap; orphans clear on restart. |
| cpu-throttling true (default) | CPU is limited between requests, so n8n's 15-minute cleanup timer may not run until a request arrives; temp copies can live longer than the legal text says. Fix: always-allocated CPU or min-instances 1 (owner decision; costs more). |
| memory < 2 GiB | Three 7.5 MB chunks at once can exceed it (measured about 1.8 GB for 20 MB uploads); keep audio cap 1, set max-instances. |
| max-instances unset | A burst spreads over instances but each holds its own `/tmp`; set a cap. |
| NODE_ENV not production | 500 errors may include server file paths. |
| request timeout < 300 s | A chunk (Gemini timeout 280 s) can be cut off; raise to 300+ if so. |

## C. Upstash: the KEEPTTL check (30 seconds)
In the Upstash console -> your database -> CLI tab. Use throwaway key names:
```
SET zz:ttl-test one EX 100
SET zz:ttl-test two KEEPTTL
TTL zz:ttl-test
GET zz:ttl-test
DEL zz:ttl-test
```
Expected: `OK`, `OK`, a number between 1 and 100 (not -1), `two`, `1`. If `SET ... KEEPTTL` errors or TTL is -1, tell me: the audio "mark" step then needs a different approach. Also confirm eviction is OFF (Database -> Configuration) and do not touch `auth:ep`.

## D. Send back
A short list with the answers above (no secrets) and the Upstash results. I turn them into: updated runbook 24.1 notes, the legal VERIFY marker (Cloud Run `/tmp` and CPU throttling), and any limit changes for you to approve.
