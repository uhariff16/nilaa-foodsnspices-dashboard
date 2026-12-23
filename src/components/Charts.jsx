import React, { useMemo, useState, useEffect, useId } from 'react';
import {
  ComposedChart, AreaChart, Area, BarChart, Bar, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell, ReferenceLine
} from 'recharts';
import { TrendingUp, Percent } from 'lucide-react';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_ORDER = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

const EXCLUDED_DESC_KEYWORDS = [
  'subtotal', 'sub total', 'taxable', 'net amount', 'gross amount',
  'round off', 'rounded off', 'roundoff', 'gst', 'total'
];

const fmtINR = (val) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val || 0);

const fmtCompactINR = (val) => {
  const num = Number(val || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(abs >= 1000000 ? 0 : 1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}K`;
  return `${sign}₹${Math.round(abs)}`;
};

const fmtDeltaPct = (curr, prev) => {
  if (!prev || prev <= 0) return null;
  return ((curr - prev) / prev) * 100;
};

const parseYearMonthDay = (dateStr) => {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [y, m, d] = s.substring(0, 10).split('-').map(Number);
    return { year: y, monthIdx: m - 1, day: d };
  }
  const parts = s.split(' ');
  if (parts.length >= 3 && MONTH_ORDER[parts[1]] !== undefined) {
    return { year: Number(parts[2]), monthIdx: MONTH_ORDER[parts[1]], day: Number(parts[0]) };
  }
  const dt = new Date(s);
  if (!isNaN(dt.getTime())) {
    return { year: dt.getFullYear(), monthIdx: dt.getMonth(), day: dt.getDate() };
  }
  return null;
};

const classifyTransaction = (item) => {
  const invStr = String(item.invoiceNo || '').trim().toUpperCase();
  if (invStr.startsWith('INV-MISSING-')) return null;

  const type = String(item.parsedType || item.Type || '').toLowerCase().trim();
  const desc = String(item.originalDesc || item.name || '').toLowerCase();
  const amt = parseFloat(item.parsedAmount ?? item.Amount ?? 0) || 0;

  if (type === 'sales summary' || type === 'profitsummary' || type === 'invoice total') return null;
  if (type === 'sales return') return { kind: 'return', amt: Math.abs(amt) };

  if (type.includes('sale') || type.includes('income') || type.includes('revenue')) {
    const isCreditNote = desc.includes('credit note') || desc.includes('return') || desc.includes('refund') || desc.includes('cn');
    if (!isCreditNote && EXCLUDED_DESC_KEYWORDS.some((k) => desc.includes(k))) return null;
    return { kind: 'sale', amt: Math.abs(amt) };
  }
  if (type === 'purchase') return { kind: 'purchase', amt };
  if (type.includes('expense') || type.includes('cost')) return { kind: 'expense', amt };
  return null;
};

const FinancialTooltip = ({ active, payload, prevPeriodShort, isOverall }) => {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const isLoss = row.Profit < 0;
  const dayDiffPct = fmtDeltaPct(row.Sales, row.PrevSales);
  const mtdDiffPct = fmtDeltaPct(row.CumSales, row.PrevCumSales);

  return (
    <div style={{
      backgroundColor: 'rgba(15, 23, 42, 0.96)',
      border: '1px solid var(--glass-border)',
      borderRadius: '0.65rem',
      padding: '0.72rem 0.88rem',
      boxShadow: '0 10px 25px rgba(0, 0, 0, 0.48)',
      fontSize: '0.78rem',
      minWidth: '215px'
    }}>
      <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.45rem', paddingBottom: '0.3rem', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
        <span>{row.fullLabel}</span>
        {row.prevFullLabel && (
          <span style={{ fontSize: '0.68rem', color: '#c4b5fd', fontWeight: 600 }}>vs {row.prevShortLabel}</span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#3b82f6' }} />
            Net Sales
          </span>
          <strong style={{ color: '#60a5fa', fontVariantNumeric: 'tabular-nums' }}>{fmtINR(row.Sales)}</strong>
        </div>

        {prevPeriodShort && row.PrevSales !== null && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#a78bfa' }} />
              {row.prevShortLabel || prevPeriodShort}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontVariantNumeric: 'tabular-nums' }}>
              <strong style={{ color: '#c4b5fd' }}>{fmtINR(row.PrevSales)}</strong>
              {dayDiffPct !== null && (
                <span style={{ fontSize: '0.67rem', fontWeight: 700, color: dayDiffPct >= 0 ? '#34d399' : '#f87171' }}>
                  ({dayDiffPct >= 0 ? '+' : ''}{dayDiffPct.toFixed(0)}%)
                </span>
              )}
            </span>
          </div>
        )}

        {!isOverall && prevPeriodShort && row.PrevCumSales !== null && row.PrevCumSales > 0 && (
          <div style={{ fontSize: '0.69rem', color: 'var(--text-secondary)', padding: '0.22rem 0.45rem', borderRadius: '0.35rem', background: 'rgba(167, 139, 250, 0.08)', display: 'flex', justifyContent: 'space-between', gap: '0.5rem', marginTop: '0.08rem' }}>
            <span>MTD (Day 1–{row.day}):</span>
            <strong style={{ color: mtdDiffPct >= 0 ? '#34d399' : '#f87171', fontVariantNumeric: 'tabular-nums' }}>
              {fmtCompactINR(row.CumSales)} vs {fmtCompactINR(row.PrevCumSales)} ({mtdDiffPct >= 0 ? '+' : ''}{mtdDiffPct.toFixed(1)}%)
            </strong>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginTop: '0.1rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#f59e0b' }} />
            Total Outflow
          </span>
          <strong style={{ color: '#fbbf24', fontVariantNumeric: 'tabular-nums' }}>{fmtINR(row.Expenses)}</strong>
        </div>

        {(row.Purchases > 0 || row.OpExpenses > 0) && (
          <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', paddingLeft: '0.9rem', opacity: 0.85 }}>
            {row.Purchases > 0 ? `Purchases ${fmtCompactINR(row.Purchases)}` : ''}
            {row.Purchases > 0 && row.OpExpenses > 0 ? ' · ' : ''}
            {row.OpExpenses > 0 ? `OpEx ${fmtCompactINR(row.OpExpenses)}` : ''}
          </div>
        )}

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: '0.2rem', paddingTop: '0.3rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: isLoss ? '#ef4444' : '#10b981' }} />
            {isLoss ? 'Net Loss' : 'Net Profit'}
          </span>
          <strong style={{ color: isLoss ? '#f87171' : '#34d399', fontVariantNumeric: 'tabular-nums' }}>
            {fmtINR(row.Profit)}
          </strong>
        </div>

        {row.Margin !== null && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', fontSize: '0.72rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Net Margin</span>
            <strong style={{ color: row.Margin < 0 ? '#f87171' : '#a78bfa' }}>
              {row.Margin.toFixed(1)}%
            </strong>
          </div>
        )}
      </div>
    </div>
  );
};

const MtdPaceTooltip = ({ active, payload, currMonthShort, prevMonthShort }) => {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const mtdDelta = (row.CumSales ?? 0) - (row.PrevCumSales ?? 0);
  const mtdDiffPct = fmtDeltaPct(row.CumSales, row.PrevCumSales);
  const dayDiffPct = fmtDeltaPct(row.Sales, row.PrevSales);

  return (
    <div style={{
      backgroundColor: 'rgba(15, 23, 42, 0.96)',
      border: '1px solid var(--glass-border)',
      borderRadius: '0.65rem',
      padding: '0.72rem 0.88rem',
      boxShadow: '0 10px 25px rgba(0, 0, 0, 0.48)',
      fontSize: '0.78rem',
      minWidth: '220px'
    }}>
      <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.45rem', paddingBottom: '0.3rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        Through Day {row.day} ({row.shortLabel} vs {row.prevShortLabel})
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#3b82f6' }} />
            {currMonthShort} MTD (1–{row.day})
          </span>
          <strong style={{ color: '#60a5fa', fontVariantNumeric: 'tabular-nums' }}>{fmtINR(row.CumSales)}</strong>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#a78bfa' }} />
            {prevMonthShort} MTD (1–{row.day})
          </span>
          <strong style={{ color: '#c4b5fd', fontVariantNumeric: 'tabular-nums' }}>{fmtINR(row.PrevCumSales)}</strong>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', paddingTop: '0.25rem', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <span style={{ color: 'var(--text-secondary)' }}>MTD Variance</span>
          <strong style={{ color: mtdDelta >= 0 ? '#34d399' : '#f87171', fontVariantNumeric: 'tabular-nums' }}>
            {mtdDelta >= 0 ? '+' : ''}{fmtINR(mtdDelta)}
            {mtdDiffPct !== null ? ` (${mtdDiffPct >= 0 ? '+' : ''}${mtdDiffPct.toFixed(1)}%)` : ''}
          </strong>
        </div>

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: '0.18rem', paddingTop: '0.28rem', fontSize: '0.71rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
            <span>On {row.shortLabel} alone:</span>
            <strong style={{ color: 'var(--text-primary)' }}>{fmtINR(row.Sales)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
            <span>On {row.prevShortLabel} alone:</span>
            <strong style={{ color: '#c4b5fd' }}>
              {fmtINR(row.PrevSales)}
              {dayDiffPct !== null && (
                <span style={{ marginLeft: '0.3rem', color: dayDiffPct >= 0 ? '#34d399' : '#f87171' }}>
                  ({dayDiffPct >= 0 ? '+' : ''}{dayDiffPct.toFixed(0)}%)
                </span>
              )}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
};

const MarginTooltip = ({ active, payload, targetMargin }) => {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const hasMargin = row.Margin !== null;
  const diff = hasMargin ? row.Margin - targetMargin : 0;

  return (
    <div style={{
      backgroundColor: 'rgba(15, 23, 42, 0.96)',
      border: '1px solid var(--glass-border)',
      borderRadius: '0.65rem',
      padding: '0.7rem 0.85rem',
      boxShadow: '0 10px 25px rgba(0, 0, 0, 0.45)',
      fontSize: '0.78rem',
      minWidth: '185px'
    }}>
      <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.4rem', paddingBottom: '0.28rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        {row.fullLabel}
      </div>
      {hasMargin ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Net Margin</span>
            <strong style={{ color: row.Margin >= targetMargin ? '#34d399' : row.Margin >= 0 ? '#fbbf24' : '#f87171' }}>
              {row.Margin.toFixed(1)}%
            </strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', fontSize: '0.72rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>vs Target ({targetMargin}%)</span>
            <strong style={{ color: diff >= 0 ? '#34d399' : '#f87171' }}>
              {diff >= 0 ? '+' : ''}{diff.toFixed(1)}%
            </strong>
          </div>
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: '0.2rem', paddingTop: '0.28rem', fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
            <span>Profit / Sales</span>
            <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {fmtCompactINR(row.Profit)} / {fmtCompactINR(row.Sales)}
            </span>
          </div>
        </div>
      ) : (
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.74rem' }}>
          No sales recorded (Outflow: {fmtINR(row.Expenses)})
        </div>
      )}
    </div>
  );
};

const Charts = ({
  transactions,
  data: propData,
  allTransactions = [],
  discounts = [],
  allDiscounts = [],
  selectedMonth,
  selectedYear,
  targetMargin = 15
}) => {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
  const [trendMode, setTrendMode] = useState('daily'); // 'daily' | 'mtd'
  const [visibleSeries, setVisibleSeries] = useState({ Sales: true, Expenses: true, Profit: true, PrevSales: true });
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const rawData = propData || transactions || [];
  const fullTxList = allTransactions.length > 0 ? allTransactions : rawData;
  const fullDiscountList = allDiscounts.length > 0 ? allDiscounts : discounts;
  const isOverall = selectedMonth === 'Overall';

  // Reset MTD mode back to daily when switching to Overall
  useEffect(() => {
    if (isOverall && trendMode === 'mtd') setTrendMode('daily');
  }, [isOverall, trendMode]);

  // Build aligned current + previous period comparison series
  const { displayData, marginData, comparisonMeta } = useMemo(() => {
    if (isOverall) {
      const selYr = Number(selectedYear) || new Date().getFullYear();
      const prevYr = selYr - 1;

      const currByMonth = {};
      const prevSalesByMonth = {};

      const ensureMonth = (mIdx) => {
        if (!currByMonth[mIdx]) {
          const mName = MONTH_NAMES[mIdx];
          currByMonth[mIdx] = {
            mIdx,
            shortLabel: `${mName} '${String(selYr).slice(-2)}`,
            fullLabel: `${mName} ${selYr}`,
            prevShortLabel: `${mName} '${String(prevYr).slice(-2)}`,
            prevFullLabel: `${mName} ${prevYr}`,
            GrossSales: 0, Returns: 0, Discounts: 0, Purchases: 0, OpExpenses: 0, Expenses: 0
          };
        }
        return currByMonth[mIdx];
      };

      const ensurePrevMonth = (mIdx) => {
        if (!prevSalesByMonth[mIdx]) prevSalesByMonth[mIdx] = { GrossSales: 0, Returns: 0, Discounts: 0 };
        return prevSalesByMonth[mIdx];
      };

      fullTxList.forEach((item) => {
        const parsed = parseYearMonthDay(item.parsedDate);
        if (!parsed) return;
        const c = classifyTransaction(item);
        if (!c) return;

        if (parsed.year === selYr) {
          const b = ensureMonth(parsed.monthIdx);
          if (c.kind === 'sale') b.GrossSales += c.amt;
          else if (c.kind === 'return') b.Returns += c.amt;
          else if (c.kind === 'purchase') { b.Purchases += c.amt; b.Expenses += c.amt; }
          else if (c.kind === 'expense') { b.OpExpenses += c.amt; b.Expenses += c.amt; }
        } else if (parsed.year === prevYr) {
          const pb = ensurePrevMonth(parsed.monthIdx);
          if (c.kind === 'sale') pb.GrossSales += c.amt;
          else if (c.kind === 'return') pb.Returns += c.amt;
        }
      });

      fullDiscountList.forEach((d) => {
        const parsed = parseYearMonthDay(d.discount_date);
        if (!parsed) return;
        const amt = parseFloat(d.discount_amount || 0) || 0;
        if (parsed.year === selYr) ensureMonth(parsed.monthIdx).Discounts += amt;
        else if (parsed.year === prevYr) ensurePrevMonth(parsed.monthIdx).Discounts += amt;
      });

      const hasPrevYear = Object.keys(prevSalesByMonth).length > 0;
      const rows = Object.values(currByMonth)
        .sort((a, b) => a.mIdx - b.mIdx)
        .map((r) => {
          const sales = r.GrossSales - r.Returns - r.Discounts;
          const profit = sales - r.Expenses;
          const margin = sales > 0 ? parseFloat(((profit / sales) * 100).toFixed(1)) : null;
          const pb = prevSalesByMonth[r.mIdx];
          const prevSales = hasPrevYear ? (pb ? pb.GrossSales - pb.Returns - pb.Discounts : 0) : null;
          return {
            ...r,
            Sales: sales,
            Profit: profit,
            Margin: margin,
            MarginPlot: margin !== null ? Math.max(-100, Math.min(100, margin)) : null,
            PrevSales: prevSales,
            CumSales: null,
            PrevCumSales: null
          };
        });

      return {
        displayData: rows,
        marginData: rows,
        comparisonMeta: {
          hasPrevData: hasPrevYear,
          currMonthShort: String(selYr),
          prevPeriodShort: hasPrevYear ? String(prevYr) : null,
          prevLegendLabel: `${prevYr} Sales`
        }
      };
    }

    // Monthly View: Compare Day 1..N of selectedMonth against Day 1..N of previous month (supports Jan -> prev Dec!)
    const [selMonthName, selYearStr] = String(selectedMonth || '').split(' ');
    const selMonthIdx = MONTH_ORDER[selMonthName];
    const selYearNum = Number(selYearStr);

    if (selMonthIdx === undefined || !selYearNum) {
      return { displayData: [], marginData: [], comparisonMeta: { hasPrevData: false } };
    }

    const prevMonthIdx = selMonthIdx === 0 ? 11 : selMonthIdx - 1;
    const prevYearNum = selMonthIdx === 0 ? selYearNum - 1 : selYearNum;
    const prevMonthName = MONTH_NAMES[prevMonthIdx];

    const now = new Date();
    const isCurrentCalMonth = now.getMonth() === selMonthIdx && now.getFullYear() === selYearNum;
    const daysInCurrMonth = new Date(selYearNum, selMonthIdx + 1, 0).getDate();
    const daysInPrevMonth = new Date(prevYearNum, prevMonthIdx + 1, 0).getDate();

    const currByDay = {};
    const prevByDay = {};
    let maxCurrTxDay = 0;

    const ensureDay = (map, day) => {
      if (!map[day]) {
        map[day] = { GrossSales: 0, Returns: 0, Discounts: 0, Purchases: 0, OpExpenses: 0, Expenses: 0, hasTx: false };
      }
      return map[day];
    };

    fullTxList.forEach((item) => {
      const parsed = parseYearMonthDay(item.parsedDate);
      if (!parsed) return;
      const c = classifyTransaction(item);
      if (!c) return;

      if (parsed.year === selYearNum && parsed.monthIdx === selMonthIdx) {
        const b = ensureDay(currByDay, parsed.day);
        b.hasTx = true;
        if (parsed.day > maxCurrTxDay) maxCurrTxDay = parsed.day;
        if (c.kind === 'sale') b.GrossSales += c.amt;
        else if (c.kind === 'return') b.Returns += c.amt;
        else if (c.kind === 'purchase') { b.Purchases += c.amt; b.Expenses += c.amt; }
        else if (c.kind === 'expense') { b.OpExpenses += c.amt; b.Expenses += c.amt; }
      } else if (parsed.year === prevYearNum && parsed.monthIdx === prevMonthIdx) {
        const pb = ensureDay(prevByDay, parsed.day);
        pb.hasTx = true;
        if (c.kind === 'sale') pb.GrossSales += c.amt;
        else if (c.kind === 'return') pb.Returns += c.amt;
      }
    });

    fullDiscountList.forEach((d) => {
      const parsed = parseYearMonthDay(d.discount_date);
      if (!parsed) return;
      const amt = parseFloat(d.discount_amount || 0) || 0;
      if (parsed.year === selYearNum && parsed.monthIdx === selMonthIdx) {
        ensureDay(currByDay, parsed.day).Discounts += amt;
      } else if (parsed.year === prevYearNum && parsed.monthIdx === prevMonthIdx) {
        ensureDay(prevByDay, parsed.day).Discounts += amt;
      }
    });

    const hasPrevData = Object.keys(prevByDay).length > 0;
    const cutoffDay = isCurrentCalMonth ? Math.min(now.getDate(), daysInCurrMonth) : daysInCurrMonth;
    const endDay = isCurrentCalMonth ? Math.max(cutoffDay, maxCurrTxDay) : maxCurrTxDay;

    if (endDay === 0) {
      return { displayData: [], marginData: [], comparisonMeta: { hasPrevData } };
    }

    const rows = [];
    let runningCurr = 0;
    let runningPrev = 0;

    for (let day = 1; day <= endDay; day++) {
      const cb = currByDay[day];
      const pb = prevByDay[day];

      const sales = cb ? cb.GrossSales - cb.Returns - cb.Discounts : 0;
      const expenses = cb ? cb.Expenses : 0;
      const purchases = cb ? cb.Purchases : 0;
      const opExpenses = cb ? cb.OpExpenses : 0;
      const profit = sales - expenses;
      const margin = sales > 0 ? parseFloat(((profit / sales) * 100).toFixed(1)) : null;

      const prevSales = hasPrevData
        ? (day <= daysInPrevMonth && pb ? pb.GrossSales - pb.Returns - pb.Discounts : 0)
        : null;

      runningCurr += sales;
      if (hasPrevData) runningPrev += (prevSales || 0);

      const dd = String(day).padStart(2, '0');
      rows.push({
        day,
        hasCurrTx: Boolean(cb?.hasTx),
        shortLabel: `${dd} ${selMonthName}`,
        fullLabel: `${dd} ${selMonthName} ${selYearNum}`,
        prevShortLabel: day <= daysInPrevMonth ? `${dd} ${prevMonthName}` : null,
        prevFullLabel: day <= daysInPrevMonth ? `${dd} ${prevMonthName} ${prevYearNum}` : null,
        Sales: sales,
        Purchases: purchases,
        OpExpenses: opExpenses,
        Expenses: expenses,
        Profit: profit,
        Margin: margin,
        MarginPlot: margin !== null ? Math.max(-100, Math.min(100, margin)) : null,
        PrevSales: prevSales,
        CumSales: runningCurr,
        PrevCumSales: hasPrevData ? runningPrev : null
      });
    }

    const cutoffRow = rows.find((r) => r.day === cutoffDay) || rows[rows.length - 1];
    const currMtdSales = cutoffRow ? cutoffRow.CumSales : 0;
    const prevMtdSales = cutoffRow && hasPrevData ? (cutoffRow.PrevCumSales || 0) : 0;
    const mtdDiffPct = fmtDeltaPct(currMtdSales, prevMtdSales);

    const activeMarginRows = rows.filter((r) => r.hasCurrTx);

    return {
      displayData: rows,
      marginData: activeMarginRows.length > 0 ? activeMarginRows : rows,
      comparisonMeta: {
        hasPrevData,
        isCurrentCalMonth,
        cutoffDay,
        currMonthShort: selMonthName,
        prevPeriodShort: prevMonthName,
        prevLegendLabel: `${prevMonthName} Sales`,
        currMtdSales,
        prevMtdSales,
        mtdDiffPct,
        rangeLabel: isCurrentCalMonth ? `1–${cutoffDay} ${selMonthName}` : `${selMonthName}`,
        prevRangeLabel: isCurrentCalMonth ? `1–${Math.min(cutoffDay, daysInPrevMonth)} ${prevMonthName}` : `${prevMonthName}`,
        sameDayShort: cutoffRow?.shortLabel,
        prevSameDayShort: cutoffRow?.prevShortLabel,
        sameDayCurrSales: cutoffRow?.Sales ?? 0,
        sameDayPrevSales: cutoffRow?.PrevSales ?? 0
      }
    };
  }, [fullTxList, fullDiscountList, isOverall, selectedMonth, selectedYear]);

  // Period summary stats for header pills & margin scale
  const summary = useMemo(() => {
    const totalSales = displayData.reduce((s, r) => s + r.Sales, 0);
    const totalExpenses = displayData.reduce((s, r) => s + r.Expenses, 0);
    const totalProfit = totalSales - totalExpenses;
    const netMargin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;

    const salesDays = displayData.filter((r) => r.Sales > 0);
    const avgSales = salesDays.length > 0 ? totalSales / salesDays.length : 0;
    const peak = displayData.reduce((best, r) => (!best || r.Sales > best.Sales ? r : best), null);

    const marginValues = marginData.map((r) => r.MarginPlot).filter((v) => v !== null);
    const minM = marginValues.length ? Math.min(0, ...marginValues) : 0;
    const maxM = marginValues.length ? Math.max(targetMargin + 10, ...marginValues) : 100;
    const marginDomain = [
      minM < 0 ? Math.max(-100, Math.floor(minM / 20) * 20) : 0,
      Math.min(100, Math.ceil(maxM / 20) * 20)
    ];

    return { totalSales, totalExpenses, totalProfit, netMargin, avgSales, peak, marginDomain };
  }, [displayData, marginData, targetMargin]);

  const toggleSeries = (key) => {
    setVisibleSeries((prev) => {
      const availableKeys = comparisonMeta.hasPrevData
        ? ['Sales', 'Expenses', 'Profit', 'PrevSales']
        : ['Sales', 'Expenses', 'Profit'];
      const activeCount = availableKeys.filter((k) => prev[k]).length;
      if (prev[key] && activeCount === 1) return prev;
      return { ...prev, [key]: !prev[key] };
    });
  };

  const legendItems = [
    { key: 'Sales', label: 'Sales', color: '#3b82f6', dashed: false },
    { key: 'Expenses', label: 'Outflow', color: '#f59e0b', dashed: false },
    { key: 'Profit', label: 'Net Profit', color: '#10b981', dashed: false },
    ...(comparisonMeta.hasPrevData
      ? [{ key: 'PrevSales', label: comparisonMeta.prevLegendLabel || 'Prev Period', color: '#a78bfa', dashed: true }]
      : [])
  ];

  const marginColor = summary.netMargin >= targetMargin ? '#34d399' : summary.netMargin >= 0 ? '#fbbf24' : '#f87171';
  const chartHeight = isMobile ? 235 : 265;
  const xInterval = displayData.length > 14 ? Math.ceil(displayData.length / 8) - 1 : 0;
  const marginXInterval = marginData.length > 14 ? Math.ceil(marginData.length / 7) - 1 : 0;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1.55fr) minmax(0, 1fr)',
        gap: isMobile ? '1rem' : '1.15rem',
        marginBottom: '2rem',
        alignItems: 'stretch'
      }}
    >
      {/* CHART 1: Unified Financial Trend & Same-Date MoM Pace Comparison */}
      <div
        className="glass-panel"
        style={{
          padding: isMobile ? '1rem' : '1.15rem 1.25rem',
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <TrendingUp size={17} color="#3b82f6" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {trendMode === 'mtd' ? 'Sales Pace vs Last Month' : 'Financial Trend'}
            </h3>

            {/* Mode Switcher: Daily vs MTD Pace (Monthly View) */}
            {!isOverall && comparisonMeta.hasPrevData ? (
              <div style={{ display: 'inline-flex', background: 'rgba(148, 163, 184, 0.12)', border: '1px solid var(--glass-border)', borderRadius: '999px', padding: '2px' }}>
                <button
                  type="button"
                  onClick={() => setTrendMode('daily')}
                  style={{
                    border: 'none',
                    cursor: 'pointer',
                    padding: '0.14rem 0.55rem',
                    borderRadius: '999px',
                    fontSize: '0.67rem',
                    fontWeight: 700,
                    background: trendMode === 'daily' ? '#3b82f6' : 'transparent',
                    color: trendMode === 'daily' ? '#fff' : 'var(--text-secondary)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  Daily
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode('mtd')}
                  style={{
                    border: 'none',
                    cursor: 'pointer',
                    padding: '0.14rem 0.55rem',
                    borderRadius: '999px',
                    fontSize: '0.67rem',
                    fontWeight: 700,
                    background: trendMode === 'mtd' ? '#8b5cf6' : 'transparent',
                    color: trendMode === 'mtd' ? '#fff' : 'var(--text-secondary)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  MTD Pace
                </button>
              </div>
            ) : (
              <span style={{ fontSize: '0.67rem', fontWeight: 600, padding: '0.12rem 0.45rem', borderRadius: '999px', background: 'rgba(255,255,255,0.06)', color: 'var(--text-secondary)' }}>
                {isOverall ? 'Monthly' : 'Daily'}
              </span>
            )}
          </div>

          {/* Right Header KPI Pills */}
          {displayData.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', fontSize: '0.69rem' }}>
              {!isOverall && comparisonMeta.hasPrevData && comparisonMeta.prevMtdSales > 0 ? (
                <span
                  title={`MTD (${comparisonMeta.rangeLabel}): ${fmtINR(comparisonMeta.currMtdSales)} vs ${comparisonMeta.prevRangeLabel}: ${fmtINR(comparisonMeta.prevMtdSales)}`}
                  style={{
                    padding: '0.16rem 0.52rem',
                    borderRadius: '999px',
                    background: comparisonMeta.mtdDiffPct >= 0 ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
                    border: `1px solid ${comparisonMeta.mtdDiffPct >= 0 ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'}`,
                    color: comparisonMeta.mtdDiffPct >= 0 ? '#34d399' : '#f87171',
                    fontWeight: 700,
                    whiteSpace: 'nowrap'
                  }}
                >
                  vs {comparisonMeta.prevRangeLabel}: {comparisonMeta.mtdDiffPct >= 0 ? '+' : ''}{comparisonMeta.mtdDiffPct.toFixed(1)}% ({fmtCompactINR(comparisonMeta.prevMtdSales)})
                </span>
              ) : (
                <span style={{ padding: '0.16rem 0.5rem', borderRadius: '999px', background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.28)', color: '#60a5fa', fontWeight: 600 }}>
                  Avg: {fmtCompactINR(summary.avgSales)}/{isOverall ? 'mo' : 'day'}
                </span>
              )}

              {trendMode === 'daily' && summary.peak && summary.peak.Sales > 0 && (
                <span style={{ padding: '0.16rem 0.5rem', borderRadius: '999px', background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.28)', color: '#60a5fa', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  Peak: {fmtCompactINR(summary.peak.Sales)} ({summary.peak.shortLabel})
                </span>
              )}
            </div>
          )}
        </div>

        {/* Sub-Bar: Interactive Legend (Daily) OR Same-Date Comparison Strip (MTD Pace) */}
        {trendMode === 'daily' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
            {legendItems.map((item) => {
              const active = visibleSeries[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleSeries(item.key)}
                  title={`Click to ${active ? 'hide' : 'show'} ${item.label}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.17rem 0.52rem',
                    borderRadius: '999px',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: `1px solid ${active ? `${item.color}66` : 'rgba(255,255,255,0.09)'}`,
                    background: active ? `${item.color}1c` : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    opacity: active ? 1 : 0.45,
                    transition: 'all 0.15s ease'
                  }}
                >
                  {item.dashed ? (
                    <span style={{ width: 10, height: 0, borderTop: `2px dashed ${item.color}` }} />
                  ) : (
                    <span style={{ width: 8, height: 8, borderRadius: item.key === 'Profit' ? '50%' : '2px', background: item.color }} />
                  )}
                  {item.label}
                </button>
              );
            })}

            {!isOverall && comparisonMeta.hasPrevData && comparisonMeta.prevSameDayShort && (
              <span
                title={`Same-day comparison: ${comparisonMeta.sameDayShort} (${fmtINR(comparisonMeta.sameDayCurrSales)}) vs ${comparisonMeta.prevSameDayShort} (${fmtINR(comparisonMeta.sameDayPrevSales)})`}
                style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginLeft: isMobile ? 0 : 'auto', whiteSpace: 'nowrap' }}
              >
                <strong style={{ color: 'var(--text-primary)' }}>{comparisonMeta.sameDayShort}:</strong> {fmtCompactINR(comparisonMeta.sameDayCurrSales)}
                {' · '}
                <strong style={{ color: '#c4b5fd' }}>{comparisonMeta.prevSameDayShort}:</strong> {fmtCompactINR(comparisonMeta.sameDayPrevSales)}
              </span>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem', fontSize: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                <span style={{ width: 12, height: 2.5, borderRadius: 2, background: '#3b82f6' }} />
                {comparisonMeta.rangeLabel}: <strong style={{ color: '#60a5fa' }}>{fmtINR(comparisonMeta.currMtdSales)}</strong>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                <span style={{ width: 12, height: 0, borderTop: '2px dashed #a78bfa' }} />
                {comparisonMeta.prevRangeLabel}: <strong style={{ color: '#c4b5fd' }}>{fmtINR(comparisonMeta.prevMtdSales)}</strong>
              </span>
            </div>
            {comparisonMeta.prevSameDayShort && (
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.68rem', whiteSpace: 'nowrap' }}>
                {comparisonMeta.sameDayShort}: <strong style={{ color: 'var(--text-primary)' }}>{fmtCompactINR(comparisonMeta.sameDayCurrSales)}</strong> vs {comparisonMeta.prevSameDayShort}: <strong style={{ color: '#c4b5fd' }}>{fmtCompactINR(comparisonMeta.sameDayPrevSales)}</strong>
              </span>
            )}
          </div>
        )}

        {/* Chart Area */}
        <div style={{ width: '100%', height: `${chartHeight}px` }}>
          {displayData.length === 0 ? (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
              No financial transactions logged for this period.
            </div>
          ) : trendMode === 'mtd' ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={displayData} margin={{ top: 8, right: 12, left: 0, bottom: 2 }}>
                <defs>
                  <linearGradient id={`mtdCurr-${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                  interval={xInterval}
                  padding={{ left: 8, right: 8 }}
                />
                <YAxis
                  width={54}
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={fmtCompactINR}
                />
                <Tooltip
                  content={
                    <MtdPaceTooltip
                      currMonthShort={comparisonMeta.currMonthShort}
                      prevMonthShort={comparisonMeta.prevPeriodShort}
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey="CumSales"
                  name={`${comparisonMeta.currMonthShort} MTD`}
                  stroke="#3b82f6"
                  strokeWidth={2.5}
                  fill={`url(#mtdCurr-${uid})`}
                  dot={{ r: displayData.length > 20 ? 2 : 3.5, fill: '#3b82f6', stroke: '#0f172a', strokeWidth: 1.5 }}
                  activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                />
                <Line
                  type="monotone"
                  dataKey="PrevCumSales"
                  name={`${comparisonMeta.prevPeriodShort} MTD`}
                  stroke="#a78bfa"
                  strokeWidth={2.2}
                  strokeDasharray="5 4"
                  dot={{ r: displayData.length > 20 ? 1.5 : 3, fill: '#a78bfa', stroke: '#0f172a', strokeWidth: 1 }}
                  activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={displayData} margin={{ top: 8, right: 12, left: 0, bottom: 2 }}>
                <defs>
                  <linearGradient id={`salesBar-${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.95} />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity={0.65} />
                  </linearGradient>
                  <linearGradient id={`expBar-${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.95} />
                    <stop offset="100%" stopColor="#d97706" stopOpacity={0.65} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                  interval={xInterval}
                  padding={{ left: 8, right: 8 }}
                />
                <YAxis
                  width={54}
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={fmtCompactINR}
                />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.2)" />
                <Tooltip
                  content={
                    <FinancialTooltip
                      prevPeriodShort={comparisonMeta.prevPeriodShort}
                      isOverall={isOverall}
                    />
                  }
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                />
                {visibleSeries.Sales && (
                  <Bar
                    dataKey="Sales"
                    name="Net Sales"
                    fill={`url(#salesBar-${uid})`}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                )}
                {visibleSeries.Expenses && (
                  <Bar
                    dataKey="Expenses"
                    name="Total Outflow"
                    fill={`url(#expBar-${uid})`}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                )}
                {visibleSeries.PrevSales && comparisonMeta.hasPrevData && (
                  <Line
                    type="monotone"
                    dataKey="PrevSales"
                    name={comparisonMeta.prevLegendLabel || 'Prev Period'}
                    stroke="#a78bfa"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: displayData.length > 20 ? 1.5 : 2.8, fill: '#a78bfa', stroke: '#0f172a', strokeWidth: 1 }}
                    activeDot={{ r: 4.5, stroke: '#fff', strokeWidth: 1.5 }}
                  />
                )}
                {visibleSeries.Profit && (
                  <Line
                    type="monotone"
                    dataKey="Profit"
                    name="Net Profit"
                    stroke="#10b981"
                    strokeWidth={2.4}
                    dot={(dotProps) => {
                      const { cx, cy, payload, index } = dotProps;
                      if (cx == null || cy == null) return null;
                      const neg = (payload?.Profit ?? 0) < 0;
                      return (
                        <circle
                          key={`profit-dot-${index}`}
                          cx={cx}
                          cy={cy}
                          r={displayData.length > 20 ? 2.5 : 3.5}
                          fill={neg ? '#ef4444' : '#10b981'}
                          stroke="#0f172a"
                          strokeWidth={1.5}
                        />
                      );
                    }}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* CHART 2: Profit Margin % Trend with Target Benchmark */}
      <div
        className="glass-panel"
        style={{
          padding: isMobile ? '1rem' : '1.15rem 1.25rem',
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Percent size={16} color="#a78bfa" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Profit Margin %
            </h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', fontSize: '0.7rem' }}>
            {summary.totalSales > 0 && (
              <span
                title="Period Net Profit ÷ Period Net Sales"
                style={{
                  padding: '0.16rem 0.5rem',
                  borderRadius: '999px',
                  background: `${marginColor}1f`,
                  border: `1px solid ${marginColor}4d`,
                  color: marginColor,
                  fontWeight: 700
                }}
              >
                Net: {summary.netMargin.toFixed(1)}%
              </span>
            )}
            <span style={{ padding: '0.16rem 0.5rem', borderRadius: '999px', background: 'rgba(167,139,250,0.14)', border: '1px solid rgba(167,139,250,0.35)', color: '#c4b5fd', fontWeight: 600 }}>
              Target: {targetMargin}%
            </span>
          </div>
        </div>

        {/* Compact Status Legend */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap', marginBottom: '0.75rem', fontSize: '0.69rem', color: 'var(--text-secondary)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <span style={{ width: 7, height: 7, borderRadius: '2px', background: '#10b981' }} />
            ≥ Target
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <span style={{ width: 7, height: 7, borderRadius: '2px', background: '#f59e0b' }} />
            0–{targetMargin}%
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <span style={{ width: 7, height: 7, borderRadius: '2px', background: '#ef4444' }} />
            Loss
          </span>
        </div>

        {/* Margin Bar Chart */}
        <div style={{ width: '100%', height: `${chartHeight}px` }}>
          {marginData.length === 0 ? (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
              No margin data available.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={marginData} margin={{ top: 8, right: 10, left: 0, bottom: 2 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                  interval={marginXInterval}
                  padding={{ left: 6, right: 6 }}
                />
                <YAxis
                  width={44}
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  domain={summary.marginDomain}
                  tickFormatter={(v) => `${v}%`}
                />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.22)" />
                <ReferenceLine
                  y={targetMargin}
                  stroke="#a78bfa"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <Tooltip content={<MarginTooltip targetMargin={targetMargin} />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="MarginPlot" name="Net Margin %" radius={[4, 4, 0, 0]} maxBarSize={26}>
                  {marginData.map((entry, idx) => {
                    const m = entry.Margin;
                    const fill = m === null
                      ? 'transparent'
                      : m >= targetMargin
                        ? '#10b981'
                        : m >= 0
                          ? '#f59e0b'
                          : '#ef4444';
                    return <Cell key={`margin-cell-${idx}`} fill={fill} fillOpacity={0.88} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};

export default Charts;
