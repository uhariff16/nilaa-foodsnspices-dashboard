import React, { useMemo, useState, useEffect } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { Package, Truck, IndianRupee, Layers } from 'lucide-react';
import gingerIcon from '../assets/ginger.png';
import garlicIcon from '../assets/garlic.png';
import PurchasePendingWidget from './PurchasePendingWidget';

const COLORS = ['#FCD34D', '#E0E7FF', '#34D399', '#F87171', '#60A5FA', '#A78BFA', '#F471B5'];

const MetricCard = ({ title, value, subtext, icon: Icon, color, iconColor, customIcon, image, CustomElement, isMobile, ...props }) => (
    <div style={{
        background: props.background || 'var(--glass-highlight)',
        borderRadius: '1rem',
        padding: isMobile ? '1.25rem' : '1.5rem',
        border: `1px solid ${props.borderColor || 'var(--glass-border)'}`,
        display: 'flex',
        alignItems: 'center', // Center vertically
        justifyContent: 'space-between',
        height: '100%',
        minHeight: isMobile ? '130px' : '160px',
        position: 'relative' // Ensure relative positioning for absolute children
    }}>
        {CustomElement}
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', justifyContent: 'space-between', flex: 1, minWidth: 0 }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', flexWrap: 'wrap', gap: '0.25rem' }}>
                <span>{title}</span>
                {/* Title Badge (e.g., Bill Count) */}
                {props.titleBadge && (
                    <span style={{
                        fontSize: '0.75rem',
                        background: props.badgeColor || '#ffffff', // Default to bright white
                        color: props.badgeTextColor || '#0f172a', // Dark text
                        padding: '3px 8px', borderRadius: '20px', fontWeight: 800, // Larger padding/weight
                        marginLeft: '0.5rem',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.2)', // Pop effect
                        display: 'inline-block', minWidth: '50px', textAlign: 'center'
                    }}>
                        {props.titleBadge}
                    </span>
                )}
            </div>
            <div style={{
                fontSize: isMobile ? '1.5rem' : '1.875rem', fontWeight: 700,
                color: color || 'var(--text-primary)',
                marginBottom: '0.5rem',
                wordBreak: 'break-word',
                lineHeight: 1.15,
                ...(props.valueHighlightStyle || {})
            }}>
                {value}
            </div>
            <div style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                {subtext}
            </div>
        </div>

        {/* Right Side Icon */}
        <div style={{ marginLeft: isMobile ? '0.5rem' : '1rem', flexShrink: 0 }}>
            {customIcon ? customIcon : (
                image ? (
                    <div style={{
                        width: isMobile ? '56px' : '80px', height: isMobile ? '56px' : '80px',
                        borderRadius: '50%',
                        background: 'linear-gradient(145deg, rgba(255,255,255,0.05), rgba(0,0,0,0.4))', // Glassmorphism circle
                        boxShadow: '0 4px 6px rgba(0,0,0,0.3)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        border: `1px solid ${color || '#ffffff20'}`, // Use card color for border
                        overflow: 'hidden',
                        padding: isMobile ? '6px' : '10px'
                    }}>
                        <img src={image} alt="icon" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </div>
                ) : (
                    <div style={{
                        padding: isMobile ? '0.5rem' : '0.75rem',
                        background: 'var(--glass-highlight)',
                        borderRadius: '0.75rem',
                        color: iconColor || color || '#9ca3af'
                    }}>
                        {Icon && <Icon size={isMobile ? 20 : 24} />}
                    </div>
                )
            )}
        </div>
    </div>
);

