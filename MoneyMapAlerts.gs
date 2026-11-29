/**
 * Money Map – Gmail bank-alert watcher (runs inside YOUR Google account).
 *
 * What it does
 *  - Every 15 minutes it reads new Axis / IDFC (and HDFC, ICICI, SBI, Kotak) transaction alert emails.
 *  - Big spends (over BIG_SPEND) → an instant email to you.
 *  - Every evening (around 9 pm) → one daily summary email: spent, received, top payments.
 *  - Self-transfers between your own accounts (same amount out and in within 3 days) are not counted.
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
function getLog() { try { return JSON.parse(P.getProperty('log') || '[]'); } catch (e) { return []; } }
function setLog(L) {
  const cut = Date.now() - 60 * 864e5;
  L = L.filter(x => x.d >= cut);
  while (JSON.stringify(L).length > 8500) L.shift();   // stay under the per-property size limit
  P.setProperty('log', JSON.stringify(L));
}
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
  const big = fresh.filter(x => x.t === 'debit' && !x.self && x.m >= BIG_SPEND);
  if (big.length) {
    const lines = big.map(x => '₹' + x.m.toLocaleString('en-IN') + ' · ' + x.s + ' · ' + x.a);
    const today = spentOn(L, new Date());
    MailApp.sendEmail(ME, 'Money Map: ₹' + big.reduce((s, x) => s + x.m, 0).toLocaleString('en-IN') + ' spent' + (big.length === 1 ? ' at ' + big[0].s : ''),
      'Big spend' + (big.length > 1 ? 's' : '') + ':\n' + lines.join('\n') +
      '\n\nSpent today so far: ₹' + Math.round(today).toLocaleString('en-IN') +
      '\n\nOpen Money Map and tap Sync to add these: https://tiwary9847.github.io/Moneyview/');
  }
}

function spentOn(L, day) {
  const d0 = new Date(day); d0.setHours(0, 0, 0, 0); const d1 = d0.getTime() + 864e5;
  return L.filter(x => x.t === 'debit' && !x.self && x.d >= d0.getTime() && x.d < d1).reduce((s, x) => s + x.m, 0);
}

function dailySummary() {
  checkAlerts();
  const L = markTransfers(getLog());
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const a = d0.getTime(), b = a + 864e5;
  const T = L.filter(x => x.d >= a && x.d < b);
  const out = T.filter(x => x.t === 'debit' && !x.self), inn = T.filter(x => x.t === 'credit' && !x.self), self = T.filter(x => x.self);
  if (!T.length) return;
  const sum = A => A.reduce((s, x) => s + x.m, 0);
  const f = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const m0 = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime();
  const month = L.filter(x => x.t === 'debit' && !x.self && x.d >= m0).reduce((s, x) => s + x.m, 0);
  const top = out.sort((x, y) => y.m - x.m).slice(0, 6).map(x => '  ' + f(x.m) + '  ' + x.s + '  (' + x.a + ')');
  MailApp.sendEmail(ME, 'Money Map today: ' + f(sum(out)) + ' spent',
    'Spent today: ' + f(sum(out)) + ' in ' + out.length + ' payment' + (out.length === 1 ? '' : 's') + '\n' +
    (inn.length ? 'Received: ' + f(sum(inn)) + '\n' : '') +
    (self.length ? 'Moved between your own accounts (not counted): ' + f(sum(self.filter(x => x.t === 'debit'))) + '\n' : '') +
    'This month so far (from alerts): ' + f(month) + '\n\n' +
    (top.length ? 'Biggest payments:\n' + top.join('\n') + '\n\n' : '') +
    'Open Money Map and tap Sync to add them: https://tiwary9847.github.io/Moneyview/');
}
