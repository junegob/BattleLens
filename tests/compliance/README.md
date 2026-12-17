# Compliance Tests

Automated audits mapped to `docs/compliance-checklist.md` and the constitution: host-allowlist
scan for non-Showdown endpoints, secret-material scan across app data/logs/exports, outgoing
protocol message call-site inventory, faithful rendering of server/moderation messages, no
cross-battle opponent persistence, and forbidden-vocabulary/claim-source audits over the fixture
corpus.

Compliance tests must never contain real credentials or contact remote servers.
