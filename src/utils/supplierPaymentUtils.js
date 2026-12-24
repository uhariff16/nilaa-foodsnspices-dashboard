/**
 * Utility helpers for extracting supplier bill references from Supplier Payment History
 * descriptions (e.g. "Purchase Bill Payment (Ref.: P-330)") and matching payments
 * against current-period purchase bills to compute bill-wise Paid & Balance amounts.
 */

const MONTH_MAP = {
    Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
    Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
};

/**
 * Normalize a purchase bill / invoice number for reliable matching (e.g. "p-330 " -> "P-330").
 */
export const normalizeBillNo = (val) => {
    if (!val) return '';
    return String(val).trim().toUpperCase().replace(/\s+/g, '-');
};

/**
 * Extract a purchase bill reference (e.g. "P-330") from a payment description or payment object.
 * Supports formats like:
 *   - "Purchase Bill Payment (Ref.: P-330)"
 *   - "Payment - Cash (Purchase Bill Payment (Ref.: P-330))"
 *   - "Ref: P-330" / "Ref. P-330"
 *   - invoiceNo "PAY-P-330"
 */
export const extractBillRefFromText = (text) => {
    if (!text) return null;
    const str = String(text).trim();
    if (!str) return null;

    // 1. Explicit Ref pattern: "(Ref.: P-330)", "Ref: P-330", "Ref. P-330"
    const refMatch = str.match(/ref\.?\s*[:.-]?\s*([A-Za-z]+-\d+)/i);
    if (refMatch && refMatch[1]) {
        return normalizeBillNo(refMatch[1]);
    }

    // 2. Stored PAY-P-330 style invoiceNo
    const payPrefixMatch = str.match(/^PAY-([A-Za-z]+-\d+)$/i);
    if (payPrefixMatch && payPrefixMatch[1]) {
        return normalizeBillNo(payPrefixMatch[1]);
    }

    // 3. Standalone purchase bill token like "P-330"
    const billTokenMatch = str.match(/\b(P-\d+)\b/i);
    if (billTokenMatch && billTokenMatch[1]) {
        return normalizeBillNo(billTokenMatch[1]);
    }

    return null;
};

/**
 * Extract bill reference from a supplier payment record.
 */
export const extractBillRefFromPayment = (payment) => {
    if (!payment) return null;
    if (payment.billRef) return normalizeBillNo(payment.billRef);

    const candidates = [
        payment.originalDesc,
        payment.item_name,
        payment.description,
        payment.remarks,
        payment.invoiceNo,
        payment.invoice_no
    ];

    for (const c of candidates) {
        const ref = extractBillRefFromText(c);
        if (ref) return ref;
    }
    return null;
};

/**
 * Filter raw material purchase rows (consistent with ProcurementDashboard & PurchasePendingWidget).
 */
export const filterRawMaterialPurchases = (purchases = []) => {
    return (purchases || []).filter(item => {
        const inv = String(item.invoice_no || item.invoiceNo || '').trim().toUpperCase();
        const desc = ((item.originalDesc || '') + ' ' + (item.supplier || '') + ' ' + (item.remarks || '')).toLowerCase();

        if (inv.startsWith('P')) return true;
        if (item.parsedType === 'Expense' && !inv) return false;

        const isPurchaseKeyword =
            item.parsedType === 'Purchase' ||
            desc.includes('ginger') ||
            desc.includes('garlic') ||
            desc.includes('jayakodi') ||
            /\bdesi\b/.test(desc) ||
            desc.includes('naatu');
        const isExpense = desc.includes('exp') || desc.includes('marketing') || desc.includes('design');
        if (isExpense) return false;
        return isPurchaseKeyword;
    });
};

/**
 * Filter items by selectedMonth ("Dec 2026" or "Overall") and selectedYear ("2026").
 */
export const filterItemsByPeriod = (items = [], selectedMonth, selectedYear) => {
    if (!items) return [];
    const getDate = (item) => String(item.date || item.parsedDate || '');

    if (!selectedMonth || selectedMonth === 'Overall') {
        if (selectedYear) {
            return items.filter(item => getDate(item).startsWith(String(selectedYear)));
        }
        return items;
    }

    const parts = String(selectedMonth).split(' ');
    if (parts.length < 2) return items;
    const [selMonth, selYear] = parts;
    const monthNum = MONTH_MAP[selMonth];
    if (!monthNum) return items;

    const targetPrefix = `${selYear}-${monthNum}`;
    return items.filter(item => getDate(item).startsWith(targetPrefix));
};

