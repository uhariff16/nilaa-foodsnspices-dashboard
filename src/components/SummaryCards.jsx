import React, { useMemo } from 'react';
import { TrendingUp, TrendingDown, IndianRupee, Wallet } from 'lucide-react';

const getValueColor = (value, type) => {
    if (value < 0 || type === 'return') return '#ef4444'; // Red for returns/losses
    if (type === 'expense') return '#f59e0b'; // Orange for Expenses
    if (type === 'sales') return '#10b981';   // Green for Sales
    if (value > 0) return '#10b981'; // Green for Profit/Margin
    return 'white';
};

export const Card = ({ title, value, icon: Icon, trend, color, isPercentage, type, subtext, isCurrency = true }) => (
    <div className="glass-panel" style={{ padding: '1.25rem', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem', gap: '0.5rem' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
                <h3 style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.25rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h3>
                <p style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0, color: getValueColor(value, type), wordBreak: 'break-word', lineHeight: 1.2 }}>
                    {isPercentage
                        ? `${value.toFixed(2)}%`
                        : (isCurrency && typeof value === 'number' ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value) : value)
                    }
                </p>
                {subtext && <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.35rem', lineHeight: 1.3 }}>{subtext}</div>}
            </div>
            <div style={{ padding: '0.6rem', borderRadius: '0.75rem', background: `rgba(${color}, 0.1)`, flexShrink: 0 }}>
                <Icon size={22} color={`rgb(${color})`} />
            </div>
        </div>
        {trend && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', marginTop: 'auto' }}>
                <span style={{ color: trend > 0 ? 'var(--success)' : 'var(--danger)' }}>
                    {trend > 0 ? '+' : ''}{trend}%
                </span>
                <span style={{ color: 'var(--text-secondary)' }}>from last month</span>
            </div>
        )}
    </div>
);

