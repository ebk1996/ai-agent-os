# NOVA AI Agent OS

A standalone browser-based AI agent operations control plane. Production source: [`main`](https://github.com/ebk1996/ai-agent-os/tree/main). This application is separate from the NOVA Fleet 16-app suite and is linked from the NOVA master ecosystem register.

## Current capabilities
- Agent registry with create, pause, resume and remove.
- Task queue with mandatory human approval before model inference.
- OpenAI-compatible chat-completions routing configured server-side.
- Run outcomes and a bounded audit log.
- Health endpoint at `/health`; state API at `/api/state`.
- Persistent JSON state when `DATA_DIR` is mounted to a persistent volume.

## Runtime configuration
- `PORT`: HTTP port (defaults to 8080).
- `DATA_DIR`: durable state directory (defaults to ./data; use a persistent volume in production).
- `ADMIN_TOKEN`: required bearer token for all write operations. Without it, the API remains read-only.
- `MODEL_BASE_URL`: base URL for an OpenAI-compatible API, e.g. an internal gateway or trusted model endpoint.
- `MODEL_NAME`: model identifier accepted by that endpoint.
- `MODEL_API_KEY`: optional server-side API key; never sent to the browser.

The first release executes model inference only. It does not execute shell commands, browse the web, send messages, deploy code, or invoke external tools. Tool adapters, sandbox isolation, per-agent capabilities, secret vaulting and stronger multi-user identity are future security-gated milestones. Do not expose this service publicly with a weak admin token.

## Development
Node.js 22 or later:
```sh
npm test
npm start
```

## NOVA links
- [NOVA master ecosystem register](https://github.com/ebk1996/novacode.win/blob/main/docs/NOVA-ECOSYSTEM-MASTER-REGISTER.md)
- [NOVA Fleet product entry](https://fleet.novacode.win/ai-agent-os/)
- [NOVA Systems directory](https://fleet.novacode.win/systems/)

## Security
All mutating routes require `Authorization: Bearer <ADMIN_TOKEN>`. Task execution rejects tasks until a separate approval call succeeds. Model credentials are server-side environment variables. Do not commit secrets or use an untrusted model endpoint.
