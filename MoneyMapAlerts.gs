/**
 * Money Map – Gmail bank-alert watcher (runs inside YOUR Google account).
 *
 * What it does
 *  - Every 15 minutes it reads new Axis / IDFC (and HDFC, ICICI, SBI, Kotak) transaction alert emails.
 *  - Big spends (over BIG_SPEND) → an instant email to you.
 *  - Every evening (around 9 pm) → one daily summary email: spent, received, top payments.
 *  - Self-transfers between your own accounts (same amount out and in within 3 days) are not counted.
 *  - Budget alerts: an email when you cross 80% and 100% of your monthly budget, and a warning
 *    when your spending pace says you'll go over before the month ends. Spends move to investments
 *    (SIPs, RD/FD) and between your own accounts don't count against the budget.
 *  - Each alert is counted once (it remembers Gmail message IDs), so there are no duplicates.
 *  - Nothing leaves your Google account. It only emails you.
 *
 * Setup (5 minutes, on a laptop)
 *  1. Open script.google.com → New project → name it "Money Map Alerts".
 *  2. Delete the sample code, paste this whole file, press Save.
 *  3. In the function dropdown pick `setup` and press Run.
 *     Google shows "Google hasn't verified this app" → Advanced → Go to Money Map Alerts → Allow.
 *     (It's your own script, so this warning is expected and shows only once.)
 *  4. Done. To stop it later, run `stopAll`.
 */

const BIG_SPEND = 5000;       // instant email for any single spend above this (₹)
// ---- Budget: copy these two lines from Money Map → Plan → Budgets → "Email alerts" ----
const BUDGET = 0;             // monthly spending budget in ₹ (0 = budget alerts off)
const CYCLE_DAY = 1;          // day your month starts (e.g. 30 if your salary comes on the 30th)
const SUMMARY_HOUR = 21;      // daily summary at about 9 pm
const ME = Session.getActiveUser().getEmail();

const QUERY = '{from:alerts@axis.bank.in from:axisbank.com from:idfcfirstbank.com from:hdfcbank.net from:hdfcbank.bank.in ' +
  'from:icicibank.com from:sbi.co.in from:kotak.com} {debited credited spent "transaction alert" "debit alert"} ' +
  '-subject:statement -has:attachment';

function setup() {
  stopAll();
  ScriptApp.newTrigger('checkAlerts').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('dailySummary').timeBased().everyDays(1).atHour(SUMMARY_HOUR).create();
  checkAlerts();
  MailApp.sendEmail(ME, 'Money Map alerts are on',
    'You will get an email for any spend above ₹' + BIG_SPEND.toLocaleString('en-IN') +
    ' and a daily summary around ' + SUMMARY_HOUR + ':00.\n\nTo stop: open the script and run stopAll.');
}

function stopAll() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
}

