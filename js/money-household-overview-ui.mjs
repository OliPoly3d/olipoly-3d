import { householdOverview } from './money-household-overview.mjs';
import { revealSection } from './money-sections.mjs';
import { categoryAccent } from './money-home.mjs';
import { categorySymbol } from './money-visual-extras.mjs';

const $ = (id) => document.getElementById(id);
const money = (value) =>
  value == null
    ? 'Needs review'
    : new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
      }).format(value / 100);
const date = (value) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value + 'T12:00:00Z'));
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function button(text, action) {
  const b = node('button', text);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function heading(text, action, label) {
  const row = node('div', undefined, 'section-heading');
  row.append(node('h3', text));
  if (action) row.append(button(label, action));
  return row;
}
function amountRow(label, value, note) {
  const row = node('div', undefined, 'household-line'),
    name = node('div');
  name.append(node('span', label));
  if (note) name.append(node('small', note));
  row.append(name, node('strong', money(value)));
  return row;
}

export function setupHouseholdOverview({
  getDraft,
  today,
  workspace,
  hasPreview,
}) {
  function manage(id) {
    revealSection($(id));
    $(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function render(plan = getDraft()) {
    if (!plan) return;
    $('app').dataset.overviewPreview = String(hasPreview());
    // Hidden views are rendered when selected, keeping ordinary entry updates light.
    if (workspace.current() !== 'overview') return;
    const month = $('budgetMonth').value || today().slice(0, 7),
      view = householdOverview(plan, month, today()),
      root = $('householdOverview');
    root.replaceChildren();
    const title = node('div', undefined, 'section-heading household-heading'),
      intro = node('div');
    intro.append(
      node('span', 'YOUR HOUSEHOLD AT A GLANCE', 'eyebrow'),
      node(
        'h2',
        new Intl.DateTimeFormat('en-US', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(month + '-01T12:00:00Z')),
      ),
    );
    title.append(intro);
    root.append(title);
    root.append(
      node(
        'p',
        view.past
          ? 'Recorded activity for this past month.'
          : 'Your month if budgets are met and scheduled payments happen.',
        'help',
      ),
    );
    if (view.partial)
      root.append(
        node(
          'p',
          'Tracking began partway through this month. Opening balances start at your snapshot date.',
          'notice',
        ),
      );

    const metrics = node('div', undefined, 'household-metrics');
    const cards = [
      [
        'Monthly income',
        money(view.totals.income),
        'All household cash deposits',
      ],
      [
        view.past ? 'Recorded cash outflow' : 'Budgeted cash outflow',
        view.missing.length ? 'Needs review' : money(view.totals.outflow),
        'Bills, card payments & spending',
      ],
      [
        'Monthly net',
        view.missing.length ? 'Needs review' : money(view.totals.net),
        'Income less cash outflow',
      ],
    ];
    for (const [label, value, note] of cards) {
      const card = node('div', undefined, 'household-stat');
      card.append(
        node('span', label),
        node('strong', value),
        node('small', note),
      );
      metrics.append(card);
    }
    const extra = node('div', undefined, 'household-stat household-extra');
    extra.setAttribute('data-debt-private', '');
    const starts = view.eligibility && month < view.eligibility.slice(0, 7),
      blocked =
        view.creditWarnings.length ||
        view.overdue.some((t) =>
          t.entries.some((e) => e.account === view.mainAccount?.id),
        ) ||
        view.missing.length;
    extra.append(
      node('span', 'Possible extra card payment'),
      node(
        'strong',
        view.past
          ? '—'
          : starts
            ? 'Starts ' + date(view.eligibility)
            : blocked
              ? 'Review first'
              : money(view.debtRoom),
      ),
      node('small', 'Conditional month-end room; no payment is scheduled.'),
    );
    metrics.append(extra);
    root.append(metrics);
    if (!view.past) {
      const explanation = node(
        'p',
        `Extra-payment room protects ${money(view.mainAccount?.reserve || 0)} in ${view.mainAccount?.name || 'checking'} through ${date(view.capacity?.end || month + '-01')}, ${view.capacity?.end?.slice(0, 4) || ''}. Recheck the debt advice on Today before paying.`,
        'help',
      );
      explanation.setAttribute('data-debt-private', '');
      root.append(explanation);
    }
    if (view.totals.adjustments)
      root.append(
        node(
          'p',
          'Balance corrections this month: ' +
            money(view.totals.adjustments) +
            '. These change cash separately from income and spending.',
          'help',
        ),
      );
    const graph = node('div', undefined, 'household-flow');
    graph.setAttribute('role', 'img');
    graph.setAttribute(
      'aria-label',
      `Monthly income ${money(view.totals.income)}; ${view.missing.length ? 'known ' : ''}cash outflow ${money(view.totals.outflow)}`,
    );
    const maximum = Math.max(1, view.totals.income, view.totals.outflow);
    for (const [label, value, cls] of [
      ['Income', view.totals.income, 'income'],
      ['Outflow', view.totals.outflow, 'outflow'],
    ]) {
      const row = node('div', undefined, 'household-flow-row');
      row.append(node('span', label));
      const track = node('div', undefined, 'household-track'),
        bar = node('i', undefined, cls);
      bar.style.width = (Math.max(0, value) / maximum) * 100 + '%';
      track.append(bar);
      row.append(track, node('strong', money(value)));
      graph.append(row);
    }
    root.append(graph);

    if (view.overdue.length || view.missing.length) {
      const warning = node('div', undefined, 'notice household-review');
      warning.append(node('strong', 'A few items need a decision'));
      if (view.overdue.length) {
        warning.append(
          node(
            'p',
            view.overdue
              .map((t) => `${t.description} (${date(t.date)})`)
              .join(' · '),
          ),
          button('Review expected items', () => manage('confidenceSection')),
          node(
            'small',
            'Estimates omit unresolved past-due items. Record, reschedule or skip them in review.',
          ),
        );
      }
      if (view.missing.length)
        warning.append(
          node(
            'p',
            'Missing category targets: ' +
              [...new Set(view.missing.map((i) => i.category))].join(', '),
          ),
          button('Set missing targets', () => manage('spendingSection')),
        );
      root.append(warning);
    }
    if (view.creditWarnings.length) {
      const warning = node('details', undefined, 'household-review');
      warning.setAttribute('data-debt-private', '');
      warning.append(node('summary', 'Debt estimate needs a terms review'));
      for (const text of view.creditWarnings)
        warning.append(node('p', text, 'help'));
      warning.append(
        button('Review debt terms', () => manage('creditSection')),
      );
      root.append(warning);
    }

    const accounts = node('section', undefined, 'household-section');
    accounts.append(
      heading(
        'Where the month starts and ends',
        () => manage('summarySection'),
        'All accounts',
      ),
    );
    const accountCards = node('div', undefined, 'household-accounts');
    for (const a of view.accounts) {
      const card = node('article', undefined, 'household-account');
      card.append(node('h4', a.name));
      card.append(
        amountRow('Month start', a.opening),
        amountRow(
          view.past ? 'Recorded month end' : 'Estimated month end',
          a.ending,
        ),
      );
      if (a.unresolved.length)
        card.append(
          node(
            'small',
            'Past-due items need review before relying on this estimate.',
            'low',
          ),
        );
      accountCards.append(card);
    }
    accounts.append(accountCards);
    root.append(accounts);

    const income = node('section', undefined, 'household-section');
    income.append(
      heading(
        '1. Money coming in',
        () => manage('incomeSection'),
        'Manage income',
      ),
    );
    if (!view.income.length)
      income.append(
        node('p', 'No income recorded or scheduled for this month.', 'help'),
      );
    for (const pay of view.income) {
      const card = node('article', undefined, 'household-pay');
      card.append(
        amountRow(
          `${date(pay.date)} · ${pay.person}`,
          pay.total,
          pay.expected ? 'Expected' : 'Recorded / pending',
        ),
      );
      for (const part of pay.parts)
        card.append(amountRow(part.name, part.amount));
      income.append(card);
    }
    root.append(income);

    const bills = node('section', undefined, 'household-section');
    bills.append(
      heading(
        '2. Bills & payments by account',
        () => manage('billsSection'),
        'Manage bills',
      ),
    );
    bills.append(
      node(
        'p',
        'Card payments do not spend the category again. Transfers between your cash accounts are excluded from total cash outflow.',
        'help',
      ),
    );
    if (!view.bills.length)
      bills.append(
        node('p', 'No recurring bills or transfers for this month.', 'help'),
      );
    for (const group of view.bills) {
      const block = node('div', undefined, 'household-bill-group');
      block.append(node('h4', group.name));
      const paid = node('details');
      paid.append(node('summary', 'Already recorded'));
      for (const bill of group.rows) {
        const line = amountRow(
          bill.assumption
            ? bill.target + ' · month-end payoff assumption'
            : bill.name,
          bill.amount,
          `${date(bill.date)} · ${bill.status}`,
        );
        if (bill.debt) line.setAttribute('data-debt-private', '');
        if (bill.status === 'Recorded') paid.append(line);
        else block.append(line);
      }
      if (group.rows.some((b) => b.status === 'Recorded')) block.append(paid);
      bills.append(block);
    }
    root.append(bills);

    const budgets = node('section', undefined, 'household-section');
    budgets.append(
      heading(
        '3. Spending allowances',
        () => manage('spendingSection'),
        'Edit budgets',
      ),
    );
    const all = view.categorySummary.all;
    budgets.append(
      amountRow(
        'Left across all categories',
        all.missing ? null : all.remaining,
        `${money(all.spent)} spent of ${money(all.budget)} planned, including YOY extras.`,
      ),
    );
    budgets.append(
      node(
        'p',
        'Weekly guides average what is left through month-end. A larger dated cost may use more in one week.',
        'help',
      ),
    );
    const tiles = node('div', undefined, 'household-budgets');
    for (const b of view.categories) {
      const tile = node('article', undefined, 'household-budget');
      tile.style.setProperty('--category-accent', categoryAccent(b.name));
      const label = node('h4', b.displayName);
      label.append(categorySymbol(b.name));
      tile.append(
        label,
        node(
          'strong',
          money(b.remaining) + (b.remaining === null ? '' : ' left'),
        ),
      );
      const track = node('div', undefined, 'household-track'),
        bar = node('i');
      bar.style.width =
        Math.min(
          100,
          Math.max(0, b.allowance ? (b.spent / b.allowance) * 100 : 0),
        ) + '%';
      track.append(bar);
      tile.append(
        track,
        node(
          'small',
          `${money(b.spent)} spent / ${money(b.allowance)} planned`,
        ),
      );
      if (b.weekly !== null)
        tile.append(
          node(
            'p',
            `${money(b.weekly)} / next 7 days${b.daysLeft < 7 ? ' (month ends sooner)' : ''}`,
            'household-weekly',
          ),
        );
      else if (!view.past)
        tile.append(
          node(
            'p',
            b.timing.mode === 'date'
              ? 'Set aside for ' + date(b.timing.date)
              : 'Set aside for this month',
            'household-weekly',
          ),
        );
      if (b.seasonal) {
        tile.append(
          node(
            'p',
            view.yoyItems
              .slice(0, 3)
              .map((i) => i.name)
              .join(' · ') +
              (view.yoyItems.length > 3
                ? ` · +${view.yoyItems.length - 3} more`
                : ''),
            'help',
          ),
        );
        const details = node('details');
        details.append(node('summary', 'What YOY extras cover'));
        for (const item of view.yoyItems)
          details.append(amountRow(item.name, item.expected));
        if (b.yoyMoves?.[month])
          details.append(amountRow('Budget moved in / out', b.yoyMoves[month]));
        details.append(
          node(
            'small',
            'These items explain the allowance above; they are included once. Spending is tracked against the combined YOY category.',
          ),
        );
        tile.append(details);
      }
      tiles.append(tile);
    }
    budgets.append(tiles);
    root.append(budgets);
    const footer = node('div', undefined, 'row-actions');
    footer.append(
      button('Detailed tools', () => workspace.select('today')),
      button('Plan ahead', () => workspace.select('plan')),
    );
    root.append(footer);
  }
  document.addEventListener('money-view-changed', () => render());
  return {
    render,
    clear() {
      $('householdOverview').replaceChildren();
      delete $('app').dataset.overviewPreview;
    },
  };
}