const ProcurementDashboard = ({ stockIn = [], purchases = [], summaryData = [], supplierPayments = [], selectedMonth, selectedYear }) => {
    const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
    
    const [supplierSearch, setSupplierSearch] = useState('');
    const [ledgerSearch, setLedgerSearch] = useState('');
    const [supplierSort, setSupplierSort] = useState({ key: 'balance', direction: 'desc' });
    const [ledgerSort, setLedgerSort] = useState({ key: 'date', direction: 'desc' });
    const [expandedSupplier, setExpandedSupplier] = useState(null);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 1024);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    console.log("ProcurementDashboard Render. SummaryData:", summaryData?.length, "Selected:", selectedMonth, selectedYear);

    // Helper: Filter by Month/Year
    const getFilteredItems = (items) => {
        if (!items) return [];
        const getDate = (item) => item.date || item.parsedDate || ''; // Handle both schemas

        if (selectedMonth === 'Overall') {
            if (selectedYear) {
                return items.filter(item => getDate(item).startsWith(selectedYear));
            }
            return items;
        }
        const [selMonth, selYear] = selectedMonth.split(' ');
        const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
        const targetPrefix = `${selYear}-${monthMap[selMonth]}`;
        return items.filter(item => getDate(item).startsWith(targetPrefix));
    };

    // Shared Filtered Data
    const filteredStockIn = useMemo(() => getFilteredItems(stockIn), [stockIn, selectedMonth, selectedYear]);

    // Strict Filter for "Raw Materials" only (User Request)
    // Exclude general expenses like Tea, Packing, Transport, etc.
    const filteredPurchases = useMemo(() => {
        const dateFiltered = getFilteredItems(purchases);
        return dateFiltered.filter(item => {
            const inv = String(item.invoice_no || item.invoiceNo || '').trim().toUpperCase();
            const desc = ((item.originalDesc || '') + ' ' + (item.supplier || '') + ' ' + (item.remarks || '')).toLowerCase();
            
            // Procurement bills have bill numbers starting with "P" (e.g., P-255).
            if (inv.startsWith('P')) return true;
            
            // Reject generic expenses without invoice numbers to prevent duplicate billing data
            if (item.parsedType === 'Expense' && !inv) return false;

            const isPurchaseKeyword = item.parsedType === 'Purchase' || desc.includes('ginger') || desc.includes('garlic') || desc.includes('jayakodi') || /\bdesi\b/.test(desc) || desc.includes('naatu');
            
            const isExpense = desc.includes('exp') || desc.includes('marketing') || desc.includes('design');
            if (isExpense) return false;
            
            return isPurchaseKeyword;
        });
    }, [purchases, selectedMonth, selectedYear]);


    // 1. Process Physical Stock (Quantity) - Dynamic Grouping
    const { materialGroups, totalWeight, pieData, trendData } = useMemo(() => {

        // Source of Truth: Purchases (Bills)
        // We ignore StockIn here to avoid double counting with bills.
        const procurementItems = filteredPurchases;

        // Group by Material Name
        // Group by Material Name
        const groups = {};
        procurementItems.forEach(p => {
            // Determine Name
            // [FIX] Concatenate all fields for robust detection
            const desc = ((p.originalDesc || '') + ' ' + (p.supplier || '') + ' ' + (p.remarks || '')).toLowerCase();
            let name = null;

            // Smart Mapping
            if (desc.includes('ginger') || desc.includes('jayakodi')) name = 'Ginger';
            else if (desc.includes('garlic') || desc.includes('senthil') || desc.includes('svg') || desc.includes('pk') || desc.includes('poondu') || /\bdesi\b/.test(desc) || desc.includes('naatu')) name = 'Garlic';
            else {
                // Fallback to extraction if possible or 'Others'
                if (desc.includes('onion')) name = 'Onion';
                else name = 'Others';
            }

            if (name && name !== 'Others') {
                groups[name] = (groups[name] || 0) + (p.parsedQty || p.quantity || 0);
            }
        });

        const total = Object.values(groups).reduce((a, b) => a + b, 0);

        // Prepare Data for Cards/Pie
        const groupList = Object.entries(groups)
            .map(([name, weight]) => ({ name, weight }))
            .sort((a, b) => b.weight - a.weight);

        const pData = groupList.map((g, index) => ({
            name: g.name,
            value: g.weight
        }));

        // Calculate Trend Data (Only for Overall View)
        let tData = [];
        if (selectedMonth === 'Overall') {
            const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthMap = {};
            months.forEach(m => monthMap[m] = { name: m, Ginger: 0, Garlic: 0, Others: 0 });

            procurementItems.forEach(item => {
                // item.parsedDate is from Transactions YYYY-MM-DD
                const dateStr = item.parsedDate || item.date;
                if (!dateStr || typeof dateStr !== 'string') return;

                const dateParts = dateStr.split('-'); // YYYY-MM-DD
                if (dateParts.length >= 2) {
                    const monthIndex = parseInt(dateParts[1], 10) - 1;
                    const monthName = months[monthIndex];
                    if (monthName) {
                        const matLower = (item.originalDesc || item.supplier || item.remarks || '').toLowerCase();
                        const qty = item.parsedQty || item.quantity || 0;

                        if (matLower.includes('ginger')) monthMap[monthName].Ginger += qty;
                        else if (matLower.includes('garlic')) monthMap[monthName].Garlic += qty;
                        else monthMap[monthName].Others += qty;
                    }
                }
            });
            tData = Object.values(monthMap);
        }

        return { materialGroups: groupList, totalWeight: total, pieData: pData, trendData: tData };
    }, [filteredPurchases, selectedMonth]);


    // 2. Process Financials
    // Use 'parsedAmount' and 'parsedDate' from App.jsx mapping
    const totalSpent = filteredPurchases.reduce((sum, i) => sum + (i.parsedAmount || i.amount || 0), 0);
    const sortedPurchases = useMemo(() => {
        let result = [...filteredPurchases];
        if (ledgerSearch) {
            const ls = ledgerSearch.toLowerCase();
            result = result.filter(p => 
                (p.supplier || p.customerName || '').toLowerCase().includes(ls) ||
                (p.originalDesc || p.item_name || '').toLowerCase().includes(ls) ||
                (p.invoiceNo || p.invoice_no || '').toLowerCase().includes(ls)
            );
        }
        result.sort((a, b) => {
            let valA, valB;
            if (ledgerSort.key === 'date') {
                valA = a.parsedDate || a.date || '';
                valB = b.parsedDate || b.date || '';
            } else if (ledgerSort.key === 'amount') {
                valA = a.parsedAmount || a.amount || 0;
                valB = b.parsedAmount || b.amount || 0;
            } else if (ledgerSort.key === 'supplier') {
                valA = (a.supplier || a.customerName || '').toLowerCase();
                valB = (b.supplier || b.customerName || '').toLowerCase();
            }
            if (valA < valB) return ledgerSort.direction === 'asc' ? -1 : 1;
            if (valA > valB) return ledgerSort.direction === 'asc' ? 1 : -1;
            return 0;
        });
        return result;
    }, [filteredPurchases, ledgerSearch, ledgerSort]);

    // Calculate Cost & Count per Material (Heuristic)
    const materialStats = useMemo(() => {
        const stats = {};
        // Initialize with 0
        materialGroups.forEach(g => stats[g.name] = { cost: 0, count: 0, invoices: new Set() });

        filteredPurchases.forEach((p, idx) => {
            // Use originalDesc as supplier/remarks fallback
            // [FIX] Concatenate
            const str = ((p.originalDesc || '') + ' ' + (p.supplier || '') + ' ' + (p.remarks || '')).toLowerCase();
            const amt = p.parsedAmount || p.amount || 0;
            // Use Invoice Number or fallback to unique ID if missing
            const inv = p.invoiceNo || p.invoice_no || `__NO_INV_${idx}`;

            let matched = false;

            materialGroups.forEach(g => {
                if (matched) return;
                const groupKey = g.name.toLowerCase();
                if (str.includes(groupKey)) {
                    stats[g.name].cost += amt;
                    stats[g.name].invoices.add(inv);
                    matched = true;
                }
            });

            if (!matched) {
                // Generous fallback if no direct match found
                if (stats['Ginger'] && (str.includes('ginger') || str.includes('jayakodi'))) {
                    stats['Ginger'].cost += amt;
                    stats['Ginger'].invoices.add(inv);
                } else if (stats['Garlic'] && (str.includes('garlic') || str.includes('senthil') || str.includes('svg') || str.includes('pk') || str.includes('poondu') || /\bdesi\b/.test(str) || str.includes('naatu'))) {
                    stats['Garlic'].cost += amt;
                    stats['Garlic'].invoices.add(inv);
                }
            }
        });

        // Convert Set size to count
        Object.keys(stats).forEach(k => {
            stats[k].count = stats[k].invoices.size;
        });

        return stats;
    }, [filteredPurchases, materialGroups]);

    // Supplier Summary Data (ALL-TIME for accurate balances)
    // We must use 'purchases' (all-time), not 'filteredPurchases' (monthly) to get a true ledger balance.
    const allTimePurchases = useMemo(() => {
        return (purchases || []).filter(item => {
            const inv = String(item.invoice_no || item.invoiceNo || '').trim().toUpperCase();
            const desc = ((item.originalDesc || '') + ' ' + (item.supplier || '') + ' ' + (item.remarks || '')).toLowerCase();
            
            if (inv.startsWith('P')) return true;

            // Reject generic expenses without invoice numbers to prevent duplicate billing data (e.g. UNKNOWN supplier)
            if (item.parsedType === 'Expense' && !inv) return false;

            const isPurchaseKeyword = item.parsedType === 'Purchase' || desc.includes('ginger') || desc.includes('garlic') || desc.includes('jayakodi') || /\bdesi\b/.test(desc) || desc.includes('naatu');
            const isExpense = desc.includes('exp') || desc.includes('marketing') || desc.includes('design');
            if (isExpense) return false;
            return isPurchaseKeyword;
        });
    }, [purchases]);

    const supplierSummary = useMemo(() => {
        const summary = allTimePurchases.reduce((acc, curr) => {
            // Include originalDesc in fallback so valid items aren't grouped as UNKNOWN if customerName is empty
            const sName = String(curr.customerName || curr.supplier || curr.originalDesc || 'Unknown').toUpperCase().trim();
            if (!acc[sName]) acc[sName] = { amount: 0, invoiceSet: new Set(), paid: 0, balance: 0, payments: [] };
            acc[sName].amount += (curr.parsedAmount || curr.amount || 0);
            
            const invNo = String(curr.invoice_no || curr.invoiceNo || '').trim();
            if (invNo) acc[sName].invoiceSet.add(invNo);
            
            return acc;
        }, {});

        // Add Payments (All Time)
        (supplierPayments || []).forEach(pay => {
            const sName = String(pay.customerName || pay.supplier || 'Unknown').toUpperCase().trim();
            if (!summary[sName]) summary[sName] = { amount: 0, invoiceSet: new Set(), paid: 0, balance: 0, payments: [] };
            summary[sName].paid += (pay.parsedAmount || 0);
            if (!summary[sName].payments) summary[sName].payments = [];
            summary[sName].payments.push(pay);
        });

        // Calculate Balance
        Object.keys(summary).forEach(k => {
            summary[k].balance = summary[k].amount - summary[k].paid;
            summary[k].count = summary[k].invoiceSet.size; // Set unique bills count
        });

        let result = Object.entries(summary);
        if (supplierSearch) {
            const ss = supplierSearch.toLowerCase();
            result = result.filter(([supplier, _]) => supplier.toLowerCase().includes(ss));
        }
        result.sort((a, b) => {
            const statsA = a[1];
            const statsB = b[1];
            let valA, valB;
            if (supplierSort.key === 'supplier') {
                valA = a[0].toLowerCase();
                valB = b[0].toLowerCase();
            } else if (supplierSort.key === 'billed') {
                valA = statsA.amount;
                valB = statsB.amount;
            } else if (supplierSort.key === 'paid') {
                valA = statsA.paid;
                valB = statsB.paid;
            } else if (supplierSort.key === 'balance') {
                valA = statsA.balance;
                valB = statsB.balance;
            } else {
                valA = statsA.amount;
                valB = statsB.amount;
            }
            if (valA < valB) return supplierSort.direction === 'asc' ? -1 : 1;
            if (valA > valB) return supplierSort.direction === 'asc' ? 1 : -1;
            return 0;
        });
        return result;
    }, [allTimePurchases, supplierPayments, supplierSearch, supplierSort]);


    // Helpers
    const formatDate = (dateStr) => {
        if (!dateStr) return '';
        const [y, m, d] = dateStr.split('-');
        return `${d}-${m}-${y}`;
    };

    const getColorForMaterial = (name, index) => {
        const lower = name.toLowerCase();
        if (lower.includes('ginger')) return '#FCD34D'; // Yellow
        if (lower.includes('garlic')) return '#E0E7FF'; // White-ish
        return COLORS[index % COLORS.length];
    };

    const getImageForMaterial = (name) => {
        const lower = name.toLowerCase();
        if (lower.includes('ginger')) return gingerIcon;
        if (lower.includes('garlic')) return garlicIcon;
        return null;
    };

    if (stockIn.length === 0 && purchases.length === 0) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '16rem', color: 'var(--text-secondary)' }}>
                <Package size={48} style={{ marginBottom: '1rem', opacity: 0.5 }} />
                <p>No data found for period: {selectedMonth} {selectedMonth === 'Overall' ? selectedYear : ''}</p>
            </div>
        );
    }

    return (
        <div className="animate-fade-in">
            {/* Header */}
            <h3 style={{ borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.5rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Package size={20} color="#38bdf8" /> Procurement Overview
            </h3>

            {/* Top Stats Grid - Compact Cards */}
            {/* Top Stats Grid - Compact Cards */}
            {/* 1. FINANCIALS ROW: Material Costs + Total Spend */}
            <h4 style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', fontWeight: 600 }}>FINANCIAL OVERVIEW</h4>
            <div className="responsive-grid-4" style={{ 
                marginBottom: '1.5rem' 
            }}>
                {materialGroups.map((group, index) => {
                    const { cost, count } = materialStats[group.name] || { cost: 0, count: 0 };
                    const cardColor = getColorForMaterial(group.name, index);
                    return (
                        <MetricCard
                            key={group.name}
                            title={group.name}
                            titleBadge={`${count} Bills`}
                            badgeColor={cardColor}
                            badgeTextColor="#1e293b" // Dark text for contrast
                            value={`₹${cost.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
                            subtext="" // No subtext needed as we have titleBadge
                            color={cardColor}
                            image={getImageForMaterial(group.name)}
                            isMobile={isMobile}
                        />
                    );
                })}

                <PurchasePendingWidget 
                    purchases={purchases}
                    supplierPayments={supplierPayments}
                    selectedMonth={selectedMonth}
                    selectedYear={selectedYear}
                />
            </div>

            {/* 2. QUANTITY ROW: Material Quantities + Total Quantity (Last) */}
            <h4 style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', fontWeight: 600 }}>QUANTITY BREAKDOWN</h4>
            <div className="responsive-grid-4" style={{ 
                marginBottom: '1.5rem' 
            }}>
                {materialGroups.map((group, index) => {
                    const { count } = materialStats[group.name] || { count: 0 };
                    return (
                        <MetricCard
                            key={`${group.name}-qty`}
                            title={`${group.name} Qty`}
                            titleBadge={`${count} Bills`}
                            badgeColor="#ffffff" // Bright White
                            badgeTextColor="#0f172a"
                            value={`${group.weight.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg`}
                            color="#e0f2fe"
                            image={getImageForMaterial(group.name)}
                            isMobile={isMobile}
                        />
                    );
                })}

                {/* Total Quantity Card (Last in line) */}
                <MetricCard
                    title="Total Quantity"
                    value={`${totalWeight.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg`}
                    subtext="All Materials"
                    icon={Truck}
                    color="#34D399"
                    background="linear-gradient(135deg, rgba(16, 185, 129, 0.15), rgba(20, 20, 25, 0.6))"
                    borderColor="rgba(52, 211, 153, 0.3)"
                    iconColor="#34D399"
                    isMobile={isMobile}
                    valueHighlightStyle={{
                        background: 'rgba(0, 0, 0, 0.3)',
                        padding: '4px 12px',
                        borderRadius: '8px',
                        border: '1px solid rgba(52, 211, 153, 0.4)',
                        width: 'fit-content',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                    }}
                />
            </div>

            {/* Monthly Trend Chart (Overall Only) */}
            {selectedMonth === 'Overall' && (
                <div style={{
                    background: 'var(--glass-highlight)',
                    borderRadius: '1rem',
                    padding: isMobile ? '1rem' : '1.5rem',
                    border: '1px solid var(--glass-border)',
                    marginBottom: '1.5rem',
                    height: isMobile ? '280px' : '350px'
                }}>
                    <h4 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '1rem' }}>Monthly Procurement Trend (kg)</h4>
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={trendData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--glass-border)" />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} dy={10} />
                            <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
                            <RechartsTooltip
                                contentStyle={{ backgroundColor: 'var(--bg-secondary)', border: 'none', borderRadius: '0.5rem', color: 'var(--text-primary)' }}
                                itemStyle={{ color: 'var(--text-primary)' }}
                                cursor={{ fill: 'var(--glass-highlight)' }}
                            />
                            <Legend verticalAlign="top" height={36} iconType="circle" />
                            <Bar dataKey="Ginger" fill="#FCD34D" name="Ginger" radius={[4, 4, 0, 0]} maxBarSize={40} />
                            <Bar dataKey="Garlic" fill="#E0E7FF" name="Garlic" radius={[4, 4, 0, 0]} maxBarSize={40} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            )}

            {/* Side-by-Side Grid: Payments & Ledger */}
            <div style={{ 
                display: 'flex', 
                flexDirection: isMobile ? 'column' : 'row',
                gap: '1.5rem', 
                marginBottom: '1.5rem', 
                alignItems: 'stretch' 
            }}>

                {/* 1. Supplier Payments */}
                <div style={{
                    flex: isMobile ? 'none' : '1',
                    background: 'var(--glass-highlight)',
                    borderRadius: '1rem',
                    padding: '0',
                    border: '1px solid var(--glass-border)',
                    display: 'flex', flexDirection: 'column',
                    overflow: 'hidden',
                    height: isMobile ? 'auto' : '450px',
                    maxHeight: isMobile ? '400px' : '450px'
                }}>
                    <div style={{ padding: '1rem', background: 'rgba(56, 189, 248, 0.1)', borderBottom: '1px solid rgba(56, 189, 248, 0.2)', fontWeight: 600, color: '#38bdf8', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span>Supplier Payments & Balances</span>
                        <input 
                            type="text" 
                            placeholder="Search supplier..." 
                            value={supplierSearch} 
                            onChange={e => setSupplierSearch(e.target.value)}
                            style={{ padding: '0.3rem 0.6rem', borderRadius: '0.5rem', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.2)', color: 'white', fontSize: '0.8rem', outline: 'none' }}
                        />
                    </div>
                    <div style={{ overflowX: 'auto', display: 'flex', flexDirection: 'column', flex: 1 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr 1fr', padding: '0.5rem 1rem', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', minWidth: isMobile ? '460px' : 'auto' }}>
                            <div style={{ cursor: 'pointer' }} onClick={() => setSupplierSort({ key: 'supplier', direction: supplierSort.key === 'supplier' && supplierSort.direction === 'asc' ? 'desc' : 'asc' })}>Supplier {supplierSort.key === 'supplier' ? (supplierSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                            <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setSupplierSort({ key: 'billed', direction: supplierSort.key === 'billed' && supplierSort.direction === 'asc' ? 'desc' : 'asc' })}>Billed {supplierSort.key === 'billed' ? (supplierSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                            <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setSupplierSort({ key: 'paid', direction: supplierSort.key === 'paid' && supplierSort.direction === 'asc' ? 'desc' : 'asc' })}>Paid {supplierSort.key === 'paid' ? (supplierSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                            <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setSupplierSort({ key: 'balance', direction: supplierSort.key === 'balance' && supplierSort.direction === 'asc' ? 'desc' : 'asc' })}>Balance {supplierSort.key === 'balance' ? (supplierSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                        </div>
                        <div className="custom-scrollbar" style={{ overflowY: 'auto', flex: 1, minWidth: isMobile ? '460px' : 'auto' }}>
                            {supplierSummary.map(([supplier, stats], index) => (
                                <div key={index} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                    <div 
                                        style={{
                                            display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr 1fr', alignItems: 'center',
                                            padding: '0.75rem 1rem', gap: '0.5rem', cursor: 'pointer',
                                            background: expandedSupplier === supplier ? 'rgba(255,255,255,0.05)' : 'transparent',
                                            transition: 'background 0.2s ease'
                                        }}
                                        onClick={() => setExpandedSupplier(expandedSupplier === supplier ? null : supplier)}
                                    >
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ fontWeight: 500, color: 'var(--text-primary)', fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{supplier}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{stats.count} Bills</div>
                                        </div>
                                        <div style={{ fontWeight: 600, color: '#38bdf8', fontSize: '0.9rem', textAlign: 'right' }}>₹{stats.amount.toLocaleString('en-IN')}</div>
                                        <div style={{ fontWeight: 600, color: '#34D399', fontSize: '0.9rem', textAlign: 'right' }}>₹{stats.paid.toLocaleString('en-IN')}</div>
                                        <div style={{ fontWeight: 700, color: stats.balance > 0 ? '#f43f5e' : (stats.balance < 0 ? '#34D399' : 'var(--text-secondary)'), fontSize: '0.9rem', textAlign: 'right' }}>₹{stats.balance.toLocaleString('en-IN')}</div>
                                    </div>
                                    
                                    {/* Expanded Payment History */}
                                    {expandedSupplier === supplier && (
                                        <div style={{ padding: '1rem', background: 'rgba(0,0,0,0.2)', fontSize: '0.8rem' }}>
                                            <div style={{ marginBottom: '0.5rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', justifyContent: 'space-between' }}>
                                                <span>Payment History</span>
                                                <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{stats.payments.length} Records</span>
                                            </div>
                                            {stats.payments.length === 0 ? (
                                                <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', padding: '0.5rem 0' }}>No payment records found.</div>
                                            ) : (
                                                stats.payments.sort((a, b) => (b.parsedDate || b.date).localeCompare(a.parsedDate || a.date)).map((pay, i) => (
                                                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.35rem 0', color: 'var(--text-secondary)', borderBottom: i < stats.payments.length - 1 ? '1px dashed rgba(255,255,255,0.05)' : 'none' }}>
                                                        <span style={{ color: '#34D399', fontWeight: 600 }}>₹{(pay.parsedAmount || 0).toLocaleString('en-IN')}</span>
                                                        <span>{formatDate(pay.parsedDate || pay.date)}</span>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                        {/* Summary Row */}
                        <div style={{
                            display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr 1fr', alignItems: 'center', gap: '0.5rem',
                            padding: '0.75rem 1rem', background: 'rgba(56, 189, 248, 0.05)', borderTop: '1px solid rgba(56, 189, 248, 0.2)',
                            minWidth: isMobile ? '460px' : 'auto'
                        }}>
                            <div style={{ fontWeight: 800, color: 'var(--text-primary)', fontSize: '0.9rem' }}>TOTAL SUMMARY</div>
                            <div style={{ fontWeight: 700, color: '#38bdf8', fontSize: '0.95rem', textAlign: 'right' }}>
                                ₹{supplierSummary.reduce((sum, [_, s]) => sum + (s.amount || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </div>
                            <div style={{ fontWeight: 700, color: '#34D399', fontSize: '0.95rem', textAlign: 'right' }}>
                                ₹{supplierSummary.reduce((sum, [_, s]) => sum + (s.paid || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </div>
                            <div style={{ fontWeight: 800, color: supplierSummary.reduce((sum, [_, s]) => sum + (s.balance || 0), 0) > 0 ? '#f43f5e' : (supplierSummary.reduce((sum, [_, s]) => sum + (s.balance || 0), 0) < 0 ? '#34D399' : 'var(--text-secondary)'), fontSize: '0.95rem', textAlign: 'right' }}>
                                ₹{supplierSummary.reduce((sum, [_, s]) => sum + (s.balance || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </div>
                        </div>
                    </div>
                </div>

                {/* 2. Financial Ledger */}
                <div style={{
                    flex: isMobile ? 'none' : '2',
                    background: 'var(--glass-highlight)',
                    border: '1px solid var(--glass-border)',
                    borderRadius: '1rem',
                    overflow: 'hidden',
                    display: 'flex', flexDirection: 'column',
                    height: '450px'
                }}>
                    <div style={{ padding: '1rem', background: 'rgba(30, 41, 59, 0.5)', borderBottom: '1px solid rgba(51, 65, 85, 0.5)', fontWeight: 600, color: '#f43f5e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span>Supplier Ledger</span>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <input 
                                type="text" 
                                placeholder="Search ledger..." 
                                value={ledgerSearch} 
                                onChange={e => setLedgerSearch(e.target.value)}
                                style={{ padding: '0.3rem 0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(244, 63, 94, 0.3)', background: 'rgba(0,0,0,0.2)', color: 'white', fontSize: '0.8rem', outline: 'none' }}
                            />
                            <span style={{ fontSize: '0.85rem', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', padding: '0.1rem 0.5rem', borderRadius: '0.25rem', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
                                {new Set(sortedPurchases.map(p => p.invoiceNo || p.invoice_no)).size} Bills
                            </span>
                            <span style={{ fontSize: '0.85rem', background: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6', padding: '0.1rem 0.5rem', borderRadius: '0.25rem', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
                                {sortedPurchases.length} Recs
                            </span>
                        </div>
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '80px 70px 150px 120px 60px 80px 100px' : '90px 80px 1fr 1fr 60px 80px 100px', padding: '0.75rem', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', minWidth: isMobile ? '640px' : 'auto' }}>
                            <div style={{ cursor: 'pointer' }} onClick={() => setLedgerSort({ key: 'date', direction: ledgerSort.key === 'date' && ledgerSort.direction === 'desc' ? 'asc' : 'desc' })}>Date {ledgerSort.key === 'date' ? (ledgerSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                            <div>Bill No</div>
                            <div>Item Name</div>
                            <div style={{ cursor: 'pointer' }} onClick={() => setLedgerSort({ key: 'supplier', direction: ledgerSort.key === 'supplier' && ledgerSort.direction === 'asc' ? 'desc' : 'asc' })}>Supplier {ledgerSort.key === 'supplier' ? (ledgerSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                            <div style={{ textAlign: 'right' }}>Qty</div>
                            <div style={{ textAlign: 'right' }}>Unit Price</div>
                            <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setLedgerSort({ key: 'amount', direction: ledgerSort.key === 'amount' && ledgerSort.direction === 'asc' ? 'desc' : 'asc' })}>Amount {ledgerSort.key === 'amount' ? (ledgerSort.direction === 'asc' ? '↑' : '↓') : ''}</div>
                        </div>
                        <div className="custom-scrollbar" style={{ overflowY: 'auto', flex: 1, maxHeight: '350px' }}>
                            {sortedPurchases.map((item, i) => {
                                const qty = item.quantity || item.parsedQty || 0;
                                const amount = item.parsedAmount || item.amount || 0;
                                const unitPrice = qty > 0 ? (amount / qty) : 0;
                                const supplierName = item.customerName || item.supplier || '-';
                                const itemName = item.originalDesc || item.item_name || 'Item';

                                return (
                                    <div key={i} style={{ display: 'grid', gridTemplateColumns: isMobile ? '80px 70px 150px 120px 60px 80px 100px' : '90px 80px 1fr 1fr 60px 80px 100px', padding: '0.5rem 0.75rem', borderBottom: '1px solid rgba(255,255,255,0.02)', fontSize: isMobile ? '0.8rem' : '0.95rem', alignItems: 'center', minWidth: isMobile ? '640px' : 'auto' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{formatDate(item.parsedDate || item.date)}</div>
                                        <div style={{ color: 'var(--text-primary)', fontSize: '0.85rem', fontWeight: 500 }}>{item.invoice_no || item.invoiceNo || '-'}</div>
                                        <div style={{ color: 'var(--text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: '0.5rem' }}>{itemName}</div>
                                        <div style={{ display: 'flex', flexDirection: 'column', paddingRight: '0.5rem', minWidth: 0 }}>
                                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{supplierName}</span>
                                            {item.remarks && <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.7 }}>{item.remarks}</span>}
                                        </div>
                                        <div style={{ textAlign: 'right', color: '#e0f2fe', fontSize: '0.85rem' }}>{qty > 0 ? qty.toLocaleString() : '-'}</div>
                                        <div style={{ textAlign: 'right', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{qty > 0 ? `₹${unitPrice.toFixed(0)}` : '-'}</div>
                                        <div style={{ textAlign: 'right', color: '#f43f5e', fontWeight: 600, fontSize: '0.85rem' }}>₹{amount.toLocaleString('en-IN')}</div>
                                    </div>
                                );
                            })}
                        </div>
                        {sortedPurchases.length > 0 && (
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '80px 70px 150px 120px 60px 80px 100px' : '90px 80px 1fr 1fr 60px 80px 100px', padding: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', fontWeight: 700, minWidth: isMobile ? '640px' : 'auto', fontSize: '0.9rem' }}>
                                <div style={{ gridColumn: '1 / span 4', textAlign: 'right', color: 'var(--text-primary)', paddingRight: '1rem' }}>Total:</div>
                                <div style={{ textAlign: 'right', color: '#e0f2fe' }}>
                                    {sortedPurchases.reduce((sum, item) => sum + (item.quantity || item.parsedQty || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                                </div>
                                <div></div>
                                <div style={{ textAlign: 'right', color: '#f43f5e' }}>
                                    ₹{sortedPurchases.reduce((sum, item) => sum + (item.parsedAmount || item.amount || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Variety Analysis Section (New) */}
            {summaryData && summaryData.length > 0 && (
                <div style={{ 
                    display: 'grid', 
                    gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', 
                    marginTop: '1.5rem', 
                    gap: '1.5rem' 
                }}>
                    {['Ginger', 'Garlic'].map(mat => {
                        // Filter summary data for this material
                        const matVarieties = summaryData.filter(d => {
                            // Date Filter
                            if (selectedMonth !== 'Overall') {
                                const dDate = new Date(d.date);
                                const dMonth = dDate.toLocaleString('default', { month: 'long' });
                                const dYear = dDate.getFullYear();
                                if (dMonth !== selectedMonth || String(dYear) !== String(selectedYear)) return false;
                            }

                            // Check Material Name in Variety String
                            // e.g. "OLD GINGER" contains "GINGER"
                            return d.variety.toLowerCase().includes(mat.toLowerCase());
                        }).reduce((acc, curr) => {
                            const vName = curr.variety.toUpperCase();
                            if (!acc[vName]) acc[vName] = { qty: 0, cost: 0 };
                            acc[vName].qty += curr.quantity;
                            acc[vName].cost += curr.amount;
                            return acc;
                        }, {});

                        const sortedVars = Object.entries(matVarieties).sort((a, b) => b[1].qty - a[1].qty);

                        return (
                            <div key={mat} style={{
                                background: 'var(--glass-highlight)',
                                borderRadius: '1rem',
                                border: '1px solid var(--glass-border)',
                                overflow: 'hidden'
                            }}>
                                <div style={{ padding: '1rem', background: mat === 'Ginger' ? 'rgba(252, 211, 77, 0.1)' : 'rgba(224, 231, 255, 0.1)', borderBottom: '1px solid var(--glass-border)', fontWeight: 700, color: mat === 'Ginger' ? '#FCD34D' : '#E0E7FF', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    {mat} Varieties
                                </div>
                                <div className="overflow-x-auto" style={{ padding: '0.5rem' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                                        <thead>
                                            <tr style={{ color: 'var(--text-secondary)', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                                <th style={{ textAlign: 'left', padding: '0.75rem' }}>Variety</th>
                                                <th style={{ textAlign: 'right', padding: '0.75rem' }}>Quantity</th>
                                                <th style={{ textAlign: 'right', padding: '0.75rem' }}>Avg Price</th>
                                                <th style={{ textAlign: 'right', padding: '0.75rem' }}>Total Cost</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sortedVars.map(([vName, stats]) => (
                                                <tr key={vName} style={{ borderBottom: '1px solid rgba(255,255,255,0.02)' }}>
                                                    <td style={{ padding: '0.75rem', color: 'var(--text-primary)', fontWeight: 500 }}>{vName}</td>
                                                    <td style={{ padding: '0.75rem', textAlign: 'right', color: '#e0f2fe' }}>{stats.qty.toLocaleString()} kg</td>
                                                    <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--text-secondary)' }}>₹{(stats.cost / stats.qty).toFixed(1)}</td>
                                                    <td style={{ padding: '0.75rem', textAlign: 'right', color: mat === 'Ginger' ? '#FCD34D' : '#E0E7FF', fontWeight: 600 }}>₹{stats.cost.toLocaleString('en-IN')}</td>
                                                </tr>
                                            ))}
                                            {sortedVars.length === 0 && (
                                                <tr><td colSpan="4" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No variety data found</td></tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}



        </div>
    );
};

export default ProcurementDashboard;