/* ---------- parsing (same rules as the app) ---------- */
const AMT = '(?:INR|Rs\\.?|₹)\\s*([\\d,]+(?:\\.\\d+)?)';
const MONS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const num = s => parseFloat(String(s).replace(/,/g, ''));
function toDate(s, fb) {
  let m = String(s || '').match(/(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[2] - 1, +m[1]); }
  m = String(s || '').match(/(\d{1,2})[ \-]([A-Za-z]{3})[A-Za-z]*[ \-,]+(\d{4})/);
  if (m) { const i = MONS.indexOf(m[2].toLowerCase()); if (i >= 0) return new Date(+m[3], i, +m[1]); }
  const d = new Date(fb); d.setHours(0, 0, 0, 0); return d;
}
function parseAlert(subj, txt, ts, from) {
  const T = (subj || '') + ' | ' + (txt || ''); const src = (from || '') + ' ' + T; let m;
  const bank = /axis/i.test(src) ? 'Axis' : /idfc/i.test(src) ? 'IDFC First' : /hdfc/i.test(src) ? 'HDFC' :
    /icici/i.test(src) ? 'ICICI' : /\bsbi\b|state bank/i.test(src) ? 'SBI' : /kotak/i.test(src) ? 'Kotak' : null;
  if (!bank) return null;
  if (/\botp\b|one time password|statement|offer|pre-?approved|reward points|limit increase/i.test(subj) && !/debited|credited|spent/i.test(subj)) return null;
  const ok = a => a && a.amount > 0 && isFinite(a.amount) ? a : null;
  if ((m = T.match(new RegExp(AMT + '\\s*(?:was\\s+|has been\\s+)?spent\\s+(?:using|on)\\s+(?:your\\s+)?[\\w\\s]*?credit\\s*card(?:\\s+(?:no\\.?|number|ending))?\\s*[X*x]*\\s*(\\d{4})(?:\\s+at\\s+(.+?)\\s+on\\s+([^.|]+?)(?:\\.|\\s+at\\s))?', 'i')))) {
    let mer = m[3]; if (!mer) { const mm = T.match(/Merchant\s+Name:?\s*(.+?)\s+(?:Axis Bank Credit Card|Credit Card No|Card No|Date)/i); if (mm) mer = mm[1]; }
    const dm = T.match(/Date\s*&\s*Time:?\s*([\d\-\/]+)/i);
    return ok({ acct: bank + ' card ··' + m[2], type: 'debit', amount: num(m[1]), desc: (mer || bank + ' card spend').trim(), date: toDate(m[4] || (dm && dm[1]), ts) });
  }
  if ((m = T.match(new RegExp('Amount\\s+(Debited|Credited):?\\s*' + AMT, 'i')))) {
    const ac = T.match(/Account\s+(?:Number|No\.?):?\s*[X*x]*(\d{3,4})/i), dt = T.match(/Date\s*&\s*Time:?\s*([\d\-\/]+)/i);
    const inf = T.match(/Transaction\s+Info:?\s*(.+?)\s+(?:If this|Always open|Regards|Feel free|Not you|In case)/i);
    return ok({ acct: bank + ' ··' + (ac ? ac[1] : ''), type: /deb/i.test(m[1]) ? 'debit' : 'credit', amount: num(m[2]), desc: (inf ? inf[1] : bank + ' ' + m[1].toLowerCase()).trim(), date: toDate(dt && dt[1], ts) });
  }
  if ((m = T.match(new RegExp('A\\/?c(?:count)?\\.?\\s*(?:no\\.?|number)?\\s*[X*x]*(\\d{3,4})\\s+(?:has been|is|was)\\s+(debited|credited)\\s+(?:with|by|for)\\s+' + AMT + '\\s*(?:on\\s+([\\d\\-\\/]+[^.|]*?))?(?:\\s+(?:by|towards|via|through|from|to|info:?)\\s+(.+?))?(?:\\.\\s+[A-Z][a-z]|\\.\\s*$|\\.?\\s+To check|\\s+New balance|\\s+Avl|\\s+Available|\\s+\\|)', 'i')))) {
    return ok({ acct: bank + ' ··' + m[1], type: /deb/i.test(m[2]) ? 'debit' : 'credit', amount: num(m[3]), desc: (m[5] || bank + ' ' + m[2].toLowerCase()).trim(), date: toDate(m[4], ts) });
  }
  return null;
}

/* ---------- storage: last 60 days of parsed alerts ---------- */
const P = PropertiesService.getUserProperties();
function getLog() {
  const n = +(P.getProperty('logN') || 0); let s = '';
  for (let i = 0; i < n; i++) s += P.getProperty('log' + i) || '';
  try { return s ? JSON.parse(s) : []; } catch (e) { return []; }
}
function setLog(L) {
  const cut = Date.now() - 45 * 864e5;
  L = L.filter(x => x.d >= cut).sort((a, b) => a.d - b.d);
  while (L.length > 600) L.shift();
  const s = JSON.stringify(L), size = 8000, n = Math.ceil(s.length / size);
  for (let i = 0; i < n; i++) P.setProperty('log' + i, s.slice(i * size, (i + 1) * size));
  P.setProperty('logN', String(n));
}
const isInvest = x => /\b(groww|zerodha|upstox|iccl|indian clearing|bse ltd|nse clearing|mutual fund|kfin|cams|nps|ppf|sip)\b|\b(rd|fd)\b.{0,20}(instal|open|book)|recurring deposit|fixed deposit/i.test(x.s);
const isCard = a => / card /.test(a);
const isCardBill = t => /credit\s*card|card\s*(bill|payment)|\bcred\b|cardpay|cc\s*(bill|payment)/i.test(t.s);

