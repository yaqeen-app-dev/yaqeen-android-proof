(async () => {
  // QA pass 33: the wudu game counted «الترتيب والموالاة» as an eighth step after washing the feet and
  // would not finish without it, so it taught a child that one more act follows the feet. Seven tiles in
  // the order of the washing must finish the board, and no tile may carry order-and-continuity.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const tiles = () => Array.from(document.querySelectorAll('button.item')).filter((it) => it.querySelector('.item-title'));
  const titleOf = (it) => ((it.querySelector('.item-title') || {}).textContent || '').replace(/^\s*[0-9\u0660-\u0669]+\.\s*/, '').trim();
  const want = [
    'النية والتسمية',
    'غسل الكفين',
    'المضمضة والاستنشاق',
    'غسل الوجه',
    'غسل اليدين إلى المرفقين',
    'مسح الرأس والأذنين',
    'غسل الرجلين إلى الكعبين',
  ];
  for (let i = 0; i < 24 && tiles().length === 0; i++) await wait(500);
  // Run 48216015314: this row measured whatever screen the harness happened to leave up (it reported
  // seen:["القبلة","الأذكار","مواقيت الصلاة"] - tab labels). A row owns its starting state: open the kids
  // area and the wudu game itself, and say so if the board is not there.
  if (tiles().length === 0) {
    try { window.__yaqeenGo({ name: 'kids' }); } catch (e) { /* fall through */ }
    await wait(1500);
    const entry = Array.from(document.querySelectorAll('button')).find((b) => /الوضوء خطوة بخطوة|Wudu step by step/.test(b.textContent || ''));
    if (entry) { entry.click(); await wait(1800); }
  }
  for (let i = 0; i < 24 && tiles().length === 0; i++) await wait(500);
  const seen = tiles().map(titleOf);
  const hasOrderTile = seen.some((t) => t.includes('الترتيب') || t.includes('الموالاة'));
  const ruleShown = /الترتيب والموالاة شرط/.test(document.body.innerText || '');
  let pressed = 0;
  for (const t of want) {
    const el = tiles().find((it) => titleOf(it) === t && !it.classList.contains('active'));
    if (!el) break;
    el.click();
    pressed++;
    await wait(400);
  }
  const finished = /تم الترتيب كامل/.test(document.body.innerText || '');
  const numbered = tiles().filter((it) => it.classList.contains('active')).length;
  const ok = seen.length === 7 && !hasOrderTile && ruleShown && pressed === 7 && numbered === 7 && finished;
  const why = ok ? undefined
    : seen.length === 0 ? 'the wudu board was not on screen'
    : hasOrderTile ? 'an order-and-continuity tile is on the board'
    : !ruleShown ? 'the rule line is missing'
    : pressed !== 7 ? 'not every tile could be pressed in order'
    : numbered !== 7 ? 'not every pressed tile was numbered'
    : 'the board did not report that the order is complete';
  return { ok, why, tiles: seen.length, hasOrderTile, ruleShown, pressed, numbered, finished, seen };
})();
