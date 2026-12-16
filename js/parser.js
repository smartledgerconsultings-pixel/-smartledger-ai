/*
 * SmartLedger AI - message parser
 * Turns informal WhatsApp-style messages (English and Nigerian Pidgin) into
 * structured bookkeeping entries. Rule-based and runs fully in the browser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SLParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TITLES = 'Mr|Mrs|Miss|Ms|Mama|Mummy|Papa|Daddy|Aunty|Auntie|Uncle|Oga|Madam|Chief|Pastor|Dr|Engr|Sis|Bro|Barr|Hon|Elder|Deacon';
  const NAME = '(?:(?:' + TITLES + ')\\.?\\s+)?[A-Z][a-z]{1,}(?:\\s[A-Z][a-z]{1,})?';

  // Capitalised words that are never customer names.
  const NOT_NAMES = new Set(('sold sell bought buy paid pay rent light transport data fuel salary salaries wages delivery airtime nepa bill ' +
    'tax levy repair shop worker staff customer someone he she they today yesterday cash transfer pos bank balance part ' +
    'took take gave give received collect collected total opening capital took money').split(' '));

  const CATEGORY_RULES = [
    ['Transport', /\b(transport|fare|bike|okada|keke|bus|delivery|dispatch|driver|truck)\b/],
    ['Fuel and power', /\b(fuel|petrol|diesel|generator|gen|nepa|light|electric\w*|power|prepaid|disco)\b/],
    ['Rent', /\b(rent|shop rent|lease)\b/],
    ['Salaries and wages', /\b(salary|salaries|wages?|worker|staff|helper|labou?r)\b/],
    ['Data and airtime', /\b(data|airtime|recharge|subscription|internet|wifi)\b/],
    ['Packaging', /\b(nylon|packaging|package|packs?|container|cups?|labels?)\b/],
    ['Repairs and maintenance', /\b(repairs?|fix(?:ed)?|maintenance|servicing)\b/],
    ['Marketing', /\b(advert|ads?|flyers?|promo|marketing|boost)\b/],
    ['Taxes and levies', /\b(tax|levy|levies|council|firs|nrs|cac|license|licence)\b/],
    ['Bank and POS charges', /\b(bank charges?|pos charges?|transfer fee|charges?|stamp duty)\b/]
  ];

  const UNIT_WORDS = new Set(('bag bags crate crates carton cartons tin tins piece pieces pcs pc kg kgs litre litres liter liters ' +
    'bottle bottles pack packs packet packets sachet sachets cup cups plate plates bowl bowls basin basins dozen dozens bundle bundles ' +
    'roll rolls trip trips congo derica mudu ltr unit units').split(' '));

  const STOP_WORDS = new Set(('sold sell sale sales bought buy paid pay i don dey e me my the a an and of at to from for on in each total ' +
    'naira credit cash transfer pos bank owes owe owing she he they will later tomorrow yet no not has have was is ma sir ' +
    'customer collect collected received give gave spent took take today yesterday worth it this that with by ' +
    'opay moniepoint palmpay kuda account part balance remain settled').split(' '));

  const DATE_RX = /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/g;
  const TIME_RX = /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?/gi;
  const PREFIX_RX = /^\[?(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?\]?\s*(?:-\s*)?(.*)$/i;
  const SYSTEM_RX = /end-to-end encrypted|media omitted|image omitted|video omitted|audio omitted|sticker omitted|file attached|created group|changed the|joined using|you were added|deleted this message|missed voice call|missed video call/i;

  let idCounter = 0;
  function newId() { idCounter += 1; return 'e' + Date.now().toString(36) + idCounter; }

  function pad(n) { return String(n).padStart(2, '0'); }

  function toIsoDate(d, m, y) {
    let day = parseInt(d, 10), month = parseInt(m, 10), year = parseInt(y, 10);
    if (year < 100) year += 2000;
    if (month > 12 && day <= 12) { const t = day; day = month; month = t; }
    return year + '-' + pad(month) + '-' + pad(day);
  }

  /* ---------- amounts ---------- */

  function parseNumbers(text) {
    const re = /(₦|\bngn\s*|\bn\s?(?=\d))?(\d[\d,]*(?:\.\d+)?)\s*(k\b|m\b|thousand\b|million\b|naira\b)?/gi;
    const out = [];
    let m;
    while ((m = re.exec(text))) {
      let value = parseFloat(m[2].replace(/,/g, ''));
      if (isNaN(value) || m[2].replace(/[,.]/g, '').length >= 10) continue; // phone numbers
      const suffix = (m[3] || '').toLowerCase();
      if (suffix === 'k' || suffix === 'thousand') value *= 1e3;
      else if (suffix === 'm' || suffix === 'million') value *= 1e6;
      out.push({ value: value, marker: !!(m[1] || suffix), index: m.index });
    }
    return out;
  }

  function resolveAmount(text) {
    const nums = parseNumbers(text).filter(function (n) { return n.value > 0; });
    const result = { amount: null, qty: null, ambiguousQty: false, multiple: false };
    if (!nums.length) return result;

    const marked = nums.filter(function (n) { return n.marker; });
    const plain = nums.filter(function (n) { return !n.marker; });
    let money, qty = null;

    if (marked.length) {
      money = marked[0].value;
      if (plain.length) qty = plain[0].value;
      result.multiple = marked.some(function (n) { return n.value !== marked[0].value; });
    } else if (nums.length === 1) {
      money = nums[0].value;
    } else {
      const sorted = nums.slice().sort(function (a, b) { return b.value - a.value; });
      money = sorted[0].value;
      qty = sorted[sorted.length - 1].value;
      result.multiple = nums.length > 2;
    }
    if (qty !== null && (qty >= money || qty % 1 !== 0 || qty > 1000)) qty = null;

    const lower = text.toLowerCase();
    const each = /\b(each|apiece|per|a piece|one one|@)\b|@/.test(lower);
    const total = /\b(total|altogether|in all|all together|for all)\b/.test(lower);

    if (qty && qty > 1 && each && !total) result.amount = money * qty;
    else result.amount = money;
    result.qty = qty;
    result.ambiguousQty = !!(qty && qty > 1 && !each && !total);
    return result;
  }

  /* ---------- people, items, categories ---------- */

  function validName(name) {
    if (!name) return false;
    const first = name.trim().split(/\s+/)[0].toLowerCase().replace('.', '');
    return !NOT_NAMES.has(first) && !STOP_WORDS.has(first);
  }

  function findParty(text) {
    const patterns = [
      new RegExp('\\b(?:[Tt]o|[Ff]rom|[Bb]y)\\s+(' + NAME + ')'),
      new RegExp('\\b(' + NAME + ')\\s+(?:don\\s+|dey\\s+|has\\s+|have\\s+)?(?:owes?|owing|owe|no\\s+pay|paid|pay|settled|settle|collect|collected|took|take|bought)\\b'),
      new RegExp('\\b((?:' + TITLES + ')\\.?\\s+[A-Z][a-z]{1,})')
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = text.match(patterns[i]);
      if (m && validName(m[1])) return m[1].replace(/\.$/, '').trim();
    }
    return '';
  }

  function detectCategory(lower) {
    for (let i = 0; i < CATEGORY_RULES.length; i++) {
      if (CATEGORY_RULES[i][1].test(lower)) return CATEGORY_RULES[i][0];
    }
    return '';
  }

  function detectMethod(lower) {
    return /\b(transfer\w*|pos|opay|moniepoint|palmpay|kuda|bank|paystack|alat|wema|gtb|zenith|uba|firstbank)\b/.test(lower) ? 'Bank' : 'Cash';
  }

  function extractItem(text, party) {
    let t = text.replace(DATE_RX, ' ').replace(TIME_RX, ' ');
    if (party) t = t.split(party).join(' ');
    t = t.replace(/(₦|\bngn\s*|\bn\s?(?=\d))?\d[\d,]*(?:\.\d+)?\s*(?:k\b|m\b|thousand\b|million\b|naira\b)?/gi, ' ');
    const words = t.toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(function (w) {
      return w && !STOP_WORDS.has(w) && !UNIT_WORDS.has(w) && w.length > 1;
    });
    return words.slice(0, 3).join(' ');
  }

  /* ---------- classification ---------- */

  function classify(text, party) {
    const t = text.toLowerCase();
    const purchaseVerb = /\b(bought|buy|purchase|purchased|restock|restocked)\b/.test(t);
    const saleVerb = /\b(sold|sell|sale|sales|supplied|supply|collect|collected|took|take|gave|give)\b/.test(t);
    const credit = /\b(owes?|owing|dey owe|no pay|not paid|yet to pay|on credit|credit|pay later|pay tomorrow|will pay (?:later|tomorrow|next \w+|on \w+))\b/.test(t);

    if (/\b(capital|injected|added (?:my )?money|put in)\b/.test(t)) return 'capital';
    if (/\b(drawings?|personal|for (?:the )?house|for home|withdr[ae]w\w*)\b/.test(t) || /^\s*(?:i\s+)?took\b/.test(t)) return 'drawings';
    if (/\b(?:i|we)\s+(?:dey\s+)?owe\b/.test(t) || (purchaseVerb && credit)) return 'credit_purchase';

    const payerBefore = new RegExp('\\b(' + NAME + ')\\s+(?:don\\s+|has\\s+|have\\s+)?(?:paid|pay|settled|settle)\\b').exec(text);
    const payerValid = payerBefore && validName(payerBefore[1]) && !/\bno\s+pay\b/.test(t);
    if (/\b(paid me|pay me|don pay|has paid|have paid|paid back|repaid|don settle|settled|balance paid|part[- ]payment)\b/.test(t) ||
        (/\b(received|collected|collect|got|receive)\b.*\bfrom\b/.test(t) && !/\b(sold|sell)\b/.test(t)) ||
        payerValid) {
      if (!/\b(sold|sell|sale)\b/.test(t)) return 'receipt';
    }
    if (credit && (saleVerb || party)) return 'credit_sale';
    if (/\b(sold|sell|sale|sales|supplied|supply)\b|customer paid|received payment/.test(t)) return 'sale';

    const category = detectCategory(t);
    if (purchaseVerb) return category ? 'expense' : 'purchase';
    if (/\b(paid|pay|spent|spend|expense|gave|give|cost)\b/.test(t) || category) return 'expense';
    return 'unknown';
  }

  /* ---------- building entries ---------- */

  function splitItems(body) {
    return body.split(/(?:;|\s+&\s+|,\s*|\s+and\s+)(?=(?:i\s+)?(?:sold|sell|bought|buy|paid|pay|spent|gave|give|collect|received|took)\b)/i)
      .map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function buildEntry(text, ctx) {
    const clean = text.replace(DATE_RX, ' ').replace(TIME_RX, ' ').trim();
    const party = findParty(clean);
    const type = classify(clean, party);
    if (type === 'unknown' && !/\d/.test(clean)) return null; // chatter such as "Good evening ma"

    const amt = resolveAmount(clean);
    const lower = clean.toLowerCase();
    const soft = [];
    if (amt.ambiguousQty) {
      soft.push('Is ₦' + amt.amount.toLocaleString('en-NG') + ' the total for ' + amt.qty + ' units, or the price of each? Fix the amount and confirm.');
    }
    if (amt.multiple) soft.push('More than one amount found in this message. Check the amount used.');
    if (type === 'credit_sale' && !/\b(sold|sell|sale|supplied|collect|collected|took|gave|give)\b/.test(lower)) {
      soft.push('This looks like a debt notice. Confirm it is a new credit sale.');
    }

    const usesParty = type === 'credit_sale' || type === 'receipt' || type === 'sale' || type === 'credit_purchase';
    return {
      id: newId(),
      date: ctx.date,
      sender: ctx.sender || '',
      raw: text,
      type: type,
      amount: amt.amount,
      qty: amt.qty,
      party: usesParty ? party : '',
      item: extractItem(clean, party),
      category: type === 'expense' ? (detectCategory(lower) || 'Other expenses') : (type === 'purchase' ? 'Purchases' : ''),
      method: detectMethod(lower),
      soft: soft,
      confirmed: false,
      approved: false,
      rejected: false
    };
  }

  function parseMessage(body, ctx) {
    return splitItems(body).map(function (part) { return buildEntry(part, ctx); }).filter(Boolean);
  }

  /*
   * Parse a pasted WhatsApp export or plain lines.
   * opts.defaultDate (YYYY-MM-DD) is used when a line has no date.
   */
  function parseChat(text, opts) {
    const defaultDate = (opts && opts.defaultDate) || new Date().toISOString().slice(0, 10);
    const entries = [];
    let skipped = 0;
    let last = { date: defaultDate, sender: '' };

    String(text || '').split(/\r?\n/).forEach(function (rawLine) {
      const line = rawLine.replace(/[‎‏]/g, '').trim();
      if (!line) return;
      let body = line;
      const m = PREFIX_RX.exec(line);
      if (m) {
        const rest = m[7];
        const colon = rest.indexOf(': ');
        if (colon === -1) { skipped += 1; return; } // system line with no sender
        last = { date: toIsoDate(m[1], m[2], m[3]), sender: rest.slice(0, colon).trim() };
        body = rest.slice(colon + 2).trim();
      }
      if (SYSTEM_RX.test(body)) { skipped += 1; return; }
      const found = parseMessage(body, last);
      if (!found.length) skipped += 1;
      found.forEach(function (e) { entries.push(e); });
    });
    return { entries: entries, skipped: skipped };
  }

  return {
    parseChat: parseChat,
    parseMessage: parseMessage,
    resolveAmount: resolveAmount,
    classify: classify,
    detectCategory: detectCategory,
    CATEGORIES: CATEGORY_RULES.map(function (r) { return r[0]; }).concat(['Other expenses'])
  };
});