/** Marks pairs (debit in one account, same amount credited to another of your accounts within 3 days) as self-transfers. */
function markTransfers(L) {
  L.forEach(x => x.self = false);
  const used = {};
  L.filter(x => x.t === 'debit').forEach(d => {
    const c = L.find(c => c.t === 'credit' && !used[c.id] && c.a !== d.a && Math.abs(c.m - d.m) < 0.01 && Math.abs(c.d - d.d) <= 3 * 864e5);
    if (c) { used[c.id] = true; d.self = c.self = true; }
  });
  L.forEach(x => { if (x.t === 'debit' && /fund idfc|self transfer|to self|own a\/?c/i.test(x.s)) x.self = true; });
  // Card bill paid from savings while card spends are already tracked → don't count twice
  const cards = [...new Set(L.filter(x => isCard(x.a)).map(x => x.a))];
  if (cards.length) L.forEach(x => { if (x.t === 'debit' && !isCard(x.a) && isCardBill(x)) x.self = true; });
  return L;
}

function checkAlerts() {
  const seen = JSON.parse(P.getProperty('seen') || '[]'); const S = new Set(seen);
  const first = !P.getProperty('started');
  const threads = GmailApp.search(QUERY + ' newer_than:' + (first ? 3 : 2) + 'd', 0, 100);
  const L = getLog(); const fresh = [];
  threads.forEach(th => th.getMessages().forEach(msg => {
    const id = msg.getId(); if (S.has(id)) return; S.add(id);
    const a = parseAlert(msg.getSubject(), msg.getPlainBody(), msg.getDate().getTime(), msg.getFrom());
    if (!a) return;
    const x = { id: id, a: a.acct, t: a.type, m: a.amount, s: a.desc.slice(0, 50), d: a.date.getTime() };
    L.push(x); fresh.push(x);
  }));
  markTransfers(L); setLog(L);
  P.setProperty('seen', JSON.stringify([...S].slice(-1500)));
  P.setProperty('started', '1');
  if (first) return;   // don't fire alerts for old emails on the first run
  checkBudget(L);
  const big = fresh.filter(x => budgetSpend(x) && x.m >= BIG_SPEND);
  if (big.length) {
    const lines = big.map(x => '₹' + x.m.toLocaleString('en-IN') + ' · ' + x.s + ' · ' + x.a);
    const today = spentOn(L, new Date());
    MailApp.sendEmail(ME, 'Money Map: ₹' + big.reduce((s, x) => s + x.m, 0).toLocaleString('en-IN') + ' spent' + (big.length === 1 ? ' at ' + big[0].s : ''),
      'Big spend' + (big.length > 1 ? 's' : '') + ':\n' + lines.join('\n') +
      '\n\nSpent today so far: ₹' + Math.round(today).toLocaleString('en-IN') +
      '\n\nOpen Money Map and tap Sync to add these: https://tiwary9847.github.io/Moneyview/');
  }
}

