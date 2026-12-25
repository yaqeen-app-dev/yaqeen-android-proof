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
// It still does not count a press that changed nothing at all. Those are the eight entries with grew=0 in
// run 51778041981, and they are suspects, not residue: either the control was pressed and the app did not
// answer, or the press never landed on the control. The row now records which.
export function exercised({ ownChanged, grew, fpBefore, fpAfter }) {
  if (ownChanged) return true;
  if (typeof grew === 'number' && grew >= 20) return true;
  if (fpBefore && fpAfter && fpBefore !== fpAfter) return true;
  return false;
}

// The label for a row, so a reader can see why it landed in its bucket instead of guessing.
export function why({ ownChanged, grew, fpBefore, fpAfter }) {
  if (ownChanged) return 'control state changed';
  if (typeof grew === 'number' && grew >= 20) return `text grew ${grew}`;
  if (fpBefore && fpAfter && fpBefore !== fpAfter) return 'screen fingerprint changed';
  return grew === 0 ? 'nothing changed' : `only ${grew} characters, fingerprint unchanged`;
}
