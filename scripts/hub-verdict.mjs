// What counts as "exercised", in one place so it can be proved and argued with.
//
// The first version counted characters: a press counted only when the page's text grew by 20 or more.
// Run 51778041981 showed what that costs - seven entries were pressed, the screen answered in the way
// the control promises (a duration selected, a step advanced, a panel opened by 19 characters) and the
// sweep filed all seven as "opened only", which reads like the app did nothing. Nineteen characters for
// a panel that opened is not less of an exercise than twenty.
//
// So a press counts when any of these is true:
//   - the pressed control's own state signature changed (aria-selected/pressed/checked/current/data-state,
//     or its own class, or its parent's class): the control answered;
//   - the page text grew by 20 characters or more (kept: it is what caught the obvious cases);
//   - the screen's fingerprint changed: element count, scroll height, dialogs or expanded controls, or the
//     text length with digits stripped. That is the "named UI delta" - a panel that opened, a list that
//     filled, a sheet that appeared - and it does not depend on how many characters the panel holds.
//
// WARNING, and it is one decision with two edges: the fingerprint strips digits so the header countdown
// cannot move it every second, and that same stripping makes the sweep blind to a control whose whole
// answer is a digit. Run 51782206162 showed it - المسبحة's counter went ٠ -> ١, no length changed, no
// digit-stripped text changed, and the row read "nothing happened". The only trace was the second press
// failing to find ٠ at all. The fix is in emu-hub.mjs sig(): the control's own text is part of its
// signature, so a label that moves counts as answered. Do not remove the digit stripping without the
// element-text signature, and do not remove the element-text signature to "simplify" sig(): they are
// the two halves of the same guard.
//
// It still does not count a press that changed nothing at all. Those are the eight entries with grew=0 in
// run 51778041981, and they are suspects, not residue: either the control was pressed and the app did not
// answer, or the press never landed on the control. The row now records which.
export function exercised({ ownChanged, grew, fpBefore, fpAfter, labelBefore, labelAfter }) {
  if (ownChanged) return true;
  if (typeof grew === 'number' && grew >= 20) return true;
  if (fpBefore && fpAfter && fpBefore !== fpAfter) return true;
  // The pressed element's own label, before and after, read from a held reference. This is the only
  // measure that can see an answer made entirely of digits - المسبحة's counter going ٠ to ١ - because
  // the text length does not move and the fingerprint strips digits on purpose.
  if (labelBefore != null && labelAfter != null && labelBefore !== labelAfter) return true;
  return false;
}

// The label for a row, so a reader can see why it landed in its bucket instead of guessing.
export function why({ ownChanged, grew, fpBefore, fpAfter, labelBefore, labelAfter }) {
  if (ownChanged) return 'control state changed';
  if (typeof grew === 'number' && grew >= 20) return `text grew ${grew}`;
  if (fpBefore && fpAfter && fpBefore !== fpAfter) return 'screen fingerprint changed';
  if (labelBefore != null && labelAfter != null && labelBefore !== labelAfter) return `control label ${labelBefore} -> ${labelAfter}`;
  return grew === 0 ? 'nothing changed' : `only ${grew} characters, fingerprint unchanged`;
}

// A note for whoever reads a pass: a bucket is not stable across runs of the same build. Run 51778041981
// and run 51781387591 are the same commit (69f0148) and reported 120 exercised / 16 opened-only and 122
// exercised / 14 opened-only. The screens are dynamic - a list that has loaded this time has not loaded
// the next - so the totals are not the evidence and the per-entry diff is. Two numbers for one commit are
// not a contradiction; they are the reason the comparison is done entry by entry.
