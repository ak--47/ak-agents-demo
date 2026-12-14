# ak-agent · demo

A local-only React SPA that drives any of the four sibling services
(**ak-claude-code** / **ak-google-agent** / **ak-local-agent** /
**ak-vertex-agent**) over their shared WebSocket API. Roughly "the agent in a
browser tab" — chat UI, streaming text, collapsible tool calls/results, cost +
token stats per turn, GitHub repo cloning, custom system prompts and harness config.

It lives at the **workspace top level** (not inside any one service's repo) and
talks only to the **public API** — so the same build works against any of the
four by flipping a dropdown.

**Features wired:**
- **Backend switcher** — pick claude / google / local / vertex (or a custom URL)
  at runtime; the model list repopulates from that service's `supported_models`.
- **Mode toggle** — `code` (full coding harness: tools, skills, agents, repo
  clone) vs `chat` (plain chatbot: no tools/skills/agents/repo, same streaming
  + persistence). Chat mode disables the coding-only fields and is echoed back
  as a badge in the session header. Default `code`.
- Streaming WS protocol (text deltas, tool calls, tool results, thinking).
- **Workspace files panel** — drag-and-drop upload (32 MiB), download,
  delete, auto-refresh after each agent turn.
- **Sticky-session reconnect** — disconnect/refresh and click *Reconnect* to
  resume the same session within the 5-min grace window.
- **Auto-snapshot** — fill in the *Auto-snapshot* field to GCS-rsync the
  workspace + ~/.claude when the grace expires.
- **Custom harness** — override system prompt, append to it, switch
  permission modes, raise max turns.

## Run it

```bash
cd demo
npm install
npm run dev        # serves on http://localhost:5173
```

Then in the browser:
1. **Backend** — pick a service (defaults to ak-local-agent prod).
2. **X-Auth-Header** — paste the shared secret (ask AK). Stored in
   localStorage; never baked into the bundle.
3. **User ID** — anything stable (email is fine). Start the session.

> **ak-local-agent note:** it scales to zero, so the first message after an idle
> period waits ~1–3 min while vLLM loads the model from GCS. The handshake is
> instant; only the first `session_message` blocks.

No backend needs to run locally — the demo hits the deployed Cloud Run
services. To point at a local dev server instead, choose **localhost:8080**
(or **Custom URL…**) in the switcher.

## How it works

1. The config form `POST`s to `<backend>/sessions` with the `X-Auth-Header`
   secret (CORS is permissive on all four services).
2. The returned JWT becomes the `auth.token` for a Socket.IO connection to the
   handshake's `ws_url`.
3. After `session_init` → `session_ready`, the chat UI activates.
4. `session_message` triggers the agent; events stream back as
   `session_text` / `session_tool_call` / `session_tool_result` /
   `session_done`. Each renders as its own message component.

The backend + secret live in [src/lib/config.js](src/lib/config.js) (runtime,
localStorage-backed). The thin API wrapper is
[src/lib/client.js](src/lib/client.js). The full event protocol is in
[../ak-claude-code/docs/client-guide.md](../ak-claude-code/docs/client-guide.md)
and [../ak-ai-services/implementing-ak-agent.md](../ak-ai-services/implementing-ak-agent.md).

## Configuration

Everything is set in the UI and persisted to `localStorage`:
- **Backend** + **Custom URL** → key `akagent-demo-api-v1`.
- **X-Auth-Header** secret → same key (NOT in the bundle, NOT in `.env`
  unless you opt in).
- Session form fields (incl. GitHub PAT) → key `akcc-demo-config-v1`.

Optional `.env` prefills (see [.env.example](.env.example)) — `VITE_BACKEND_URL`
and `VITE_X_AUTH_HEADER` only seed the first run; the UI fields override them.

## Notes

- The X-Auth secret and GitHub PAT are stored unencrypted in `localStorage`.
  Fine for a local demo on your own machine; clear it on shared machines.
- This demo is **not** built or shipped anywhere — it stays local. No
  production build target is wired into any service's deploy.
</content>
