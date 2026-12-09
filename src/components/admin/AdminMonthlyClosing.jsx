import React, { useState, useEffect, useMemo } from 'react';
import {
    Lock, Unlock, CheckCircle, AlertTriangle, ShieldCheck, RefreshCw,
    Calendar, History, Eye, X, ArrowRight, FileText, DollarSign
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import {
    MONTH_NAMES,
    monthYearToPeriodStart,
    fetchMonthlyClosingState
} from '../../utils/monthlyClosingUtils';

const formatINR = (val) => {
    const num = Number(val || 0);
    return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatTimestamp = (ts) => {
    if (!ts) return '-';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return ts;
    return d.toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
};

const ACTION_BADGES = {
    close: { label: 'Closed', bg: 'rgba(16, 185, 129, 0.15)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' },
    reclose: { label: 'Re-Closed', bg: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa', border: 'rgba(59, 130, 246, 0.35)' },
    reopen: { label: 'Reopened', bg: 'rgba(245, 158, 11, 0.15)', color: '#fbbf24', border: 'rgba(245, 158, 11, 0.35)' },
    payout_admin_override: { label: 'Payout Override', bg: 'rgba(239, 68, 68, 0.15)', color: '#f87171', border: 'rgba(239, 68, 68, 0.35)' },
    variance_carry_forward: { label: 'Carry Forward', bg: 'rgba(168, 85, 247, 0.15)', color: '#c084fc', border: 'rgba(168, 85, 247, 0.35)' },
    admin_post_close_edit: { label: 'Post-Close Edit', bg: 'rgba(249, 115, 22, 0.15)', color: '#fb923c', border: 'rgba(249, 115, 22, 0.35)' },
    payout_frozen: { label: 'Payout Frozen', bg: 'rgba(16, 185, 129, 0.12)', color: '#34d399', border: 'rgba(16, 185, 129, 0.3)' }
};

const AdminMonthlyClosing = () => {
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [loading, setLoading] = useState(true);
    const [tableReady, setTableReady] = useState(true);
    const [closingsByMonth, setClosingsByMonth] = useState({});
    const [auditLogs, setAuditLogs] = useState([]);
    const [monthMetrics, setMonthMetrics] = useState({});
    const [stakeholders, setStakeholders] = useState([]);
    const [payouts, setPayouts] = useState([]);
    const [discrepancies, setDiscrepancies] = useState([]);
    const [amendments, setAmendments] = useState([]);
    const [reservePct, setReservePct] = useState(0);
    const [monthlyReserveOverrides, setMonthlyReserveOverrides] = useState({});
    const [cogsEnabled, setCogsEnabled] = useState(false);

    // Modals
    const [closeModalMonth, setCloseModalMonth] = useState(null);
    const [closingNotes, setClosingNotes] = useState('');
    const [reopenModalMonth, setReopenModalMonth] = useState(null);
    const [reopenReason, setReopenReason] = useState('');
    const [snapshotModalMonth, setSnapshotModalMonth] = useState(null);
    const [busy, setBusy] = useState(false);
    const [banner, setBanner] = useState(null);

    const showBanner = (type, text) => {
        setBanner({ type, text });
        setTimeout(() => setBanner(null), 5000);
    };

    const fetchAllRows = async (table, select, startDate, endDate, dateCol = 'date') => {
        let all = [];
        let from = 0;
        const batch = 1000;
        while (true) {
            let q = supabase.from(table).select(select);
            if (startDate) q = q.gte(dateCol, startDate);
            if (endDate) q = q.lte(dateCol, endDate);
            // Deterministic sort prevents skipped/duplicated rows across 1000-row pages
            q = q.order(dateCol, { ascending: true }).order('id', { ascending: true });
            const { data, error } = await q.range(from, from + batch - 1);
            if (error) return all;
            all = all.concat(data || []);
            if (!data || data.length < batch) break;
            from += batch;
        }
        return all;
    };

    const loadClosingWorkspace = async () => {
        setLoading(true);
        try {
            const yearStart = `${selectedYear}-01-01`;
            const yearEnd = `${selectedYear}-12-31`;

            const [
                closingState,
                rawTxns,
                discounts,
                prodLogs,
                stkRes,
                payRes,
                discRes,
                amendRes,
                auditRes,
                settingsRes,
                mReserveRes
            ] = await Promise.all([
                fetchMonthlyClosingState(),
                fetchAllRows('transactions', 'id, date, amount, payment_mode, item_name, invoice_no, quantity, customer_name', yearStart, yearEnd, 'date'),
                fetchAllRows('invoice_discounts', 'id, discount_date, discount_amount', yearStart, yearEnd, 'discount_date'),
                fetchAllRows('production_logs', 'id, date, type, material, weight, status, is_deleted', yearStart, yearEnd, 'date'),
                supabase.from('profit_stakeholders').select('*').order('created_at', { ascending: true }),
                supabase.from('profit_payouts').select('*').like('month_year', `%${selectedYear}%`),
                supabase.from('reconciliation_discrepancies').select('id, reporting_period, resolution_status').eq('resolution_status', 'open'),
                supabase.from('transaction_amendments').select('id, invoice_no, status, created_at').eq('status', 'pending_acknowledgment'),
                supabase.from('monthly_closing_audit_logs').select('*').order('created_at', { ascending: false }).limit(60),
                supabase.from('system_settings').select('key, value').in('key', ['profit_reserve_percentage', 'financial_model_cogs_enabled']),
                supabase.from('profit_monthly_settings').select('*').like('month_year', `%${selectedYear}%`)
            ]);

            // Mirror App.jsx deduplication exactly (Stage 3Q):
            // - Preserve distinct Sales / Invoice Total rows by primary key (id)
            // - Exclude synthetic INV-MISSING-* sales rows
            // - Deduplicate non-sales (Expense, Purchase, Supplier_Payment) by business key
            const uniqueTxnsMap = new Map();
            (rawTxns || []).forEach(t => {
                const isSales = t.payment_mode === 'Sales' || t.payment_mode === 'Invoice Total';
                if (isSales && String(t.invoice_no || '').trim().toUpperCase().startsWith('INV-MISSING-')) return;
                let key;
                if (isSales) {
                    key = t.id || `${t.date}-${t.invoice_no}-${Number(t.amount).toFixed(2)}-${Number(t.quantity || 0)}-${t.customer_name}-${t.item_name}`;
                } else {
                    const invKey = t.payment_mode === 'Supplier_Payment' ? '' : t.invoice_no;
                    key = `${t.date}-${invKey}-${Number(t.amount).toFixed(2)}-${Number(t.quantity || 0)}-${t.customer_name}-${t.item_name}`;
                }
                if (!uniqueTxnsMap.has(key)) {
                    uniqueTxnsMap.set(key, t);
                }
            });
            const txns = Array.from(uniqueTxnsMap.values());
            const activeProdLogs = (prodLogs || []).filter(l => l.status !== 'approved_deleted' && !l.is_deleted);

            setTableReady(closingState.tableReady);
            setClosingsByMonth(closingState.closingsByMonth);
            if (!stkRes.error) setStakeholders(stkRes.data || []);
            if (!payRes.error) setPayouts(payRes.data || []);
            if (!discRes.error) setDiscrepancies(discRes.data || []);
            if (!amendRes.error) setAmendments(amendRes.data || []);
            if (!auditRes.error) setAuditLogs(auditRes.data || []);

            let globalReserve = 0;
            let isCogs = false;
            (settingsRes.data || []).forEach(r => {
                if (r.key === 'profit_reserve_percentage') globalReserve = parseFloat(r.value) || 0;
                if (r.key === 'financial_model_cogs_enabled') isCogs = r.value === 'true';
            });
            setReservePct(globalReserve);
            setCogsEnabled(isCogs);

            const mOverrides = {};
            (mReserveRes.data || []).forEach(r => {
                mOverrides[r.month_year] = parseFloat(r.reserve_percentage) || 0;
            });
            setMonthlyReserveOverrides(mOverrides);

            // Compute per-month financial summary (100% aligned with Dashboard & YearlyAnalysis/Profit Hub)
            const metrics = {};
            const excludeKw = ['subtotal', 'sub total', 'taxable', 'net amount', 'gross amount', 'round off', 'rounded off', 'roundoff', 'gst', 'total'];
            const materialKeywords = ['GINGER', 'GARLIC', 'JAYAKODI', 'SENTHIL', 'SVG', 'PK', 'POONDU', 'DESI 3A', 'DESI 4A'];
            const waterKeywords = ['WATER', 'CAN WATER', 'WATER CAN'];

            MONTH_NAMES.forEach((mName, idx) => {
                const mKey = `${mName} ${selectedYear}`;
                const prefix = `${selectedYear}-${String(idx + 1).padStart(2, '0')}`;
                const mTxns = txns.filter(t => t.date && t.date.startsWith(prefix));
                const mDiscounts = discounts.filter(d => d.discount_date && d.discount_date.startsWith(prefix));
                const mLogs = activeProdLogs.filter(l => l.date && l.date.startsWith(prefix));

                // Sales logic matching YearlyAnalysis / Dashboard
                const allSales = mTxns.filter(t => String(t.payment_mode || '').toLowerCase().includes('sale'));
                const salesReturnRows = mTxns.filter(t => t.payment_mode === 'Sales Return');
                const invoiceTotalRows = mTxns.filter(t => t.payment_mode === 'Invoice Total');
                const salesSummaryRows = allSales.filter(t => String(t.payment_mode || '').toLowerCase() === 'sales summary' && t.payment_mode !== 'Sales Return');

                const granularSales = allSales.filter(t => {
                    const mode = String(t.payment_mode || '').toLowerCase();
                    if (mode === 'sales summary' || mode === 'profitsummary' || mode === 'invoice total' || mode === 'sales return') return false;
                    const invStr = String(t.invoice_no || '').trim().toUpperCase();
                    if (invStr.startsWith('INV-MISSING-')) return false;
                    const desc = String(t.item_name || '').toLowerCase();
                    const isCN = desc.includes('credit note') || desc.includes('return') || desc.includes('refund') || desc.includes('cn');
                    if (isCN) return true;
                    if (excludeKw.some(k => desc.includes(k))) return false;
                    return true;
                });

                const selectedSalesRows = (invoiceTotalRows.length === 0 && granularSales.length === 0)
                    ? salesSummaryRows
                    : granularSales;

                const grossSales = selectedSalesRows.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
                const salesReturns = salesReturnRows.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
                const totalDiscounts = mDiscounts.reduce((s, d) => s + Number(d.discount_amount || 0), 0);
                const netSales = grossSales - salesReturns - totalDiscounts;

                // Expenses & Purchases (signed amounts, matching Dashboard & YearlyAnalysis)
                let expenses = 0;
                let purchases = 0;
                let materialsCost = 0;
                const expenseRows = mTxns.filter(t =>
                    String(t.payment_mode || '').toLowerCase().includes('expense') || t.payment_mode === 'Purchase'
                );
                expenseRows.forEach(t => {
                    const amt = Number(t.amount || 0);
                    if (t.payment_mode === 'Purchase') purchases += amt;
                    else expenses += amt;

                    const nameUpper = String(t.item_name || '').toUpperCase();
                    const hasPBill = t.invoice_no && String(t.invoice_no).trim().toUpperCase().startsWith('P-');
                    const isMaterial = (t.payment_mode === 'Purchase') || hasPBill || materialKeywords.some(k => nameUpper.includes(k));
                    const isWater = waterKeywords.some(k => nameUpper.includes(k));
                    const isEssential = nameUpper.includes('ESSENTIAL');
                    if ((isMaterial && !isEssential) || isWater) {
                        materialsCost += amt;
                    }
                });

                // Production kg for optional COGS pass
                let purchasesKg = 0;
                let peeledKg = 0;
                mLogs.forEach(l => {
                    const wt = Number(l.weight || 0);
                    if (l.type === 'stock_in') {
                        const nm = String(l.material || '').trim().toUpperCase();
                        const isOS = nm.startsWith('OS') || nm.startsWith('O.S') || nm.includes('OPENING') || nm.includes('B/F');
                        if (!isOS) purchasesKg += wt;
                    } else if (l.type === 'usage') {
                        peeledKg += wt;
                    }
                });

                // Prefix-aware sequence gap check on granular sales
                const invoiceGroups = new Map();
                granularSales.forEach(t => {
                    const invStr = String(t.invoice_no || '').trim().toUpperCase();
                    if (invStr) {
                        const match = invStr.match(/^([A-Z_\s-]*?)(\d+)$/);
                        if (match) {
                            const rp = match[1].replace(/\s+/g, '');
                            const p = rp ? (rp.endsWith('-') ? rp : `${rp}-`) : 'INV-';
                            const n = parseInt(match[2], 10);
                            if (!isNaN(n)) {
                                if (!invoiceGroups.has(p)) invoiceGroups.set(p, new Set());
                                invoiceGroups.get(p).add(n);
                            }
                        }
                    }
                });

                let invoiceGaps = 0;
                let invoiceCount = 0;
                invoiceGroups.forEach(numSet => {
                    invoiceCount += numSet.size;
                    const sorted = Array.from(numSet).sort((a, b) => a - b);
                    if (sorted.length > 1) {
                        invoiceGaps += (sorted[sorted.length - 1] - sorted[0] + 1) - sorted.length;
                    }
                });

                const totalExpenses = expenses + purchases;
                const netProfit = netSales - totalExpenses;
                const profitMargin = netSales > 0 ? (netProfit / netSales) * 100 : 0;
                const openDisc = (discRes.data || []).filter(d => d.reporting_period && d.reporting_period.startsWith(prefix)).length;
                const activeReserve = mOverrides[mKey] !== undefined ? mOverrides[mKey] : globalReserve;
                const reserveAmount = (netProfit * activeReserve) / 100;

                metrics[mKey] = {
                    monthYear: mKey,
                    prefix,
                    hasActivity: mTxns.length > 0 || mLogs.length > 0,
                    grossSales,
                    salesReturns,
                    totalDiscounts,
                    netSales,
                    expenses,
                    purchases,
                    materialsCost,
                    purchasesKg,
                    peeledKg,
                    totalExpenses,
                    netProfit,
                    profitMargin,
                    activeReserve,
                    reserveAmount,
                    invoiceCount,
                    invoiceGaps,
                    openDiscrepancies: openDisc
                };
            });

            // Apply COGS Model Pass if globally enabled (matches YearlyAnalysis.jsx Pass 2)
            if (isCogs) {
                const allMonths = Object.values(metrics);
                const globalMaterialCost = allMonths.reduce((s, m) => s + m.materialsCost, 0);
                const globalPurchasesKg = allMonths.reduce((s, m) => s + m.purchasesKg, 0);
                const ytdAvgPrice = globalPurchasesKg > 0 ? (globalMaterialCost / globalPurchasesKg) : 100;

                allMonths.forEach(m => {
                    const consumedMaterialCost = m.peeledKg * ytdAvgPrice;
                    const newTotalExpenses = (m.totalExpenses - m.materialsCost) + consumedMaterialCost;
                    const newNetProfit = m.netSales - newTotalExpenses;
                    m.totalExpenses = newTotalExpenses;
                    m.netProfit = newNetProfit;
                    m.profitMargin = m.netSales > 0 ? (newNetProfit / m.netSales) * 100 : 0;
                    m.reserveAmount = (newNetProfit * m.activeReserve) / 100;
                });
            }

            setMonthMetrics(metrics);
        } catch (err) {
            console.error('Error loading Monthly Closing workspace:', err);
            showBanner('error', `Failed to load closing workspace: ${err.message}`);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadClosingWorkspace();
    }, [selectedYear]);

    const getMonthPayoutSummary = (monthYear) => {
        const mPayouts = payouts.filter(p => p.month_year === monthYear);
        const mInfo = monthMetrics[monthYear] || {};
        const netProfit = mInfo.netProfit || 0;

        let paidCount = 0;
        let pendingCount = 0;
        let totalPaid = 0;
        let totalPending = 0;
        let totalVariance = 0;

        const details = stakeholders.map(s => {
            const p = mPayouts.find(row => row.stakeholder_id === s.id);
            const pct = parseFloat(s.default_percent) || 0;
            const liveShare = (netProfit * pct) / 100;
            const status = p?.status || 'pending';
            const paidAmount = status === 'paid' ? Number(p?.amount ?? liveShare) : 0;
            const variance = status === 'paid' ? (liveShare - paidAmount) : 0;

            if (status === 'paid') {
                paidCount++;
                totalPaid += paidAmount;
                totalVariance += variance;
            } else {
                pendingCount++;
                totalPending += liveShare + Number(p?.carry_forward_adjustment || 0);
            }

            return {
                stakeholder_id: s.id,
                name: s.name,
                percent: pct,
                status,
                is_frozen: Boolean(p?.is_frozen || status === 'paid'),
                paid_amount: paidAmount,
                live_share: liveShare,
                carry_forward_adjustment: Number(p?.carry_forward_adjustment || 0),
                variance
            };
        });

        return { paidCount, pendingCount, totalPaid, totalPending, totalVariance, details };
    };

    const handleConfirmClose = async () => {
        if (!closeModalMonth) return;
        setBusy(true);
        try {
            const m = monthMetrics[closeModalMonth] || {};
            const pSummary = getMonthPayoutSummary(closeModalMonth);
            const periodStart = monthYearToPeriodStart(closeModalMonth);

            const financialSnapshot = {
                gross_sales: Number((m.grossSales || 0).toFixed(2)),
                sales_returns: Number((m.salesReturns || 0).toFixed(2)),
                invoice_discounts: Number((m.totalDiscounts || 0).toFixed(2)),
                net_sales: Number((m.netSales || 0).toFixed(2)),
                operating_expenses: Number((m.expenses || 0).toFixed(2)),
                purchase_cost: Number((m.purchases || 0).toFixed(2)),
                total_expenses: Number((m.totalExpenses || 0).toFixed(2)),
                net_profit: Number((m.netProfit || 0).toFixed(2)),
                profit_margin: Number((m.profitMargin || 0).toFixed(2)),
                reserve_percentage: m.activeReserve || 0,
                reserve_amount: Number((m.reserveAmount || 0).toFixed(2)),
                cogs_enabled: cogsEnabled,
                invoice_count: m.invoiceCount || 0
            };

            const { error } = await supabase.rpc('close_accounting_month', {
                p_month_year: closeModalMonth,
                p_period_start: periodStart,
                p_financial_snapshot: financialSnapshot,
                p_payouts_snapshot: pSummary.details,
                p_stock_snapshot: {},
                p_notes: closingNotes.trim() || null
            });

            if (error) throw error;

            setCloseModalMonth(null);
            setClosingNotes('');
            showBanner('success', `${closeModalMonth} closed & frozen! Snapshot saved and all modules locked.`);
            await loadClosingWorkspace();
        } catch (err) {
            console.error('Close month failed:', err);
            showBanner('error', `Failed to close ${closeModalMonth}: ${err.message}`);
        } finally {
            setBusy(false);
        }
    };

    const handleConfirmReopen = async () => {
        if (!reopenModalMonth) return;
        if (reopenReason.trim().length < 3) {
            showBanner('error', 'Please enter a clear reason (at least 3 characters) before reopening.');
            return;
        }
        setBusy(true);
        try {
            const { error } = await supabase.rpc('reopen_accounting_month', {
                p_month_year: reopenModalMonth,
                p_reason: reopenReason.trim()
            });

            if (error) throw error;

            setReopenModalMonth(null);
            setReopenReason('');
            showBanner('success', `${reopenModalMonth} reopened for Admin edits (paid profit shares remain frozen & action logged).`);
            await loadClosingWorkspace();
        } catch (err) {
            console.error('Reopen month failed:', err);
            showBanner('error', `Failed to reopen ${reopenModalMonth}: ${err.message}`);
        } finally {
            setBusy(false);
        }
    };

    if (loading) {
        return <div style={{ padding: '2rem', color: 'var(--text-secondary)' }}>Loading Monthly Closing Center...</div>;
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', color: 'var(--text-primary)' }}>
            {/* Top Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                    <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <ShieldCheck size={24} color="#10b981" />
                        Monthly Closing Center
                    </h2>
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                        Freeze monthly financial snapshots, lock operational modules (Sales, Production, Stock, Attendance), and audit post-close Admin overrides.
                    </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <select
                        value={selectedYear}
                        onChange={(e) => setSelectedYear(Number(e.target.value))}
                        className="glass-input"
                        style={{ padding: '0.5rem 0.85rem', fontSize: '0.9rem', fontWeight: 700 }}
                    >
                        {[2024, 2025, 2026, 2027, 2028].map(y => (
                            <option key={y} value={y} style={{ background: '#1e293b', color: '#f8fafc' }}>{y}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        onClick={loadClosingWorkspace}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '0.4rem',
                            padding: '0.5rem 0.9rem', borderRadius: '0.5rem',
                            background: 'rgba(255,255,255,0.06)', border: '1px solid var(--glass-border)',
                            color: 'var(--text-primary)', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600
                        }}
                    >
                        <RefreshCw size={15} /> Refresh
                    </button>
                </div>
            </div>

            {/* Migration Pending Notice */}
            {!tableReady && (
                <div style={{
                    padding: '1rem 1.25rem', borderRadius: '0.75rem',
                    background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.4)',
                    color: '#fde68a', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.75rem'
                }}>
                    <AlertTriangle size={20} color="#fbbf24" />
                    <div>
                        <strong>Database migration required:</strong> Run <code>supabase/migrations/20261208173000_monthly_closing_system.sql</code> in Supabase SQL Editor to activate snapshot storage, server-side locks, and audit logs.
                    </div>
                </div>
            )}

            {/* Toast Banner */}
            {banner && (
                <div style={{
                    padding: '0.85rem 1.15rem', borderRadius: '0.65rem',
                    background: banner.type === 'error' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                    border: `1px solid ${banner.type === 'error' ? '#ef4444' : '#10b981'}`,
                    color: banner.type === 'error' ? '#fca5a5' : '#6ee7b7',
                    fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                }}>
                    <span>{banner.text}</span>
                    <button type="button" onClick={() => setBanner(null)} style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}><X size={16} /></button>
                </div>
            )}

            {/* 12-Month Status Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 275px), 1fr))', gap: '1rem' }}>
                {MONTH_NAMES.map(mName => {
                    const monthYear = `${mName} ${selectedYear}`;
                    const m = monthMetrics[monthYear] || {};
                    const closing = closingsByMonth[monthYear];
                    const isClosed = closing?.status === 'closed';
                    const wasReopened = Boolean(closing && closing.status === 'open' && closing.reopened_at);
                    const pSummary = getMonthPayoutSummary(monthYear);

                    // Compare frozen snapshot net_profit vs live netProfit if a snapshot exists
                    const snapNetProfit = closing?.financial_snapshot?.net_profit;
                    const profitDrift = (snapNetProfit !== undefined && Math.abs((m.netProfit || 0) - Number(snapNetProfit)) >= 1)
                        ? (m.netProfit || 0) - Number(snapNetProfit)
                        : 0;

                    return (
                        <div
                            key={monthYear}
                            className="glass-panel"
                            style={{
                                padding: '1.15rem',
                                border: isClosed
                                    ? '1px solid rgba(16, 185, 129, 0.4)'
                                    : wasReopened
                                        ? '1px solid rgba(245, 158, 11, 0.45)'
                                        : '1px solid var(--glass-border)',
                                background: isClosed
                                    ? 'rgba(16, 185, 129, 0.05)'
                                    : 'rgba(255, 255, 255, 0.02)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.75rem',
                                opacity: (!m.hasActivity && !closing) ? 0.55 : 1
                            }}
                        >
                            {/* Card Header */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '1.05rem' }}>
                                    <Calendar size={16} color={isClosed ? '#34d399' : '#60a5fa'} />
                                    {monthYear}
                                </div>
                                {isClosed ? (
                                    <span style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                        padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700,
                                        background: 'rgba(16, 185, 129, 0.16)', color: '#34d399', border: '1px solid rgba(16, 185, 129, 0.35)'
                                    }}>
                                        <Lock size={11} /> Closed{closing.revision_count > 1 ? ` (v${closing.revision_count})` : ''}
                                    </span>
                                ) : wasReopened ? (
                                    <span style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                        padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700,
                                        background: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24', border: '1px solid rgba(245, 158, 11, 0.35)'
                                    }}>
                                        <Unlock size={11} /> Reopened
                                    </span>
                                ) : (
                                    <span style={{
                                        padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 600,
                                        background: 'rgba(148, 163, 184, 0.12)', color: '#94a3b8'
                                    }}>
                                        Open
                                    </span>
                                )}
                            </div>

                            {/* Key Numbers */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.78rem' }}>
                                <div style={{ padding: '0.5rem', borderRadius: '0.45rem', background: 'rgba(0,0,0,0.2)' }}>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.68rem' }}>Net Sales</div>
                                    <div style={{ fontWeight: 700, color: '#60a5fa', marginTop: '0.1rem' }}>{formatINR(m.netSales || 0)}</div>
                                </div>
                                <div style={{ padding: '0.5rem', borderRadius: '0.45rem', background: 'rgba(0,0,0,0.2)' }}>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.68rem' }}>Net Profit</div>
                                    <div style={{ fontWeight: 700, color: (m.netProfit || 0) < 0 ? '#f87171' : '#34d399', marginTop: '0.1rem' }}>
                                        {formatINR(m.netProfit || 0)}
                                    </div>
                                </div>
                            </div>

                            {/* Profit Share Payout Status */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                <span>Profit Share:</span>
                                <span style={{ fontWeight: 600, color: pSummary.paidCount > 0 ? '#34d399' : '#fbbf24' }}>
                                    {pSummary.paidCount}/{stakeholders.length} Paid
                                    {pSummary.totalPaid > 0 ? ` (${formatINR(pSummary.totalPaid)} 🔒)` : ''}
                                </span>
                            </div>

                            {/* Drift / Variance Warning */}
                            {Math.abs(profitDrift) >= 1 && (
                                <div style={{
                                    padding: '0.45rem 0.6rem', borderRadius: '0.4rem', fontSize: '0.73rem',
                                    background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.3)',
                                    color: '#fcd34d'
                                }}>
                                    Post-close drift vs snapshot: <strong>{profitDrift >= 0 ? '+' : ''}{formatINR(profitDrift)}</strong>
                                </div>
                            )}

                            {/* Closed Metadata */}
                            {isClosed && closing?.closed_at && (
                                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', opacity: 0.8 }}>
                                    Closed {formatTimestamp(closing.closed_at)} by {closing.closed_by_email || 'Admin'}
                                </div>
                            )}

                            {/* Action Buttons */}
                            <div style={{ display: 'flex', gap: '0.5rem', marginTop: 'auto', paddingTop: '0.35rem' }}>
                                {isClosed ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setSnapshotModalMonth(monthYear)}
                                            style={{
                                                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem',
                                                padding: '0.5rem', borderRadius: '0.5rem', fontSize: '0.78rem', fontWeight: 600,
                                                background: 'rgba(59, 130, 246, 0.14)', color: '#60a5fa',
                                                border: '1px solid rgba(59, 130, 246, 0.3)', cursor: 'pointer'
                                            }}
                                        >
                                            <Eye size={14} /> Snapshot
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => { setReopenModalMonth(monthYear); setReopenReason(''); }}
                                            style={{
                                                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem',
                                                padding: '0.5rem', borderRadius: '0.5rem', fontSize: '0.78rem', fontWeight: 600,
                                                background: 'rgba(245, 158, 11, 0.12)', color: '#fbbf24',
                                                border: '1px solid rgba(245, 158, 11, 0.3)', cursor: 'pointer'
                                            }}
                                        >
                                            <Unlock size={14} /> Reopen
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button
                                            type="button"
                                            disabled={!tableReady}
                                            onClick={() => { setCloseModalMonth(monthYear); setClosingNotes(''); }}
                                            style={{
                                                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                                                padding: '0.52rem', borderRadius: '0.5rem', fontSize: '0.8rem', fontWeight: 700,
                                                background: tableReady ? 'linear-gradient(135deg, #2563eb, #10b981)' : 'rgba(148,163,184,0.2)',
                                                color: '#fff', border: 'none', cursor: tableReady ? 'pointer' : 'not-allowed'
                                            }}
                                        >
                                            <Lock size={14} /> {wasReopened ? 'Re-Close Month' : 'Close Month'}
                                        </button>
                                        {closing && (
                                            <button
                                                type="button"
                                                onClick={() => setSnapshotModalMonth(monthYear)}
                                                title="View previous closed snapshot"
                                                style={{
                                                    padding: '0.5rem 0.65rem', borderRadius: '0.5rem',
                                                    background: 'rgba(255,255,255,0.05)', border: '1px solid var(--glass-border)',
                                                    color: 'var(--text-secondary)', cursor: 'pointer'
                                                }}
                                            >
                                                <Eye size={14} />
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Immutable Audit History Timeline */}
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
                <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <History size={18} color="#60a5fa" />
                    Monthly Closing &amp; Post-Close Audit Log
                </h3>
                {auditLogs.length === 0 ? (
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', padding: '1rem', textAlign: 'center', opacity: 0.7 }}>
                        No closing, reopen, payout override, or post-close Admin edit events recorded yet.
                    </div>
                ) : (
                    <div style={{ overflowX: 'auto', maxHeight: '340px', overflowY: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                            <thead>
                                <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)', textAlign: 'left' }}>
                                    <th style={{ padding: '0.55rem 0.65rem' }}>Time</th>
                                    <th style={{ padding: '0.55rem 0.65rem' }}>Month</th>
                                    <th style={{ padding: '0.55rem 0.65rem' }}>Action</th>
                                    <th style={{ padding: '0.55rem 0.65rem' }}>Actor</th>
                                    <th style={{ padding: '0.55rem 0.65rem' }}>Table</th>
                                    <th style={{ padding: '0.55rem 0.65rem' }}>Reason / Details</th>
                                </tr>
                            </thead>
                            <tbody>
                                {auditLogs.map(log => {
                                    const badge = ACTION_BADGES[log.action] || { label: log.action, bg: 'rgba(148,163,184,0.15)', color: '#cbd5e1', border: 'rgba(148,163,184,0.3)' };
                                    return (
                                        <tr key={log.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                                            <td style={{ padding: '0.55rem 0.65rem', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>{formatTimestamp(log.created_at)}</td>
                                            <td style={{ padding: '0.55rem 0.65rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{log.month_year}</td>
                                            <td style={{ padding: '0.55rem 0.65rem', whiteSpace: 'nowrap' }}>
                                                <span style={{
                                                    padding: '0.18rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700,
                                                    background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`
                                                }}>
                                                    {badge.label}
                                                </span>
                                            </td>
                                            <td style={{ padding: '0.55rem 0.65rem', color: 'var(--text-secondary)' }}>{log.actor_email || 'Admin'}</td>
                                            <td style={{ padding: '0.55rem 0.65rem', fontFamily: 'monospace', fontSize: '0.74rem', color: '#94a3b8' }}>{log.target_table || '-'}</td>
                                            <td style={{ padding: '0.55rem 0.65rem', color: 'var(--text-primary)' }}>{log.reason || '-'}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* MODAL 1: Pre-Close Readiness & Confirm Close */}
            {closeModalMonth && (() => {
                const m = monthMetrics[closeModalMonth] || {};
                const pSum = getMonthPayoutSummary(closeModalMonth);
                const checks = [
                    {
                        label: 'Profit Share Payouts',
                        ok: pSum.pendingCount === 0 && stakeholders.length > 0,
                        info: pSum.pendingCount === 0
                            ? `All ${pSum.paidCount} stakeholder payouts paid & frozen (${formatINR(pSum.totalPaid)}).`
                            : `${pSum.paidCount} Paid, ${pSum.pendingCount} Pending — allowed to close now; pending payouts can be paid off later & will freeze upon payment.`
                    },
                    {
                        label: 'Production Reconciliation Discrepancies',
                        ok: (m.openDiscrepancies || 0) === 0,
                        info: (m.openDiscrepancies || 0) === 0 ? 'No open discrepancies.' : `${m.openDiscrepancies} open reconciliation discrepancy(ies) detected.`
                    },
                    {
                        label: 'Invoice Sequence Integrity (Per Prefix)',
                        ok: (m.invoiceGaps || 0) === 0,
                        info: (m.invoiceGaps || 0) === 0
                            ? `${m.invoiceCount || 0} invoices verified with 0 sequence gaps.`
                            : `${m.invoiceGaps} missing invoice number(s) detected in ${closeModalMonth}.`
                    },
                    {
                        label: 'Pending Transaction Amendments (Global)',
                        ok: amendments.length === 0,
                        info: amendments.length === 0 ? 'No pending invoice/bill amendments.' : `${amendments.length} amendment(s) awaiting acknowledgment.`
                    }
                ];

                return (
                    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem' }} onClick={() => !busy && setCloseModalMonth(null)}>
                        <div className="glass-panel" style={{ width: '100%', maxWidth: '640px', maxHeight: '90vh', overflowY: 'auto', padding: '1.75rem', background: '#0f172a', border: '1px solid rgba(16,185,129,0.4)' }} onClick={e => e.stopPropagation()}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#34d399' }}>
                                    <Lock size={20} /> Close Period: {closeModalMonth}
                                </h3>
                                <button type="button" onClick={() => !busy && setCloseModalMonth(null)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={18} /></button>
                            </div>

                            {/* Pre-Close Checklist */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.25rem' }}>
                                <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Pre-Close Readiness Checks</div>
                                {checks.map((c, idx) => (
                                    <div key={idx} style={{
                                        display: 'flex', alignItems: 'flex-start', gap: '0.6rem', padding: '0.65rem 0.8rem', borderRadius: '0.5rem',
                                        background: c.ok ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.1)',
                                        border: `1px solid ${c.ok ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.3)'}`
                                    }}>
                                        {c.ok ? <CheckCircle size={16} color="#34d399" style={{ marginTop: '2px', flexShrink: 0 }} /> : <AlertTriangle size={16} color="#fbbf24" style={{ marginTop: '2px', flexShrink: 0 }} />}
                                        <div style={{ fontSize: '0.8rem' }}>
                                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{c.label}</div>
                                            <div style={{ color: 'var(--text-secondary)', marginTop: '0.1rem' }}>{c.info}</div>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Snapshot Preview */}
                            <div style={{ padding: '1rem', borderRadius: '0.65rem', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', marginBottom: '1.25rem' }}>
                                <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: '#60a5fa', marginBottom: '0.65rem' }}>
                                    Financial Snapshot to Freeze
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem 1.25rem', fontSize: '0.82rem' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Net Sales:</span><strong>{formatINR(m.netSales)}</strong></div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Total Expenses:</span><strong>{formatINR(m.totalExpenses)}</strong></div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Net Profit:</span><strong style={{ color: '#34d399' }}>{formatINR(m.netProfit)}</strong></div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Reserve ({m.activeReserve}%):</span><strong style={{ color: '#fbbf24' }}>{formatINR(m.reserveAmount)}</strong></div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Paid Profit Share:</span><strong style={{ color: '#34d399' }}>{formatINR(pSum.totalPaid)}</strong></div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Pending Payouts:</span><strong style={{ color: '#fbbf24' }}>{formatINR(pSum.totalPending)}</strong></div>
                                </div>
                            </div>

                            <div style={{ marginBottom: '1.25rem' }}>
                                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>Closing Notes (Optional)</label>
                                <textarea
                                    rows={2}
                                    value={closingNotes}
                                    onChange={e => setClosingNotes(e.target.value)}
                                    placeholder="e.g., POS sales reconciled, expenses verified, ready for monthly close..."
                                    style={{ width: '100%', padding: '0.65rem', borderRadius: '0.5rem', background: '#020617', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', fontSize: '0.84rem', resize: 'vertical' }}
                                />
                            </div>

                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '1.25rem', lineHeight: 1.45 }}>
                                Closing locks Sales, Expenses, Discounts, Production, Stock, and Attendance for non-admin users. Admins can still reopen or edit with automatic audit logging. Already-paid profit shares stay frozen.
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                                <button type="button" disabled={busy} onClick={() => setCloseModalMonth(null)} style={{ padding: '0.6rem 1.15rem', borderRadius: '0.5rem', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
                                <button type="button" disabled={busy} onClick={handleConfirmClose} style={{ padding: '0.6rem 1.35rem', borderRadius: '0.5rem', background: 'linear-gradient(135deg, #2563eb, #10b981)', border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <Lock size={15} /> {busy ? 'Closing...' : `Confirm & Close ${closeModalMonth}`}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* MODAL 2: Reopen / Undo Close (Mandatory Reason) */}
            {reopenModalMonth && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem' }} onClick={() => !busy && setReopenModalMonth(null)}>
                    <div className="glass-panel" style={{ width: '100%', maxWidth: '480px', padding: '1.75rem', background: '#0f172a', border: '1px solid rgba(245,158,11,0.45)' }} onClick={e => e.stopPropagation()}>
                        <h3 style={{ margin: '0 0 0.75rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fbbf24' }}>
                            <Unlock size={20} /> Reopen Closed Month: {reopenModalMonth}
                        </h3>
                        <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', margin: '0 0 1rem 0', lineHeight: 1.5 }}>
                            Reopening unlocks data entry for <strong>{reopenModalMonth}</strong> and records an immutable audit trail.
                            Any <strong>already-paid profit shares remain frozen</strong> — if Net Profit changes after your edits, Profit Hub will display the exact variance and let you carry it forward to the next open month.
                        </p>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>Reason for Reopening (Required)</label>
                        <textarea
                            rows={3}
                            required
                            value={reopenReason}
                            onChange={e => setReopenReason(e.target.value)}
                            placeholder="e.g., Removing duplicate sales rows / adjusting late supplier bill..."
                            style={{ width: '100%', padding: '0.65rem', borderRadius: '0.5rem', background: '#020617', border: '1px solid rgba(245,158,11,0.4)', color: 'var(--text-primary)', fontSize: '0.85rem', marginBottom: '1.25rem' }}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                            <button type="button" disabled={busy} onClick={() => setReopenModalMonth(null)} style={{ padding: '0.55rem 1rem', borderRadius: '0.5rem', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', cursor: 'pointer' }}>Cancel</button>
                            <button type="button" disabled={busy || reopenReason.trim().length < 3} onClick={handleConfirmReopen} style={{ padding: '0.55rem 1.25rem', borderRadius: '0.5rem', background: '#f59e0b', border: 'none', color: '#0f172a', fontWeight: 700, cursor: (busy || reopenReason.trim().length < 3) ? 'not-allowed' : 'pointer', opacity: (busy || reopenReason.trim().length < 3) ? 0.5 : 1 }}>
                                {busy ? 'Reopening...' : 'Confirm Reopen'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 3: Snapshot vs Live Comparison */}
            {snapshotModalMonth && (() => {
                const closing = closingsByMonth[snapshotModalMonth];
                const snap = closing?.financial_snapshot || {};
                const live = monthMetrics[snapshotModalMonth] || {};
                const rows = [
                    { label: 'Net Sales', snapVal: snap.net_sales, liveVal: live.netSales },
                    { label: 'Total Expenses', snapVal: snap.total_expenses, liveVal: live.totalExpenses },
                    { label: 'Net Profit', snapVal: snap.net_profit, liveVal: live.netProfit },
                    { label: 'Reserve Amount', snapVal: snap.reserve_amount, liveVal: live.reserveAmount }
                ];
                return (
                    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem' }} onClick={() => setSnapshotModalMonth(null)}>
                        <div className="glass-panel" style={{ width: '100%', maxWidth: '620px', maxHeight: '90vh', overflowY: 'auto', padding: '1.75rem', background: '#0f172a', border: '1px solid rgba(96,165,250,0.4)' }} onClick={e => e.stopPropagation()}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#60a5fa' }}>
                                    <FileText size={20} /> Closed Snapshot: {snapshotModalMonth}
                                </h3>
                                <button type="button" onClick={() => setSnapshotModalMonth(null)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={18} /></button>
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                                Closed at: <strong>{formatTimestamp(closing?.closed_at)}</strong> by <strong>{closing?.closed_by_email || 'Admin'}</strong> (Revision v{closing?.revision_count || 1})
                                {closing?.closing_notes && <div style={{ marginTop: '0.25rem' }}>Notes: <em>{closing.closing_notes}</em></div>}
                            </div>

                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem', marginBottom: '1.25rem' }}>
                                <thead>
                                    <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)', textAlign: 'right' }}>
                                        <th style={{ textAlign: 'left', padding: '0.5rem' }}>Metric</th>
                                        <th style={{ padding: '0.5rem' }}>Frozen Snapshot</th>
                                        <th style={{ padding: '0.5rem' }}>Current Live</th>
                                        <th style={{ padding: '0.5rem' }}>Variance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map(r => {
                                        const diff = Number(r.liveVal || 0) - Number(r.snapVal || 0);
                                        return (
                                            <tr key={r.label} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                                <td style={{ padding: '0.55rem 0.5rem', fontWeight: 600 }}>{r.label}</td>
                                                <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{formatINR(r.snapVal)}</td>
                                                <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{formatINR(r.liveVal)}</td>
                                                <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', fontWeight: 700, color: Math.abs(diff) < 1 ? '#34d399' : '#fbbf24' }}>
                                                    {Math.abs(diff) < 1 ? 'Synced' : `${diff > 0 ? '+' : ''}${formatINR(diff)}`}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>

                            {Array.isArray(closing?.payouts_snapshot) && closing.payouts_snapshot.length > 0 && (
                                <div>
                                    <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: '#34d399', marginBottom: '0.5rem' }}>Stakeholder Payout Snapshot at Close</div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                                        {closing.payouts_snapshot.map((sp, i) => (
                                            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.5rem 0.75rem', borderRadius: '0.45rem', background: 'rgba(255,255,255,0.03)', fontSize: '0.82rem' }}>
                                                <span><strong>{sp.name}</strong> ({sp.percent}%)</span>
                                                <span style={{ color: sp.status === 'paid' ? '#34d399' : '#fbbf24', fontWeight: 700 }}>
                                                    {sp.status === 'paid' ? `Paid ${formatINR(sp.paid_amount)} 🔒` : `Pending (${formatINR(sp.live_share)})`}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default AdminMonthlyClosing;