/**
 * Match supplier payments (using bill reference in Description) against the selected period's
 * purchase bills to compute accurate bill-level and supplier-level Paid & Balance metrics.
 */
export const computePeriodBillPayments = ({
    purchases = [],
    supplierPayments = [],
    selectedMonth = 'Overall',
    selectedYear = ''
}) => {
    const allRawPurchases = filterRawMaterialPurchases(purchases);
    const periodPurchases = filterItemsByPeriod(allRawPurchases, selectedMonth, selectedYear);

    // 1. Group period purchase line items by Bill No (a single bill like P-334 can have multiple items)
    const billMap = new Map();
    periodPurchases.forEach((item, idx) => {
        const rawBill = normalizeBillNo(item.invoice_no || item.invoiceNo);
        const billKey = rawBill || `__NO_BILL_${idx}`;
        const amount = Number(item.parsedAmount || item.amount || 0);
        const supplier = String(item.customerName || item.supplier || item.originalDesc || 'UNKNOWN').toUpperCase().trim();
        const date = item.parsedDate || item.date || '';

        if (!billMap.has(billKey)) {
            billMap.set(billKey, {
                billNo: rawBill || '-',
                billKey,
                hasValidBillNo: Boolean(rawBill),
                date,
                supplier,
                billed: 0,
                paid: 0,
                balance: 0,
                status: 'Unpaid',
                payments: [],
                items: []
            });
        }

        const entry = billMap.get(billKey);
        entry.billed += amount;
        if (!entry.date && date) entry.date = date;
        entry.items.push({
            desc: item.originalDesc || item.item_name || 'Item',
            qty: Number(item.parsedQty || item.quantity || 0),
            amount
        });
    });

    // 2. Index ALL supplier payments by extracted bill reference
    // Matching against ALL payments ensures payments made in a later month for a current-month bill
    // are still credited to that bill, while payments made this month for older bills are NOT misattributed.
    const paymentsByBillRef = new Map();
    let totalLinkedPaymentsAllTime = 0;

    (supplierPayments || []).forEach(pay => {
        const ref = extractBillRefFromPayment(pay);
        const amount = Number(pay.parsedAmount || pay.amount || 0);
        if (ref) {
            totalLinkedPaymentsAllTime++;
            if (!paymentsByBillRef.has(ref)) paymentsByBillRef.set(ref, []);
            paymentsByBillRef.get(ref).push({
                ...pay,
                billRef: ref,
                amount
            });
        }
    });

    // 3. Attach matched payments to each period bill
    const bills = [];
    const billByNo = new Map();

    billMap.forEach(bill => {
        const matchedPayments = bill.hasValidBillNo ? (paymentsByBillRef.get(bill.billNo) || []) : [];
        matchedPayments.sort((a, b) => String(a.parsedDate || a.date || '').localeCompare(String(b.parsedDate || b.date || '')));

        const paid = matchedPayments.reduce((sum, p) => sum + Number(p.parsedAmount || p.amount || 0), 0);
        const rawBalance = bill.billed - paid;
        // Treat sub-rupee rounding differences (e.g. ₹6,800.10 billed vs ₹6,800 paid) as settled
        const balance = Math.abs(rawBalance) < 1 ? 0 : rawBalance;

        let status = 'Unpaid';
        if (bill.billed > 0 && balance <= 0) {
            status = 'Paid';
        } else if (paid > 0 && balance > 0) {
            status = 'Partial';
        }

        const finalized = {
            ...bill,
            paid,
            balance,
            status,
            payments: matchedPayments
        };

        bills.push(finalized);
        if (bill.hasValidBillNo) {
            billByNo.set(bill.billNo, finalized);
        }
    });

    // Sort bills by date desc, then billNo desc
    bills.sort((a, b) => {
        const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
        if (dateCmp !== 0) return dateCmp;
        return String(b.billNo || '').localeCompare(String(a.billNo || ''));
    });

    // 4. Build supplier-level breakdown for the selected period
    const supplierMap = new Map();
    bills.forEach(bill => {
        const sName = bill.supplier || 'UNKNOWN';
        if (!supplierMap.has(sName)) {
            supplierMap.set(sName, {
                supplier: sName,
                billCount: 0,
                paidBillsCount: 0,
                partialBillsCount: 0,
                unpaidBillsCount: 0,
                billed: 0,
                paid: 0,
                balance: 0,
                bills: []
            });
        }
        const s = supplierMap.get(sName);
        s.billCount += 1;
        if (bill.status === 'Paid') s.paidBillsCount += 1;
        else if (bill.status === 'Partial') s.partialBillsCount += 1;
        else s.unpaidBillsCount += 1;

        s.billed += bill.billed;
        s.paid += bill.paid;
        s.balance += bill.balance;
        s.bills.push(bill);
    });

    const supplierBreakdown = Array.from(supplierMap.values()).sort((a, b) => b.balance - a.balance);

    // 5. Summarize cash payments dated in the selected period (to explain prior-month or unlinked payments)
    const periodDatedPayments = filterItemsByPeriod(supplierPayments || [], selectedMonth, selectedYear);
    let totalCashPaidInPeriod = 0;
    let paidInPeriodForCurrentBills = 0;
    let paidInPeriodForOtherBills = 0;
    let unlinkedPaymentsInPeriod = 0;
    const otherPeriodPayments = [];
    const unlinkedPayments = [];

    periodDatedPayments.forEach(pay => {
        const amt = Number(pay.parsedAmount || pay.amount || 0);
        const ref = extractBillRefFromPayment(pay);
        totalCashPaidInPeriod += amt;

        if (!ref) {
            unlinkedPaymentsInPeriod += amt;
            unlinkedPayments.push({ ...pay, billRef: null, amount: amt });
        } else if (billByNo.has(ref)) {
            paidInPeriodForCurrentBills += amt;
        } else {
            paidInPeriodForOtherBills += amt;
            otherPeriodPayments.push({ ...pay, billRef: ref, amount: amt });
        }
    });

    // 6. Totals
    const totalBilled = bills.reduce((sum, b) => sum + b.billed, 0);
    const totalPaidForPeriodBills = bills.reduce((sum, b) => sum + b.paid, 0);
    const totalPositiveBalance = bills.reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0);
    const netBalance = totalBilled - totalPaidForPeriodBills;
    const paidBillsCount = bills.filter(b => b.status === 'Paid').length;
    const partialBillsCount = bills.filter(b => b.status === 'Partial').length;
    const unpaidBillsCount = bills.filter(b => b.status === 'Unpaid').length;
    const paymentCoveragePct = totalBilled > 0 ? Math.min(100, (totalPaidForPeriodBills / totalBilled) * 100) : 0;

    return {
        bills,
        billByNo,
        supplierBreakdown,
        totals: {
            billCount: bills.length,
            paidBillsCount,
            partialBillsCount,
            unpaidBillsCount,
            totalBilled,
            totalPaidForPeriodBills,
            totalBalance: totalPositiveBalance,
            netBalance: Math.abs(netBalance) < 1 ? 0 : netBalance,
            paymentCoveragePct
        },
        periodPaymentsSummary: {
            totalCashPaidInPeriod,
            paidInPeriodForCurrentBills,
            paidInPeriodForOtherBills,
            unlinkedPaymentsInPeriod,
            otherPeriodPayments,
            unlinkedPayments
        },
        hasBillRefPayments: totalLinkedPaymentsAllTime > 0
    };
};

