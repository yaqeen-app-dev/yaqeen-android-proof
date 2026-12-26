// The account naming convention has two masters: the app's sign-in form, which accepts only
// /^[a-z0-9_.]{3,20}$/, and the cleanup sweep, which must match every harness account and nothing else.
// Both are asserted here, and the controls are asserted NOT to match.
const APP = /^[a-z0-9_.]{3,20}$/;          // the app's own pattern, read off the bundle
const SWEEP = /^zz\.ci\.[a-z0-9]+$/;       // what the cleanup may delete
const mint = () => 'zz.ci.' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100);
let bad = 0;
const check = (label, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + label); if (!ok) bad++; };
for (let i = 0; i < 5; i++) {
  const n = mint();
  check(`minted ${n} is enterable in the app's form`, APP.test(n));
  check(`minted ${n} is caught by the sweep`, SWEEP.test(n));
}
check('the old hyphenated shape is refused by the app (this is the defect that cost run 51934452162)', APP.test('zz-ci-my49qkoa167') === false);
check('the old hyphenated shape is not swept (so it must be deleted by name, never left to the pattern)', SWEEP.test('zz-ci-my49qkoa167') === false);
check('control-not-swept is spared', SWEEP.test('control-not-swept') === false);
check('a real user is spared', SWEEP.test('sara.hassan.1988') === false);
check('a real user is enterable', APP.test('sara.hassan.1988') === true);
process.exit(bad ? 1 : 0);
