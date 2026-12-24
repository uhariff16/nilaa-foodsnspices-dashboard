import React, { useMemo, useState, useEffect } from 'react';
import {
    Scale, Wallet, ShieldCheck, AlertTriangle, CheckCircle2,
    ArrowRightLeft, Building2, Info, CalendarClock, Receipt
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { computeSupplierPayablePosition } from '../utils/supplierPaymentUtils';

const fmtRs = (val) => `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;
const fmtDate = (dateStr) => {
    if (!dateStr) return '-';
    const parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
};

const PayableReconciliationDashboard = ({
    purchases = [],
    supplierPayments = [],
    selectedMonth = 'Overall',
    selectedYear = '',
    currentMonthProfit = 0,
    prevMonthProfit = 0,
    customerBalance = 0,
    lastMonthPaidProfit = 0
}) => {
    const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
    const [activeTableTab, setActiveTableTab] = useState('current'); // 'current' | 'cleared' | 'liability'
    const [billFilter, setBillFilter] = useState('all'); // 'all' | 'paid' | 'partial' | 'unpaid'
    const [cashSourceMode, setCashSourceMode] = useState('manual'); // 'manual' | 'estimated'
    const [profitSimBasis, setProfitSimBasis] = useState('paid'); // 'paid' | 'earned'
    const [actualBankInput, setActualBankInput] = useState(() => {
        try {
            return localStorage.getItem(`nfs_recon_bank_${selectedMonth}_${selectedYear}`) || '';
        } catch {
            return '';
        }
    });

    // Load Profit Hub stakeholders & reserve % (read-only)
    const [stakeholders, setStakeholders] = useState([]);
    const [reservePct, setReservePct] = useState(0);
    const [loadingConfig, setLoadingConfig] = useState(true);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 1024);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        try {
            const saved = localStorage.getItem(`nfs_recon_bank_${selectedMonth}_${selectedYear}`) || '';
            setActualBankInput(saved);
        } catch {
            // ignore storage errors
        }
    }, [selectedMonth, selectedYear]);

    const handleBankInputChange = (val) => {
        setActualBankInput(val);
        try {
            localStorage.setItem(`nfs_recon_bank_${selectedMonth}_${selectedYear}`, val);
        } catch {
            // ignore storage errors
        }
    };

    useEffect(() => {
        let mounted = true;
        const loadProfitConfig = async () => {
            setLoadingConfig(true);
            try {
                const [stkRes, globalRes, monthRes] = await Promise.all([
                    supabase.from('profit_stakeholders').select('*').order('created_at', { ascending: true }),
                    supabase.from('system_settings').select('value').eq('key', 'profit_reserve_percentage').maybeSingle(),
                    selectedMonth && selectedMonth !== 'Overall'
                        ? supabase.from('profit_monthly_settings').select('reserve_percentage').eq('month_year', selectedMonth).maybeSingle()
                        : Promise.resolve({ data: null })
                ]);
                if (!mounted) return;
                if (!stkRes.error && stkRes.data) setStakeholders(stkRes.data);
                const monthOverride = monthRes?.data?.reserve_percentage;
                const globalVal = globalRes?.data?.value;
                const effectiveReserve = monthOverride !== undefined && monthOverride !== null
                    ? parseFloat(monthOverride) || 0
                    : parseFloat(globalVal) || 0;
                setReservePct(effectiveReserve);
            } catch (err) {
                console.error('PayableReconciliationDashboard config fetch error:', err);
            } finally {
                if (mounted) setLoadingConfig(false);
            }
        };
        loadProfitConfig();
        return () => { mounted = false; };
    }, [selectedMonth]);

    const periodLabel = selectedMonth === 'Overall'
        ? (selectedYear ? `Year ${selectedYear}` : 'All Time')
        : selectedMonth;

    // Core supplier payable position
    const position = useMemo(() => computeSupplierPayablePosition({
        purchases,
        supplierPayments,
        selectedMonth,
        selectedYear
    }), [purchases, supplierPayments, selectedMonth, selectedYear]);

    const { currentPeriod, priorBacklog, backlogClearedInPeriod, cashPaidInPeriod, liability } = position;

    // Profit & Safe Distributable Cash calculations
    const earnedNetProfit = Number(currentMonthProfit || 0);
    // Paid-Basis Profit: deducts only the current-month supplier bills actually paid (adds back unpaid current-month bills)
    const paidBasisProfit = earnedNetProfit + Number(currentPeriod.outstanding || 0);
    const reserveAmount = earnedNetProfit > 0 ? (earnedNetProfit * reservePct) / 100 : 0;
    const earnedDistributableProfit = Math.max(0, earnedNetProfit - reserveAmount);
    const paidBasisReserveAmount = paidBasisProfit > 0 ? (paidBasisProfit * reservePct) / 100 : 0;
    const paidBasisDistributableProfit = Math.max(0, paidBasisProfit - paidBasisReserveAmount);

    // Active basis for the Partner Payout Readiness simulation ('paid' vs 'earned')
    const simBaseProfit = profitSimBasis === 'paid' ? paidBasisProfit : earnedNetProfit;
    const simReserveAmount = profitSimBasis === 'paid' ? paidBasisReserveAmount : reserveAmount;
    // Signed net after reserve (preserves negative numbers so actual loss share is visible)
    const simNetAfterReserve = simBaseProfit - simReserveAmount;
    const simDistributableProfit = Math.max(0, simNetAfterReserve);

    // Estimated Bank Balance (includes + Total Supplier Liability because unpaid supplier cash is still in bank)
    const estimatedBankBalance =
        (Number(prevMonthProfit || 0) + earnedNetProfit)
        - Number(customerBalance || 0)
        - Number(lastMonthPaidProfit || 0)
        + liability.totalSupplierLiability;

    const parsedManualBank = parseFloat(String(actualBankInput || '').replace(/,/g, ''));
    const hasManualBank = !isNaN(parsedManualBank) && actualBankInput !== '';
    const activeBankBalance = cashSourceMode === 'manual' && hasManualBank
        ? parsedManualBank
        : estimatedBankBalance;

    const freeCashAfterPayables = activeBankBalance - liability.totalSupplierLiability - simReserveAmount;
    const safeDistributablePayout = Math.min(simDistributableProfit, Math.max(0, freeCashAfterPayables));
    const heldBackProfit = Math.max(0, simDistributableProfit - safeDistributablePayout);
    const payoutRatio = simDistributableProfit > 0 ? (safeDistributablePayout / simDistributableProfit) : 1;

    // Partner breakdown simulation
    const totalStakeholderPct = stakeholders.reduce((s, p) => s + (parseFloat(p.default_percent) || 0), 0);
    const partnerRows = useMemo(() => {
        return stakeholders.map(p => {
            const pct = parseFloat(p.default_percent) || 0;
            const normFactor = totalStakeholderPct > 0 ? (pct / totalStakeholderPct) : 0;
            const targetShare = simNetAfterReserve * normFactor;
            const safeNow = safeDistributablePayout * normFactor;
            const holdBack = Math.max(0, Math.max(0, targetShare) - safeNow);
            return {
                id: p.id,
                name: p.name,
                pct,
                targetShare,
                safeNow,
                holdBack
            };
        });
    }, [stakeholders, totalStakeholderPct, simNetAfterReserve, safeDistributablePayout]);

    // Filtered current-period bills
    const filteredCurrentBills = useMemo(() => {
        const list = currentPeriod.bills || [];
        if (billFilter === 'paid') return list.filter(b => b.status === 'Paid');
        if (billFilter === 'partial') return list.filter(b => b.status === 'Partial');
        if (billFilter === 'unpaid') return list.filter(b => b.status === 'Unpaid');
        return list;
    }, [currentPeriod.bills, billFilter]);

    const getStatusStyle = (status) => {
        if (status === 'Paid') return { bg: 'rgba(16, 185, 129, 0.16)', color: '#34d399', border: 'rgba(16, 185, 129, 0.3)' };
        if (status === 'Partial') return { bg: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24', border: 'rgba(245, 158, 11, 0.3)' };
        return { bg: 'rgba(244, 63, 94, 0.16)', color: '#fb7185', border: 'rgba(244, 63, 94, 0.3)' };
    };

    const isCashTight = simDistributableProfit > 0 && heldBackProfit > 1;

    return (
        <div className="animate-fade-in" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {/* Header */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: '1rem',
                borderBottom: '1px solid var(--glass-border)',
                paddingBottom: '1rem',
                marginBottom: '1.25rem'
            }}>
                <div>
                    <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '1.25rem', color: 'var(--text-primary)' }}>
                        <Scale size={22} color="#38bdf8" />
                        Payable &amp; Cash Reconciliation
                        <span style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            padding: '2px 10px',
                            borderRadius: '999px',
                            background: 'rgba(56, 189, 248, 0.16)',
                            color: '#38bdf8',
                            border: '1px solid rgba(56, 189, 248, 0.3)'
                        }}>
                            {periodLabel}
                        </span>
                    </h3>
                    <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)', maxWidth: '780px', lineHeight: 1.45 }}>
                        Earned Net Profit already deducts 100% of purchase bills. This workspace ring-fences unpaid supplier payables (prior backlog + current month) to show how much profit is safely distributable in cash.
                    </p>
                </div>
                <div style={{
                    fontSize: '0.73rem',
                    fontWeight: 600,
                    padding: '0.4rem 0.75rem',
                    borderRadius: '0.5rem',
                    background: 'rgba(16, 185, 129, 0.1)',
                    border: '1px solid rgba(16, 185, 129, 0.28)',
                    color: '#6ee7b7',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                }}>
                    <ShieldCheck size={15} />
                    Separate Workspace · Main Dashboard Untouched
                </div>
            </div>

            {/* Unlinked historical payments note */}
            {liability.hasUnlinkedHistoricalPayments && (
                <div style={{
                    marginBottom: '1.25rem',
                    padding: '0.7rem 1rem',
                    borderRadius: '0.75rem',
                    background: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.28)',
                    color: '#fde68a',
                    fontSize: '0.79rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    lineHeight: 1.4
                }}>
                    <Info size={16} style={{ flexShrink: 0 }} />
                    <span>
                        <strong>Historical Ledger Protection Active:</strong> Some older payment sheets ({fmtRs(liability.unlinkedPaymentsAllTime)} total) do not have bill references stored yet. Total Supplier Liability uses your exact <strong>All-Time Supplier Ledger ({fmtRs(liability.allTimeLedgerPending)})</strong> so older payments are never double-counted as unpaid.
                    </span>
                </div>
            )}

            {/* Row 1: Top 5 KPI Cards */}
            <div style={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '1rem',
                marginBottom: '1.5rem'
            }}>
                {/* Card 1: Earned Net Profit (Accrual) */}
                <div style={{
                    background: 'var(--glass-highlight)',
                    border: '1px solid var(--glass-border)',
                    borderRadius: '1rem',
                    padding: '1.15rem 1.25rem'
                }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Earned Net Profit ({periodLabel})
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: earnedNetProfit >= 0 ? '#34d399' : '#f43f5e', margin: '0.35rem 0' }}>
                        {fmtRs(earnedNetProfit)}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        Full {periodLabel} bills deducted
                        <br />
                        Reserve ({reservePct}%): <strong style={{ color: '#e2e8f0' }}>{fmtRs(reserveAmount)}</strong> · Dist: <strong style={{ color: '#38bdf8' }}>{fmtRs(earnedDistributableProfit)}</strong>
                    </div>
                </div>

                {/* Card 2: Paid-Basis Profit (Paid/Partial Current-Month Bills Only) */}
                <div style={{
                    background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.12), rgba(15, 23, 42, 0.65))',
                    border: '1px solid rgba(16, 185, 129, 0.32)',
                    borderRadius: '1rem',
                    padding: '1.15rem 1.25rem'
                }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#6ee7b7', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Paid-Basis Profit ({periodLabel})
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: paidBasisProfit >= 0 ? '#34d399' : '#f43f5e', margin: '0.35rem 0' }}>
                        {fmtRs(paidBasisProfit)}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        Only paid bills (<strong style={{ color: '#34d399' }}>{fmtRs(currentPeriod.paid)}</strong>) deducted
                        <br />
                        {currentPeriod.outstanding > 0 ? (
                            <span style={{ color: '#fbbf24' }}>⚠ {fmtRs(currentPeriod.outstanding)} bills still unpaid</span>
                        ) : (
                            <span style={{ color: '#6ee7b7' }}>All {periodLabel} bills settled</span>
                        )}
                    </div>
                </div>

                {/* Card 2: Current Period Bills Outstanding */}
                <div style={{
                    background: 'var(--glass-highlight)',
                    border: '1px solid rgba(56, 189, 248, 0.25)',
                    borderRadius: '1rem',
                    padding: '1.15rem 1.25rem'
                }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'flex', justifyContent: 'space-between' }}>
                        <span>{periodLabel} Bills Balance</span>
                        <span style={{ color: '#38bdf8' }}>{currentPeriod.billCount} Bills</span>
                    </div>
                    <div style={{ fontSize: '1.55rem', fontWeight: 800, color: currentPeriod.outstanding > 0 ? '#fb7185' : '#34d399', margin: '0.35rem 0' }}>
                        {fmtRs(currentPeriod.outstanding)}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        Billed {fmtRs(currentPeriod.billed)} · Paid <strong style={{ color: '#34d399' }}>{fmtRs(currentPeriod.paid)}</strong> ({currentPeriod.coveragePct.toFixed(0)}%)
                        <br />
                        {currentPeriod.paidCount} Paid · {currentPeriod.partialCount} Partial · {currentPeriod.unpaidCount} Unpaid
                    </div>
                </div>

                {/* Card 3: Prior-Month Backlog Cleared This Period */}
                <div style={{
                    background: 'var(--glass-highlight)',
                    border: '1px solid rgba(168, 85, 247, 0.25)',
                    borderRadius: '1rem',
                    padding: '1.15rem 1.25rem'
                }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'flex', justifyContent: 'space-between' }}>
                        <span>Prior Bills Cleared</span>
                        <span style={{ color: '#c084fc' }}>{backlogClearedInPeriod.count} Pmts</span>
                    </div>
                    <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#c084fc', margin: '0.35rem 0' }}>
                        {fmtRs(backlogClearedInPeriod.total)}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        Paid in {periodLabel} toward older bills.
                        <br />
                        <span style={{ color: '#a78bfa' }}>Already expensed in prior months (no P&amp;L hit)</span>
                    </div>
                </div>

                {/* Card 4: Total Supplier Payable Liability */}
                <div style={{
                    background: 'linear-gradient(135deg, rgba(244, 63, 94, 0.14), rgba(15, 23, 42, 0.65))',
                    border: '1px solid rgba(244, 63, 94, 0.35)',
                    borderRadius: '1rem',
                    padding: '1.15rem 1.25rem'
                }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#fda4af', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Total Supplier Liability
                    </div>
                    <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#f43f5e', margin: '0.35rem 0' }}>
                        {fmtRs(liability.totalSupplierLiability)}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#fecdd3', lineHeight: 1.4 }}>
                        {periodLabel} Unpaid: <strong>{fmtRs(currentPeriod.outstanding)}</strong>
                        <br />
                        Prior Backlog: <strong>{fmtRs(priorBacklog.effectiveTotal)}</strong>
                    </div>
                </div>
            </div>

            {/* Row 2: Bank Cash Reality Check + Partner Payout Readiness */}
            <div style={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : '1.1fr 1fr',
                gap: '1.25rem',
                marginBottom: '1.5rem',
                alignItems: 'stretch'
            }}>
                {/* Left: Bank Cash Ring-Fence Waterfall */}
                <div style={{
                    background: 'var(--glass-highlight)',
                    border: '1px solid var(--glass-border)',
                    borderRadius: '1rem',
                    padding: '1.25rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.9rem'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div style={{ fontWeight: 700, color: '#38bdf8', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Wallet size={18} />
                            Bank Cash Ring-Fence Check
                        </div>
                        <div style={{ display: 'inline-flex', background: 'rgba(0,0,0,0.28)', borderRadius: '0.45rem', padding: '2px', border: '1px solid var(--glass-border)' }}>
                            <button
                                type="button"
                                onClick={() => setCashSourceMode('manual')}
                                style={{
                                    padding: '0.25rem 0.6rem',
                                    borderRadius: '0.35rem',
                                    border: 'none',
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    background: cashSourceMode === 'manual' ? '#38bdf8' : 'transparent',
                                    color: cashSourceMode === 'manual' ? '#0f172a' : 'var(--text-secondary)'
                                }}
                            >
                                Enter Actual Bank
                            </button>
                            <button
                                type="button"
                                onClick={() => setCashSourceMode('estimated')}
                                style={{
                                    padding: '0.25rem 0.6rem',
                                    borderRadius: '0.35rem',
                                    border: 'none',
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    background: cashSourceMode === 'estimated' ? '#38bdf8' : 'transparent',
                                    color: cashSourceMode === 'estimated' ? '#0f172a' : 'var(--text-secondary)'
                                }}
                            >
                                Estimated Formula
                            </button>
                        </div>
                    </div>

                    {cashSourceMode === 'manual' && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem',
                            padding: '0.75rem 0.9rem',
                            background: 'rgba(15, 23, 42, 0.55)',
                            borderRadius: '0.65rem',
                            border: '1px solid rgba(56, 189, 248, 0.25)'
                        }}>
                            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                Actual Bank + Cash (₹):
                            </label>
                            <input
                                type="number"
                                value={actualBankInput}
                                onChange={e => handleBankInputChange(e.target.value)}
                                placeholder={`Est: ${Math.round(estimatedBankBalance)}`}
                                style={{
                                    flex: 1,
                                    padding: '0.45rem 0.7rem',
                                    borderRadius: '0.45rem',
                                    border: '1px solid var(--glass-border)',
                                    background: 'rgba(0,0,0,0.3)',
                                    color: '#f8fafc',
                                    fontSize: '0.95rem',
                                    fontWeight: 700,
                                    outline: 'none'
                                }}
                            />
                        </div>
                    )}

                    {/* Waterfall Steps */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.45rem 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>
                                {cashSourceMode === 'manual' && hasManualBank ? 'Actual Bank + Cash Balance' : 'Estimated Bank Balance (incl. Unpaid Payables)'}
                            </span>
                            <span style={{ fontWeight: 700, color: '#f8fafc' }}>{fmtRs(activeBankBalance)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.45rem 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                            <span style={{ color: '#fda4af' }}>Less: Ring-Fenced Supplier Payables</span>
                            <span style={{ fontWeight: 700, color: '#f43f5e' }}>- {fmtRs(liability.totalSupplierLiability)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.45rem 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>Less: Company Reserve ({reservePct}%)</span>
                            <span style={{ fontWeight: 600, color: '#fbbf24' }}>- {fmtRs(simReserveAmount)}</span>
                        </div>
                        <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            padding: '0.65rem 0.75rem',
                            borderRadius: '0.55rem',
                            background: freeCashAfterPayables >= simDistributableProfit ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                            border: `1px solid ${freeCashAfterPayables >= simDistributableProfit ? 'rgba(16, 185, 129, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`
                        }}>
                            <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Free Cash Available for Profit Share</span>
                            <span style={{ fontWeight: 800, fontSize: '1rem', color: freeCashAfterPayables >= 0 ? '#34d399' : '#f43f5e' }}>
                                {fmtRs(freeCashAfterPayables)}
                            </span>
                        </div>
                    </div>

                    {/* Verdict Banner */}
                    <div style={{
                        marginTop: 'auto',
                        padding: '0.75rem 0.9rem',
                        borderRadius: '0.65rem',
                        background: isCashTight ? 'rgba(244, 63, 94, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                        border: `1px solid ${isCashTight ? 'rgba(244, 63, 94, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.75rem',
                        flexWrap: 'wrap'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            {isCashTight ? <AlertTriangle size={18} color="#fb7185" /> : <CheckCircle2 size={18} color="#34d399" />}
                            <div>
                                <div style={{ fontWeight: 700, fontSize: '0.84rem', color: isCashTight ? '#fda4af' : '#6ee7b7' }}>
                                    {isCashTight
                                        ? `Hold Back ${fmtRs(heldBackProfit)} Until Cash / Bills Clear`
                                        : '100% of Distributable Profit Is Cash-Backed'}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                    Safe to Pay Now: <strong style={{ color: '#34d399' }}>{fmtRs(safeDistributablePayout)}</strong> ({(payoutRatio * 100).toFixed(0)}% of earned share)
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right: Partner Payout Readiness Simulation */}
                <div style={{
                    background: 'var(--glass-highlight)',
                    border: '1px solid var(--glass-border)',
                    borderRadius: '1rem',
                    padding: '1.25rem',
                    display: 'flex',
                    flexDirection: 'column'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
                        <div style={{ fontWeight: 700, color: '#34d399', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Building2 size={18} />
                            Partner Payout Readiness (Simulation)
                        </div>
                        <div style={{ display: 'inline-flex', background: 'rgba(0,0,0,0.28)', borderRadius: '0.45rem', padding: '2px', border: '1px solid rgba(52, 211, 153, 0.3)' }}>
                            <button
                                type="button"
                                onClick={() => setProfitSimBasis('paid')}
                                style={{
                                    padding: '0.24rem 0.6rem',
                                    borderRadius: '0.35rem',
                                    border: 'none',
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    background: profitSimBasis === 'paid' ? '#34d399' : 'transparent',
                                    color: profitSimBasis === 'paid' ? '#0f172a' : 'var(--text-secondary)'
                                }}
                            >
                                Paid-Basis
                            </button>
                            <button
                                type="button"
                                onClick={() => setProfitSimBasis('earned')}
                                style={{
                                    padding: '0.24rem 0.6rem',
                                    borderRadius: '0.35rem',
                                    border: 'none',
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    background: profitSimBasis === 'earned' ? '#38bdf8' : 'transparent',
                                    color: profitSimBasis === 'earned' ? '#0f172a' : 'var(--text-secondary)'
                                }}
                            >
                                Accrual (Earned)
                            </button>
                        </div>
                    </div>

                    {loadingConfig ? (
                        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                            Loading partner shares...
                        </div>
                    ) : partnerRows.length === 0 ? (
                        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                            No profit stakeholders configured in Admin → Profit Governance.
                        </div>
                    ) : (
                        <>
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: '1.3fr 55px 1fr 1fr 1fr',
                                gap: '0.5rem',
                                padding: '0.5rem 0.6rem',
                                borderBottom: '1px solid rgba(255,255,255,0.08)',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: 'var(--text-secondary)',
                                textTransform: 'uppercase'
                            }}>
                                <div>Partner</div>
                                <div style={{ textAlign: 'right' }}>%</div>
                                <div style={{ textAlign: 'right' }}>{profitSimBasis === 'paid' ? 'Paid-Basis' : 'Earned'}</div>
                                <div style={{ textAlign: 'right' }}>Pay Now</div>
                                <div style={{ textAlign: 'right' }}>Hold Back</div>
                            </div>
                            <div style={{ flex: 1 }}>
                                {partnerRows.map(p => (
                                    <div
                                        key={p.id}
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: '1.3fr 55px 1fr 1fr 1fr',
                                            gap: '0.5rem',
                                            alignItems: 'center',
                                            padding: '0.65rem 0.6rem',
                                            borderBottom: '1px solid rgba(255,255,255,0.05)',
                                            fontSize: '0.84rem'
                                        }}
                                    >
                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                                        <div style={{ textAlign: 'right', color: '#94a3b8', fontSize: '0.78rem' }}>{p.pct}%</div>
                                        <div style={{ textAlign: 'right', color: p.targetShare < 0 ? '#fb7185' : '#38bdf8', fontWeight: 600 }}>{fmtRs(p.targetShare)}</div>
                                        <div style={{ textAlign: 'right', color: '#34d399', fontWeight: 700 }}>{fmtRs(p.safeNow)}</div>
                                        <div style={{ textAlign: 'right', color: p.holdBack > 1 ? '#fbbf24' : '#64748b', fontWeight: 700 }}>{fmtRs(p.holdBack)}</div>
                                    </div>
                                ))}
                            </div>
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: '1.3fr 55px 1fr 1fr 1fr',
                                gap: '0.5rem',
                                padding: '0.7rem 0.6rem',
                                marginTop: '0.35rem',
                                background: 'rgba(56, 189, 248, 0.06)',
                                borderTop: '1px solid rgba(56, 189, 248, 0.25)',
                                borderRadius: '0.45rem',
                                fontSize: '0.85rem',
                                fontWeight: 800
                            }}>
                                <div style={{ color: 'var(--text-primary)' }}>TOTAL</div>
                                <div style={{ textAlign: 'right', color: '#94a3b8' }}>{totalStakeholderPct}%</div>
                                <div style={{ textAlign: 'right', color: simNetAfterReserve < 0 ? '#fb7185' : '#38bdf8' }}>{fmtRs(simNetAfterReserve)}</div>
                                <div style={{ textAlign: 'right', color: '#34d399' }}>{fmtRs(safeDistributablePayout)}</div>
                                <div style={{ textAlign: 'right', color: heldBackProfit > 1 ? '#fbbf24' : '#64748b' }}>{fmtRs(heldBackProfit)}</div>
                            </div>
                        </>
                    )}
                    <div style={{ marginTop: '0.65rem', fontSize: '0.71rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                        {profitSimBasis === 'paid'
                            ? `Simulating Paid-Basis Profit (${fmtRs(simBaseProfit)} − ${reservePct}% reserve). Pay Now is capped by Free Cash after Supplier Payables.`
                            : `Simulating Accrual Earned Profit (${fmtRs(simBaseProfit)} − ${reservePct}% reserve). Does not alter Profit Hub or Monthly Closing records.`}
                    </div>
                </div>
            </div>

            {/* Row 3: Detailed Reconciliation Tables */}
            <div style={{
                background: 'var(--glass-highlight)',
                border: '1px solid var(--glass-border)',
                borderRadius: '1rem',
                overflow: 'hidden'
            }}>
                {/* Tab Bar */}
                <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.75rem',
                    padding: '0.85rem 1.25rem',
                    background: 'rgba(15, 23, 42, 0.55)',
                    borderBottom: '1px solid var(--glass-border)'
                }}>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        {[
                            { id: 'current', label: `${periodLabel} Bills (${currentPeriod.billCount})`, icon: Receipt },
                            { id: 'cleared', label: `Prior Bills Cleared in ${periodLabel} (${backlogClearedInPeriod.count})`, icon: ArrowRightLeft },
                            { id: 'liability', label: `All-Time Supplier Liability (${liability.supplierLedgerRows.filter(r => r.balance > 0).length})`, icon: CalendarClock }
                        ].map(tab => {
                            const IconComp = tab.icon;
                            const active = activeTableTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveTableTab(tab.id)}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.4rem',
                                        padding: '0.42rem 0.85rem',
                                        borderRadius: '0.5rem',
                                        border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.1)',
                                        background: active ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
                                        color: active ? '#e0f2fe' : 'var(--text-secondary)',
                                        fontSize: '0.8rem',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    <IconComp size={15} />
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    {activeTableTab === 'current' && (
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {[
                                { id: 'all', label: `All (${currentPeriod.billCount})`, color: '#38bdf8' },
                                { id: 'paid', label: `Paid (${currentPeriod.paidCount})`, color: '#34d399' },
                                { id: 'partial', label: `Partial (${currentPeriod.partialCount})`, color: '#fbbf24' },
                                { id: 'unpaid', label: `Unpaid (${currentPeriod.unpaidCount})`, color: '#fb7185' }
                            ].map(f => (
                                <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setBillFilter(f.id)}
                                    style={{
                                        padding: '0.26rem 0.65rem',
                                        borderRadius: '999px',
                                        border: billFilter === f.id ? `1px solid ${f.color}` : '1px solid rgba(255,255,255,0.1)',
                                        background: billFilter === f.id ? 'rgba(255,255,255,0.08)' : 'transparent',
                                        color: billFilter === f.id ? f.color : 'var(--text-secondary)',
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* Tab 1: Current Period Bills */}
                {activeTableTab === 'current' && (
                    <div style={{ overflowX: 'auto' }}>
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: '120px 1.4fr 90px 1fr 1fr 1fr',
                            gap: '0.5rem',
                            padding: '0.6rem 1.25rem',
                            borderBottom: '1px solid rgba(255,255,255,0.08)',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: 'var(--text-secondary)',
                            textTransform: 'uppercase',
                            minWidth: '680px'
                        }}>
                            <div>Bill / Date</div>
                            <div>Supplier &amp; Payments</div>
                            <div style={{ textAlign: 'center' }}>Status</div>
                            <div style={{ textAlign: 'right' }}>Billed</div>
                            <div style={{ textAlign: 'right' }}>Paid</div>
                            <div style={{ textAlign: 'right' }}>Balance</div>
                        </div>
                        <div className="custom-scrollbar" style={{ maxHeight: '380px', overflowY: 'auto', minWidth: '680px' }}>
                            {filteredCurrentBills.length === 0 ? (
                                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                    No bills found for this filter.
                                </div>
                            ) : (
                                filteredCurrentBills.map((bill, idx) => {
                                    const st = getStatusStyle(bill.status);
                                    return (
                                        <div
                                            key={bill.billKey || idx}
                                            style={{
                                                display: 'grid',
                                                gridTemplateColumns: '120px 1.4fr 90px 1fr 1fr 1fr',
                                                gap: '0.5rem',
                                                alignItems: 'start',
                                                padding: '0.7rem 1.25rem',
                                                borderBottom: '1px solid rgba(255,255,255,0.05)',
                                                fontSize: '0.84rem'
                                            }}
                                        >
                                            <div>
                                                <div style={{ fontWeight: 700, color: '#f1f5f9' }}>{bill.billNo}</div>
                                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{fmtDate(bill.date)}</div>
                                            </div>
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{bill.supplier}</div>
                                                {bill.payments && bill.payments.length > 0 && (
                                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.3rem' }}>
                                                        {bill.payments.map((p, pIdx) => (
                                                            <span key={pIdx} style={{ fontSize: '0.69rem', color: '#6ee7b7', background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.28)', borderRadius: '4px', padding: '1px 6px' }}>
                                                                ✓ {fmtRs(p.parsedAmount || p.amount)} · {fmtDate(p.parsedDate || p.date)}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <div style={{ textAlign: 'center' }}>
                                                <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                                                    {bill.status}
                                                </span>
                                            </div>
                                            <div style={{ textAlign: 'right', color: '#7dd3fc', fontWeight: 600 }}>{fmtRs(bill.billed)}</div>
                                            <div style={{ textAlign: 'right', color: '#34d399', fontWeight: 600 }}>{fmtRs(bill.paid)}</div>
                                            <div style={{ textAlign: 'right', color: bill.balance > 0 ? '#fb7185' : '#64748b', fontWeight: 700 }}>{fmtRs(bill.balance)}</div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                )}

                {/* Tab 2: Prior-Month Bills Cleared in Current Period */}
                {activeTableTab === 'cleared' && (
                    <div style={{ overflowX: 'auto' }}>
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: '110px 1.3fr 130px 1fr 90px 1fr',
                            gap: '0.5rem',
                            padding: '0.6rem 1.25rem',
                            borderBottom: '1px solid rgba(255,255,255,0.08)',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: 'var(--text-secondary)',
                            textTransform: 'uppercase',
                            minWidth: '680px'
                        }}>
                            <div>Paid Date</div>
                            <div>Supplier</div>
                            <div>Bill Ref &amp; Date</div>
                            <div style={{ textAlign: 'right' }}>Paid in {periodLabel}</div>
                            <div style={{ textAlign: 'center' }}>Bill Status</div>
                            <div style={{ textAlign: 'right' }}>Bill Remaining</div>
                        </div>
                        <div className="custom-scrollbar" style={{ maxHeight: '380px', overflowY: 'auto', minWidth: '680px' }}>
                            {backlogClearedInPeriod.items.length === 0 ? (
                                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                    No prior-month bill payments recorded in {periodLabel}.
                                    {cashPaidInPeriod.unlinked > 0 && (
                                        <div style={{ marginTop: '0.4rem', fontSize: '0.78rem', color: '#fbbf24' }}>
                                            ({fmtRs(cashPaidInPeriod.unlinked)} in {periodLabel} payments have no bill reference yet.)
                                        </div>
                                    )}
                                </div>
                            ) : (
                                backlogClearedInPeriod.items.map((item, idx) => {
                                    const st = getStatusStyle(item.billStatus);
                                    return (
                                        <div
                                            key={idx}
                                            style={{
                                                display: 'grid',
                                                gridTemplateColumns: '110px 1.3fr 130px 1fr 90px 1fr',
                                                gap: '0.5rem',
                                                alignItems: 'center',
                                                padding: '0.68rem 1.25rem',
                                                borderBottom: '1px solid rgba(255,255,255,0.05)',
                                                fontSize: '0.84rem'
                                            }}
                                        >
                                            <div style={{ color: 'var(--text-secondary)' }}>{fmtDate(item.paymentDate)}</div>
                                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.supplier}</div>
                                            <div>
                                                <span style={{ fontWeight: 700, color: '#7dd3fc' }}>{item.billNo}</span>
                                                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Bill: {fmtDate(item.billDate)}</div>
                                            </div>
                                            <div style={{ textAlign: 'right', color: '#c084fc', fontWeight: 700 }}>{fmtRs(item.amountPaid)}</div>
                                            <div style={{ textAlign: 'center' }}>
                                                <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                                                    {item.billStatus}
                                                </span>
                                            </div>
                                            <div style={{ textAlign: 'right', color: item.billBalance > 0 ? '#fb7185' : '#34d399', fontWeight: 700 }}>{fmtRs(item.billBalance)}</div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                )}

                {/* Tab 3: All-Time Supplier Liability */}
                {activeTableTab === 'liability' && (
                    <div style={{ overflowX: 'auto' }}>
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: '1.6fr 1fr 1fr 1fr',
                            gap: '0.5rem',
                            padding: '0.6rem 1.25rem',
                            borderBottom: '1px solid rgba(255,255,255,0.08)',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: 'var(--text-secondary)',
                            textTransform: 'uppercase',
                            minWidth: '520px'
                        }}>
                            <div>Supplier</div>
                            <div style={{ textAlign: 'right' }}>All-Time Billed</div>
                            <div style={{ textAlign: 'right' }}>All-Time Paid</div>
                            <div style={{ textAlign: 'right' }}>Outstanding Balance</div>
                        </div>
                        <div className="custom-scrollbar" style={{ maxHeight: '380px', overflowY: 'auto', minWidth: '520px' }}>
                            {liability.supplierLedgerRows.filter(r => r.balance > 0).length === 0 ? (
                                <div style={{ padding: '2rem', textAlign: 'center', color: '#34d399' }}>
                                    All supplier accounts are settled!
                                </div>
                            ) : (
                                liability.supplierLedgerRows
                                    .filter(r => r.balance > 0)
                                    .map((row, idx) => (
                                        <div
                                            key={row.supplier || idx}
                                            style={{
                                                display: 'grid',
                                                gridTemplateColumns: '1.6fr 1fr 1fr 1fr',
                                                gap: '0.5rem',
                                                alignItems: 'center',
                                                padding: '0.68rem 1.25rem',
                                                borderBottom: '1px solid rgba(255,255,255,0.05)',
                                                fontSize: '0.85rem'
                                            }}
                                        >
                                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{row.supplier}</div>
                                            <div style={{ textAlign: 'right', color: '#7dd3fc', fontWeight: 600 }}>{fmtRs(row.billed)}</div>
                                            <div style={{ textAlign: 'right', color: '#34d399', fontWeight: 600 }}>{fmtRs(row.paid)}</div>
                                            <div style={{ textAlign: 'right', color: '#fb7185', fontWeight: 800 }}>{fmtRs(row.balance)}</div>
                                        </div>
                                    ))
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PayableReconciliationDashboard;
