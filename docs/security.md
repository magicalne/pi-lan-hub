# Security

This project is intentionally simple in v1.

## Current model

- one node per Mac
- no hub
- no browser admin token
- trusted-LAN usage only

## Guardrails that still matter

- prefer private-IP-only exposure by default
- make read-only vs attached control state obvious
- surface takeover implications before prompting
- never expose provider credentials to the browser
- never write directly to `pi` session JSONL files

## Important practical note

Without browser auth, the node should only be exposed on a network you trust.
