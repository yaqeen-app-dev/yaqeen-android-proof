# Injected helpers die when the page loads

The drivers inject JavaScript into the app's WebView and then call it. That code lives on `window`, so **any page
load throws it away** — a `location.href` navigation, a `location.replace`, a service-worker reload, or the app
reloading itself.

## Which flows navigate that way, and therefore lose the helper

| Driver | Where it navigates | What it loses |
| --- | --- | --- |
| `emu-hub.mjs` | `location.href='https://localhost/?tour=1'` to reach the `?tour=1` bridge, and `location.href='https://localhost/'` in the named-control rows that reload | `window.__hubSweep`, the whole helper |
| `cdp-eval.mjs` | `location.replace` to add `?tour=1` | anything injected before the reload |
| any driver that calls `location.reload` or follows a link the app handles | — | the same |

## The rule

A driver may not assume its helper is still there. Before a call that needs it, check it is an object; if it is not,
re-inject and **record that you did**. `emu-hub.mjs` does this in `evaluate()` and writes every re-injection to
`helper-reinjections.txt`, with the count also appended to `hub-mode.txt`.

The artifact must let a reader tell these apart:

- `helper-reinjections=0` — the helper survived the whole sweep.
- `helper-reinjections=N` — the page loaded under the driver N times. That is a fact about the app's navigation, and
  it may explain rows that behaved oddly around those moments.

## Why this file exists

Run 51964814699 reached the Arabic hub, rendering correctly, and then reported **zero entries** and «the diagnostic
itself returned nothing». The hub was fine. The helper was gone. Two runs were spent reading an absence as a finding.