/**
 * Compute full Supplier Payable & Cash Reconciliation position for a selected month/year:
 * - Current-month bills (billed, paid via bill ref, outstanding)
 * - Prior-period backlog (unpaid/partial bills dated before the selected period)
 * - Backlog clearances made during the selected period (e.g. Dec payments clearing Nov bills)
 * - All-time supplier ledger pending (accurate even when older historical months lack bill refs)
 */
export const computeSupplierPayablePosition = ({
    purchases = [],
    supplierPayments = [],
    selectedMonth = 'Overall',
    selectedYear = ''
}) => {
    const isMonthView = Boolean(selectedMonth && selectedMonth !== 'Overall');
    let periodPrefix = '';
    if (isMonthView) {
        const parts = String(selectedMonth).split(' ');
        if (parts.length >= 2 && MONTH_MAP[parts[0]]) {
            periodPrefix = `${parts[1]}-${MONTH_MAP[parts[0]]}`;
        }
    } else if (selectedYear) {
        periodPrefix = String(selectedYear);
    }

    // 1. All-time bill-ref matching
    const allTimeData = computePeriodBillPayments({
        purchases,
        supplierPayments,
        selectedMonth: 'Overall',
        selectedYear: ''
    });

    // 2. Partition bills into current period vs prior periods
    const currentPeriodBills = [];
    const priorPeriodBills = [];

    allTimeData.bills.forEach(bill => {
        const d = String(bill.date || '');
        if (!periodPrefix) {
            currentPeriodBills.push(bill);
            return;
        }
        if (d.startsWith(periodPrefix)) {
            currentPeriodBills.push(bill);
        } else if (isMonthView) {
            if (d && d.slice(0, 7) < periodPrefix) {
                priorPeriodBills.push(bill);
            }
        } else if (d && d.slice(0, 4) < periodPrefix) {
            priorPeriodBills.push(bill);
        }
    });

    const currentBilled = currentPeriodBills.reduce((s, b) => s + b.billed, 0);
    const currentPaid = currentPeriodBills.reduce((s, b) => s + b.paid, 0);
    const currentOutstanding = currentPeriodBills.reduce((s, b) => s + (b.balance > 0 ? b.balance : 0), 0);
    const currentPaidCount = currentPeriodBills.filter(b => b.status === 'Paid').length;
    const currentPartialCount = currentPeriodBills.filter(b => b.status === 'Partial').length;
    const currentUnpaidCount = currentPeriodBills.filter(b => b.status === 'Unpaid').length;

    // 3. Prior-period unpaid/partial bills (bill-ref matched)
    const priorOutstandingBills = priorPeriodBills.filter(b => b.balance > 0);
    const priorBacklogByRef = priorOutstandingBills.reduce((s, b) => s + b.balance, 0);

    // 4. All-time supplier ledger pending (total billed - total paid per supplier, works even if historical payments lack bill refs)
    const allRawPurchases = filterRawMaterialPurchases(purchases);
    const ledgerMap = new Map();
    allRawPurchases.forEach(p => {
        const sup = String(p.customerName || p.supplier || p.originalDesc || 'UNKNOWN').toUpperCase().trim();
        if (!ledgerMap.has(sup)) ledgerMap.set(sup, { supplier: sup, billed: 0, paid: 0, balance: 0 });
        ledgerMap.get(sup).billed += Number(p.parsedAmount || p.amount || 0);
    });
    let unlinkedPaymentsAllTime = 0;
    (supplierPayments || []).forEach(pay => {
        const sup = String(pay.customerName || pay.supplier || 'UNKNOWN').toUpperCase().trim();
        const amt = Number(pay.parsedAmount || pay.amount || 0);
        if (!ledgerMap.has(sup)) ledgerMap.set(sup, { supplier: sup, billed: 0, paid: 0, balance: 0 });
        ledgerMap.get(sup).paid += amt;
        if (!extractBillRefFromPayment(pay)) {
            unlinkedPaymentsAllTime += amt;
        }
    });
    let allTimeLedgerPending = 0;
    const supplierLedgerRows = [];
    ledgerMap.forEach(entry => {
        const rawBal = entry.billed - entry.paid;
        entry.balance = Math.abs(rawBal) < 1 ? 0 : rawBal;
        if (entry.balance > 0) allTimeLedgerPending += entry.balance;
        supplierLedgerRows.push(entry);
    });
    supplierLedgerRows.sort((a, b) => b.balance - a.balance);

    // Effective total supplier liability:
    // If all historical payments have bill refs, bill-ref total == ledger total.
    // If older months still have unlinked payments, use allTimeLedgerPending so prior-month unlinked payments aren't treated as unpaid!
    const hasUnlinkedHistoricalPayments = unlinkedPaymentsAllTime > 0;
    const effectiveTotalLiability = hasUnlinkedHistoricalPayments
        ? allTimeLedgerPending
        : (priorBacklogByRef + currentOutstanding);
    const effectivePriorBacklog = hasUnlinkedHistoricalPayments
        ? Math.max(0, allTimeLedgerPending - currentOutstanding)
        : priorBacklogByRef;

    // 5. Payments made DURING the selected period that cleared PRIOR-period bills (e.g. Dec payments for Nov bills)
    const periodDatedPayments = filterItemsByPeriod(supplierPayments || [], selectedMonth, selectedYear);
    const backlogClearedList = [];
    let backlogClearedTotal = 0;
    let currentBillCashPaidInPeriod = 0;
    let unlinkedCashPaidInPeriod = 0;
    let totalCashPaidInPeriod = 0;

    const priorBillByNo = new Map();
    priorPeriodBills.forEach(b => {
        if (b.hasValidBillNo) priorBillByNo.set(b.billNo, b);
    });
    const currentBillByNo = new Map();
    currentPeriodBills.forEach(b => {
        if (b.hasValidBillNo) currentBillByNo.set(b.billNo, b);
    });

    periodDatedPayments.forEach(pay => {
        const amt = Number(pay.parsedAmount || pay.amount || 0);
        totalCashPaidInPeriod += amt;
        const ref = extractBillRefFromPayment(pay);
        if (!ref) {
            unlinkedCashPaidInPeriod += amt;
            return;
        }
        if (currentBillByNo.has(ref)) {
            currentBillCashPaidInPeriod += amt;
        } else if (priorBillByNo.has(ref)) {
            const bill = priorBillByNo.get(ref);
            backlogClearedTotal += amt;
            backlogClearedList.push({
                paymentDate: pay.parsedDate || pay.date || '',
                supplier: String(pay.customerName || bill.supplier || 'UNKNOWN').toUpperCase().trim(),
                billNo: ref,
                billDate: bill.date,
                amountPaid: amt,
                billTotal: bill.billed,
                billTotalPaid: bill.paid,
                billBalance: bill.balance,
                billStatus: bill.status
            });
        }
    });

    backlogClearedList.sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));

    // 6. Supplier breakdown for current period
    const currentBySupplierMap = new Map();
    currentPeriodBills.forEach(b => {
        const s = b.supplier || 'UNKNOWN';
        if (!currentBySupplierMap.has(s)) {
            currentBySupplierMap.set(s, { supplier: s, billCount: 0, billed: 0, paid: 0, balance: 0, bills: [] });
        }
        const entry = currentBySupplierMap.get(s);
        entry.billCount += 1;
        entry.billed += b.billed;
        entry.paid += b.paid;
        entry.balance += b.balance;
        entry.bills.push(b);
    });
    const currentSupplierBreakdown = Array.from(currentBySupplierMap.values()).sort((a, b) => b.balance - a.balance);

    return {
        periodPrefix,
        isMonthView,
        currentPeriod: {
            bills: currentPeriodBills,
            supplierBreakdown: currentSupplierBreakdown,
            billCount: currentPeriodBills.length,
            paidCount: currentPaidCount,
            partialCount: currentPartialCount,
            unpaidCount: currentUnpaidCount,
            billed: currentBilled,
            paid: currentPaid,
            outstanding: currentOutstanding,
            coveragePct: currentBilled > 0 ? Math.min(100, (currentPaid / currentBilled) * 100) : 0
        },
        priorBacklog: {
            bills: priorOutstandingBills,
            billCount: priorOutstandingBills.length,
            byRefTotal: priorBacklogByRef,
            effectiveTotal: effectivePriorBacklog
        },
        backlogClearedInPeriod: {
            items: backlogClearedList,
            count: backlogClearedList.length,
            total: backlogClearedTotal
        },
        cashPaidInPeriod: {
            total: totalCashPaidInPeriod,
            forCurrentBills: currentBillCashPaidInPeriod,
            forPriorBills: backlogClearedTotal,
            unlinked: unlinkedCashPaidInPeriod
        },
        liability: {
            totalSupplierLiability: effectiveTotalLiability,
            allTimeLedgerPending,
            hasUnlinkedHistoricalPayments,
            unlinkedPaymentsAllTime,
            supplierLedgerRows
        }
    };
};
