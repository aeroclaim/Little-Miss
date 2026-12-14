import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAppData } from '@/hooks/useAppData';
import { useLang } from '@/lib/lang';
import { buildFinancialReport } from '@/lib/logic/financialReport.js';
import { createFinancialWorkbook } from '@/lib/logic/financialWorkbook.js';
import { todayISO } from '@/lib/logic/format';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import Section from '@/components/shared/Section';
import DataTable from '@/components/shared/DataTable';
import EmptyState from '@/components/shared/EmptyState';
import LoadingBlock from '@/components/shared/LoadingBlock';

function monthDates(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  if (!year || !monthNumber) return { start: '', end: '' };
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, '0')}` };
}

function transactionLabel(type, t) {
  const labels = {
    invoice_delivery: t('אספקה בחשבונית', 'Invoiced delivery'),
    sale_income: t('מכירה מדווחת', 'Reported sale'),
    return_credit: t('זיכוי החזרה', 'Return credit'),
    payment_received: t('תשלום שהתקבל', 'Payment received'),
    print_expense: t('הדפסה', 'Printing'),
    other_product_order_expense: t('הזמנת מוצרים', 'Product order'),
    manual_expense: t('הוצאה ידנית', 'Manual expense'),
  };
  return labels[type] || type;
}

function downloadReport(report, start, end, t) {
  const labels = {
    metric: t('מדד', 'Metric'),
    amount: t('סכום', 'Amount'),
    dateRange: t('תקופה', 'Date range'),
    summaryIncome: t('הכנסה שנרשמה', 'Recognized income'),
    summaryCredits: t('זיכויים', 'Credits'),
    summaryNetIncome: t('הכנסה לאחר זיכויים', 'Income after credits'),
    summaryExpenses: t('הוצאות', 'Expenses'),
    summaryNetResult: t('תוצאה נטו', 'Net result'),
    summaryCashReceived: t('תשלומים שהתקבלו (מידע בלבד)', 'Payments received (informational)'),
    date: t('תאריך', 'Date'),
    type: t('סוג', 'Type'),
    description: t('תיאור / אסמכתא', 'Description / reference'),
    store: t('חנות / ספק', 'Store / vendor'),
    credits: t('זיכויים', 'Credits'),
    expenses: t('הוצאות', 'Expenses'),
    cashReceived: t('תשלומים שהתקבלו', 'Payments received'),
    types: {
      invoice_delivery: t('אספקה בחשבונית', 'Invoiced delivery'),
      sale_income: t('מכירה מדווחת', 'Reported sale'),
      return_credit: t('זיכוי החזרה', 'Return credit'),
      payment_received: t('תשלום שהתקבל', 'Payment received'),
      print_expense: t('הדפסה', 'Printing'),
      other_product_order_expense: t('הזמנת מוצרים', 'Product order'),
      manual_expense: t('הוצאה ידנית', 'Manual expense'),
    },
  };
  const workbook = createFinancialWorkbook({
    start,
    end,
    summary: report.summary,
    rows: report.rows,
    labels,
  });
  const url = URL.createObjectURL(new Blob([workbook], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `littlemiss-financial-report-${start}-to-${end}.xlsx`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function FinancialReport() {
  const { t, money, date } = useLang();
  const { data } = useAppData();
  const source = data || {};
  const [mode, setMode] = useState('month');
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [startDate, setStartDate] = useState(`${todayISO().slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(todayISO());
  const period = mode === 'month' ? monthDates(month) : { start: startDate, end: endDate };
  const invalidRange = !period.start || !period.end || period.start > period.end;
  const report = useMemo(() => buildFinancialReport({
    deliveries: source.deliveries,
    sales: source.sales,
    returns: source.returns,
    payments: source.payments,
    printOrders: source.printOrders,
    otherProductOrders: source.otherProductOrders,
    expenses: source.expenses,
    stores: source.stores,
    ...period,
  }), [source.deliveries, source.sales, source.returns, source.payments, source.printOrders, source.otherProductOrders, source.expenses, source.stores, period.start, period.end]);

  if (!data) return <LoadingBlock />;

  const columns = [
    { key: 'date', header: t('תאריך', 'Date'), sort: (row) => row.date, firstSort: 'desc', cell: (row) => date(row.date) },
    { key: 'type', header: t('סוג', 'Type'), cell: (row) => transactionLabel(row.type, t) },
    { key: 'description', header: t('תיאור / אסמכתא', 'Description / reference'), cell: (row) => row.description || '—' },
    { key: 'store', header: t('חנות / ספק', 'Store / vendor'), cell: (row) => row.store || '—' },
    { key: 'income', header: t('הכנסה', 'Income'), align: 'end', sort: (row) => row.income, cell: (row) => row.income ? money(row.income) : '—' },
    { key: 'credit', header: t('זיכוי', 'Credit'), align: 'end', sort: (row) => row.credit, cell: (row) => row.credit ? money(row.credit) : '—' },
    { key: 'expense', header: t('הוצאה', 'Expense'), align: 'end', sort: (row) => row.expense, cell: (row) => row.expense ? money(row.expense) : '—' },
    { key: 'cashReceived', header: t('תשלום שהתקבל', 'Cash received'), align: 'end', sort: (row) => row.cashReceived, cell: (row) => row.cashReceived ? money(row.cashReceived) : '—' },
  ];
  const totals = {
    description: t('סה״כ לתקופה', 'Period totals'),
    income: money(report.summary.income),
    credit: money(report.summary.credits),
    expense: money(report.summary.expenses),
    cashReceived: money(report.summary.cashReceived),
  };

  return (
    <>
      <PageHeader
        title={t('דוח הכנסות והוצאות', 'Income & expense report')}
        subtitle={t('תצוגה כספית אחת עם סינון לתקופה וייצוא לאקסל.', 'A combined financial view with period filters and spreadsheet export.')}
        actions={<Button type="button" variant="outline" disabled={invalidRange || !period.start || !period.end} onClick={() => downloadReport(report, period.start, period.end, t)}><FileSpreadsheet className="h-4 w-4" />{t('ייצוא Excel', 'Export Excel')}</Button>}
      />
      <Section title={t('בחירת תקופה', 'Choose period')} bodyClassName="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant={mode === 'month' ? 'default' : 'outline'} onClick={() => setMode('month')}>{t('חודש מסוים', 'Specific month')}</Button>
          <Button type="button" variant={mode === 'range' ? 'default' : 'outline'} onClick={() => setMode('range')}>{t('טווח תאריכים', 'Date range')}</Button>
        </div>
        {mode === 'month' ? (
          <label className="block max-w-xs space-y-1.5 text-sm font-medium">
            <span>{t('חודש', 'Month')}</span>
            <Input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
          </label>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium">
              <span>{t('מתאריך', 'From')}</span>
              <Input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              <span>{t('עד תאריך', 'To')}</span>
              <Input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
            </label>
          </div>
        )}
        {invalidRange && (
          <p role="alert" className="text-sm text-destructive">
            {!period.start || !period.end
              ? t('בחרו תקופה מלאה להצגת הדוח.', 'Choose a complete period to view the report.')
              : t('תאריך ההתחלה חייב להיות לפני תאריך הסיום.', 'The start date must be on or before the end date.')}
          </p>
        )}
        {!invalidRange && period.start && period.end && <p className="text-sm text-muted-foreground">{date(period.start)} – {date(period.end)}</p>}
      </Section>
      {!invalidRange && (
        <>
          <div className="my-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label={t('הכנסה שנרשמה', 'Recognized income')} value={money(report.summary.income)} icon={Wallet} tone="mint" />
            <StatCard label={t('זיכויים', 'Credits')} value={money(report.summary.credits)} icon={Wallet} tone="amber" />
            <StatCard label={t('הוצאות', 'Expenses')} value={money(report.summary.expenses)} icon={Wallet} tone="rose" />
            <StatCard label={t('תוצאה נטו', 'Net result')} value={money(report.summary.netResult)} icon={Wallet} />
            <StatCard label={t('תשלומים שהתקבלו', 'Payments received')} value={money(report.summary.cashReceived)} icon={Wallet} tone="mint" />
          </div>
          <p className="mb-4 text-xs text-muted-foreground">
            {t('הכנסה כוללת אספקות בחשבונית ומכירות מדווחות. תשלומים מוצגים בנפרד ואינם מתווספים שוב להכנסה.', 'Income includes invoiced deliveries and reported sales. Payments are shown separately and are not counted again as income.')}
          </p>
          <Section title={t('תנועות לתקופה', 'Transactions in period')} bodyClassName="p-0">
            <DataTable
              columns={columns}
              rows={report.rows}
              totals={totals}
              initialSort={{ key: 'date', dir: 'desc' }}
              className="border-0 shadow-none"
              empty={<EmptyState icon={Download} title={t('אין תנועות בתקופה', 'No transactions in this period')} text={t('בחרו תקופה אחרת או הוסיפו תנועה כספית.', 'Choose another period or record a financial transaction.')} />}
            />
          </Section>
        </>
      )}
    </>
  );
}
