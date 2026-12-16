/* SmartLedger AI - user interface */
(function () {
  'use strict';
  const P = window.SLParser, L = window.SLLedger;
  const $ = (id) => document.getElementById(id);
  const STORE = 'smartledger-ai-v1';
  const TYPE_OPTIONS = Object.keys(L.TYPES);
  const todayIso = () => new Date().toISOString().slice(0, 10);

  const state = { biz: 'Mama Ibiba Foods', opening: 0, defaultDate: todayIso(), entries: [], reviewer: '', reviewedOn: '', filter: 'needs' };

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage unavailable */ } }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (saved && Array.isArray(saved.entries)) Object.assign(state, saved);
    } catch (e) { /* ignore */ }
  }
  function say(msg) { $('capture-status').textContent = msg; }
  function recompute() { L.evaluate(state.entries, state.opening); save(); }
  function find(id) { return state.entries.find((e) => e.id === id); }

  /* ---------- tabs ---------- */
  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
    if (name === 'owner') renderOwner();
    if (name === 'accountant') renderAccountant();
    if (name === 'reports') renderReports();
  }

  function renderPills() {
    const owner = state.entries.filter((e) => e.status === 'needs_owner').length;
    const acct = state.entries.filter((e) => e.status === 'needs_accountant').length;
    [['pill-owner', owner], ['pill-acct', acct]].forEach(([id, n]) => { $(id).textContent = n; $(id).classList.toggle('zero', n === 0); });
  }

  /* ---------- capture ---------- */
  function processText() {
    state.biz = $('biz').value.trim() || 'My business';
    state.opening = Number($('opening').value) || 0;
    state.defaultDate = $('default-date').value || todayIso();
    const text = $('chat').value;
    if (!text.trim()) { say('Paste or type some messages first.'); return; }
    const r = P.parseChat(text, { defaultDate: state.defaultDate });
    state.entries = state.entries.concat(r.entries);
    $('chat').value = '';
    recompute(); renderPills();
    say(r.entries.length + ' entries created. ' + r.skipped + ' lines skipped as chatter. Go to Owner review to confirm the unclear ones.');
    showTab('owner');
  }

  function setupVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $('btn-voice');
    if (!SR) { btn.disabled = true; $('voice-note').textContent = 'Voice notes need Chrome or Edge. You can still type or paste messages.'; return; }
    $('voice-note').textContent = 'Voice notes use your browser’s speech recognition (needs internet). Say one sale or expense, then stop.';
    let rec = null, on = false;
    btn.addEventListener('click', () => {
      if (on && rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = 'en-NG'; rec.interimResults = false; rec.maxAlternatives = 1;
      rec.onstart = () => { on = true; btn.classList.add('recording'); btn.textContent = 'Listening… tap to stop'; };
      rec.onend = () => { on = false; btn.classList.remove('recording'); btn.textContent = 'Record a voice note'; };
      rec.onerror = (e) => say('Voice note failed: ' + e.error + '. Try typing instead.');
      rec.onresult = (ev) => {
        const text = ev.results[0][0].transcript;
        const box = $('chat');
        box.value = (box.value ? box.value.replace(/\s*$/, '\n') : '') + text;
        say('Heard: “' + text + '”. Press “Turn messages into entries”.');
      };
      rec.start();
    });
  }

  /* ---------- owner review ---------- */
  function opts(list, value) { return list.map((o) => '<option' + (o === value ? ' selected' : '') + '>' + esc(o) + '</option>').join(''); }

  function renderOwner() {
    const list = state.entries.filter((e) => state.filter === 'all' || e.status === 'needs_owner');
    $('owner-empty').textContent = list.length ? '' : (state.entries.length ? 'Nothing needs you right now. Switch to “All entries” to see everything.' : 'No entries yet. Go to Capture and add some messages.');
    if (!list.length) { $('entries-table').innerHTML = ''; return; }
    const head = '<tr><th>Date</th><th>Message</th><th>Type</th><th>Customer / item</th><th>Category</th><th>Paid by</th><th class="num">Amount ₦</th><th>Status</th><th></th></tr>';
    const rows = list.map((e) => {
      const flags = (e.flags || []).filter((f) => f.level === 'owner' || !e.approved).map((f) => '<p class="flag ' + f.level + '">' + esc(f.text) + '</p>').join('');
      const typeSel = '<select data-id="' + e.id + '" data-f="type">' + TYPE_OPTIONS.map((t) => '<option value="' + t + '"' + (t === e.type ? ' selected' : '') + '>' + esc(L.TYPES[t]) + '</option>').join('') + '</select>';
      const cat = e.type === 'expense' ? '<select data-id="' + e.id + '" data-f="category">' + opts(P.CATEGORIES, e.category) + '</select>' : '<span class="muted">-</span>';
      const label = { ok: 'In the books', needs_owner: 'Needs you', needs_accountant: 'With accountant', rejected: 'Removed' }[e.status];
      const confirm = e.soft && e.soft.length && !e.confirmed ? '<button class="btn small" data-act="confirm" data-id="' + e.id + '">Confirm</button> ' : '';
      return '<tr><td><input type="date" value="' + esc(e.date) + '" data-id="' + e.id + '" data-f="date"></td>' +
        '<td class="raw">' + esc(e.raw) + '</td><td>' + typeSel + '</td>' +
        '<td><input placeholder="Customer" value="' + esc(e.party) + '" data-id="' + e.id + '" data-f="party"><br><input placeholder="Item" value="' + esc(e.item) + '" data-id="' + e.id + '" data-f="item"></td>' +
        '<td>' + cat + '</td>' +
        '<td><select data-id="' + e.id + '" data-f="method">' + opts(['Cash', 'Bank'], e.method) + '</select></td>' +
        '<td class="num"><input class="amt" type="number" min="0" step="any" value="' + (e.amount == null ? '' : e.amount) + '" data-id="' + e.id + '" data-f="amount"></td>' +
        '<td><span class="chip ' + e.status + '">' + label + '</span>' + flags + '</td>' +
        '<td>' + confirm + '<button class="btn small ghost" data-act="remove" data-id="' + e.id + '">Remove</button></td></tr>';
    }).join('');
    $('entries-table').innerHTML = head + rows;
  }

  function onOwnerChange(ev) {
    const t = ev.target; const e = find(t.dataset.id);
    if (!e || !t.dataset.f) return;
    const f = t.dataset.f;
    if (f === 'amount') e.amount = t.value === '' ? null : Number(t.value);
    else e[f] = t.value;
    if (f === 'type' && e.type === 'expense' && !e.category) e.category = 'Other expenses';
    if (f === 'amount' || f === 'type') { e.approved = false; }
    recompute(); renderPills(); renderOwner();
  }

  function onOwnerClick(ev) {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const e = find(b.dataset.id); if (!e) return;
    if (b.dataset.act === 'confirm') e.confirmed = true;
    if (b.dataset.act === 'remove') state.entries = state.entries.filter((x) => x.id !== e.id);
    recompute(); renderPills(); renderOwner();
  }

  /* ---------- accountant ---------- */
  function renderAccountant() {
    $('reviewer').value = state.reviewer || '';
    const items = state.entries.filter((e) => e.status === 'needs_accountant' || ((e.flags || []).some((f) => f.level === 'accountant') && (e.approved || e.rejected)));
    const waitingOwner = state.entries.filter((e) => e.status === 'needs_owner').length;
    let html = '';
    if (waitingOwner) html += '<p class="muted">' + waitingOwner + ' entries are still waiting for the owner and are not shown here.</p>';
    if (!items.length) html += '<p class="muted">Nothing for the accountant to review.</p>';
    html += items.map((e) => {
      const done = e.approved || e.rejected;
      const summary = [L.TYPES[e.type], e.party, e.item].filter(Boolean).join(' · ');
      const flags = (e.flags || []).filter((f) => f.level === 'accountant').map((f) => '<p class="flag accountant">' + esc(f.text) + '</p>').join('');
      const actions = done ? '<span class="chip ' + (e.approved ? 'ok' : 'rejected') + '">' + (e.approved ? 'Approved' : 'Rejected') + '</span> <button class="btn small ghost" data-act="reopen" data-id="' + e.id + '">Undo</button>'
        : '<button class="btn small primary" data-act="approve" data-id="' + e.id + '">Approve</button> <button class="btn small ghost" data-act="reject" data-id="' + e.id + '">Reject</button>';
      return '<div class="acard' + (done ? ' done' : '') + '"><div class="top"><div><b>' + esc(summary) + '</b> · ' + L.money(e.amount) + ' · ' + esc(e.date) + '<div class="raw">“' + esc(e.raw) + '”</div></div><div>' + actions + '</div></div>' + flags + '</div>';
    }).join('');
    $('acct-list').innerHTML = html;
  }

  function onAcctClick(ev) {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const e = find(b.dataset.id); if (!e) return;
    state.reviewer = $('reviewer').value.trim() || state.reviewer;
    if (b.dataset.act === 'approve') { e.approved = true; e.rejected = false; }
    if (b.dataset.act === 'reject') { e.rejected = true; e.approved = false; }
    if (b.dataset.act === 'reopen') { e.rejected = false; e.approved = false; }
    state.reviewedOn = todayIso();
    recompute(); renderPills(); renderAccountant();
  }

  function approveAll() {
    state.reviewer = $('reviewer').value.trim() || state.reviewer;
    state.entries.forEach((e) => { if (e.status === 'needs_accountant') e.approved = true; });
    state.reviewedOn = todayIso();
    recompute(); renderPills(); renderAccountant();
  }

  /* ---------- reports ---------- */
  function booksNow() { return L.buildBooks(state.entries, state.opening); }
  const m = L.money;

  function stampHtml(b) {
    if (b.counts.needsOwner || b.counts.needsAccountant) {
      return '<span class="stamp wait">Draft: ' + b.counts.needsOwner + ' waiting for owner, ' + b.counts.needsAccountant + ' waiting for accountant</span>';
    }
    if (!state.entries.length) return '';
    const who = state.reviewer ? ' by ' + esc(state.reviewer) : '';
    return '<span class="stamp good">Reviewed' + who + (state.reviewedOn ? ' on ' + esc(state.reviewedOn) : '') + '. All entries confirmed.</span>';
  }

  function renderReports() {
    const b = booksNow();
    const dates = state.entries.filter((e) => L.isPosted(e)).map((e) => e.date).sort();
    const period = dates.length ? dates[0] + ' to ' + dates[dates.length - 1] : 'no entries yet';
    $('report-head').innerHTML = '<div class="row between"><div><h2>' + esc(state.biz) + '</h2><p class="muted">Draft financial statements · ' + esc(period) + '</p>' + stampHtml(b) + '</div>' +
      '<div class="row" id="report-actions"><button class="btn primary" id="btn-xlsx">Download Excel</button><button class="btn" id="btn-print">Print or save PDF</button></div></div>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + m(b.income.sales) + '</b><span>Sales</span></div>' +
      '<div class="stat"><b>' + m(b.income.net) + '</b><span>Net profit</span></div>' +
      '<div class="stat"><b>' + m(b.cashSummary.closing) + '</b><span>Cash and bank</span></div>' +
      '<div class="stat"><b>' + m(b.debtors.reduce((s, d) => s + d.owed, 0)) + '</b><span>Owed to you</span></div></div>';

    const exp = b.income.expenses.map((x) => '<tr><td>' + esc(x.account) + '</td><td class="num">' + m(x.amount) + '</td></tr>').join('');
    const income = '<div class="card"><h3>Income statement</h3><table><tr><td>Sales</td><td class="num">' + m(b.income.sales) + '</td></tr>' +
      '<tr><td>Less: purchases of stock</td><td class="num">' + m(b.income.purchases) + '</td></tr>' +
      '<tr class="total"><td>Gross profit</td><td class="num">' + m(b.income.gross) + '</td></tr>' +
      '<tr><td colspan="2"><b>Expenses</b></td></tr>' + exp +
      '<tr class="total"><td>Total expenses</td><td class="num">' + m(b.income.totalExpenses) + '</td></tr>' +
      '<tr class="total"><td>Net profit</td><td class="num">' + m(b.income.net) + '</td></tr></table>' +
      '<p class="muted small">Purchases are treated as cost of sales. Closing stock is not counted.</p></div>';

    const bs = b.balance;
    const balance = '<div class="card"><h3>Balance sheet</h3><table>' +
      '<tr><td>Cash</td><td class="num">' + m(bs.cash) + '</td></tr><tr><td>Bank</td><td class="num">' + m(bs.bank) + '</td></tr><tr><td>Debtors</td><td class="num">' + m(bs.debtors) + '</td></tr>' +
      '<tr class="total"><td>Total assets</td><td class="num">' + m(bs.totalAssets) + '</td></tr>' +
      '<tr><td>Creditors</td><td class="num">' + m(bs.creditors) + '</td></tr>' +
      '<tr><td>Capital</td><td class="num">' + m(bs.capital) + '</td></tr><tr><td>Add: net profit</td><td class="num">' + m(bs.profit) + '</td></tr><tr><td>Less: drawings</td><td class="num">' + m(bs.drawings) + '</td></tr>' +
      '<tr class="total"><td>Total liabilities and equity</td><td class="num">' + m(bs.totalLE) + '</td></tr></table>' +
      '<p class="muted small">' + (bs.balanced ? 'Balanced: assets equal liabilities plus equity.' : 'Does not balance. Check the entries.') + '</p></div>';

    const debtors = '<div class="card"><h3>Who owes you</h3>' + (b.debtors.length ? '<table><tr><th>Customer</th><th class="num">Balance</th></tr>' + b.debtors.map((d) => '<tr><td>' + esc(d.name) + '</td><td class="num">' + m(d.owed) + '</td></tr>').join('') + '</table>' : '<p class="muted">No customer debts.</p>') +
      b.overpaid.map((o) => '<p class="flag accountant">' + esc(o.name) + ' has paid ' + m(o.amount) + ' more than recorded as owed. This reduces the debtors total above.</p>').join('') + '</div>';

    const cs = b.cashSummary;
    const cash = '<div class="card"><h3>Cash movement</h3><table><tr><td>Money in (incl. opening cash)</td><td class="num">' + m(cs.in) + '</td></tr><tr><td>Money out</td><td class="num">' + m(cs.out) + '</td></tr><tr class="total"><td>Closing cash and bank</td><td class="num">' + m(cs.closing) + '</td></tr></table></div>';

    const jr = b.journal.map((j) => '<tr><td>' + esc(j.date) + '</td><td>' + esc(j.account) + '</td><td>' + esc(j.narration) + '</td><td class="num">' + (j.dr ? m(j.dr) : '') + '</td><td class="num">' + (j.cr ? m(j.cr) : '') + '</td></tr>').join('');
    const journal = '<div class="card"><details><summary><b>Double-entry journal</b> (' + b.journal.length + ' lines · ' + (b.trial.balanced ? 'debits equal credits' : 'OUT OF BALANCE') + ')</summary><div class="scroll"><table><tr><th>Date</th><th>Account</th><th>Narration</th><th class="num">Debit</th><th class="num">Credit</th></tr>' + jr + '</table></div></details></div>';

    $('report-body').innerHTML = '<div class="grid2" style="grid-template-columns:1fr 1fr">' + income + balance + '</div><div class="grid2" style="grid-template-columns:1fr 1fr">' + debtors + cash + '</div>' + journal;
    $('btn-xlsx').addEventListener('click', exportExcel);
    $('btn-print').addEventListener('click', () => window.print());
  }

  function exportExcel() {
    const b = booksNow();
    const sheets = {
      Entries: [['Date', 'Type', 'Customer', 'Item', 'Category', 'Paid by', 'Amount', 'Status', 'Original message']].concat(
        state.entries.map((e) => [e.date, L.TYPES[e.type], e.party, e.item, e.category, e.method, e.amount, e.status, e.raw])),
      Journal: [['Date', 'Account', 'Narration', 'Debit', 'Credit']].concat(b.journal.map((j) => [j.date, j.account, j.narration, j.dr || '', j.cr || ''])),
      'Income statement': [['Item', 'Amount'], ['Sales', b.income.sales], ['Purchases', b.income.purchases], ['Gross profit', b.income.gross]]
        .concat(b.income.expenses.map((x) => [x.account, x.amount])).concat([['Total expenses', b.income.totalExpenses], ['Net profit', b.income.net]]),
      'Balance sheet': [['Item', 'Amount'], ['Cash', b.balance.cash], ['Bank', b.balance.bank], ['Debtors', b.balance.debtors], ['Total assets', b.balance.totalAssets],
        ['Creditors', b.balance.creditors], ['Capital', b.balance.capital], ['Net profit', b.balance.profit], ['Drawings', b.balance.drawings], ['Total liabilities and equity', b.balance.totalLE]],
      Debtors: [['Customer', 'Balance']].concat(b.debtors.map((d) => [d.name, d.owed]))
    };
    const name = (state.biz || 'SmartLedger').replace(/[^A-Za-z0-9 _-]/g, '') + ' books.xlsx';
    if (window.XLSX) {
      const wb = window.XLSX.utils.book_new();
      Object.keys(sheets).forEach((k) => window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(sheets[k]), k));
      window.XLSX.writeFile(wb, name);
    } else {
      const csv = sheets.Entries.map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = name.replace('.xlsx', '.csv'); a.click();
    }
  }

  /* ---------- start up ---------- */
  function init() {
    load();
    $('biz').value = state.biz; $('opening').value = state.opening || 0; $('default-date').value = state.defaultDate || todayIso();
    $('tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) showTab(b.dataset.tab); });
    $('btn-process').addEventListener('click', processText);
    $('btn-sample').addEventListener('click', () => {
      $('chat').value = window.SL_SAMPLE || ''; $('opening').value = 50000; $('biz').value = 'Mama Ibiba Foods';
      say('Sample week loaded. Press “Turn messages into entries”.');
    });
    $('file').addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader(); r.onload = () => { $('chat').value = r.result; say('File loaded. Press “Turn messages into entries”.'); }; r.readAsText(f);
    });
    $('btn-clear').addEventListener('click', () => { if (confirm('Remove all entries from this browser?')) { state.entries = []; state.reviewer = ''; state.reviewedOn = ''; recompute(); renderPills(); say('All entries cleared.'); } });
    $('entries-table').addEventListener('change', onOwnerChange);
    $('entries-table').addEventListener('click', onOwnerClick);
    $('owner-filter').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (!b) return; state.filter = b.dataset.f; document.querySelectorAll('#owner-filter button').forEach((x) => x.classList.toggle('active', x === b)); renderOwner(); });
    $('acct-list').addEventListener('click', onAcctClick);
    $('btn-approve-all').addEventListener('click', approveAll);
    $('biz').addEventListener('change', () => { state.biz = $('biz').value; save(); });
    $('opening').addEventListener('change', () => { state.opening = Number($('opening').value) || 0; recompute(); renderPills(); });
    setupVoice();
    recompute(); renderPills();
  }
  init();
})();
