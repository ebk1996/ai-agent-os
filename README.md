# AI Agent OS — NOVA Product Repository

AI Agent OS is a planned standalone NOVA system focused on operating and coordinating AI agents. This repository is currently a documentation-and-license shell: it contains no application source, installer, build scripts, versioned release assets, or operator documentation.

**Current release state: not implemented.** The Fleet product page provides a discoverable status and repository link; it does not claim that an installable operating system or runnable agent platform is available.

## Proposed product direction (not yet implemented)

The product name suggests an agent-oriented operating environment, but the actual product contract must be approved before implementation. The following are proposed design areas, not claims about existing functionality:

- Agent lifecycle: create, configure, start, pause, stop, and inspect agents.
- Tool permissions: explicit allowlists, least-privilege capabilities, and approval gates for external actions.
- Model routing: pluggable local and hosted model backends with clear data-flow controls.
- Workspace isolation: separate projects, files, credentials, and execution contexts.
- Observability: structured logs, traces, run history, resource limits, and failure recovery.
- Human oversight: review queues for deployments, purchases, messages, destructive actions, and other high-impact operations.
- NOVA integration: shared identity, Fleet navigation, Syntax/AI Studio, FOX Runtime, Pulse, and auditable platform APIs.

## Product definition required

Before coding, confirm:
1. Is this a Linux distribution, a desktop shell, a server daemon, a web control plane, or a combination?
2. What is the first supported hardware and operating-system target?
3. Which agent runtime and tool protocol are authoritative?
4. Which models and inference backends are supported?
5. What must remain local, and what may be sent to external services?
6. How are credentials stored and rotated?
7. What approval policies are mandatory for agent actions?
8. What is the minimum end-to-end acceptance workflow?

## Engineering and release standards

The implementation should include a threat model, sandbox boundaries, signed update strategy, secure secret storage, audit logging, resource quotas, dependency pinning, reproducible builds, integration tests, and recovery procedures. Any installer or boot image must be tested in disposable virtual machines before public distribution.

A detailed README and architecture proposal are included here so the repository is ready for an implementation brief. No placeholder binary or fabricated download is provided.

## NOVA discovery

- [AI Agent OS status in NOVA Fleet](https://fleet.novacode.win/ai-agent-os/)
- [NOVA Systems catalog](https://fleet.novacode.win/systems/)
- [NOVA Engineering Resource Library](https://fleet.novacode.win/resource-library/)
- [FOX Runtime source](https://github.com/ebk1996/fox_runtime)
- [NOVA Fleet source](https://github.com/ebk1996/nova-fleet)

## Security policy

Never commit API keys, model credentials, signing keys, kubeconfigs, pull secrets, customer data, or machine-specific state. A product page or repository is not an installer; a working app and a verified public release must be proven independently.
