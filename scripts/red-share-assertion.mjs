// The cancel row must FAIL when the app claims something. Prove it against fixtures, deliberately.
const CLAIM = /copied|downloaded|shared|نُسخ|نُزّل|تمت المشاركة/;
const cases = [
  { name: 'old broken behaviour: cancel falls through to the clipboard', note: 'نُسخ إلى الحافظة · 12 ك.ب', screen: 'نُسخ إلى الحافظة · 12 ك.ب', expectPass: false },
  { name: 'old broken behaviour: cancel reported as a download', note: 'نُزّل الملف · 12 ك.ب', screen: 'نُزّل الملف · 12 ك.ب', expectPass: false },
  { name: 'a cancel that said nothing but left the preparing line behind', note: 'جارٍ تجهيز الملف…', screen: 'جارٍ تجهيز الملف…', expectPass: false },
  { name: 'the fixed behaviour: silence', note: '', screen: 'نسخة من بياناتي', expectPass: true },
];
let bad = 0;
for (const c of cases) {
  const pass = c.note === '' && !CLAIM.test(c.screen);
  const ok = pass === c.expectPass;
  if (!ok) bad++;
  console.log(`${ok ? 'AS EXPECTED' : 'WRONG'}  pass=${pass}  expect=${c.expectPass}  ${c.name}`);
}
console.log(bad === 0 ? 'the assertion separates the two old failures from the fix' : `${bad} case(s) the assertion cannot tell apart`);
process.exit(bad === 0 ? 0 : 1);
