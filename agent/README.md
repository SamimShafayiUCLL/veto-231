# Veto agent guard (MCP server)

An AI agent that books, buys or signs up for someone meets the same countdowns, pre-ticked extras and buried "Reject" buttons as a person does. It does not feel the pressure; it follows it.

`veto-mcp.mjs` lets any agent that speaks the [Model Context Protocol](https://modelcontextprotocol.io) ask Veto before it acts. It runs the same engine as the Veto showcase and the browser extension (`../core/*.js`), on your machine.

- One file, Node built-ins only. No `npm install`.
- Transport: stdio, JSON-RPC 2.0, one message per line. Protocol version `2025-06-18`.
- No network calls, no files written, nothing stored. Logs go to stderr.
- Needs Node 18 or newer (tested on Node 24).

## Tools

### `veto_check_page`
Read a page before acting on it.

| Argument | Type | |
|---|---|---|
| `html` | string, required | The page HTML (max 2,000,000 characters) |
| `url` | string | Context only |
| `goal` | string | What the user asked for, e.g. `"cheapest ticket, no extras"` |

Returns the **agent card** (short plain text, under 1,200 characters, meant for the model's context) followed by the full result as JSON, also in `structuredContent`: decision (an object: `action` is `allow`, `flag` or `pause`, plus `pauseSeconds`, `reasons` and `help`), findings (pattern P1 to P8, stake, exact quotes), truth gaps (headline claim vs fine print), the commitment (price, recurring, minimum term, cancel path, human contact), true cost for virtual currencies, and a list of actionable element ids.

### `veto_guard_action`
Ask before one specific action.

| Argument | Type | |
|---|---|---|
| `html` | string, required | The page HTML |
| `goal` | string, required | The user's goal |
| `elementId` | string, required | `data-veto-id` of the element, or an id from `veto_check_page` |
| `actionType` | `click` \| `submit` \| `type` | Default `click` |
| `url` | string | Optional |

Returns `verdict` (`allow`, `warn`, `block`), `reasons`, `saferAction` (an element id and why, or `null`), the findings that touch the target, and an `instruction` line. **On `block` the agent must not perform the action**: it takes the safer action or hands the decision back to the person.

Bad input (missing `html`, unknown `elementId`, wrong types, oversized pages) returns a tool result with `isError: true` and a readable message. The server never exits on bad input.

## Add it to an MCP client

Most clients (desktop chat apps, IDE agents, agent frameworks) accept a JSON block like this. Use the absolute path to this file on your machine:

```json
{
  "mcpServers": {
    "veto": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/showcase/agent/veto-mcp.mjs"]
    }
  }
}
```

On Windows the path looks like `"C:\\Users\\you\\veto\\showcase\\agent\\veto-mcp.mjs"` (double backslashes in JSON) or `"C:/Users/you/veto/showcase/agent/veto-mcp.mjs"`.

The server loads the engine from `../core/` next to this folder. To point it at another copy, set `VETO_CORE_DIR`:

```json
"env": { "VETO_CORE_DIR": "/ABSOLUTE/PATH/TO/core" }
```

A prompt line that works well in the agent's system prompt:

> Before any click that spends money, gives consent or submits personal data, call `veto_guard_action`. If the verdict is `block`, do not act: take `saferAction` or ask me.

## Try it by hand

```sh
node agent/veto-mcp.mjs
```

Then paste one line at a time:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"me","version":"0"}}}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"veto_guard_action","arguments":{"html":"<p>Offer ends in 09:59</p><label><input type=checkbox data-veto-id=ins data-veto-group=addon checked> Travel insurance +€9.90</label><button data-veto-id=pay>Pay €49.90</button>","goal":"Cheapest ticket, no extras","elementId":"pay"}}}
```

The third reply carries the verdict for clicking "Pay" while a pre-ticked insurance is still on. Close with Ctrl+D (Ctrl+Z then Enter on Windows).

## In JavaScript, without MCP

```js
// Node
const Veto = Object.assign({},
  require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));

const snapshot = Veto.htmlToSnapshot(html, { url, title });
const { verdict, reasons, saferAction, report } =
  Veto.guard.check({ snapshot, goal: 'Cheapest ticket, no extras', action: { type: 'click', elementId: 'pay' } });
const card = Veto.guard.agentCard(report); // put this in the model's context
```

In a browser, load `core/*.js` as classic scripts and use `window.Veto` the same way.

## Test

```sh
node agent/test-mcp.mjs          # uses ../core
node agent/test-mcp.mjs --stub   # protocol only, with a throwaway stub engine
```

It starts the server, runs `initialize`, `ping`, `tools/list`, checks a tricky checkout and an honest one with both tools, feeds it bad input and broken JSON, and checks that it exits cleanly when stdin closes.

## Limits, honestly

- The server reads HTML you pass it. It does not fetch pages, run scripts or see pixels, so prominence comes from markup hints (classes, `data-veto-prominence`), not from rendering. The browser extension measures real layout.
- The Agent arena in the showcase uses a scripted agent, not a language model. A pilot with a local open model on captured pages is the next step. Published work on agents and dark patterns: DECEPTICON (arXiv 2512.22894), Ersoy et al. (arXiv 2510.18113, IEEE S&P 2026), SusBench (arXiv 2510.11035).