/* ---------- budget ---------- */
function cycleOf(now) {
  const y = now.getFullYear(), m = now.getMonth();
  const at = (yy, mm) => new Date(yy, mm, Math.min(CYCLE_DAY, new Date(yy, mm + 1, 0).getDate()));
  let s = at(y, m); if (now < s) s = at(y, m - 1);
  const e = at(s.getFullYear(), s.getMonth() + 1);
  return { s: s, e: e, key: Utilities.formatDate(s, Session.getScriptTimeZone(), 'yyyy-MM-dd') };
}
const budgetSpend = x => x.t === 'debit' && !x.self && !isInvest(x);
function budgetState(L) {
  const c = cycleOf(new Date());
  const spent = L.filter(x => budgetSpend(x) && x.d >= c.s.getTime() && x.d < c.e.getTime()).reduce((a, x) => a + x.m, 0);
  const len = Math.round((c.e - c.s) / 864e5), done = Math.min(len, Math.floor((Date.now() - c.s) / 864e5) + 1);
  return { c: c, spent: spent, len: len, done: done, pace: spent / done * len, left: BUDGET - spent, daysLeft: len - done + 1 };
}
function checkBudget(L) {
  if (!(BUDGET > 0)) return;
  const B = budgetState(L), k = 'bud:' + B.c.key + ':', f = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const once = (tag, subj, body) => { if (P.getProperty(k + tag)) return; P.setProperty(k + tag, '1'); MailApp.sendEmail(ME, subj, body + '\n\nOpen Money Map: https://tiwary9847.github.io/Moneyview/'); };
  const pct = Math.round(B.spent / BUDGET * 100);
  if (B.spent >= BUDGET) once('100', 'Money Map: budget crossed (' + pct + '%)',
    'You have spent ' + f(B.spent) + ' this month. Your budget is ' + f(BUDGET) + ', so you are ' + f(-B.left) + ' over with ' + B.daysLeft + ' day' + (B.daysLeft === 1 ? '' : 's') + ' to go.');
  else if (B.spent >= BUDGET * 0.8) once('80', 'Money Map: ' + pct + '% of budget used',
    f(B.spent) + ' of ' + f(BUDGET) + ' spent. ' + f(B.left) + ' left for ' + B.daysLeft + ' days, about ' + f(B.left / B.daysLeft) + ' a day.');
  // pace warning: from day 7, at most once a week
  if (B.spent < BUDGET && B.done >= 7 && B.pace > BUDGET * 1.1) {
    const wk = Math.floor(B.done / 7);
    once('pace' + wk, 'Money Map: on pace to overspend by ' + f(B.pace - BUDGET),
      'At this rate you will spend about ' + f(B.pace) + ' this month against a budget of ' + f(BUDGET) + '.\n' +
      'Spent so far: ' + f(B.spent) + ' in ' + B.done + ' days. To stay within budget, keep to about ' + f(B.left / B.daysLeft) + ' a day for the remaining ' + B.daysLeft + ' days.');
  }
}

function spentOn(L, day) {
  const d0 = new Date(day); d0.setHours(0, 0, 0, 0); const d1 = d0.getTime() + 864e5;
  return L.filter(x => budgetSpend(x) && x.d >= d0.getTime() && x.d < d1).reduce((s, x) => s + x.m, 0);
}

function dailySummary() {
  checkAlerts();
  const L = markTransfers(getLog());
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const a = d0.getTime(), b = a + 864e5;
  const T = L.filter(x => x.d >= a && x.d < b);
  const out = T.filter(budgetSpend), inv = T.filter(x => x.t === 'debit' && !x.self && isInvest(x)), inn = T.filter(x => x.t === 'credit' && !x.self), self = T.filter(x => x.self);
  if (!T.length) return;
  const sum = A => A.reduce((s, x) => s + x.m, 0);
  const f = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const month = budgetState(L).spent;
  const top = out.sort((x, y) => y.m - x.m).slice(0, 6).map(x => '  ' + f(x.m) + '  ' + x.s + '  (' + x.a + ')');
  MailApp.sendEmail(ME, 'Money Map today: ' + f(sum(out)) + ' spent',
    'Spent today: ' + f(sum(out)) + ' in ' + out.length + ' payment' + (out.length === 1 ? '' : 's') + '\n' +
    (inn.length ? 'Received: ' + f(sum(inn)) + '\n' : '') +
    (inv.length ? 'Invested (not counted as spending): ' + f(sum(inv)) + '\n' : '') +
    (self.length ? 'Moved between your own accounts (not counted): ' + f(sum(self.filter(x => x.t === 'debit'))) + '\n' : '') +
    'This month so far (from alerts): ' + f(month) + '\n' +
    (BUDGET > 0 ? (B => 'Budget: ' + f(B.spent) + ' of ' + f(BUDGET) + ' used (' + Math.round(B.spent / BUDGET * 100) + '%), on pace for ' + f(B.pace) + (B.pace > BUDGET ? '. ⚠️ heading over' : '. ✓ on track') + '\n')(budgetState(L)) : '') + '\n' +
    (top.length ? 'Biggest payments:\n' + top.join('\n') + '\n\n' : '') +
    'Open Money Map and tap Sync to add them: https://tiwary9847.github.io/Moneyview/');
}
