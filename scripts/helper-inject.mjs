// Fill the placeholders in the injected browser helper, and refuse to hand back something that only looks filled.
//
// 51960892083 swept ZERO entries: the helper had __TAB_LABELS__ in two places and String.replace fills only the
// first, so the injected script referenced an undefined name, entries() threw, and the driver read the empty
// result as «the hub has no entries» and reported a clean sweep of nothing. A substitution that silently leaves
// a placeholder behind is the same family as every other fault this gate has found: the output is identical
// whether it worked or not.
export function fillHelper(template, tabLabels, globalRe) {
  const out = String(template)
    .replaceAll('__TAB_LABELS__', JSON.stringify(tabLabels))
    .replaceAll('__GLOBAL_RE__', String(globalRe));
  const left = out.match(/__[A-Z_]+__/g);
  if (left) return { ok: false, why: 'placeholder(s) left in the injected helper: ' + [...new Set(left)].join(', '), code: out };
  try {
    new Function(out);
  } catch (e) {
    return { ok: false, why: 'the injected helper does not parse: ' + String(e && e.message || e), code: out };
  }
  return { ok: true, code: out };
}