const SummaryCards = ({ data = [], manualExpenses = {}, overrideSales, overrideInvoiceCount, totalReturns = 0, serviceRevenue = 0, salesComparison = null, customerBalance = 0, pendingSupplierPayments = 0, totalPaidToSuppliers = 0, prevMonthProfit = 0, currentMonthProfit = 0, lastMonthPaidProfit = 0, isAdmin = false, isOverall = false, children }) => {
    const stats = useMemo(() => {
        let summarySales = 0;
        let summaryProfit = 0;
        let sales = 0;
        let expenses = 0;
        const invoiceSet = new Set(); // [FIX] Re-initialize missing variable
        let legacyInvoiceCount = 0;   // [FIX] Re-initialize missing variable

        const processedIds = new Set(); // [FIX] Track duplicates

        // [FIX] Priority Check
        const hasInvoiceTotals = data.some(item => item.parsedType === 'Invoice Total');

        data.forEach(item => {
            // [FIX] Deduplication Check
            const uniqueKey = item.id || `${item.invoiceNo}-${item.parsedDate}-${item.parsedAmount}-${item.parsedType}`;
            if (processedIds.has(uniqueKey)) return;
            processedIds.add(uniqueKey);

            const type = String(item.parsedType || item.Type || '').toLowerCase();
            const amt = parseFloat(item.parsedAmount || item.Amount || 0);

            if (type === 'profitsummary') {
                summarySales += amt;
                summaryProfit += (item.profit || item.parsedProfit || 0);
            }
            else if (type === 'sales summary') { // [FIX] Separate Sales Summary accumulator
                if (!hasInvoiceTotals) summarySales += amt; // Only use if no better data
            }
            else if (type === 'invoice total') {
                // High Priority Data
                sales += Math.abs(amt);
                if (item.invoiceNo) invoiceSet.add(item.invoiceNo);
            }
            else if (type.includes('sale') || type.includes('income') || type.includes('revenue')) {
                // Granular Sales
                // Skip if we have Invoice Totals
                if (hasInvoiceTotals) return;

                // [FIX] Apply keyword exclusion for Subtotals/Taxable
                const desc = String(item.originalDesc || '').toLowerCase();
                const keywordsToExclude = ['subtotal', 'sub total', 'taxable', 'net amount', 'gross amount', 'round off', 'rounded off', 'roundoff', 'gst', 'total'];

                const isCreditNote = desc.includes('credit note') || desc.includes('return') || desc.includes('refund') || desc.includes('cn');

                if (isCreditNote || !keywordsToExclude.some(k => desc.includes(k))) {
                    sales += Math.abs(amt);

                    if (item.invoiceNo) {
                        invoiceSet.add(item.invoiceNo);
                    } else {
                        legacyInvoiceCount++;
                    }
                }
            } else if (type.includes('expense') || type.includes('cost') || type.includes('purchase')) {
                expenses += amt;
            } else {
                if (!type) {
                    sales += amt;
                    if (item.invoiceNo) {
                        invoiceSet.add(item.invoiceNo);
                    } else {
                        legacyInvoiceCount++;
                    }
                }
            }
        });

        // Add Manual Expenses
        expenses += (parseFloat(manualExpenses.salary) || 0);
        expenses += (parseFloat(manualExpenses.daily) || 0);

        // [FIX] Granular Preference Logic
        if (sales === 0 && summarySales > 0) {
            sales = summarySales;
        }

        // [FIX] Use overrides if provided (from Dashboard's deduplicated logic)
        if (overrideSales !== undefined) {
            sales = overrideSales;
        }

        let netProfit = sales - expenses - (totalReturns || 0);
        const margin = sales > 0 ? (netProfit / sales) * 100 : 0;

        // Total Invoices
        const invoiceCount = (overrideInvoiceCount !== undefined) ? overrideInvoiceCount : (invoiceSet.size + legacyInvoiceCount);

        return { sales, expenses, netProfit, margin, invoiceCount };
    }, [data, manualExpenses, overrideSales, overrideInvoiceCount, totalReturns]);

    const formatCurrency = (val) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);
    const formatCompact = (val) => {
        const abs = Math.abs(val || 0);
        const sign = val < 0 ? '-' : '';
        if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
        if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
        return `${sign}₹${Math.round(abs)}`;
    };

    const salesSubtext = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
            <div>
                {serviceRevenue > 0 ? (
                    <span>
                        {stats.invoiceCount} Invoices (Includes{' '}
                        <span style={{ color: '#10b981', fontWeight: 'bold' }}>
                            {formatCurrency(serviceRevenue)}
                        </span>{' '}
                        NFS Wages)
                    </span>
                ) : (
                    `${stats.invoiceCount} Invoices`
                )}
            </div>
            {salesComparison && salesComparison.prevMtdSales > 0 && (
                <div
                    title={`MTD (${salesComparison.currRangeLabel}): ${formatCurrency(salesComparison.currMtdSales)} vs ${salesComparison.prevRangeLabel}: ${formatCurrency(salesComparison.prevMtdSales)}${salesComparison.sameDayLabel ? `\nSame Date (${salesComparison.sameDayLabel}): ${formatCurrency(salesComparison.currDaySales)} vs ${salesComparison.prevSameDayLabel}: ${formatCurrency(salesComparison.prevDaySales)}` : ''}`}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        flexWrap: 'wrap'
                    }}
                >
                    <span style={{
                        color: salesComparison.diffPct >= 0 ? '#34d399' : '#f87171',
                        fontWeight: 700
                    }}>
                        {salesComparison.diffPct >= 0 ? '▲' : '▼'} {salesComparison.diffPct >= 0 ? '+' : ''}{salesComparison.diffPct.toFixed(1)}%
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                        vs {salesComparison.prevRangeLabel} ({formatCompact(salesComparison.prevMtdSales)})
                    </span>
                </div>
            )}
        </div>
    );

    const bankFundBalance = (prevMonthProfit + currentMonthProfit) - customerBalance - lastMonthPaidProfit;

    const bankSubtext = isOverall ? (
        <span style={{ fontSize: '0.675rem', wordBreak: 'break-word', display: 'block', textTransform: 'none', lineHeight: '1.4' }}>
            All-Time Profits: {formatCurrency(currentMonthProfit)} | Rec: -{formatCurrency(customerBalance)} | Total Paid Profits: -{formatCurrency(lastMonthPaidProfit)}
        </span>
    ) : (
        <span style={{ fontSize: '0.675rem', wordBreak: 'break-word', display: 'block', textTransform: 'none', lineHeight: '1.4' }}>
            Profits: ({formatCurrency(prevMonthProfit)} + {formatCurrency(currentMonthProfit)}) | Rec: -{formatCurrency(customerBalance)} | Last Month Paid: -{formatCurrency(lastMonthPaidProfit)}
        </span>
    );

    return (
        <div className="responsive-grid-6" style={{ marginBottom: '2rem' }}>
            <Card title="Total Sales" value={stats.sales} subtext={salesSubtext} icon={IndianRupee} color="59, 130, 246" type="sales" />
            <Card title="Sales Returns" value={totalReturns} icon={TrendingDown} color="239, 68, 68" type="return" />
            <Card title="Total Expenses" value={stats.expenses} icon={Wallet} color="239, 68, 68" type="expense" />
            {children}
            <Card title="Net Profit" value={stats.netProfit} icon={TrendingUp} color="16, 185, 129" type="profit" />
            <Card title="Profit Margin" value={stats.margin} icon={TrendingDown} color="245, 158, 11" isPercentage type="margin" />
            {isAdmin && isOverall && <Card title="Fund balance on Bank" value={bankFundBalance} subtext={bankSubtext} icon={Wallet} color="168, 85, 247" type="profit" />}
        </div>
    );
};

export default SummaryCards;
