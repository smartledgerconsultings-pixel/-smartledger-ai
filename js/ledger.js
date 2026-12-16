/*
 * SmartLedger AI - ledger engine
 * Double-entry journal, review flags and financial statements built from entries.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SLLedger = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TYPES = {
    sale: 'Cash sale',
    credit_sale: 'Credit sale',
    receipt: 'Debt payment received',
    expense: 'Expense',
    purchase: 'Stock purchase',
    credit_purchase: 'Stock bought on credit',
    drawings: 'Owner drawings',
    capital: 'Capital added',
    unknown: 'Unclear'
  };

  function money(n) {
    const v = Math.round((n || 0) * 100) / 100;
    return (v < 0 ? '-₦' : '₦') + Math.abs(v).toLocaleString('en-NG', { maximumFractionDigits: 2 });
  }

  function norm(s) { return String(s || '').trim().toLowerCase(); }

  function median(values) {
    const s = values.slice().sort(function (a, b) { return a - b; });
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  /* Debit and credit lines for one entry. */
  function journalFor(e) {
    const cashAcct = e.method === 'Bank' ? 'Bank' : 'Cash';
    const amt = Number(e.amount) || 0;
    switch (e.type) {
      case 'sale': return [[cashAcct, amt, 0], ['Sales', 0, amt]];
      case 'credit_sale': return [['Debtors', amt, 0], ['Sales', 0, amt]];
      case 'receipt': return [[cashAcct, amt, 0], ['Debtors', 0, amt]];
      case 'expense': return [[e.category || 'Other expenses', amt, 0], [cashAcct, 0, amt]];
      case 'purchase': return [['Purchases', amt, 0], [cashAcct, 0, amt]];
      case 'credit_purchase': return [['Purchases', amt, 0], ['Creditors', 0, amt]];
      case 'drawings': return [['Drawings', amt, 0], [cashAcct, 0, amt]];
      case 'capital': return [[cashAcct, amt, 0], ['Capital', 0, amt]];
      default: return [];
    }
  }

  /* Problems the owner must fix before an entry can enter the books. */
  function blockers(e) {
    const out = [];
    if (!e.type || e.type === 'unknown') out.push('Choose what kind of entry this is.');
    if (!(Number(e.amount) > 0)) out.push('Amount is missing.');
    if ((e.type === 'credit_sale' || e.type === 'receipt') && !norm(e.party)) out.push('Add the customer name.');
    return out;
  }

  function isPosted(e) {
    if (e.rejected) return false;
    if (blockers(e).length) return false;
    if (e.soft && e.soft.length && !e.confirmed) return false;
    return true;
  }

  function sortedPosted(entries) {
    return entries.map(function (e, i) { return { e: e, i: i }; })
      .filter(function (x) { return isPosted(x.e); })
      .sort(function (a, b) { return a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i; })
      .map(function (x) { return x.e; });
  }

  /*
   * Recompute flags and status for every entry. Mutates e.flags and e.status.
   * flag = { level: 'owner' | 'accountant', text }
   */
  function evaluate(entries, opening) {
    entries.forEach(function (e) {
      e.flags = [];
      blockers(e).forEach(function (t) { e.flags.push({ level: 'owner', hard: true, text: t }); });
      if (!e.confirmed) (e.soft || []).forEach(function (t) { e.flags.push({ level: 'owner', text: t }); });
    });

    const posted = sortedPosted(entries);
    const add = function (e, text) { e.flags.push({ level: 'accountant', text: text }); };

    // Possible duplicates
    const seen = {};
    posted.forEach(function (e) {
      const key = [e.date, e.type, Number(e.amount), norm(e.party), norm(e.item), norm(e.category)].join('|');
      if (seen[key]) add(e, 'Possible duplicate of an earlier entry on the same day.');
      else seen[key] = true;
    });

    // Unusually large amounts compared with the same type
    const byType = {};
    posted.forEach(function (e) { (byType[e.type] = byType[e.type] || []).push(Number(e.amount)); });
    posted.forEach(function (e) {
      const list = byType[e.type];
      if (list.length >= 5) {
        const med = median(list);
        if (med > 0 && Number(e.amount) > 5 * med) {
          add(e, 'Unusually large: about ' + Math.round(Number(e.amount) / med) + ' times the usual ' + money(med) + '. Possible typing error.');
        }
      }
    });

    // Receipts above the balance owed, and cash going negative
    const owed = {};
    let cash = Number(opening) || 0;
    let negativeFlagged = false;
    posted.forEach(function (e) {
      const key = norm(e.party);
      const amt = Number(e.amount);
      if (e.type === 'credit_sale') owed[key] = (owed[key] || 0) + amt;
      if (e.type === 'receipt') {
        const bal = owed[key] || 0;
        if (amt > bal + 0.5) add(e, 'Receipt of ' + money(amt) + ' is more than the ' + money(bal) + ' recorded as owed by ' + e.party + '.');
        owed[key] = bal - amt;
      }
      journalFor(e).forEach(function (l) {
        if (l[0] === 'Cash' || l[0] === 'Bank') cash += l[1] - l[2];
      });
      if (cash < -0.5 && !negativeFlagged) {
        add(e, 'Cash and bank would be negative after this entry. A sale or the opening balance may be missing.');
        negativeFlagged = true;
      } else if (cash >= 0) {
        negativeFlagged = false;
      }
    });

    entries.forEach(function (e) {
      const owner = e.flags.some(function (f) { return f.level === 'owner'; });
      const acct = e.flags.some(function (f) { return f.level === 'accountant'; });
      if (e.rejected) e.status = 'rejected';
      else if (owner) e.status = 'needs_owner';
      else if (acct && !e.approved) e.status = 'needs_accountant';
      else e.status = 'ok';
    });
    return entries;
  }

  /* Statements built from every posted entry. */
  function buildBooks(entries, opening) {
    const posted = sortedPosted(entries);
    const journal = [];
    const bal = {};
    const post = function (date, ref, narration, account, dr, cr) {
      journal.push({ date: date, ref: ref, narration: narration, account: account, dr: dr, cr: cr });
      bal[account] = bal[account] || { dr: 0, cr: 0 };
      bal[account].dr += dr;
      bal[account].cr += cr;
    };

    const open = Number(opening) || 0;
    if (open > 0) {
      post('', 'OPEN', 'Opening cash', 'Cash', open, 0);
      post('', 'OPEN', 'Opening cash', 'Capital', 0, open);
    }
    const debtors = {};
    let cashIn = open, cashOut = 0;
    posted.forEach(function (e) {
      const narration = [TYPES[e.type], e.party, e.item].filter(Boolean).join(' - ');
      journalFor(e).forEach(function (l) {
        post(e.date, e.id, narration, l[0], l[1], l[2]);
        if (l[0] === 'Cash' || l[0] === 'Bank') { cashIn += l[1]; cashOut += l[2]; }
      });
      const key = norm(e.party);
      if (e.type === 'credit_sale') debtors[key] = { name: e.party, owed: ((debtors[key] || {}).owed || 0) + Number(e.amount) };
      if (e.type === 'receipt') {
        const cur = debtors[key] || { name: e.party, owed: 0 };
        cur.owed -= Number(e.amount);
        debtors[key] = cur;
      }
    });

    const net = function (a) { return bal[a] ? bal[a].dr - bal[a].cr : 0; };
    const nonExpense = ['Cash', 'Bank', 'Debtors', 'Creditors', 'Capital', 'Drawings', 'Sales', 'Purchases'];
    const expenses = Object.keys(bal).filter(function (a) { return nonExpense.indexOf(a) === -1; })
      .map(function (a) { return { account: a, amount: net(a) }; })
      .sort(function (a, b) { return b.amount - a.amount; });
    const totalExpenses = expenses.reduce(function (s, x) { return s + x.amount; }, 0);

    const sales = -net('Sales');
    const purchases = net('Purchases');
    const gross = sales - purchases;
    const netProfit = gross - totalExpenses;

    const cash = net('Cash'), bank = net('Bank'), debt = net('Debtors');
    const totalAssets = cash + bank + debt;
    const creditors = -net('Creditors');
    const capital = -net('Capital');
    const drawings = net('Drawings');
    const equity = capital - drawings + netProfit;

    let dr = 0, cr = 0;
    journal.forEach(function (l) { dr += l.dr; cr += l.cr; });

    return {
      journal: journal,
      trial: { dr: dr, cr: cr, balanced: Math.abs(dr - cr) < 0.01 },
      income: { sales: sales, purchases: purchases, gross: gross, expenses: expenses, totalExpenses: totalExpenses, net: netProfit },
      balance: {
        cash: cash, bank: bank, debtors: debt, totalAssets: totalAssets,
        creditors: creditors, capital: capital, drawings: drawings, profit: netProfit, equity: equity,
        totalLE: creditors + equity, balanced: Math.abs(totalAssets - (creditors + equity)) < 0.01
      },
      debtors: Object.keys(debtors).map(function (k) { return debtors[k]; })
        .filter(function (d) { return d.owed > 0.5; }).sort(function (a, b) { return b.owed - a.owed; }),
      overpaid: Object.keys(debtors).map(function (k) { return debtors[k]; })
        .filter(function (d) { return d.owed < -0.5; }).map(function (d) { return { name: d.name, amount: -d.owed }; }),
      cashSummary: { in: cashIn, out: cashOut, closing: cash + bank, cash: cash, bank: bank },
      counts: {
        posted: posted.length,
        needsOwner: entries.filter(function (e) { return e.status === 'needs_owner'; }).length,
        needsAccountant: entries.filter(function (e) { return e.status === 'needs_accountant'; }).length,
        rejected: entries.filter(function (e) { return e.status === 'rejected'; }).length
      }
    };
  }

  return { TYPES: TYPES, money: money, journalFor: journalFor, blockers: blockers, isPosted: isPosted, evaluate: evaluate, buildBooks: buildBooks };
});
