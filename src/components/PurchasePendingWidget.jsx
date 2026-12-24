import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    computePeriodBillPayments,
    filterRawMaterialPurchases
} from '../utils/supplierPaymentUtils';

const formatDateShort = (dateStr) => {
    if (!dateStr) return '-';
    const parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
};

const PurchasePendingWidget = ({ purchases = [], supplierPayments = [], selectedMonth, selectedYear }) => {
    const [showPendingModal, setShowPendingModal] = useState(false);
    const [modalTab, setModalTab] = useState('period'); // 'period' | 'alltime'
    const [billFilter, setBillFilter] = useState('all'); // 'all' | 'pending' | 'paid'
    const [expandedBill, setExpandedBill] = useState(null);

    const periodLabel = selectedMonth === 'Overall'
        ? (selectedYear ? `Year ${selectedYear}` : 'All Time')
        : selectedMonth;

    // Bill-reference matched payments for the selected period's bills
    const periodBillData = useMemo(() => computePeriodBillPayments({
        purchases,
        supplierPayments,
        selectedMonth,
        selectedYear
    }), [purchases, supplierPayments, selectedMonth, selectedYear]);

    // All-time supplier balances (preserved for full ledger visibility)
    const allTimePurchases = useMemo(() => filterRawMaterialPurchases(purchases), [purchases]);

    const supplierSummary = useMemo(() => {
        const summary = allTimePurchases.reduce((acc, curr) => {
            const sName = String(curr.customerName || curr.supplier || curr.originalDesc || 'Unknown').toUpperCase().trim();
            if (!acc[sName]) acc[sName] = { amount: 0, invoiceSet: new Set(), paid: 0, balance: 0, payments: [] };
            acc[sName].amount += (curr.parsedAmount || curr.amount || 0);
            return acc;
        }, {});

        (supplierPayments || []).forEach(pay => {
            const sName = String(pay.customerName || pay.supplier || 'Unknown').toUpperCase().trim();
            if (!summary[sName]) summary[sName] = { amount: 0, invoiceSet: new Set(), paid: 0, balance: 0, payments: [] };
            summary[sName].paid += (pay.parsedAmount || 0);
        });

        Object.keys(summary).forEach(k => {
            summary[k].balance = summary[k].amount - summary[k].paid;
        });

        return Object.entries(summary);
    }, [allTimePurchases, supplierPayments]);

    const allTimePendingTotal = useMemo(
        () => supplierSummary.reduce((sum, [_, s]) => sum + (s.balance > 0 ? s.balance : 0), 0),
        [supplierSummary]
    );

    const { totals, bills, periodPaymentsSummary } = periodBillData;

    const visibleBills = useMemo(() => {
        if (billFilter === 'pending') return bills.filter(b => b.status !== 'Paid');
        if (billFilter === 'paid') return bills.filter(b => b.status === 'Paid');
        return bills;
    }, [bills, billFilter]);

    const getStatusBadgeStyle = (status) => {
        if (status === 'Paid') {
            return { background: 'rgba(16, 185, 129, 0.15)', color: '#34d399', border: '1px solid rgba(16, 185, 129, 0.3)' };
        }
        if (status === 'Partial') {
            return { background: 'rgba(245, 158, 11, 0.15)', color: '#fbbf24', border: '1px solid rgba(245, 158, 11, 0.3)' };
        }
        return { background: 'rgba(244, 63, 94, 0.15)', color: '#fb7185', border: '1px solid rgba(244, 63, 94, 0.3)' };
    };

    const isMonthView = selectedMonth && selectedMonth !== 'Overall';

    return (
        <>
            <div style={{
                background: 'linear-gradient(135deg, rgba(30, 58, 138, 0.2), rgba(20, 20, 25, 0.6))',
                borderRadius: '1rem',
                padding: '1.25rem',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                minHeight: '160px',
                height: '100%'
            }}>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <span>PURCHASE & PENDING</span>
                    <span style={{ fontSize: '0.7rem', background: '#3b82f6', color: 'white', padding: '2px 8px', borderRadius: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {totals.billCount} Bills
                    </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 'auto', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: '110px', flex: '1 1 auto' }}>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: '0.2rem', fontWeight: 500 }}>
                            {isMonthView ? 'Month Bills' : 'Purchase Cost'}
                        </div>
                        <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#38bdf8', lineHeight: 1.2 }}>
                            ₹{totals.totalBilled.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#34d399', marginTop: '0.3rem', fontWeight: 600 }}>
                            Paid: ₹{totals.totalPaidForPeriodBills.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            {totals.totalBilled > 0 && (
                                <span style={{ color: '#94a3b8', fontWeight: 500, marginLeft: '0.3rem' }}>
                                    ({totals.paymentCoveragePct.toFixed(0)}%)
                                </span>
                            )}
                        </div>
                        {isMonthView && totals.totalPaidForPeriodBills === 0 && periodPaymentsSummary.unlinkedPaymentsInPeriod > 0 && (
                            <div style={{ fontSize: '0.66rem', color: '#fbbf24', marginTop: '0.2rem' }}>
                                ₹{periodPaymentsSummary.unlinkedPaymentsInPeriod.toLocaleString('en-IN', { maximumFractionDigits: 0 })} unlinked — re-upload payment sheet
                            </div>
                        )}
                    </div>

                    <div
                        style={{
                            textAlign: 'right', cursor: 'pointer', padding: '0.5rem 0.75rem',
                            background: totals.totalBalance > 0 ? 'rgba(244, 63, 94, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                            borderRadius: '0.5rem',
                            border: `1px solid ${totals.totalBalance > 0 ? 'rgba(244, 63, 94, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                            transition: 'all 0.2s ease',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                            minWidth: '118px',
                            flex: '1 1 auto'
                        }}
                        onClick={() => {
                            setModalTab(isMonthView ? 'period' : 'alltime');
                            setShowPendingModal(true);
                        }}
                        onMouseOver={(e) => {
                            e.currentTarget.style.background = totals.totalBalance > 0 ? 'rgba(244, 63, 94, 0.2)' : 'rgba(16, 185, 129, 0.2)';
                            e.currentTarget.style.transform = 'translateY(-2px)';
                        }}
                        onMouseOut={(e) => {
                            e.currentTarget.style.background = totals.totalBalance > 0 ? 'rgba(244, 63, 94, 0.1)' : 'rgba(16, 185, 129, 0.1)';
                            e.currentTarget.style.transform = 'translateY(0)';
                        }}
                    >
                        <div style={{
                            fontSize: '0.73rem',
                            color: totals.totalBalance > 0 ? '#fca5a5' : '#6ee7b7',
                            marginBottom: '0.2rem',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            justifyContent: 'flex-end',
                            whiteSpace: 'nowrap'
                        }}>
                            {isMonthView ? 'Month Balance' : 'Pending Balance'} <span style={{ fontSize: '0.95rem', lineHeight: 1 }}>↗</span>
                        </div>
                        <div style={{
                            fontSize: '1.22rem',
                            fontWeight: 800,
                            color: totals.totalBalance > 0 ? '#f43f5e' : '#34d399',
                            letterSpacing: '0.3px',
                            lineHeight: 1.2
                        }}>
                            ₹{totals.totalBalance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </div>
                        {isMonthView && Math.abs(allTimePendingTotal - totals.totalBalance) > 1 && (
                            <div style={{ fontSize: '0.66rem', color: '#94a3b8', marginTop: '0.2rem', whiteSpace: 'nowrap' }}>
                                All-time: ₹{allTimePendingTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Pending Payment Breakdown Modal */}
            {showPendingModal && createPortal(
                <div
                    style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.72)',
                        backdropFilter: 'blur(5px)',
                        zIndex: 9999,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        padding: '1rem'
                    }}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowPendingModal(false);
                    }}
                >
                    <div className="animate-fade-in" style={{
                        background: 'var(--bg-secondary)',
                        borderRadius: '1rem',
                        width: '100%', maxWidth: 'min(760px, 96vw)',
                        border: '1px solid var(--glass-border)',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                        display: 'flex', flexDirection: 'column',
                        maxHeight: '85vh',
                        overflow: 'hidden'
                    }}>
                        {/* Modal Header */}
                        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                            <div>
                                <h3 style={{ margin: 0, color: '#38bdf8', fontSize: '1.15rem' }}>
                                    Supplier Bill Payments & Balances
                                </h3>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                                    Matched using Bill Reference (e.g. Ref.: P-330) from Supplier Payment Description
                                </div>
                            </div>
                            <button onClick={() => setShowPendingModal(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1.5rem', lineHeight: 1 }}>&times;</button>
                        </div>

                        {/* Tabs */}
                        <div style={{ display: 'flex', gap: '0.5rem', padding: '0.75rem 1.5rem', borderBottom: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.18)', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button
                                    onClick={() => setModalTab('period')}
                                    style={{
                                        padding: '0.4rem 0.85rem',
                                        borderRadius: '0.5rem',
                                        border: modalTab === 'period' ? '1px solid #38bdf8' : '1px solid var(--glass-border)',
                                        background: modalTab === 'period' ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                                        color: modalTab === 'period' ? '#38bdf8' : 'var(--text-secondary)',
                                        fontWeight: 600,
                                        fontSize: '0.82rem',
                                        cursor: 'pointer'
                                    }}
                                >
                                    {periodLabel} Bills ({totals.billCount})
                                </button>
                                <button
                                    onClick={() => setModalTab('alltime')}
                                    style={{
                                        padding: '0.4rem 0.85rem',
                                        borderRadius: '0.5rem',
                                        border: modalTab === 'alltime' ? '1px solid #f43f5e' : '1px solid var(--glass-border)',
                                        background: modalTab === 'alltime' ? 'rgba(244, 63, 94, 0.15)' : 'transparent',
                                        color: modalTab === 'alltime' ? '#fb7185' : 'var(--text-secondary)',
                                        fontWeight: 600,
                                        fontSize: '0.82rem',
                                        cursor: 'pointer'
                                    }}
                                >
                                    All-Time Pending
                                </button>
                            </div>

                            {modalTab === 'period' && (
                                <div style={{ display: 'flex', gap: '0.35rem' }}>
                                    {[
                                        { id: 'all', label: `All (${totals.billCount})` },
                                        { id: 'pending', label: `Balance Due (${totals.partialBillsCount + totals.unpaidBillsCount})` },
                                        { id: 'paid', label: `Paid (${totals.paidBillsCount})` }
                                    ].map(f => (
                                        <button
                                            key={f.id}
                                            onClick={() => setBillFilter(f.id)}
                                            style={{
                                                padding: '0.28rem 0.6rem',
                                                borderRadius: '999px',
                                                border: billFilter === f.id ? '1px solid rgba(56, 189, 248, 0.6)' : '1px solid rgba(255,255,255,0.1)',
                                                background: billFilter === f.id ? 'rgba(56, 189, 248, 0.12)' : 'transparent',
                                                color: billFilter === f.id ? '#e0f2fe' : 'var(--text-secondary)',
                                                fontSize: '0.73rem',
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

                        {modalTab === 'period' ? (
                            <>
                                {/* Summary Strip */}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', padding: '0.9rem 1.5rem', background: 'rgba(15, 23, 42, 0.4)', borderBottom: '1px solid var(--glass-border)' }}>
                                    <div>
                                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{periodLabel} Billed</div>
                                        <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#38bdf8' }}>
                                            ₹{totals.totalBilled.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                        </div>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Paid for {periodLabel} Bills</div>
                                        <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#34d399' }}>
                                            ₹{totals.totalPaidForPeriodBills.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Balance Due</div>
                                        <div style={{ fontSize: '1.1rem', fontWeight: 800, color: totals.totalBalance > 0 ? '#f43f5e' : '#34d399' }}>
                                            ₹{totals.totalBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                        </div>
                                    </div>
                                </div>

                                {/* Column Header Row */}
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: '90px 1.4fr 95px 95px 95px 74px',
                                    gap: '0.5rem',
                                    padding: '0.5rem 1.75rem',
                                    borderBottom: '1px solid var(--glass-border)',
                                    background: 'rgba(15, 23, 42, 0.65)',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    color: 'var(--text-secondary)',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.03em'
                                }}>
                                    <div>Bill / Date</div>
                                    <div>Supplier</div>
                                    <div style={{ textAlign: 'right' }}>Billed</div>
                                    <div style={{ textAlign: 'right' }}>Paid</div>
                                    <div style={{ textAlign: 'right' }}>Balance</div>
                                    <div style={{ textAlign: 'right' }}>Status</div>
                                </div>

                                {/* Bill-by-Bill List */}
                                <div className="custom-scrollbar" style={{ overflowY: 'auto', padding: '0.5rem 1.25rem', flex: 1, fontVariantNumeric: 'tabular-nums' }}>
                                    {visibleBills.length === 0 ? (
                                        <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                                            No bills found for this filter.
                                        </div>
                                    ) : (
                                        visibleBills.map((bill, idx) => {
                                            const isExpanded = expandedBill === bill.billKey;
                                            return (
                                                <div
                                                    key={bill.billKey || idx}
                                                    style={{
                                                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                                                        padding: '0.65rem 0.5rem',
                                                        background: isExpanded ? 'rgba(56, 189, 248, 0.05)' : 'transparent',
                                                        borderRadius: '0.5rem'
                                                    }}
                                                >
                                                    <div
                                                        onClick={() => setExpandedBill(isExpanded ? null : bill.billKey)}
                                                        style={{
                                                            display: 'grid',
                                                            gridTemplateColumns: '90px 1.4fr 95px 95px 95px 74px',
                                                            gap: '0.5rem',
                                                            alignItems: 'center',
                                                            cursor: 'pointer',
                                                            fontSize: '0.84rem'
                                                        }}
                                                    >
                                                        <div>
                                                            <div style={{ fontWeight: 700, color: '#e2e8f0' }}>{bill.billNo}</div>
                                                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{formatDateShort(bill.date)}</div>
                                                        </div>
                                                        <div style={{ minWidth: 0 }}>
                                                            <div style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bill.supplier}</div>
                                                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                                                {bill.payments.length > 0 ? `${bill.payments.length} payment${bill.payments.length > 1 ? 's' : ''} matched` : 'No payment matched'}
                                                            </div>
                                                        </div>
                                                        <div style={{ textAlign: 'right', color: '#38bdf8', fontWeight: 600 }}>
                                                            ₹{bill.billed.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                        </div>
                                                        <div style={{ textAlign: 'right', color: '#34d399', fontWeight: 600 }}>
                                                            ₹{bill.paid.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                        </div>
                                                        <div style={{ textAlign: 'right', color: bill.balance > 0 ? '#f43f5e' : '#34d399', fontWeight: 700 }}>
                                                            ₹{bill.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                        </div>
                                                        <div style={{ textAlign: 'right' }}>
                                                            <span style={{
                                                                ...getStatusBadgeStyle(bill.status),
                                                                fontSize: '0.68rem',
                                                                fontWeight: 700,
                                                                padding: '2px 7px',
                                                                borderRadius: '999px',
                                                                display: 'inline-block'
                                                            }}>
                                                                {bill.status}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {isExpanded && (
                                                        <div style={{ marginTop: '0.55rem', padding: '0.6rem 0.75rem', background: 'rgba(0,0,0,0.25)', borderRadius: '0.5rem', fontSize: '0.78rem' }}>
                                                            {bill.payments.length === 0 ? (
                                                                <div style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                                                    No payment record found referencing {bill.billNo}.
                                                                </div>
                                                            ) : (
                                                                bill.payments.map((p, pIdx) => (
                                                                    <div key={pIdx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.25rem 0', borderBottom: pIdx < bill.payments.length - 1 ? '1px dashed rgba(255,255,255,0.06)' : 'none', gap: '0.5rem' }}>
                                                                        <span style={{ color: '#94a3b8' }}>{formatDateShort(p.parsedDate || p.date)}</span>
                                                                        <span style={{ color: 'var(--text-secondary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.originalDesc}</span>
                                                                        <span style={{ color: '#34d399', fontWeight: 700 }}>₹{Number(p.parsedAmount || p.amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                                                                    </div>
                                                                ))
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>

                                {/* Reconciliation Note Footer */}
                                {(periodPaymentsSummary.paidInPeriodForOtherBills > 0 || periodPaymentsSummary.unlinkedPaymentsInPeriod > 0) && (
                                    <div style={{ padding: '0.65rem 1.5rem', borderTop: '1px solid var(--glass-border)', background: 'rgba(245, 158, 11, 0.08)', fontSize: '0.76rem', color: '#fcd34d', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                        {periodPaymentsSummary.paidInPeriodForOtherBills > 0 && (
                                            <div>
                                                Note: ₹{periodPaymentsSummary.paidInPeriodForOtherBills.toLocaleString('en-IN', { maximumFractionDigits: 0 })} was also paid in {periodLabel} toward prior/other-period bills ({Array.from(new Set(periodPaymentsSummary.otherPeriodPayments.map(p => p.billRef))).slice(0, 6).join(', ')}).
                                            </div>
                                        )}
                                        {periodPaymentsSummary.unlinkedPaymentsInPeriod > 0 && (
                                            <div>
                                                ₹{periodPaymentsSummary.unlinkedPaymentsInPeriod.toLocaleString('en-IN', { maximumFractionDigits: 0 })} in {periodLabel} payments have no bill reference in Description. Re-upload Supplier Payment History if uploaded earlier.
                                            </div>
                                        )}
                                    </div>
                                )}
                            </>
                        ) : (
                            <>
                                <div className="custom-scrollbar" style={{ overflowY: 'auto', padding: '1rem 1.5rem', flex: 1 }}>
                                    {supplierSummary.filter(([_, s]) => s.balance > 0).length === 0 ? (
                                        <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                                            No pending payments!
                                        </div>
                                    ) : (
                                        supplierSummary
                                            .filter(([_, s]) => s.balance > 0)
                                            .sort((a, b) => b[1].balance - a[1].balance)
                                            .map(([supplier, stats], index) => (
                                                <div key={index} style={{
                                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                    padding: '0.75rem',
                                                    background: index % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent',
                                                    borderBottom: '1px solid rgba(255,255,255,0.05)'
                                                }}>
                                                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{supplier}</div>
                                                    <div style={{ fontWeight: 700, color: '#f43f5e' }}>₹{stats.balance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
                                                </div>
                                            ))
                                    )}
                                </div>

                                <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Total All-Time Pending</span>
                                    <span style={{ fontWeight: 800, color: '#f43f5e', fontSize: '1.2rem' }}>
                                        ₹{allTimePendingTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                    </span>
                                </div>
                            </>
                        )}
                    </div>
                </div>,
                document.body
            )}
        </>
    );
};

export default PurchasePendingWidget;
