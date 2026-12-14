import { num, round2, sumQty } from './format.js';

const inDateRange = (date, start, end) => {
  const value = String(date || '').slice(0, 10);
  return value && (!start || value >= start) && (!end || value <= end);
};

export function buildFinancialReport({
  deliveries = [],
  sales = [],
  returns = [],
  payments = [],
  printOrders = [],
  otherProductOrders = [],
  expenses = [],
  stores = [],
  start = '',
  end = '',
}) {
  const storeById = new Map(stores.map((store) => [store.id, store.name || '']));
  const rows = [];

  for (const delivery of deliveries) {
    if (delivery.payment_model !== 'invoice' || !inDateRange(delivery.delivery_date, start, end)) continue;
    rows.push({
      id: `delivery-${delivery.id}`,
      date: delivery.delivery_date,
      type: 'invoice_delivery',
      description: delivery.reference || 'Delivery',
      store: storeById.get(delivery.store_id) || '',
      income: num(delivery.total_value),
      credit: 0,
      expense: 0,
      cashReceived: 0,
    });
  }
  for (const sale of sales) {
    if (!inDateRange(sale.sale_date, start, end)) continue;
    rows.push({
      id: `sale-${sale.id}`,
      date: sale.sale_date,
      type: 'sale_income',
      description: sale.reference || 'Reported sale',
      store: storeById.get(sale.store_id) || '',
      income: num(sale.total_value),
      credit: 0,
      expense: 0,
      cashReceived: 0,
    });
  }
  for (const ret of returns) {
    if (!inDateRange(ret.return_date, start, end)) continue;
    rows.push({
      id: `return-${ret.id}`,
      date: ret.return_date,
      type: 'return_credit',
      description: ret.reference || 'Return credit',
      store: storeById.get(ret.store_id) || '',
      income: 0,
      credit: num(ret.credit_value),
      expense: 0,
      cashReceived: 0,
    });
  }
  for (const payment of payments) {
    if (!inDateRange(payment.payment_date, start, end)) continue;
    rows.push({
      id: `payment-${payment.id}`,
      date: payment.payment_date,
      type: 'payment_received',
      description: payment.reference || 'Payment received',
      store: storeById.get(payment.store_id) || '',
      income: 0,
      credit: 0,
      expense: 0,
      cashReceived: num(payment.amount),
    });
  }
  for (const order of printOrders) {
    if (!inDateRange(order.order_date, start, end)) continue;
    rows.push({
      id: `print-${order.id}`,
      date: order.order_date,
      type: 'print_expense',
      description: [order.provider, order.reference].filter(Boolean).join(' · ') || 'Print order',
      store: '',
      income: 0,
      credit: 0,
      expense: num(order.total_price),
      cashReceived: 0,
    });
  }
  for (const order of otherProductOrders) {
    if (!inDateRange(order.order_date, start, end)) continue;
    rows.push({
      id: `other-product-order-${order.id}`,
      date: order.order_date,
      type: 'other_product_order_expense',
      description: [order.provider, order.reference].filter(Boolean).join(' · ') || 'Other product order',
      store: order.provider || '',
      income: 0,
      credit: 0,
      expense: num(order.total_price),
      cashReceived: 0,
    });
  }
  for (const expense of expenses) {
    if (!inDateRange(expense.expense_date, start, end)) continue;
    rows.push({
      id: `expense-${expense.id}`,
      date: expense.expense_date,
      type: 'manual_expense',
      description: expense.description || expense.category || 'Expense',
      store: expense.vendor || '',
      income: 0,
      credit: 0,
      expense: num(expense.amount),
      cashReceived: 0,
    });
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));
  const summary = rows.reduce((totals, row) => {
    totals.income += row.income;
    totals.credits += row.credit;
    totals.expenses += row.expense;
    totals.cashReceived += row.cashReceived;
    return totals;
  }, { income: 0, credits: 0, expenses: 0, cashReceived: 0 });
  summary.netIncome = round2(summary.income - summary.credits);
  summary.netResult = round2(summary.netIncome - summary.expenses);
  summary.income = round2(summary.income);
  summary.credits = round2(summary.credits);
  summary.expenses = round2(summary.expenses);
  summary.cashReceived = round2(summary.cashReceived);

  return {
    rows,
    summary,
    units: {
      delivered: deliveries.filter((delivery) => inDateRange(delivery.delivery_date, start, end))
        .reduce((sum, delivery) => sum + num(delivery.total_units || sumQty(delivery.items)) + num(delivery.other_product_units || sumQty(delivery.other_product_items)), 0),
      sold: sales.filter((sale) => inDateRange(sale.sale_date, start, end))
        .reduce((sum, sale) => sum + num(sale.total_units || sumQty(sale.items)) + num(sale.other_product_units || sumQty(sale.other_product_items)), 0),
    },
  };
}
