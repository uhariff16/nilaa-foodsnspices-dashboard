import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import SummaryCards, { Card } from './SummaryCards';
import Charts from './Charts';
import ItemAnalysis from './ItemAnalysis';
import TransactionTable from './TransactionTable';
import SalesSummaryTable from './SalesSummaryTable';
import { Menu, RefreshCw, RotateCw, Download, LayoutDashboard, Package, Users, User, Settings, Receipt, Wallet, Search, List, BarChart2, Factory, DollarSign, CreditCard, ShoppingCart, Activity, Moon, Sun, Upload, Filter, ShoppingBag, Layers, IndianRupee, LogOut, Calculator, Leaf, Tag, TrendingUp, TrendingDown, Clock, Target, Check, Briefcase, ChevronDown, ChevronRight, AlertTriangle, AlertCircle, X, ShieldAlert, Sparkles, Info, ArrowUpDown, ArrowUp, ArrowDown, Lock, Scale } from 'lucide-react';
import { isoDateToMonthYear } from '../utils/monthlyClosingUtils';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import logo from '../assets/logo.png'; // Import logo
import { supabase } from '../lib/supabaseClient';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import PurchasePendingWidget from './PurchasePendingWidget';
import TransactionAmendmentBanner from './TransactionAmendmentBanner';

// Lazy-load heavy non-Overview tab modules so Overview paints immediately
const ProductionDashboard = lazy(() => import('./ProductionDashboard'));
const ProcurementDashboard = lazy(() => import('./ProcurementDashboard'));
const StockDashboard = lazy(() => import('./StockDashboard'));
const CostSimulator = lazy(() => import('./CostSimulator'));
const YearlyAnalysis = lazy(() => import('./YearlyAnalysis'));
const BatchManager = lazy(() => import('./BatchManager'));
const CustomerInsights = lazy(() => import('./CustomerInsights'));
const InvestmentsDashboard = lazy(() => import('./InvestmentsDashboard'));
const PayableReconciliationDashboard = lazy(() => import('./PayableReconciliationDashboard'));

const TabLoadingFallback = () => (
    <div className="glass-panel" style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem', fontWeight: 600 }}>
        Loading module...
    </div>
);

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const extractKgFromItemName = (name) => {
    if (!name) return 1;
    const lowerName = name.toLowerCase();
    
    const kgMatch = lowerName.match(/([\d.]+)\s*kg/);
    if (kgMatch) return parseFloat(kgMatch[1]);
    
    const gmMatch = lowerName.match(/([\d.]+)\s*g(?:m|rams?)?\b/);
    if (gmMatch) return parseFloat(gmMatch[1]) / 1000;
    
    const ltrMatch = lowerName.match(/([\d.]+)\s*ltr/);
    if (ltrMatch) return parseFloat(ltrMatch[1]);
    
    const mlMatch = lowerName.match(/([\d.]+)\s*ml\b/);
    if (mlMatch) return parseFloat(mlMatch[1]) / 1000;
    
    return 1;
};

const TabButton = ({ active, onClick, icon: Icon, label }) => (
    <button
        onClick={onClick}
        style={{
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            background: active ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
            border: 'none',
            borderRadius: '0.5rem',
            padding: '0.75rem 1.5rem',
            color: active ? '#3b82f6' : 'var(--text-secondary)',
            fontWeight: active ? 600 : 400,
            cursor: 'pointer',
            transition: 'all 0.2s'
        }}
    >
        <Icon size={18} />
        {label}
    </button>
);

const getValueColor = (value, type) => {
    if (value < 0) return '#ef4444'; // Always Red for negative numbers
    if (type === 'expense') return '#f59e0b'; // Orange for positive Expenses
    if (type === 'sales') return '#10b981';   // Green for Sales
    if (value > 0) return '#10b981'; // Green for positive Profit
    return 'var(--text-primary)';
};

// Analyze invoice sequences separately per prefix (e.g., INV- and GST-) so parallel series don't create false gaps
const analyzeInvoiceSequences = (txns = []) => {
    const groups = new Map(); // prefix -> { nums: Set<number>, padLen: number }

    (txns || []).forEach(t => {
        if (!t?.invoiceNo) return;
        const invStr = String(t.invoiceNo).trim().toUpperCase();
        if (!invStr || invStr.includes('MISSING')) return;

        const match = invStr.match(/^([A-Z_\s-]*?)(\d+)$/) || invStr.match(/^(.*?)(\d+)/);
        if (!match) return;

        const rawPrefix = match[1].replace(/\s+/g, '');
        const prefix = rawPrefix
            ? (rawPrefix.endsWith('-') ? rawPrefix : `${rawPrefix}-`)
            : 'INV-';
        const digitsStr = match[2];
        const num = parseInt(digitsStr, 10);
        if (isNaN(num)) return;

        if (!groups.has(prefix)) {
            groups.set(prefix, { nums: new Set(), padLen: digitsStr.length });
        }
        const g = groups.get(prefix);
        g.nums.add(num);
        if (digitsStr.length > g.padLen) g.padLen = digitsStr.length;
    });

    const formatNum = (prefix, n, padLen) => `${prefix}${String(n).padStart(padLen, '0')}`;

    const series = Array.from(groups.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([prefix, g]) => {
            const sorted = Array.from(g.nums).sort((a, b) => a - b);
            const min = sorted[0];
            const max = sorted[sorted.length - 1];
            const missing = [];
            for (let i = min; i <= max; i++) {
                if (!g.nums.has(i)) {
                    missing.push(formatNum(prefix, i, g.padLen));
                }
            }
            const minLabel = formatNum(prefix, min, g.padLen);
            const maxLabel = formatNum(prefix, max, g.padLen);
            return {
                prefix,
                count: sorted.length,
                min,
                max,
                minLabel,
                maxLabel,
                rangeLabel: `${minLabel} - ${maxLabel}`,
                missing
            };
        });

    const allMissing = series.flatMap(s => s.missing);
    return { series, allMissing };
};

const Dashboard = (props) => {
    const { data, onReset, onRefresh, loading } = props;
    const { logout, user, role, isAdmin, canAccessAttendance, hasPermission } = useAuth();
    const navigate = useNavigate();
    // Default to last active tab from localStorage if available (per user request)
    const [activeTab, setActiveTab] = useState(() => {
        return localStorage.getItem('dashboard_active_tab') || 'overview';
    });
    const [showExecutiveMenu, setShowExecutiveMenu] = useState(false);
    const [menuCoords, setMenuCoords] = useState({ top: 0, left: 0 });
    const [showModulesMenu, setShowModulesMenu] = useState(false);
    const [modulesMenuCoords, setModulesMenuCoords] = useState({ top: 0, left: 0 });

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                setShowExecutiveMenu(false);
                setShowModulesMenu(false);
            }
        };
        const closeMenu = () => {
            // Only auto-close on window click/scroll for desktop popover, not mobile bottom sheet
            if (window.innerWidth >= 1024) {
                setShowExecutiveMenu(false);
                setShowModulesMenu(false);
            }
        };
        if (showExecutiveMenu || showModulesMenu) {
            window.addEventListener('keydown', handleKeyDown);
            window.addEventListener('click', closeMenu);
            window.addEventListener('scroll', closeMenu, { passive: true });
        }
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('click', closeMenu);
            window.removeEventListener('scroll', closeMenu);
        };
    }, [showExecutiveMenu, showModulesMenu]);

    // Theme Context
    const { theme, toggleTheme } = useTheme();

    // Mobile State
    const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
    const [mobileLayoutEnabled, setMobileLayoutEnabled] = useState(true);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 1024);
        window.addEventListener('resize', handleResize);

        // Fetch Mobile Setting
        const fetchMobileSetting = async () => {
            const { data } = await supabase.from('system_settings').select('value').eq('key', 'mobile_layout_enabled').single();
            if (data) setMobileLayoutEnabled(data.value === 'true');
        };
        fetchMobileSetting();

        // Realtime Subscription
        const channel = supabase
            .channel('public:system_settings')
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'system_settings', filter: 'key=eq.mobile_layout_enabled' }, (payload) => {
                setMobileLayoutEnabled(payload.new.value === 'true');
            })
            .subscribe();

        return () => {
            window.removeEventListener('resize', handleResize);
            supabase.removeChannel(channel);
        };
    }, []);

    // Removed local theme effect since ThemeContext handles it

    // Update local storage when tab changes
    useEffect(() => {
        localStorage.setItem('dashboard_active_tab', activeTab);
    }, [activeTab]);

    // Validate tab permissions and fallback to overview if unauthorized
    useEffect(() => {
        if (!role) return;
        const restrictedTabs = ['sales', 'expenses', 'procurement', 'stock', 'production', 'insights', 'simulator', 'ytd', 'profitHub', 'investments'];
        if (restrictedTabs.includes(activeTab)) {
            const hasTabPerm = activeTab === 'simulator' 
                ? (isAdmin || hasPermission('dashboard.simulator'))
                : (isAdmin || hasPermission(`dashboard.${activeTab}`));
            if (!hasTabPerm) {
                setActiveTab('overview');
            }
        }
    }, [role, hasPermission, activeTab]);

    const [salesViewMode, setSalesViewMode] = useState('summary'); // 'summary' | 'item'
    const [expenseSearch, setExpenseSearch] = useState('');

    // [NEW] Alerts & Insights State & Fetching
    const [assets, setAssets] = useState([]);
    const [reimbursementSummary, setReimbursementSummary] = useState({});
    const [alertSettings, setAlertSettings] = useState({
        alert_system_enabled: 'true',
        alert_material_cost_enabled: 'true',
        alert_material_cost_threshold: '40',
        alert_labour_cost_enabled: 'true',
        alert_labour_cost_threshold: '15',
        alert_net_margin_enabled: 'true',
        alert_net_margin_threshold: '15',
        alert_warranty_expiry_enabled: 'true',
        alert_partner_debt_enabled: 'true',
        alert_partner_debt_threshold: '10000',
        alert_stock_ginger_raw_enabled: 'true',
        alert_stock_ginger_raw_threshold: '100',
        alert_stock_garlic_raw_enabled: 'true',
        alert_stock_garlic_raw_threshold: '100',
        alert_stock_ginger_peeled_enabled: 'true',
        alert_stock_ginger_peeled_threshold: '50',
        alert_stock_garlic_peeled_enabled: 'true',
        alert_stock_garlic_peeled_threshold: '50',
        alert_stock_mix_paste_enabled: 'true',
        alert_stock_mix_paste_threshold: '20',
        alert_stock_ginger_paste_enabled: 'true',
        alert_stock_ginger_paste_threshold: '20',
        alert_stock_garlic_paste_enabled: 'true',
        alert_stock_garlic_paste_threshold: '20',
        alert_invoice_gaps_enabled: 'true',
        rnd_module_enabled: 'false'
    });
    const [alertsDismissed, setAlertsDismissed] = useState(false);

    const fetchAlertDetails = async () => {
        try {
            const [assetsRes, investmentsRes, settingsRes] = await Promise.all([
                supabase.from('business_assets').select('*'),
                supabase.from('partner_investments').select('*, profit_stakeholders(name)'),
                supabase.from('system_settings').select('*')
            ]);

            if (assetsRes.data) {
                setAssets(assetsRes.data);
            }

            if (settingsRes.data) {
                const mapped = {
                    alert_system_enabled: 'true',
                    alert_material_cost_enabled: 'true',
                    alert_material_cost_threshold: '40',
                    alert_labour_cost_enabled: 'true',
                    alert_labour_cost_threshold: '15',
                    alert_net_margin_enabled: 'true',
                    alert_net_margin_threshold: '15',
                    alert_warranty_expiry_enabled: 'true',
                    alert_partner_debt_enabled: 'true',
                    alert_partner_debt_threshold: '10000',
                    alert_stock_ginger_raw_enabled: 'true',
                    alert_stock_ginger_raw_threshold: '100',
                    alert_stock_garlic_raw_enabled: 'true',
                    alert_stock_garlic_raw_threshold: '100',
                    alert_stock_ginger_peeled_enabled: 'true',
                    alert_stock_ginger_peeled_threshold: '50',
                    alert_stock_garlic_peeled_enabled: 'true',
                    alert_stock_garlic_peeled_threshold: '50',
                    alert_stock_mix_paste_enabled: 'true',
                    alert_stock_mix_paste_threshold: '20',
                    alert_stock_ginger_paste_enabled: 'true',
                    alert_stock_ginger_paste_threshold: '20',
                    alert_stock_garlic_paste_enabled: 'true',
                    alert_stock_garlic_paste_threshold: '20',
                    alert_invoice_gaps_enabled: 'true',
                    rnd_module_enabled: 'false'
                };
                settingsRes.data.forEach(item => {
                    mapped[item.key] = item.value;
                });
                setAlertSettings(mapped);
            }

            if (investmentsRes.data) {
                const summary = {};
                investmentsRes.data.forEach(inv => {
                    const upfrontMatch = inv.notes?.match(/\[PaidUpfrontBy:([^:]+):([^\]]+)\]/);
                    if (upfrontMatch) {
                        const payerId = upfrontMatch[1];
                        const payerName = upfrontMatch[2];
                        const reimbMatch = inv.notes?.match(/\[Reimbursed:\s*(\d+)\]/);
                        const rowReimbAmt = reimbMatch ? Number(reimbMatch[1]) : 0;
                        const rowOwed = Number(inv.amount) - rowReimbAmt;
                        const isSettled = inv.notes?.includes('[Settled]') || rowOwed <= 0;
                        const isPayer = inv.stakeholder_id === payerId;
                        
                        if (!isPayer && !isSettled) {
                            const debtorName = inv.profit_stakeholders?.name || 'Partner';
                            const label = `${debtorName} owes ${payerName}`;
                            if (!summary[label]) summary[label] = 0;
                            summary[label] += rowOwed;
                        }
                    }
                });
                setReimbursementSummary(summary);
            }
        } catch (err) {
            console.error("Error loading alert data:", err);
        }
    };

    useEffect(() => {
        fetchAlertDetails();
    }, []);







    // Default to Current Date
    const [selectedMonth, setSelectedMonth] = React.useState(() => {
        const m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const d = new Date();
        return `${m[d.getMonth()]} ${d.getFullYear()}`;
    });
    const [selectedYear, setSelectedYear] = React.useState(() => String(new Date().getFullYear()));
    const availableYears = React.useMemo(() => {
        const nowYear = new Date().getFullYear();
        let maxYear = nowYear + 1; // Always include upcoming year (e.g., 2027)
        (data?.transactions || []).forEach(t => {
            const y = parseInt(String(t.parsedDate || '').slice(0, 4), 10);
            if (!isNaN(y) && y > maxYear && y <= nowYear + 5) maxYear = y;
        });
        [...(props.productionData?.stockIn || []), ...(props.productionData?.preProduction || []), ...(props.productionData?.postProduction || [])].forEach(p => {
            const y = parseInt(String(p.date || '').slice(0, 4), 10);
            if (!isNaN(y) && y > maxYear && y <= nowYear + 5) maxYear = y;
        });
        const selY = parseInt(selectedYear, 10);
        if (!isNaN(selY) && selY > maxYear) maxYear = selY;
        const yrs = [];
        for (let y = 2025; y <= maxYear; y++) yrs.push(String(y));
        return yrs;
    }, [data?.transactions, props.productionData, selectedYear]);

    const handleSelectYear = (year) => {
        setSelectedYear(year);
        if (selectedMonth === 'Overall') return;
        const now = new Date();
        const nowYear = now.getFullYear();
        const targetYear = parseInt(year, 10);
        if (targetYear === nowYear) {
            setSelectedMonth(`${monthNames[now.getMonth()]} ${year}`);
        } else if (targetYear > nowYear) {
            setSelectedMonth(`Jan ${year}`);
        } else {
            const [curMon] = String(selectedMonth || '').split(' ');
            const validMon = monthNames.includes(curMon) ? curMon : 'Jan';
            setSelectedMonth(`${validMon} ${year}`);
        }
    };
    const closedMonths = props.monthlyClosings?.closedMonths || [];
    const closingsByMonth = props.monthlyClosings?.closingsByMonth || {};
    const isSelectedMonthClosed = selectedMonth !== 'Overall' && closedMonths.includes(selectedMonth);
    const selectedMonthClosingInfo = isSelectedMonthClosed ? closingsByMonth[selectedMonth] : null;

    useEffect(() => {
        setAlertsDismissed(false);
    }, [selectedMonth]);

    // State for tooltips
    const [hoveredCard, setHoveredCard] = useState(null);

    // Robust initialization
    const [manualExpenses, setManualExpenses] = useState(() => {
        try {
            const saved = localStorage.getItem('manualExpenses');
            return saved ? JSON.parse(saved) : { salary: '', daily: '' };
        } catch (e) {
            console.warn("Failed to parse saved expenses", e);
            return { salary: '', daily: '' };
        }
    });

    const [expenseSort, setExpenseSort] = React.useState({ key: 'total', direction: 'desc' });
    const [expenseListView, setExpenseListView] = React.useState('compact'); // 'compact' or 'detailed'
    const [selectedExpenseCategory, setSelectedExpenseCategory] = React.useState(null); // [NEW] Filter State

    const [invoiceSearch, setInvoiceSearch] = useState(''); // [NEW] Search invoices
    const [invoiceSort, setInvoiceSort] = useState('date_desc'); // [NEW] Sort invoices

    const [selectedInvoiceDetails, setSelectedInvoiceDetails] = useState(null); // [NEW] Modal State for Sales Returns / Invoices
    const [showGapModal, setShowGapModal] = React.useState(false); // [NEW] Gap Analysis Modal State

    // [NEW] Bank Reconciliation States & Loader
    const [customerBalanceTotal, setCustomerBalanceTotal] = useState(0);
    const [profitStakeholders, setProfitStakeholders] = useState([]);
    const [profitPayouts, setProfitPayouts] = useState([]);

    const fetchBankReconciliationData = async () => {
        try {
            const [recRes, stkRes, payRes] = await Promise.all([
                supabase.from('customer_receivables').select('balance_due'),
                supabase.from('profit_stakeholders').select('id, name, default_percent, is_active, color'),
                supabase.from('profit_payouts').select('id, stakeholder_id, month_year, amount, status, paid_at')
            ]);

            if (!recRes.error && recRes.data) {
                const totalRec = recRes.data.reduce((sum, r) => sum + (parseFloat(r.balance_due) || 0), 0);
                setCustomerBalanceTotal(totalRec);
            }
            if (!stkRes.error && stkRes.data) {
                setProfitStakeholders(stkRes.data);
            }
            if (!payRes.error && payRes.data) {
                setProfitPayouts(payRes.data);
            }
        } catch (err) {
            console.error("Error fetching bank reconciliation data:", err);
        }
    };

    useEffect(() => {
        fetchBankReconciliationData();
        const channel1 = supabase.channel('public:customer_receivables')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_receivables' }, () => {
                fetchBankReconciliationData();
            }).subscribe();

        const channel2 = supabase.channel('public:profit_payouts')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'profit_payouts' }, () => {
                fetchBankReconciliationData();
            }).subscribe();

        return () => {
            supabase.removeChannel(channel1);
            supabase.removeChannel(channel2);
        };
    }, []);

    // [NEW] Invoice Discounts State
    const [invoiceDiscounts, setInvoiceDiscounts] = useState([]);
    const [discountForm, setDiscountForm] = useState({ invoice_no: '', discount_amount: '', discount_date: new Date().toISOString().split('T')[0], remarks: '' });
    const [discountLoading, setDiscountLoading] = useState(false);

    // Fetch Discounts
    useEffect(() => {
        const fetchDiscounts = async () => {
            try {
                const { data, error } = await supabase.from('invoice_discounts').select('*').order('created_at', { ascending: false });
                if (!error && data) setInvoiceDiscounts(data);
            } catch(e) { console.error('Error fetching discounts:', e); }
        };
        fetchDiscounts();
        
        const channel = supabase.channel('public:invoice_discounts')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'invoice_discounts' }, () => {
                fetchDiscounts();
            }).subscribe();
            
        return () => { supabase.removeChannel(channel); };
    }, []);

    // [NEW] Batch Operations Summary States & Fetch Hook
    const [batchSummary, setBatchSummary] = useState({
        inProduction: 0,
        pendingQc: 0,
        releasedCount: 0,
        blockedCount: 0,
        avgYield: 0,
        recentBatches: []
    });

    const fetchBatchSummary = async () => {
        try {
            const { data, error } = await supabase.from('batch_master').select('*').order('created_at', { ascending: false });
            if (!error && data) {
                const inProd = data.filter(b => b.status === 'In Production').length;
                const pendQc = data.filter(b => b.quality_status === 'Pending').length;
                const rel = data.filter(b => b.status === 'Released' || b.status === 'Completed').length;
                const blk = data.filter(b => b.status === 'Blocked').length;
                
                const yieldVals = data.filter(b => b.yield_pct > 0).map(b => parseFloat(b.yield_pct));
                const avgYld = yieldVals.length > 0 ? (yieldVals.reduce((a, b) => a + b, 0) / yieldVals.length) : 0;
                
                setBatchSummary({
                    inProduction: inProd,
                    pendingQc: pendQc,
                    releasedCount: rel,
                    blockedCount: blk,
                    avgYield: avgYld,
                    recentBatches: data.slice(0, 5)
                });
            }
        } catch (err) {
            console.error("Error loading batch summary:", err);
        }
    };

    useEffect(() => {
        if (isAdmin || hasPermission('batch.view')) {
            fetchBatchSummary();
            const channel = supabase.channel('public:batch_master')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'batch_master' }, () => {
                    fetchBatchSummary();
                }).subscribe();
                
            return () => { supabase.removeChannel(channel); };
        }
    }, [role]);



    // Persist manual expenses
    useEffect(() => {
        localStorage.setItem('manualExpenses', JSON.stringify(manualExpenses));
    }, [manualExpenses]);

    // --- Mobile View Render ---


    // ... (rest of filtering logic) ...

    // 1. Extract Unique Months
    const availableMonths = React.useMemo(() => {
        const months = new Set(['Overall']);



        // Helper to extract Month Year

        const getMonthYear = (dateStr) => {
            if (!dateStr) return null;
            if (dateStr.includes('-')) {
                const parts = dateStr.split('-');
                if (parts.length >= 3) {
                    const year = parts[0];
                    const monthIndex = parseInt(parts[1], 10) - 1;
                    if (monthNames[monthIndex]) {
                        return monthNames[monthIndex] + ' ' + year;
                    }
                }
            } else if (dateStr.includes(' ')) {
                const parts = dateStr.split(' ');
                if (parts.length >= 3) {
                    return parts[1] + ' ' + parts[2];
                }
            }
            return null;
        };

        (data.transactions || []).forEach(t => {
            const my = getMonthYear(t.parsedDate);
            if (my) months.add(my);
        });

        // Add Production Months
        if (props.productionData) {
            (props.productionData.stockIn || []).forEach(item => {
                const my = getMonthYear(item.date);
                if (my) months.add(my);
            });
            (props.productionData.preProduction || []).forEach(item => {
                const my = getMonthYear(item.date);
                if (my) months.add(my);
            });
            (props.productionData.postProduction || []).forEach(item => {
                const my = getMonthYear(item.date);
                if (my) months.add(my);
            });
        }

        // Sort months chronologically
        const monthOrder = { "Jan": 0, "Feb": 1, "Mar": 2, "Apr": 3, "May": 4, "Jun": 5, "Jul": 6, "Aug": 7, "Sep": 8, "Oct": 9, "Nov": 10, "Dec": 11 };

        return Array.from(months).sort((a, b) => {
            if (a === 'Overall') return -1;
            if (b === 'Overall') return 1;

            const [mA, yA] = a.split(' ');
            const [mB, yB] = b.split(' ');

            if (yA !== yB) return yA - yB;
            return monthOrder[mA] - monthOrder[mB];
        });
    }, [data.transactions, props.productionData]);

    // 2. Filter Data based on Month (and converting selection back to check format match)
    const filteredTransactions = React.useMemo(() => {
        if (!data.transactions) return [];

        return data.transactions.filter(t => {
            if (!t.parsedDate) return false;

            // 1. Year Check
            // We want to verify the year matches regardless of month selection
            // (Wait: If I select 'Dec 2025', it implies 2025. But if I selected Year 2026, and somehow 'Dec 2025' was stuck selected...
            // Actually, the UI logic clears/filters 'Dec 2025' button if Year 2026 is picked. 
            // But 'Overall' persists.

            // To be safe: ALWAYS enforce the selectedYear.
            if (!t.parsedDate.startsWith(selectedYear)) return false;

            // 2. Month Check
            if (selectedMonth === 'Overall') return true;

            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            // Re-construct the Month Year from the transaction to match selectedMonth
            let tMonthYear = '';
            if (t.parsedDate.includes('-')) {
                const parts = t.parsedDate.split('-');
                if (parts.length >= 3) {
                    const year = parts[0];
                    const monthIndex = parseInt(parts[1], 10) - 1;
                    if (monthNames[monthIndex]) {
                        tMonthYear = monthNames[monthIndex] + ' ' + year;
                    }
                }
            } else if (t.parsedDate.includes(' ')) {
                // Support Space format if any
                const parts = t.parsedDate.split(' ');
                if (parts.length >= 3) {
                    tMonthYear = parts[1] + ' ' + parts[2];
                }
            }

            return tMonthYear === selectedMonth;
        });
    }, [data.transactions, selectedMonth, selectedYear]);

    // [NEW] Identify Returns early for cross-referencing, explicitly ignoring orphaned MISSING data
    const salesReturns = React.useMemo(() => {
        return filteredTransactions.filter(t => 
            t.parsedType === 'Sales Return'
        );
    }, [filteredTransactions]);


    // Derived Data for Tabs (using filteredTransactions)
    // [FIX] Separate Granular Sales from Summary Rows to prevent double counting.
    // Explicitly filter out synthetic INV-MISSING invoices to keep data consistent with expected verified totals.
    const allSalesTransactions = filteredTransactions.filter(t => {
        const typeStr = String(t.parsedType || '').toLowerCase();
        const invStr = String(t.invoiceNo || '').trim().toUpperCase();
        if (invStr.startsWith('INV-MISSING-')) return false;
        return typeStr.includes('sale');
    });

    // Identify Summary Rows (usually Type='Sales Summary' or similar)
    // We assume anything NOT 'Sales Summary' (and is 'Sales') is a granular row.

    // [FIX] New Priority: "Invoice Total" rows from parser (excluding synthetic INV-MISSING)
    const invoiceTotalRows = filteredTransactions.filter(t =>
        t.parsedType === 'Invoice Total' &&
        !String(t.invoiceNo || '').trim().toUpperCase().startsWith('INV-MISSING-')
    );

    const salesAppearsGranular = allSalesTransactions.filter(t => {
        const type = String(t.parsedType || '').toLowerCase();
        const desc = String(t.originalDesc || '').toLowerCase();

        // Exclude explicit Summary Blocks
        if (type === 'sales summary' || type === 'profitsummary' || type === 'invoice total') return false;

        // Exclude Row-level summaries/junk
        const keywordsToExclude = ['subtotal', 'sub total', 'taxable', 'net amount', 'gross amount', 'round off', 'rounded off', 'roundoff', 'gst', 'total'];

        const isCreditNote = desc.includes('credit note') || desc.includes('return') || desc.includes('refund') || desc.includes('cn');
        if (isCreditNote) return true;

        if (keywordsToExclude.some(k => desc.includes(k))) return false;

        return true;
    });

    const salesSummaryRows = allSalesTransactions.filter(t => {
        const type = String(t.parsedType || '').toLowerCase();
        return type === 'sales summary';
    });

    // Strategy Logic:
    // Simply use the granular sales rows. The previous logic of trying to match Totals
    // caused double counting for invoices without explicit numbers (INV-MISSING).
    // The filter for MISSING is now applied upstream to `allSalesTransactions`.
    const { physicalSalesTransactions, serviceRevenue } = React.useMemo(() => {
        const physical = [];
        let sRev = 0;
        const itemMaster = props.data?.itemMaster || [];

        salesAppearsGranular.forEach(t => {
            const nameUpper = (t.originalDesc || t.name || '').toUpperCase().trim();
            const matchedMaster = itemMaster.find(im => {
                const masterName = String(im.name).toUpperCase().trim();
                return nameUpper === masterName || nameUpper.includes(masterName);
            });

            if (matchedMaster && matchedMaster.category === 'Charges') {
                sRev += parseFloat(t.parsedAmount || 0);
            } else {
                physical.push(t);
            }
        });
        return { physicalSalesTransactions: physical, serviceRevenue: sRev };
    }, [salesAppearsGranular, props.data?.itemMaster]);

    const salesTransactions = salesAppearsGranular;
    // Metric Calculations
    const grossSalesRevenue = salesTransactions.reduce((sum, t) => {
        const amt = parseFloat(t.parsedAmount) || 0;
        return sum + Math.abs(amt);
    }, 0);

    const totalReturns = salesReturns.reduce((sum, t) => sum + (parseFloat(t.parsedAmount) || 0), 0);

    // [NEW] Calculate Total Discounts for the selected period
    const filteredDiscounts = React.useMemo(() => {
        return invoiceDiscounts.filter(d => {
            if (!d.discount_date) return false;
            if (!d.discount_date.startsWith(selectedYear)) return false;
            if (selectedMonth === 'Overall') return true;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const [mStr, yStr] = selectedMonth.split(' ');
            const mIdx = monthNames.indexOf(mStr);
            if (mIdx === -1) return false;
            const targetPrefix = `${yStr}-${String(mIdx + 1).padStart(2, '0')}`;
            return d.discount_date.startsWith(targetPrefix);
        });
    }, [invoiceDiscounts, selectedMonth, selectedYear]);

    const totalDiscounts = filteredDiscounts.reduce((sum, d) => sum + parseFloat(d.discount_amount || 0), 0);
    const salesRevenue = grossSalesRevenue - totalReturns - totalDiscounts;

    // [NEW] Same-Date Month-over-Month Sales Pace Comparison (Current MTD vs Previous Month Same Date)
    const salesMomComparison = React.useMemo(() => {
        if (!selectedMonth || selectedMonth === 'Overall') return null;
        const mNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const [selMStr, selYStr] = selectedMonth.split(' ');
        const selMIdx = mNames.indexOf(selMStr);
        const selY = Number(selYStr);
        if (selMIdx === -1 || !selY) return null;

        const prevMIdx = selMIdx === 0 ? 11 : selMIdx - 1;
        const prevY = selMIdx === 0 ? selY - 1 : selY;
        const prevMStr = mNames[prevMIdx];

        const now = new Date();
        const isCurrCalMonth = now.getMonth() === selMIdx && now.getFullYear() === selY;
        const daysInSel = new Date(selY, selMIdx + 1, 0).getDate();
        const daysInPrev = new Date(prevY, prevMIdx + 1, 0).getDate();
        const cutoffDay = isCurrCalMonth ? Math.min(now.getDate(), daysInSel) : daysInSel;
        const prevCutoffDay = isCurrCalMonth ? Math.min(cutoffDay, daysInPrev) : daysInPrev;

        const excludedKw = ['subtotal', 'sub total', 'taxable', 'net amount', 'gross amount', 'round off', 'rounded off', 'roundoff', 'gst', 'total'];
        const parseYMD = (dStr) => {
            if (!dStr) return null;
            const s = String(dStr).trim();
            if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
                const [y, m, d] = s.substring(0, 10).split('-').map(Number);
                return { y, mIdx: m - 1, d };
            }
            const parts = s.split(' ');
            if (parts.length >= 3 && mNames.includes(parts[1])) {
                return { y: Number(parts[2]), mIdx: mNames.indexOf(parts[1]), d: Number(parts[0]) };
            }
            return null;
        };

        let currMtdSales = 0;
        let prevMtdSales = 0;
        let currDaySales = 0;
        let prevDaySales = 0;

        (data.transactions || []).forEach(t => {
            const invStr = String(t.invoiceNo || '').trim().toUpperCase();
            if (invStr.startsWith('INV-MISSING-')) return;
            const parsed = parseYMD(t.parsedDate);
            if (!parsed) return;

            const isCurr = parsed.y === selY && parsed.mIdx === selMIdx && parsed.d <= cutoffDay;
            const isPrev = parsed.y === prevY && parsed.mIdx === prevMIdx && parsed.d <= prevCutoffDay;
            if (!isCurr && !isPrev) return;

            const type = String(t.parsedType || '').toLowerCase().trim();
            if (type === 'sales summary' || type === 'profitsummary' || type === 'invoice total') return;
            const amt = Math.abs(parseFloat(t.parsedAmount || 0) || 0);

            let delta = 0;
            if (type === 'sales return') {
                delta = -amt;
            } else if (type.includes('sale') || type.includes('income') || type.includes('revenue')) {
                const desc = String(t.originalDesc || '').toLowerCase();
                const isCreditNote = desc.includes('credit note') || desc.includes('return') || desc.includes('refund') || desc.includes('cn');
                if (!isCreditNote && excludedKw.some(k => desc.includes(k))) return;
                delta = amt;
            } else {
                return;
            }

            if (isCurr) {
                currMtdSales += delta;
                if (parsed.d === cutoffDay) currDaySales += delta;
            } else if (isPrev) {
                prevMtdSales += delta;
                if (parsed.d === prevCutoffDay) prevDaySales += delta;
            }
        });

        (invoiceDiscounts || []).forEach(disc => {
            const parsed = parseYMD(disc.discount_date);
            if (!parsed) return;
            const amt = parseFloat(disc.discount_amount || 0) || 0;
            if (parsed.y === selY && parsed.mIdx === selMIdx && parsed.d <= cutoffDay) {
                currMtdSales -= amt;
                if (parsed.d === cutoffDay) currDaySales -= amt;
            } else if (parsed.y === prevY && parsed.mIdx === prevMIdx && parsed.d <= prevCutoffDay) {
                prevMtdSales -= amt;
                if (parsed.d === prevCutoffDay) prevDaySales -= amt;
            }
        });

        if (prevMtdSales <= 0) return null;
        const diffPct = ((currMtdSales - prevMtdSales) / prevMtdSales) * 100;
        const dd = String(cutoffDay).padStart(2, '0');
        const prevDd = String(prevCutoffDay).padStart(2, '0');

        return {
            currMtdSales,
            prevMtdSales,
            diffPct,
            currRangeLabel: isCurrCalMonth ? `1–${cutoffDay} ${selMStr}` : selMStr,
            prevRangeLabel: isCurrCalMonth ? `${prevMStr} 1–${prevCutoffDay}` : prevMStr,
            sameDayLabel: isCurrCalMonth ? `${dd} ${selMStr}` : null,
            prevSameDayLabel: isCurrCalMonth ? `${prevDd} ${prevMStr}` : null,
            currDaySales,
            prevDaySales
        };
    }, [data.transactions, invoiceDiscounts, selectedMonth]);

    // [NEW] Calculate matched invoice data for the discount form
    const matchedInvoiceData = React.useMemo(() => {
        if (!discountForm.invoice_no) return null;
        const input = String(discountForm.invoice_no).trim().toUpperCase();
        
        // Exact match
        let match = (data.transactions || []).find(t => 
            String(t.invoiceNo || '').trim().toUpperCase() === input &&
            t.parsedType !== 'Sales Return' && t.parsedType !== 'Invoice Total'
        );

        // Flexible matching (e.g. user types "2208" but it's "INV-2208" in DB)
        if (!match && /^\d+$/.test(input)) {
            match = (data.transactions || []).find(t => {
                const rowInv = String(t.invoiceNo || '').trim().toUpperCase();
                return (rowInv === `INV-${input}` || rowInv === `INV${input}` || rowInv.endsWith(`-${input}`)) &&
                       t.parsedType !== 'Sales Return' && t.parsedType !== 'Invoice Total';
            });
        }

        if (match) {
            return {
                customerName: match.customerName ? String(match.customerName).toUpperCase() : 'Unknown Customer',
                fullInvoiceNo: match.invoiceNo
            };
        }
        return null;
    }, [discountForm.invoice_no, data.transactions]);

    const expenseTransactions = filteredTransactions
        .filter(t => String(t.parsedType).toLowerCase().includes('expense') || t.parsedType === 'Purchase')
        .filter(t => {
            if (!expenseSearch) return true;
            const searchLower = expenseSearch.toLowerCase();
            return (t.originalDesc || '').toLowerCase().includes(searchLower) ||
                (t.parsedDate || '').toLowerCase().includes(searchLower);
        });

    // Count Unique Invoices
    const uniqueInvoices = new Set(salesTransactions.map(t => t.invoiceNo).filter(Boolean));
    // Fallback: If no invoice numbers detected, use transaction count (legacy behavior)
    const salesCount = uniqueInvoices.size > 0 ? uniqueInvoices.size : salesTransactions.length;

    const avgOrderValue = salesCount > 0 ? salesRevenue / salesCount : 0;

    // Split Expenses Calculation
    let rawMaterialExpenses = 0;
    let salaryExpenses = 0;
    let packagingExpenses = 0;
    let otherExpenses = 0;
    let waterExpenses = 0;
    let billsAndRentExpenses = 0;
    let marketingExpenses = 0; // [NEW] Track Marketing

    // Keywords for categorization
    const materialKeywords = ['GINGER', 'GARLIC', 'JAYAKODI', 'SENTHIL', 'SVG', 'PK', 'POONDU', 'DESI 3A', 'DESI 4A'];
    const labourKeywords = ['SALARY', 'LABOUR', 'WAGES', 'EMPLOYEE', 'DRIVER', 'BATA', 'ADVANCE', 'BONUS', 'OT', 'OVERTIME', 'STAFF', 'COOK'];
    const packagingKeywords = ['POUCH', 'BOX', 'LABEL', 'PACKING', 'PACKAGING', 'ALUMINIUM', 'FOIL', 'COVER', 'TAPE', 'CARRY BAG', 'STICKER'];
    const waterKeywords = ['WATER', 'CAN WATER', 'WATER CAN'];
    const billsKeywords = ['RENT', 'EB BILL', 'ELECTRICITY', 'POWER', 'INTERNET', 'WIFI', 'BROADBAND', 'PHONE', 'RECHARGE', 'BILL'];
    const marketingKeywords = ['PROMO', 'FACEBOOK', 'INSTAGRAM', 'GOOGLE', 'MARKETING', 'ADS', 'CAMPAIGN', 'ADVERTISEMENT']; // Removed 'AD' to avoid collisions

    const recordedExpenses = expenseTransactions.reduce((sum, t) => {
        const amount = parseFloat(t.parsedAmount) || 0;
        const nameUpper = (t.originalDesc || t.name || '').toUpperCase();

        // [FIX] Extract Expense Type from name (Pattern: "TYPE - PAID TO")
        const typePart = nameUpper.split(' - ')[0].trim();

        const isWaterType = typePart === 'WATER CANE' || waterKeywords.some(k => nameUpper.includes(k));
        const isLabourType = ['SALARY', 'WAGES', 'SALARY ADVANCE'].includes(typePart) || (labourKeywords.some(k => nameUpper.includes(k)) && !nameUpper.includes('OTHER EXP'));
        const isPackagingType = typePart === 'PACKING MATERIALS' || packagingKeywords.some(k => nameUpper.includes(k));
        const isBillType = ['BILLS', 'RENT'].includes(typePart) || billsKeywords.some(k => nameUpper.includes(k));
        const isMarketingType = marketingKeywords.some(k => nameUpper.includes(k));

        // [FIX] Expanded Logic to match MaterialStats
        const hasPBill = t.invoiceNo && String(t.invoiceNo).trim().toUpperCase().startsWith('P-');
        const isMaterial = (t.parsedType === 'Purchase') || hasPBill || materialKeywords.some(keyword => nameUpper.includes(keyword));

        // [FIX] Exclude ESSENTIAL and OTHER EXP items from Material (force to Other)
        const isEssential = nameUpper.includes('ESSENTIAL') || typePart === 'ESSENTIAL ITEMS';
        const isExplicitOther = nameUpper.includes('OTHER EXP') || typePart === 'OTHER EXP'; // [FIX]

        // Categorize (Water first to ensure it's tracked even if labeled as purchase)
        if (isWaterType) {
            rawMaterialExpenses += amount;
            waterExpenses += amount;
        } else if (isMaterial && !isEssential && !isExplicitOther) {
            rawMaterialExpenses += amount;
        } else if (isLabourType) {
            salaryExpenses += amount;
        } else if (isPackagingType) {
            packagingExpenses += amount;
        } else if (isBillType) {
            billsAndRentExpenses += amount;
        } else if (isMarketingType && !isEssential && !isExplicitOther && !nameUpper.includes('INVOICE DISCOUNT')) { // [FIX] Exclude Essential & Other Exp from Marketing
            marketingExpenses += amount;
        } else {
            otherExpenses += amount;
        }

        return sum + amount;
    }, 0);
    // [NEW] Calculate Attendance Salary from Supabase
    const attendancePayroll = (data.attendance || []).reduce((sum, record) => {
        // Filter by selected period if not 'Overall'
        if (selectedMonth !== 'Overall') {
            const [m, y] = selectedMonth.split(' ');
            const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
            const targetPrefix = y + '-' + monthMap[m];
            if (!record.date.startsWith(targetPrefix)) return sum;
        }
        return sum + (parseFloat(record.daily_wage) || 0);
    }, 0);

    const manualSalaryCalc = parseFloat(manualExpenses.salary) || 0;
    const manualDailyCalc = parseFloat(manualExpenses.daily) || 0;

    // Add Manual Components to their respective categories
    const finalSalaryExpenses = salaryExpenses + manualSalaryCalc;
    // Note: Manual Daily is still added to 'Other'. User might want a 'Manual Bills' field later?
    // For now, let's assume 'Daily' is miscellaneous, so it stays in 'Other'.
    const finalOtherExpenses = otherExpenses + manualDailyCalc;

    const totalManual = manualSalaryCalc + manualDailyCalc;
    const grandTotalExpenses = recordedExpenses + totalManual;

    // [NEW] Shared calculation helper for dynamic Net Profit of any month, matching all deduplication and exclusions
    const calculateMonthProfitHelper = React.useCallback((monthStr) => {
        if (!monthStr || monthStr === 'Overall') return 0;
        
        const [mName, yName] = monthStr.split(' ');
        const mIdx = monthNames.indexOf(mName);
        const targetPrefix = `${yName}-${String(mIdx + 1).padStart(2, '0')}`;

        // Filter transactions for target month
        const monthTxs = (data.transactions || []).filter(t => 
            t.parsedDate && t.parsedDate.startsWith(targetPrefix)
        );

        // [STAGE 3Q] Deduplication matching App.jsx logic
        // Use stable primary key (t.id) for sales/invoice total to preserve multi-line invoice items
        const uniqueTxnsMap = new Map();
        monthTxs.forEach(t => {
            const isSales = String(t.parsedType || '').toLowerCase().includes('sale') || t.parsedType === 'Invoice Total';
            if (isSales && String(t.invoiceNo || '').trim().toUpperCase().startsWith('INV-MISSING-')) return;
            const key = isSales
                ? (t.id || `${t.parsedDate}-${t.invoiceNo}-${Number(t.parsedAmount).toFixed(2)}-${Number(t.parsedQty || 0)}-${t.customerName}-${t.name}`)
                : `${t.parsedDate}-${t.parsedType === 'Supplier_Payment' ? '' : t.invoiceNo}-${Number(t.parsedAmount).toFixed(2)}-${Number(t.parsedQty || 0)}-${t.customerName}-${t.name}`;
            if (!uniqueTxnsMap.has(key)) {
                uniqueTxnsMap.set(key, t);
            }
        });
        const uniqueTxs = Array.from(uniqueTxnsMap.values());

        // 1. Calculate salesRevenue
        const allSales = uniqueTxs.filter(t => 
            String(t.parsedType).toLowerCase().includes('sale')
        );

        const salesAppearsGran = allSales.filter(t => {
            const type = String(t.parsedType || '').toLowerCase();
            const desc = String(t.originalDesc || '').toLowerCase();
            if (type === 'sales summary' || type === 'profitsummary' || type === 'invoice total') return false;
            const keywordsToExclude = ['subtotal', 'sub total', 'taxable', 'net amount', 'gross amount', 'round off', 'rounded off', 'roundoff', 'gst', 'total'];
            const isCreditNote = desc.includes('credit note') || desc.includes('return') || desc.includes('refund') || desc.includes('cn');
            if (isCreditNote) return true;
            if (keywordsToExclude.some(k => desc.includes(k))) return false;
            return true;
        });

        const grossSalesRev = salesAppearsGran.reduce((sum, t) => {
            const amt = parseFloat(t.parsedAmount) || 0;
            return sum + Math.abs(amt);
        }, 0);

        const monthReturns = uniqueTxs.filter(t => t.parsedType === 'Sales Return');
        const totalRet = monthReturns.reduce((sum, t) => sum + (parseFloat(t.parsedAmount) || 0), 0);

        const monthDiscounts = (invoiceDiscounts || []).filter(d => 
            d.discount_date && d.discount_date.startsWith(targetPrefix)
        );
        const totalDisc = monthDiscounts.reduce((sum, d) => sum + parseFloat(d.discount_amount || 0), 0);

        const netSales = grossSalesRev - totalRet - totalDisc;

        // 2. Calculate expenses
        const expensesTxs = uniqueTxs.filter(t => String(t.parsedType).toLowerCase().includes('expense') || t.parsedType === 'Purchase');
        const recordedExp = expensesTxs.reduce((sum, t) => sum + (parseFloat(t.parsedAmount) || 0), 0);

        const totalExpenses = recordedExp + manualSalaryCalc + manualDailyCalc;

        return netSales - totalExpenses;
    }, [data.transactions, invoiceDiscounts, manualSalaryCalc, manualDailyCalc]);

    // [NEW] Calculate Previous Month and Current Month Profit for Bank Reconciliation
    const currentMonthProfit = React.useMemo(() => {
        if (selectedMonth === 'Overall') {
            return (salesRevenue - totalReturns) - grandTotalExpenses;
        }
        return calculateMonthProfitHelper(selectedMonth);
    }, [selectedMonth, salesRevenue, totalReturns, grandTotalExpenses, calculateMonthProfitHelper]);

    const prevMonthProfit = React.useMemo(() => {
        if (!selectedMonth || selectedMonth === 'Overall') {
            return 0; // In Overall mode, currentMonthProfit contains the total all-time profit.
        } else {
            const [mStr, yStr] = selectedMonth.split(' ');
            const mIdx = monthNames.indexOf(mStr);
            const y = parseInt(yStr);
            const d = new Date(y, mIdx - 1, 1);
            const targetMonthStr = monthNames[d.getMonth()] + ' ' + d.getFullYear();
            return calculateMonthProfitHelper(targetMonthStr);
        }
    }, [selectedMonth, calculateMonthProfitHelper]);

    // [NEW] Calculate Last Month Paid Profit matching previous month's paid profit payouts
    const lastMonthPaidProfit = React.useMemo(() => {
        if (!profitPayouts.length || !selectedMonth) return 0;
        
        if (selectedMonth === 'Overall') {
            // Sum ALL paid payouts for the selected year
            const filtered = profitPayouts.filter(p => p.status === 'paid' && p.month_year && p.month_year.includes(selectedYear));
            return filtered.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
        }

        const [mStr, yStr] = selectedMonth.split(' ');
        const mIdx = monthNames.indexOf(mStr);
        const y = parseInt(yStr);
        const d = new Date(y, mIdx - 1, 1);
        const prevMonthStr = monthNames[d.getMonth()] + ' ' + d.getFullYear();

        // Sum paid payouts for the previous month
        const filtered = profitPayouts.filter(p => p.month_year === prevMonthStr && p.status === 'paid');
        return filtered.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
    }, [profitPayouts, selectedMonth, selectedYear]);

    // [NEW] Provision for Pending Supplier Payments (initialized to 0, ready for future integration)
    // Compute Supplier Payments & Pending
    const totalPaidToSuppliers = (props.supplierPayments || []).reduce((acc, pay) => acc + (pay.parsedAmount || 0), 0);
    
    // Extracted purchase filtering logic for reuse
    const getPurchasePurchases = () => {
        return (props.purchaseData || []).filter(item => {
            const inv = String(item.invoice_no || item.invoiceNo || '').trim().toUpperCase();
            const desc = ((item.originalDesc || '') + ' ' + (item.supplier || '') + ' ' + (item.remarks || '')).toLowerCase();
            
            if (inv.startsWith('P')) return true;
            
            if (item.parsedType === 'Expense' && !inv) return false;

            const isPurchaseKeyword = item.parsedType === 'Purchase' || desc.includes('ginger') || desc.includes('garlic') || desc.includes('jayakodi') || /\bdesi\b/.test(desc) || desc.includes('naatu');
            const isExpense = desc.includes('exp') || desc.includes('marketing') || desc.includes('design');
            if (isExpense) return false;
            return isPurchaseKeyword;
        });
    };

    const totalPurchasesAllTime = getPurchasePurchases().reduce((acc, curr) => acc + (curr.parsedAmount || curr.amount || 0), 0);
    const pendingSupplierPayments = totalPurchasesAllTime - totalPaidToSuppliers;

    const globalSupplierSummary = useMemo(() => {
        const summary = getPurchasePurchases().reduce((acc, curr) => {
            const sName = (curr.customerName || curr.originalDesc || curr.supplier || 'Unknown').toUpperCase();
            if (!acc[sName]) acc[sName] = { amount: 0, invoiceSet: new Set(), paid: 0, balance: 0 };
            acc[sName].amount += (curr.parsedAmount || curr.amount || 0);
            
            const invNo = String(curr.invoice_no || curr.invoiceNo || '').trim();
            if (invNo) acc[sName].invoiceSet.add(invNo);
            
            return acc;
        }, {});

        // Add Payments
        (props.supplierPayments || []).forEach(pay => {
            const sName = (pay.customerName || 'Unknown').toUpperCase();
            if (!summary[sName]) summary[sName] = { amount: 0, invoiceSet: new Set(), paid: 0, balance: 0 };
            summary[sName].paid += (pay.parsedAmount || 0);
        });

        // Calculate Balance
        Object.keys(summary).forEach(k => {
            summary[k].balance = summary[k].amount - summary[k].paid;
            summary[k].count = summary[k].invoiceSet.size;
        });

        return Object.entries(summary).sort((a, b) => b[1].amount - a[1].amount);
    }, [props.purchaseData, props.supplierPayments]);

    // [NEW] Prepare Chart Data
    const expenseChartData = [
        { name: 'Raw Material', value: rawMaterialExpenses, color: '#f97316' }, // Orange
        { name: 'Salary & Wages', value: finalSalaryExpenses, color: '#3b82f6' }, // Blue
        { name: 'Packaging', value: packagingExpenses, color: '#ec4899' }, // Pink
        { name: 'Bills & Rent', value: billsAndRentExpenses, color: '#0ea5e9' }, // Cyan
        { name: 'Marketing', value: marketingExpenses, color: '#eab308' }, // Yellow [NEW]
        { name: 'Other Expenses', value: finalOtherExpenses, color: '#a855f7' }, // Purple
    ].filter(item => item.value > 0);

    const formatCurrency = (val) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(val);

    // Aggregation Helper
    const aggregateByName = (list) => {
        const map = {};
        list.forEach(item => {
            const name = (item.name || 'Unknown').trim();
            if (!map[name]) {
                map[name] = { ...item, qty: 0, revenue: 0, profit: 0, count: 0 };
            }
            map[name].qty += (item.qty || 0);
            map[name].revenue += (item.revenue || 0);
            map[name].profit += (item.profit || 0);
            map[name].count += 1;
        });
        return Object.values(map);
    };

    const handleDownloadReport = async () => {
        try {
            const XLSX = await import('xlsx');
            const wb = XLSX.utils.book_new();

            // 1. Overview Sheet (Filtered)
            const returnsAmt = filteredTransactions
                .filter(t => t.parsedType === 'Sales Return')
                .reduce((s, t) => s + (t.parsedAmount || 0), 0);

            let grossSales = 0; let parsedExpenses = 0;
            filteredTransactions.forEach(t => {
                const type = String(t.parsedType || '').toLowerCase();
                const invNo = String(t.invoiceNo || '').toUpperCase();
                
                // Skip missing/orphaned invoices entirely for sales consistency
                if (type === 'invoice total' && invNo.includes('MISSING')) return;

                if (type === 'sales return' || type === 'invoice total') return; // Skip returns and totals for raw addition 

                // [FIX] Use the same logic as dashboard revenue
                if (type.includes('sale')) grossSales += t.parsedAmount || 0;
                else parsedExpenses += t.parsedAmount || 0;
            });

            // Adjust sales with returns
            const netSales = grossSales - returnsAmt;

            const manualSalary = parseFloat(manualExpenses.salary) || 0;
            const manualDaily = parseFloat(manualExpenses.daily) || 0;
            const attendPay = (data.attendance || []).filter(r => {
                if (selectedMonth === 'Overall') return true;
                const [m, y] = selectedMonth.split(' ');
                const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
                return r.date.startsWith(y + '-' + monthMap[m]);
            }).reduce((s, r) => s + (parseFloat(r.daily_wage) || 0), 0);

            const totalExpenses = parsedExpenses + manualSalary + manualDaily;
            const netProfit = sales - totalExpenses;

            const overviewData = [
                ["Metric", "Value"],
                ["Period", selectedMonth],
                ["Gross Sales", grossSales],
                ["Sales Returns", returnsAmt],
                ["Net Sales (Total)", netSales],
                ["Total Expenses", totalExpenses],
                ["  - Parsed Expenses", parsedExpenses],
                ["  - Staff Salary (Est)", manualSalary],
                ["  - Other Daily (Est)", manualDaily],
                ["  - Attendance Payroll (For Ref)", attendPay], // [FIX] Kept as reference only
                ["Net Profit", netSales - totalExpenses],
                ["Profit Margin", netSales > 0 ? ((netSales - totalExpenses) / netSales * 100).toFixed(2) + "%" : "0%"]
            ];
            const wsOverview = XLSX.utils.aoa_to_sheet(overviewData);
            XLSX.utils.book_append_sheet(wb, wsOverview, "Financial Overview");

            // Helper to get items for a specific month
            const getItemsForMonth = (month) => {
                if (month === 'Overall') return data.items || [];
                const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                return (data.items || []).filter(item => {
                    if (!item.parsedDate) return true;
                    let iMonthYear = '';
                    if (item.parsedDate.includes('-')) {
                        const parts = item.parsedDate.split('-');
                        if (parts.length >= 3) {
                            const year = parts[0];
                            const monthIndex = parseInt(parts[1], 10) - 1;
                            if (monthNames[monthIndex]) {
                                iMonthYear = monthNames[monthIndex] + ' ' + year;
                            }
                        }
                    } else if (item.parsedDate.includes(' ')) {
                        const parts = item.parsedDate.split(' ');
                        if (parts.length >= 3) {
                            iMonthYear = parts[1] + ' ' + parts[2];
                        }
                    }
                    return iMonthYear === month;
                });
            };



            XLSX.writeFile(wb, "Report_" + selectedMonth.replace(' ', '_') + ".xlsx");
        } catch (err) {
            console.error("Download failed:", err);
            alert("Failed to download report. See console for details.");
        }
    };


    // 3. Filter Items and Customers
    const filteredItems = React.useMemo(() => {
        let itemsToFilter = data.items || [];
        let result = [];

        // [NEW] Identify items that were returned (spoiled) via Invoice Lookup
        const returnedItemsMap = {};
        if (salesReturns.length > 0) {
            salesReturns.forEach(ret => {
                const invNo = String(ret.invoiceNo || '').trim().toUpperCase();
                if (!invNo) return;

                // Find ORGINAL items in the full transaction list matching this invoice
                // Important: Look at all transactions, not just filtered ones, to find historical matches
                const originalTxns = (data.transactions || []).filter(t => 
                    String(t.invoiceNo || '').trim().toUpperCase() === invNo &&
                    t.parsedType !== 'Sales Return' &&
                    t.parsedType !== 'Invoice Total'
                );

                originalTxns.forEach(t => {
                    const name = (t.originalDesc || 'Unknown Item').trim();
                    const qty = parseFloat(t.parsedQty || 0);
                    if (!returnedItemsMap[name]) returnedItemsMap[name] = 0;
                    returnedItemsMap[name] += qty;
                });
            });
        }

        if (selectedMonth === 'Overall') {
            const yearFiltered = itemsToFilter.filter(item => {
                if (!item.parsedDate) return false;
                return item.parsedDate.includes(selectedYear);
            });
            result = aggregateByName(yearFiltered);
        } else {
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const strictFiltered = itemsToFilter.filter(item => {
                if (!item.parsedDate) return false;
                let iMonthYear = '';
                if (item.parsedDate.includes('-')) {
                    const parts = item.parsedDate.split('-');
                    if (parts.length >= 3) {
                        const year = parts[0];
                        const monthIndex = parseInt(parts[1], 10) - 1;
                        if (monthNames[monthIndex]) {
                            iMonthYear = monthNames[monthIndex] + ' ' + year;
                        }
                    }
                } else if (item.parsedDate.includes(' ')) {
                    const parts = item.parsedDate.split(' ');
                    if (parts.length >= 3) {
                        iMonthYear = parts[1] + ' ' + parts[2];
                    }
                }
                return iMonthYear === selectedMonth;
            });
            result = aggregateByName(strictFiltered);
        }

        // Fallback: If no items found for month, aggregate from Transactions
        if (result.length === 0 && selectedMonth !== 'Overall' && filteredTransactions.length > 0) {
            const salesTx = filteredTransactions.filter(t => 
                String(t.parsedType).toLowerCase().includes('sale') && 
                t.parsedType !== 'Sales Return'
            );
            const fallbackMap = {};
            salesTx.forEach(t => {
                const name = (t.originalDesc || 'Unknown Item').trim();
                if (!fallbackMap[name]) fallbackMap[name] = { name, qty: 0, revenue: 0, profit: 0, count: 0 };
                fallbackMap[name].revenue += (t.parsedAmount || 0);
                fallbackMap[name].count += 1;
                fallbackMap[name].qty += (t.parsedQty || 1);
            });
            result = Object.values(fallbackMap);
        }

        // [FIX] Apply Deductions for Returned (Spoiled) Items
        return result.map(item => {
            const returnedQty = returnedItemsMap[item.name] || 0;
            return {
                ...item,
                qty: Math.max(0, item.qty - returnedQty),
                revenue: Math.max(0, item.revenue - (returnedQty * (item.revenue / item.qty || 0))) // Pro-rata revenue reduction if needed
            };
        }).filter(item => item.qty > 0 || item.revenue > 0);

    }, [data.items, data.transactions, selectedMonth, filteredTransactions, selectedYear, salesReturns]);



    // Calculate Last Updated Dates Separately
    // Material Flow Stats Calculation
    const materialStats = React.useMemo(() => {
        let procKG = 0;
        let prodKG = 0;
        let salesQty = 0;
        let rawOpenStockKG = 0;
        let processedOpenStockKG = 0;
        let openStockDetails = [];
        let inputKG = 0; // Total production input (Raw + Re-used Processed)
        let rawInputKG = 0; // Raw material consumed in production
        let processedInputKG = 0; // Processed/Peeled stock re-used in production


        // New: Aggregation Maps
        const procurementMap = {};
        const productionInputMap = {}; // [NEW] Track all inputs
        const productionMap = {};

        // 1. Procurement (Stock In)
        let totalMaterialCost = 0;
        let totalLabourCost = 0;
        let totalOverheadCost = 0;

        if (props.productionData?.stockIn) {
            let targetPrefix = selectedYear;
            if (selectedMonth !== 'Overall') {
                const [selMonth, selYear] = selectedMonth.split(' ');
                const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
                targetPrefix = selYear + '-' + monthMap[selMonth];
            }

            // [FIX] Opening Stock Aggregation Logic
            // In 'Overall' view, summing all monthly opening stocks leads to inflated values.
            // We should only take the opening stock from the EARLIEST month available in that year.
            let earliestOSMonth = null;
            if (selectedMonth === 'Overall') {
                const osEntries = props.productionData.stockIn.filter(item => {
                    const itemName = (item.material || item.item || '').trim().toUpperCase();
                    return item.date && item.date.startsWith(targetPrefix) &&
                        (itemName.startsWith('OS') || itemName.includes('OPENING') || itemName.includes('B/F'));
                });
                if (osEntries.length > 0) {
                    // Sort by date to find the earliest month
                    const sortedOS = osEntries.sort((a, b) => a.date.localeCompare(b.date));
                    earliestOSMonth = sortedOS[0].date.substring(0, 7); // YYYY-MM
                }
            }

            props.productionData.stockIn.forEach(item => {
                const itemName = (item.material || item.item || '').trim().toUpperCase();
                const weight = parseFloat(item.weight || 0);
                const itemMonth = item.date?.substring(0, 7);

                if (item.date && item.date.startsWith(targetPrefix)) {
                    // Check if it is Opening Stock
                    if (itemName.startsWith('OS') || itemName.includes('OPENING') || itemName.includes('B/F')) {
                        // Skip if we are in 'Overall' view and this is not from the earliest month or if we have no earliest month logic
                        if (selectedMonth === 'Overall' && itemMonth !== earliestOSMonth) return;

                        const isProcessed = itemName.includes('PASTE') || itemName.includes('PEELED') || itemName.includes('PROCESSED');
                        if (isProcessed) {
                            processedOpenStockKG += weight;
                        } else {
                            rawOpenStockKG += weight;
                        }
                        // Clean up OS name for display
                        const cleanName = itemName.replace(/OS\s*[:|-]?\s*/i, '').trim();
                        openStockDetails.push({ name: cleanName, weight, type: isProcessed ? 'Processed' : 'Raw' });
                    } else {
                        // Regular Procurement
                        procKG += weight;
                        // Aggregate for details
                        if (!procurementMap[itemName]) procurementMap[itemName] = 0;
                        procurementMap[itemName] += weight;
                    }
                }
            });

            // 1.1 Production Input (Total Work Basis — split Raw vs Re-used Processed)
            if (props.productionData.preProduction) {
                props.productionData.preProduction.forEach(item => {
                    if (item.date && item.date.startsWith(targetPrefix)) {
                        const weight = parseFloat(item.weight || 0);
                        inputKG += weight;

                        const matName = (item.material || 'Production Input').trim();
                        const matUpper = matName.toUpperCase();
                        const isProcessedInput = matUpper.includes('PEELED') || matUpper.includes('PROCESSED') || matUpper.includes('PASTE');
                        if (isProcessedInput) {
                            processedInputKG += weight;
                        } else {
                            rawInputKG += weight;
                        }

                        if (!productionInputMap[matName]) productionInputMap[matName] = 0;
                        productionInputMap[matName] += weight;
                    }
                });
            }

            // 2. Production (Output)
            props.productionData.postProduction.forEach(item => {
                if (item.date && item.date.startsWith(targetPrefix)) {
                    const weight = parseFloat(item.weight || 0);
                    prodKG += weight;

                    const matName = (item.material || 'Production').trim();
                    if (!productionMap[matName]) productionMap[matName] = 0;
                    productionMap[matName] += weight;
                }
            });
        }

        // 3. Sales Qty (from filteredItems which is already filtered by date)
        const salesDetails = [];
        const itemMasterLookup = props.data?.itemMaster || [];

        filteredItems.forEach(item => {
            const qty = parseFloat(item.qty || 0);
            if (qty > 0) {
                const nameUpper = (item.name || '').toUpperCase().trim();
                const matchedMaster = itemMasterLookup.find(im => {
                    const masterName = String(im.name).toUpperCase().trim();
                    return nameUpper === masterName || nameUpper.includes(masterName);
                });

                if (matchedMaster && matchedMaster.category === 'Charges') {
                    // Exclude from physical sales volume
                } else {
                    const kgMultiplier = extractKgFromItemName(item.name);
                    salesQty += (qty * kgMultiplier);
                    salesDetails.push({ name: item.name, weight: qty * kgMultiplier });
                }
            }

        });

        // Cost Calculation (Iterate over filteredTransactions to get Expenses)
        // Cost Calculation (Iterate over filteredTransactions to get Expenses)
        let totalSummaryProfit = 0;
        let totalInvoiceSales = 0;
        let granularMaterial = 0;
        let granularLabour = 0;
        let granularOverhead = 0;
        let hasSummary = false;

        filteredTransactions.forEach(item => {
            const type = item.parsedType;
            if (type === 'ProfitSummary') {
                hasSummary = true;
                totalSummaryProfit += parseFloat(item.profit || item.parsedProfit || 0);
            }
            else if (['Sales', 'Sales Summary'].includes(type) || (type && String(type).toLowerCase().includes('sale') && type !== 'ProfitSummary')) {
                // Accumulate Invoice Sales for Consistency Calculation
                totalInvoiceSales += parseFloat(item.parsedAmount || 0);
            }
            else if (type === 'Expense' || type === 'Purchase') {
                const amount = parseFloat(item.parsedAmount || 0);
                const nameUpper = (item.originalDesc || item.name || '').toUpperCase().trim();

                // 1. Item Master Lookup (System Driven)
                const itemMaster = props.data?.itemMaster || [];
                const matchedMaster = itemMaster.find(im => {
                    const masterName = String(im.name).toUpperCase().trim();
                    return nameUpper === masterName || nameUpper.includes(masterName);
                });

                // 2. Legacy Keywords & Rules (Fallback)
                const materialKeywords = ['GINGER', 'GARLIC', 'ONION', 'SMALL ONION', 'JAYAKODI', 'SENTHIL', 'SVG', 'PK', 'POONDU', 'DESI 3A', 'DESI 4A'];
                const labourKeywords = ['SALARY', 'LABOUR', 'WAGES', 'EMPLOYEE'];

                const hasPBill = item.invoiceNo && String(item.invoiceNo).trim().toUpperCase().startsWith('P-');
                const isEssential = nameUpper.includes('ESSENTIAL');

                let isMaterial = (type === 'Purchase') || hasPBill;
                let isLabour = labourKeywords.some(keyword => nameUpper.includes(keyword));
                let isOverhead = false;

                if (matchedMaster) {
                    if (matchedMaster.category === 'Raw Material' || matchedMaster.category === 'Processed Item') {
                        isMaterial = true;
                    } else if (matchedMaster.category === 'Overhead') {
                        isOverhead = true;
                        isMaterial = false; // Override if explicitly marked as Overhead
                    }
                } else {
                    // Fallback to keywords
                    if (materialKeywords.some(keyword => nameUpper.includes(keyword))) isMaterial = true;
                }

                if (isLabour) {
                    granularLabour += amount;
                } else if (isMaterial && !isEssential && !isOverhead) {
                    granularMaterial += amount;
                } else {
                    granularOverhead += amount;
                }
            }
        });

        // [FIX] Priority Logic: If Summary COGS exists, it represents the TRUE Total Cost.
        // We assume Granular Labour/Overhead are explicit and correct, so the remainder of COGS is Material.

        // [FIX] Priority Logic: Align with Overview Tab.
        // Total Cost = Total Invoice Sales (from Type 3) - Total Profit (from Type 2).

        let finalMaterialCost = granularMaterial;
        let finalLabourCost = granularLabour;
        let finalOverheadCost = granularOverhead;
        let finalTotalCost = granularMaterial + granularLabour + granularOverhead;

        // [FIX] Priority Logic: Removed Derived Cost. 
        // User wants Total Cost to match the "Expenses" tab (Actual Summed Expenses).
        // Therefore, we trust granularMaterial + granularLabour + granularOverhead.

        // Note: If Profit Summary provides COGS, we are IGNORING it in favor of Granular Expenses as per user request.
        // Unless we want to ADD it? But user said "Expense Tab is Correct" (2.48L). 
        // Expense Tab contains Purchases (Material) + Expenses. So Sum is correct.

        // Helper to convert map to sorted array

        // Helper to convert map to sorted array
        const toSortedArray = (map) => {
            return Object.entries(map)
                .map(([name, weight]) => ({ name, weight }))
                .sort((a, b) => b.weight - a.weight);
        };

        return {
            procurement: procKG,
            productionInput: inputKG,
            rawProductionInput: rawInputKG,
            processedProductionInput: processedInputKG,
            production: prodKG,
            sales: salesQty,
            rawOpeningStock: rawOpenStockKG,
            processedOpeningStock: processedOpenStockKG,
            openingStockDetails: openStockDetails.sort((a, b) => b.weight - a.weight),
            materialCost: finalMaterialCost,
            labourCost: finalLabourCost,
            overheadCost: finalOverheadCost,
            totalProductionCost: finalTotalCost,
            procurementDetails: toSortedArray(procurementMap),
            productionInputDetails: toSortedArray(productionInputMap), // [NEW] Track detailed inputs
            productionDetails: toSortedArray(productionMap),
            salesDetails: salesDetails.sort((a, b) => b.weight - a.weight)
        };
    }, [props.productionData, filteredItems, selectedMonth, selectedYear]);

    // [NEW] Calculate Today's Sales (Live)
    const todaySales = React.useMemo(() => {
        const now = new Date();
        const todayStr = now.toLocaleDateString('en-CA'); // YYYY-MM-DD

        return salesTransactions
            .filter(t => t.parsedDate === todayStr)
            .reduce((sum, t) => sum + Math.abs(t.parsedAmount || 0), 0);
    }, [salesTransactions]);

    // Calculate Stock Closing Values for Alerts
    const currentStocks = React.useMemo(() => {
        let ginger = { open: 0, in: 0, out: 0, nextOpen: 0 };
        let garlic = { open: 0, in: 0, out: 0, nextOpen: 0 };
        let gingerPeeled = { open: 0, in: 0, out: 0, nextOpen: 0 };
        let garlicPeeled = { open: 0, in: 0, out: 0, nextOpen: 0 };
        let paste = { open: 0, in: 0, out: 0, nextOpen: 0 };
        let gingerPaste = { open: 0, in: 0, out: 0, nextOpen: 0 };
        let garlicPaste = { open: 0, in: 0, out: 0, nextOpen: 0 };

        let targetPrefix = selectedYear;
        let nextMonthPrefix = null;
        if (selectedMonth !== 'Overall') {
            const parts = selectedMonth.split(' ');
            if (parts.length === 2) {
                const selMonth = parts[0];
                const selYear = parts[1];
                const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
                if (monthMap[selMonth]) {
                    targetPrefix = selYear + '-' + monthMap[selMonth];
                    let yearInt = parseInt(selYear);
                    let monthInt = parseInt(monthMap[selMonth]);
                    monthInt++;
                    if (monthInt > 12) {
                        monthInt = 1;
                        yearInt++;
                    }
                    nextMonthPrefix = yearInt + '-' + String(monthInt).padStart(2, '0');
                }
            }
        }

        const isMatch = (dateStr) => dateStr && dateStr.startsWith(targetPrefix);
        const isNextMonthMatch = (dateStr) => nextMonthPrefix && dateStr && dateStr.startsWith(nextMonthPrefix);

        // Find maximum production date in the current selected month to align sales deductions for in-progress months
        let maxProdDate = null;
        if (props.productionData) {
            const dates = [
                ...(props.productionData.stockIn || []),
                ...(props.productionData.preProduction || []),
                ...(props.productionData.postProduction || [])
            ]
                .filter(i => isMatch(i.date))
                .map(i => i.date);
            if (dates.length > 0) {
                dates.sort();
                maxProdDate = dates[dates.length - 1];
            }
        }

        const addToStat = (statObj, type, weight) => {
            if (type === 'open') statObj.open += weight;
            else if (type === 'in') statObj.in += weight;
            else if (type === 'out') statObj.out += weight;
            else if (type === 'nextOpen') statObj.nextOpen += weight;
        };

        const classifyAndAdd = (name, weight, type) => {
            const uName = (name || '').trim().toUpperCase();
            // Paste (checks PASTE or explicit G&G finished products like BTL, POUCH, PACKET, WITHOUT)
            if (uName.includes('PASTE') || (uName.includes('GINGER') && uName.includes('GARLIC') && (uName.includes('BTL') || uName.includes('POUCH') || uName.includes('PACKET') || uName.includes('WITHOUT')))) {
                if (uName.includes('GINGER') && !uName.includes('GARLIC')) {
                    addToStat(gingerPaste, type, weight);
                } else if (uName.includes('GARLIC') && !uName.includes('GINGER')) {
                    addToStat(garlicPaste, type, weight);
                } else {
                    addToStat(paste, type, weight);
                }
            } else if (uName.includes('GINGER') && (uName.includes('PEELED') || uName.includes('PROCESSED') || uName.includes('CLEANED'))) {
                addToStat(gingerPeeled, type, weight);
            } else if (uName.includes('GARLIC') && (uName.includes('PEELED') || uName.includes('PROCESSED') || uName.includes('CLEANED'))) {
                addToStat(garlicPeeled, type, weight);
            } else if (uName.includes('GINGER')) {
                addToStat(ginger, type, weight);
            } else if (uName.includes('GARLIC')) {
                addToStat(garlic, type, weight);
            }
        };

        // In 'Overall' mode, only count Opening Stock from the earliest month in the selected year
        let earliestOSMonthForStocks = null;
        if (selectedMonth === 'Overall') {
            const osDates = (props.productionData?.stockIn || [])
                .filter(item => {
                    const nm = (item.material || item.item || '').trim().toUpperCase();
                    const isOS = nm.startsWith('OS') || nm.startsWith('O.S') || nm.includes('OPENING') || nm.includes('B/F');
                    return isOS && isMatch(item.date);
                })
                .map(i => i.date.substring(0, 7))
                .sort();
            if (osDates.length > 0) earliestOSMonthForStocks = osDates[0];
        }

        (props.productionData?.stockIn || []).forEach(item => {
            const name = (item.material || item.item || '').trim().toUpperCase();
            const weight = parseFloat(item.weight || 0);
            const isOS = name.startsWith('OS') || name.startsWith('O.S') || name.includes('OPENING') || name.includes('B/F');
            if (isMatch(item.date)) {
                if (isOS && selectedMonth === 'Overall' && earliestOSMonthForStocks && item.date.substring(0, 7) !== earliestOSMonthForStocks) {
                    return;
                }
                classifyAndAdd(name, weight, isOS ? 'open' : 'in');
            }
            if (isNextMonthMatch(item.date) && isOS) {
                classifyAndAdd(name, weight, 'nextOpen');
            }
        });

        // Apply manual stock adjustments / transfers / spoilage so alerts match StockDashboard
        (props.productionData?.adjustments || []).forEach(item => {
            if (!isMatch(item.date)) return;
            const name = (item.material || '').toUpperCase();
            const weight = parseFloat(item.weight || 0);
            if (!isNaN(weight) && weight !== 0) {
                classifyAndAdd(name, Math.abs(weight), weight > 0 ? 'in' : 'out');
            }
        });

        (props.productionData?.preProduction || []).forEach(item => {
            if (!isMatch(item.date)) return;
            const name = (item.material || '').toUpperCase();
            const weight = parseFloat(item.weight || 0);
            classifyAndAdd(name, weight, 'out');
        });

        (props.productionData?.postProduction || []).forEach(item => {
            if (!isMatch(item.date)) return;
            const name = (item.material || '').toUpperCase();
            const weight = parseFloat(item.weight || 0);
            classifyAndAdd(name, weight, 'in');
        });

        // Deduct sales: iterate over filteredTransactions to align with maxProdDate and properly convert units to kg
        (filteredTransactions || []).forEach(item => {
            const type = item.parsedType;
            const isSale = ['Sales', 'Sales Summary'].includes(type) || (type && String(type).toLowerCase().includes('sale') && type !== 'Sales Return' && type !== 'ProfitSummary');
            if (!isSale) return;
            if (item.invoiceNo === 'TOTAL' || (item.originalDesc || item.name || '').toUpperCase() === 'TOTAL') return;
            // Align sales period with production logs: if production data is logged up to maxProdDate, only deduct sales up to maxProdDate
            if (maxProdDate && item.parsedDate && item.parsedDate > maxProdDate) return;
            const rawName = item.originalDesc || item.name || '';
            const qty = parseFloat(item.parsedQty || 0);
            if (qty > 0) {
                const kgMultiplier = extractKgFromItemName(rawName);
                classifyAndAdd(rawName, qty * kgMultiplier, 'out');
            }
        });

        const close = (obj) => obj.open + obj.in - obj.out;
        const hasNextMonthData = props.productionData?.stockIn?.some(item => isNextMonthMatch(item.date));

        const reconcile = (obj) => {
            if (hasNextMonthData && obj.out < 1 && (obj.open > 0 || obj.in > 0)) {
                const theoreticalClosing = obj.open + obj.in;
                if (theoreticalClosing > obj.nextOpen) {
                    const implicitSales = theoreticalClosing - obj.nextOpen;
                    if (implicitSales > 0) {
                        return obj.nextOpen;
                    }
                }
            }
            return close(obj);
        };

        return [
            { id: 'ginger_raw', name: "Ginger (Raw)", val: close(ginger), threshold: parseFloat(alertSettings.alert_stock_ginger_raw_threshold) || 100, enabled: alertSettings.alert_stock_ginger_raw_enabled === 'true' },
            { id: 'garlic_raw', name: "Garlic (Raw)", val: close(garlic), threshold: parseFloat(alertSettings.alert_stock_garlic_raw_threshold) || 100, enabled: alertSettings.alert_stock_garlic_raw_enabled === 'true' },
            { id: 'ginger_peeled', name: "Ginger (Peeled)", val: reconcile(gingerPeeled), threshold: parseFloat(alertSettings.alert_stock_ginger_peeled_threshold) || 50, enabled: alertSettings.alert_stock_ginger_peeled_enabled === 'true' },
            { id: 'garlic_peeled', name: "Garlic (Peeled)", val: reconcile(garlicPeeled), threshold: parseFloat(alertSettings.alert_stock_garlic_peeled_threshold) || 50, enabled: alertSettings.alert_stock_garlic_peeled_enabled === 'true' },
            { id: 'mix_paste', name: "G&G Paste (Mix)", val: reconcile(paste), threshold: parseFloat(alertSettings.alert_stock_mix_paste_threshold) || 20, enabled: alertSettings.alert_stock_mix_paste_enabled === 'true' },
            { id: 'ginger_paste', name: "Ginger Paste", val: reconcile(gingerPaste), threshold: parseFloat(alertSettings.alert_stock_ginger_paste_threshold) || 20, enabled: alertSettings.alert_stock_ginger_paste_enabled === 'true' },
            { id: 'garlic_paste', name: "Garlic Paste", val: reconcile(garlicPaste), threshold: parseFloat(alertSettings.alert_stock_garlic_paste_threshold) || 20, enabled: alertSettings.alert_stock_garlic_paste_enabled === 'true' }
        ];
    }, [props.productionData, filteredTransactions, selectedMonth, selectedYear, alertSettings]);

    // [NEW] Previous Month Stats for Simulator Defaults
    // [NEW] Previous Month Stats for Simulator Defaults
    const previousMonthStats = React.useMemo(() => {
        let referenceMonth = selectedMonth;

        // Handling "Overall" or unselected state: Default to the latest available month
        if (!referenceMonth || referenceMonth === 'Overall') {
            if (availableMonths && availableMonths.length > 1) {
                referenceMonth = availableMonths[availableMonths.length - 1];
            } else {
                return null;
            }
        }

        const [curMonth, curYear] = referenceMonth.split(' ');
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        let mIndex = monthNames.indexOf(curMonth);

        // Safety check
        if (mIndex === -1) return null;

        let totalOutput = 0;
        let totalLabour = 0;
        let totalBills = 0;
        let totalOther = 0;
        let totalPackaging = 0;
        let monthLabels = [];

        // Loop for last 2 months
        for (let i = 1; i <= 2; i++) {
            let prevMIndex = mIndex - i;
            let prevYear = parseInt(curYear);

            while (prevMIndex < 0) {
                prevMIndex += 12;
                prevYear -= 1;
            }

            const monthName = monthNames[prevMIndex];
            const prevMonthStr = `${monthName} ${prevYear}`;
            monthLabels.push(prevMonthStr);

            // Target Prefix for Production Data (YYYY-MM)
            const prevMonthNum = String(prevMIndex + 1).padStart(2, '0');
            const targetPrefix = `${prevYear}-${prevMonthNum}`;

            // 1. Calculate Output (Production)
            if (props.productionData?.postProduction) {
                props.productionData.postProduction.forEach(item => {
                    if (item.date && item.date.startsWith(targetPrefix)) {
                        totalOutput += parseFloat(item.weight || 0);
                    }
                });
            }

            // 1.1 Calculate Sales Volume (Fallback if Production Logs Missing)
            let monthSalesQty = 0;
            if (data.transactions) {
                data.transactions.forEach(t => {
                    if (t.parsedDate && t.parsedDate.startsWith(targetPrefix)) {
                        const type = t.parsedType;
                        // Check for Sales
                        if (type && String(type).toLowerCase().includes('sale')) {
                            const itemName = t.originalDesc || t.name;
                            const kgMultiplier = extractKgFromItemName(itemName);
                            monthSalesQty += (parseFloat(t.parsedQty || 0) * kgMultiplier);
                        }

                        // 2. Calculate Expenses
                        if (type && (String(type).toLowerCase().includes('expense') || String(type) === 'Purchase')) {
                            const amount = parseFloat(t.parsedAmount || 0);
                            const nameUpper = (t.originalDesc || t.name || '').toUpperCase();

                            // [FIX] Expanded Keywords for Better Detection
                            const labourKeywords = ['SALARY', 'LABOUR', 'WAGES', 'EMPLOYEE', 'DRIVER', 'BATA', 'ADVANCE', 'BONUS', 'OT', 'OVERTIME', 'STAFF', 'COOK'];
                            const isLabour = labourKeywords.some(k => nameUpper.includes(k));

                            const materialKeywords = ['GINGER', 'GARLIC', 'JAYAKODI', 'SENTHIL', 'SVG', 'PK', 'POONDU', 'DESI 3A', 'DESI 4A'];
                            const isMaterial = materialKeywords.some(k => nameUpper.includes(k));

                            const packagingKeywords = ['POUCH', 'BOX', 'LABEL', 'PACKING', 'PACKAGING', 'ALUMINIUM', 'FOIL', 'COVER', 'TAPE', 'CARRY BAG', 'STICKER'];
                            const isPackaging = packagingKeywords.some(k => nameUpper.includes(k));

                            const billsKeywords = ['RENT', 'EB BILL', 'ELECTRICITY', 'POWER', 'INTERNET', 'WIFI', 'BROADBAND', 'PHONE', 'RECHARGE', 'BILL'];
                            const isBills = billsKeywords.some(k => nameUpper.includes(k));

                            if (isLabour) totalLabour += amount;
                            else if (isMaterial) { /* Skip Material in Op Cost */ }
                            else if (isPackaging) totalPackaging += amount;
                            else if (isBills) totalBills += amount;
                            else totalOther += amount;
                        }
                    }
                });
            }

            // Use fallback if production output is suspicious (e.g. less than 10% of sales or just 0)
            // Actually, for Per Kg Cost, if I sold it I must have produced it.
            // So Effective Output = Max(Production, Sales)
            totalOutput = Math.max(totalOutput, monthSalesQty);
        }

        // reverse labels to show chronological order (e.g. Nov, Dec)
        const combinedMonths = monthLabels.reverse().join(" & ");

        // Calculate Per Kg
        const labourPerKg = totalOutput > 0 ? totalLabour / totalOutput : 0;
        const billsPerKg = totalOutput > 0 ? totalBills / totalOutput : 0;
        const otherPerKg = totalOutput > 0 ? totalOther / totalOutput : 0;
        const packagingPerKg = totalOutput > 0 ? totalPackaging / totalOutput : 0;

        const avgMonthlyBills = totalBills / 2;
        const avgMonthlyOther = totalOther / 2;
        const avgMonthlyLabour = totalLabour / 2;

        return {
            month: `2-Month Avg (${combinedMonths})`,
            labourPerKg,
            billsPerKg,
            otherPerKg,
            packagingPerKg,
            avgMonthlyBills, // Fixed Cap
            avgMonthlyOther,  // Fixed Cap
            avgMonthlyLabour // Fixed Cap
        };
    }, [selectedMonth, data.transactions, props.productionData, availableMonths]);

    const lastUpdatedInfo = React.useMemo(() => {
        let maxSales = '';
        let maxProd = '';

        // Helper to compare dates/timestamps
        const updateMax = (currentMax, candidate, candidateTimestamp) => {
            // Prefer timestamp if available for precision
            const val = candidateTimestamp || candidate;
            if (!val) return currentMax;
            if (!currentMax) return val;
            return val > currentMax ? val : currentMax;
        };

        // 1. Check Sales/Expenses
        filteredTransactions.forEach(t => {
            maxSales = updateMax(maxSales, t.parsedDate, t.createdAt);
        });

        // 2. Check Production (Stock In + Pre + Post)
        if (props.productionData) {
            // Define filter prefix based on selection
            let targetPrefix = selectedYear;
            if (selectedMonth !== 'Overall') {
                const [selMonth, selYear] = selectedMonth.split(' ');
                const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
                targetPrefix = selYear + '-' + monthMap[selMonth];
            }

            const checkItems = (items) => {
                if (!items) return;
                items.forEach(item => {
                    if (item.date && item.date.startsWith(targetPrefix)) {
                        maxProd = updateMax(maxProd, item.date, item.createdAt);
                    }
                });
            };

            checkItems(props.productionData.stockIn);
            checkItems(props.productionData.preProduction);
            checkItems(props.productionData.postProduction);
        }

        return { sales: maxSales, production: maxProd };
    }, [filteredTransactions, props.productionData, selectedMonth, selectedYear]);

    const formatLastUpdated = (dateStr) => {
        if (!dateStr) return 'No Data';
        // Handle ISO Timestamp (2025-10-25T14:30:00...)
        if (dateStr.includes('T')) {
            const dateObj = new Date(dateStr);
            if (!isNaN(dateObj)) {
                return dateObj.toLocaleString('en-IN', {
                    day: '2-digit', month: '2-digit', year: 'numeric',
                    hour: '2-digit', minute: '2-digit', hour12: true
                });
            }
        }

        // Handle YYYY-MM-DD
        const [y, m, d] = dateStr.split('-');
        return `${d}-${m}-${y}`;
    };

    const formatCompactSyncTime = (dateStr) => {
        if (!dateStr) return 'No Data';
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        if (dateStr.includes('T')) {
            const dateObj = new Date(dateStr);
            if (!isNaN(dateObj)) {
                const day = String(dateObj.getDate()).padStart(2, '0');
                const mon = months[dateObj.getMonth()];
                const timeStr = dateObj.toLocaleTimeString('en-IN', {
                    hour: 'numeric', minute: '2-digit', hour12: true
                }).toLowerCase();
                return `${day} ${mon}, ${timeStr}`;
            }
        }
        const parts = String(dateStr).split('-');
        if (parts.length === 3) {
            const mon = months[parseInt(parts[1], 10) - 1] || parts[1];
            return `${parts[2].substring(0, 2)} ${mon}`;
        }
        return dateStr;
    };

    // Time & Attendance View (Removed: Now standalone)

    // Mobile responsiveness is now natively handled within Dashboard.jsx

    return (
        <>
            {/* Loading Overlay */}
            {loading && (
                <div className="loading-overlay">
                    <div className="spinner"></div>
                    <div className="loading-text">NILAA FOODS - LOADING DATA</div>
                </div>
            )}
            <div className="animate-fade-in dashboard-root" style={{ position: 'relative', minHeight: '100vh', width: '100%', maxWidth: '100%', boxSizing: 'border-box', padding: isMobile ? '1rem 0.875rem 2rem 0.875rem' : '2rem', overflowX: 'clip' }}>

            {/* Header: Desktop Header when !isMobile, Compact Professional Mobile Header when isMobile */}
            {!isMobile ? (
                <header style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem',
                    borderBottom: '1px solid var(--glass-border)', paddingBottom: '1rem',
                    flexWrap: 'wrap', gap: '0.85rem 1.25rem'
                }}>
                    {/* Debug Error Banner */}
                    {props.debugError && (
                        <div style={{
                            position: 'absolute', top: 0, left: 0, width: '100%',
                            background: '#ef4444', color: 'var(--text-primary)', padding: '0.5rem',
                            textAlign: 'center', fontWeight: 'bold', zIndex: 9999
                        }}>
                            ⚠️ {props.debugError}
                        </div>
                    )}

                    {/* Left Side: Transparent Brand Emblem + Executive Title + Live Sync Pills */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0, flexShrink: 1 }}>
                        <img
                            src={logo}
                            alt="Nilaa Foods & Spices"
                            style={{
                                height: '54px',
                                width: 'auto',
                                objectFit: 'contain',
                                flexShrink: 0,
                                filter: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.35))'
                            }}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: 0 }}>
                            {/* Row 1: Brand Title + Executive Pill + Closed Badge */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <h1 style={{
                                    fontSize: '1.25rem',
                                    fontWeight: 800,
                                    letterSpacing: '-0.02em',
                                    margin: 0,
                                    lineHeight: 1.15,
                                    whiteSpace: 'nowrap',
                                    color: 'var(--text-primary)'
                                }}>
                                    Nilaa Foods & Spices
                                </h1>
                                <span style={{
                                    fontSize: '0.62rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.08em',
                                    textTransform: 'uppercase',
                                    padding: '0.16rem 0.5rem',
                                    borderRadius: '999px',
                                    background: 'rgba(99, 102, 241, 0.14)',
                                    border: '1px solid rgba(99, 102, 241, 0.32)',
                                    color: theme === 'dark' ? '#a5b4fc' : '#4f46e5',
                                    whiteSpace: 'nowrap'
                                }}>
                                    Executive
                                </span>
                                {isSelectedMonthClosed && (
                                    <span style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.25rem',
                                        fontSize: '0.62rem',
                                        fontWeight: 700,
                                        letterSpacing: '0.04em',
                                        textTransform: 'uppercase',
                                        padding: '0.16rem 0.48rem',
                                        borderRadius: '999px',
                                        background: 'rgba(245, 158, 11, 0.14)',
                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                        color: '#f59e0b',
                                        whiteSpace: 'nowrap'
                                    }}>
                                        <Lock size={10} /> Closed
                                    </span>
                                )}
                            </div>

                            {/* Row 2: Compact Period & Live Sync Status Strip */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    fontSize: '0.7rem',
                                    fontWeight: 600,
                                    color: 'var(--text-primary)',
                                    padding: '0.15rem 0.55rem',
                                    borderRadius: '999px',
                                    background: 'rgba(148, 163, 184, 0.1)',
                                    border: '1px solid var(--glass-border)',
                                    whiteSpace: 'nowrap'
                                }}>
                                    {activeTab === 'production'
                                        ? `${selectedMonth} · Production`
                                        : `${selectedMonth} · ${filteredTransactions.length} txns`
                                    }
                                </span>

                                {lastUpdatedInfo.sales && (
                                    <span
                                        title={`Sales last updated: ${formatLastUpdated(lastUpdatedInfo.sales)}`}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '0.35rem',
                                            fontSize: '0.69rem',
                                            fontWeight: 600,
                                            color: theme === 'dark' ? '#6ee7b7' : '#047857',
                                            padding: '0.15rem 0.55rem',
                                            borderRadius: '999px',
                                            background: 'rgba(16, 185, 129, 0.1)',
                                            border: '1px solid rgba(16, 185, 129, 0.25)',
                                            whiteSpace: 'nowrap'
                                        }}
                                    >
                                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
                                        Sales · {formatCompactSyncTime(lastUpdatedInfo.sales)}
                                    </span>
                                )}

                                {lastUpdatedInfo.production && (
                                    <span
                                        title={`Stock & Production last updated: ${formatLastUpdated(lastUpdatedInfo.production)}`}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '0.35rem',
                                            fontSize: '0.69rem',
                                            fontWeight: 600,
                                            color: theme === 'dark' ? '#fcd34d' : '#b45309',
                                            padding: '0.15rem 0.55rem',
                                            borderRadius: '999px',
                                            background: 'rgba(245, 158, 11, 0.1)',
                                            border: '1px solid rgba(245, 158, 11, 0.25)',
                                            whiteSpace: 'nowrap'
                                        }}
                                    >
                                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#f59e0b', flexShrink: 0 }} />
                                        Stock & Prod · {formatCompactSyncTime(lastUpdatedInfo.production)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right Side: Compact Aligned Action Toolbar */}
                    <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', marginLeft: 'auto' }}>
                        {/* Theme Toggle (Compact Icon Button) */}
                        <button
                            className="btn-primary"
                            style={{
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                width: '36px', height: '36px', padding: 0, borderRadius: '0.55rem',
                                background: 'transparent',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                boxShadow: 'none'
                            }}
                            onClick={toggleTheme}
                            title={"Switch to " + (theme === 'dark' ? 'Light' : 'Dark') + " Mode"}
                            aria-label={"Switch to " + (theme === 'dark' ? 'Light' : 'Dark') + " Mode"}
                        >
                            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                        </button>

                        {/* Time & Attendance standalone navigation */}
                        {canAccessAttendance && (
                            <button
                                className="btn-primary"
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                                    height: '36px', padding: '0 0.72rem', borderRadius: '0.55rem', fontSize: '0.8rem', whiteSpace: 'nowrap',
                                    background: 'transparent',
                                    border: '1px solid var(--glass-border)',
                                    color: 'var(--text-primary)',
                                    boxShadow: 'none'
                                }}
                                onClick={() => navigate('/attendance')}
                                title="Time & Attendance"
                            >
                                <Clock size={15} />
                                Attendance
                            </button>
                        )}

                        <button
                            className="btn-primary"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '36px', padding: '0 0.8rem', borderRadius: '0.55rem', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                            onClick={handleDownloadReport}
                        >
                            <Download size={15} /> Download
                        </button>

                        {props.isAdmin && (
                            <button
                                className="btn-primary"
                                disabled={props.isSyncing}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                                    height: '36px', padding: '0 0.72rem', borderRadius: '0.55rem', fontSize: '0.8rem', whiteSpace: 'nowrap',
                                    background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', boxShadow: 'none',
                                    opacity: props.isSyncing ? 0.7 : 1
                                }}
                                onClick={async () => {
                                    if (props.onSync) {
                                        await props.onSync();
                                    }
                                }}
                                title="Sync Data"
                            >
                                <RefreshCw size={15} style={{ animation: props.isSyncing ? 'spin 1s linear infinite' : 'none' }} />
                                {props.isSyncing ? 'Syncing...' : 'Sync'}
                            </button>
                        )}

                        <button
                            className="btn-primary"
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                                height: '36px', padding: '0 0.72rem', borderRadius: '0.55rem', fontSize: '0.8rem', whiteSpace: 'nowrap',
                                background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', boxShadow: 'none'
                            }}
                            onClick={() => {
                                const url = new URL(window.location.href);
                                url.searchParams.set('refresh', new Date().getTime());
                                window.location.href = url.toString();
                            }}
                        >
                            <RotateCw size={15} /> Refresh
                        </button>

                        {props.isAdmin && (
                            <button
                                className="btn-primary"
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                                    height: '36px', padding: '0 0.75rem', borderRadius: '0.55rem', fontSize: '0.8rem', whiteSpace: 'nowrap',
                                    background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.3)', color: 'var(--accent-primary)', boxShadow: 'none'
                                }}
                                onClick={() => navigate('/admin')}
                            >
                                <Settings size={15} /> Admin
                            </button>
                        )}

                        {/* Modules Dropdown */}
                        {(props.isAdmin && alertSettings.rnd_module_enabled === 'true') && (
                            <div style={{ position: 'relative' }}>
                                <button
                                    className="btn-primary"
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                                        height: '36px', padding: '0 0.72rem', borderRadius: '0.55rem', fontSize: '0.8rem', whiteSpace: 'nowrap',
                                        background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', color: '#10b981', boxShadow: 'none'
                                    }}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        setModulesMenuCoords({ top: rect.bottom + 8, left: Math.min(rect.left, window.innerWidth - 190) });
                                        setShowModulesMenu(!showModulesMenu);
                                        setShowExecutiveMenu(false);
                                    }}
                                >
                                    <Layers size={15} /> Modules <ChevronDown size={13} style={{ transform: showModulesMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                                </button>
                                {showModulesMenu && (
                                    <div style={{
                                        position: 'fixed',
                                        top: `${modulesMenuCoords.top}px`,
                                        left: `${modulesMenuCoords.left}px`,
                                        background: 'var(--bg-secondary)',
                                        border: '1px solid var(--glass-border)',
                                        borderRadius: '0.75rem',
                                        padding: '0.5rem',
                                        boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
                                        zIndex: 1000,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.25rem'
                                    }}>
                                        <button
                                            onClick={() => { navigate('/rnd'); setShowModulesMenu(false); }}
                                            style={{
                                                background: 'transparent',
                                                border: 'none',
                                                borderRadius: '0.5rem',
                                                padding: '0.6rem 1rem',
                                                color: 'var(--text-primary)',
                                                cursor: 'pointer',
                                                textAlign: 'left',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.5rem',
                                                fontSize: '0.88rem',
                                                whiteSpace: 'nowrap'
                                            }}
                                            onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
                                            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                        >
                                            <Package size={16} color="#10b981" /> R&D Lab Module
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* User Profile Display */}
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.55rem',
                            height: '36px',
                            padding: '0 0.35rem 0 0.45rem',
                            background: 'var(--glass-highlight)',
                            border: '1px solid var(--glass-border)',
                            borderRadius: '0.65rem',
                            backdropFilter: 'blur(10px)'
                        }}>
                            <div style={{
                                width: '26px',
                                height: '26px',
                                borderRadius: '0.45rem',
                                background: 'rgba(59, 130, 246, 0.12)',
                                border: '1px solid rgba(59, 130, 246, 0.25)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'rgb(59, 130, 246)',
                                flexShrink: 0
                            }}>
                                <User size={15} />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
                                <span style={{ fontSize: '0.78rem', fontWeight: '600', color: 'var(--text-primary)' }}>
                                    {user?.email?.split('@')[0] || 'User'}
                                </span>
                                <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                                    {role || 'Staff'}
                                </span>
                            </div>
                            <button
                                onClick={logout}
                                title="Logout"
                                style={{
                                    marginLeft: '0.15rem',
                                    width: '28px',
                                    height: '28px',
                                    padding: 0,
                                    borderRadius: '0.45rem',
                                    background: 'rgba(239, 68, 68, 0.1)',
                                    border: '1px solid rgba(239, 68, 68, 0.2)',
                                    color: '#ef4444',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                                onMouseEnter={e => {
                                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)';
                                    e.currentTarget.style.transform = 'scale(1.05)';
                                }}
                                onMouseLeave={e => {
                                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)';
                                    e.currentTarget.style.transform = 'scale(1)';
                                }}
                            >
                                <LogOut size={14} />
                            </button>
                        </div>
                    </div>
                </header>
            ) : (
                /* Compact Professional Mobile Header */
                <header style={{
                    marginBottom: '1.25rem',
                    borderBottom: '1px solid var(--glass-border)',
                    paddingBottom: '0.75rem',
                    width: '100%'
                }}>
                    {/* Debug Error Banner */}
                    {props.debugError && (
                        <div style={{
                            background: '#ef4444', color: 'var(--text-primary)', padding: '0.5rem',
                            textAlign: 'center', fontWeight: 'bold', borderRadius: '0.5rem', marginBottom: '0.5rem'
                        }}>
                            ⚠️ {props.debugError}
                        </div>
                    )}

                    {/* Top Row: Logo, Title, Menu Button */}
                    <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.75rem',
                        width: '100%'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                            <img
                                src={logo}
                                alt="Nilaa Foods & Spices"
                                style={{
                                    height: '40px',
                                    width: 'auto',
                                    objectFit: 'contain',
                                    flexShrink: 0,
                                    filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.3))'
                                }}
                            />
                            <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    <h1 style={{
                                        fontSize: '1.08rem',
                                        fontWeight: 800,
                                        letterSpacing: '-0.02em',
                                        margin: 0,
                                        lineHeight: 1.2,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        color: 'var(--text-primary)'
                                    }}>
                                        Nilaa Foods & Spices
                                    </h1>
                                    {isSelectedMonthClosed && (
                                        <span style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '0.2rem',
                                            fontSize: '0.58rem', fontWeight: 700, textTransform: 'uppercase',
                                            padding: '0.1rem 0.38rem', borderRadius: '999px',
                                            background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.35)',
                                            color: '#f59e0b', flexShrink: 0
                                        }}>
                                            <Lock size={9} /> Closed
                                        </span>
                                    )}
                                </div>
                                <span style={{
                                    display: 'inline-block',
                                    fontSize: '0.6rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.07em',
                                    textTransform: 'uppercase',
                                    color: theme === 'dark' ? '#a5b4fc' : '#4f46e5',
                                    marginTop: '0.1rem'
                                }}>
                                    Executive Dashboard
                                </span>
                            </div>
                        </div>

                        {/* Mobile Menu Icon (Min 44x44px touch target) */}
                        <button
                            onClick={() => setMobileDrawerOpen(true)}
                            aria-label="Open mobile menu"
                            style={{
                                minWidth: '44px',
                                minHeight: '44px',
                                padding: '0.5rem',
                                borderRadius: '0.75rem',
                                background: 'var(--glass-highlight)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0
                            }}
                        >
                            <Menu size={22} />
                        </button>
                    </div>

                    {/* Second Row: Compact Period & Live Sync Pills */}
                    <div style={{
                        marginTop: '0.55rem',
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.35rem'
                    }}>
                        <span style={{
                            fontSize: '0.67rem', fontWeight: 600, color: 'var(--text-primary)',
                            padding: '0.14rem 0.48rem', borderRadius: '999px',
                            background: 'rgba(148, 163, 184, 0.1)', border: '1px solid var(--glass-border)',
                            whiteSpace: 'nowrap'
                        }}>
                            {activeTab === 'production'
                                ? `${selectedMonth} · Production`
                                : `${selectedMonth} · ${filteredTransactions.length} txns`
                            }
                        </span>
                        {lastUpdatedInfo.sales && (
                            <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                fontSize: '0.66rem', fontWeight: 600,
                                color: theme === 'dark' ? '#6ee7b7' : '#047857',
                                padding: '0.14rem 0.48rem', borderRadius: '999px',
                                background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.25)',
                                whiteSpace: 'nowrap'
                            }}>
                                <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#10b981' }} />
                                Sales · {formatCompactSyncTime(lastUpdatedInfo.sales)}
                            </span>
                        )}
                        {lastUpdatedInfo.production && (
                            <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                fontSize: '0.66rem', fontWeight: 600,
                                color: theme === 'dark' ? '#fcd34d' : '#b45309',
                                padding: '0.14rem 0.48rem', borderRadius: '999px',
                                background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.25)',
                                whiteSpace: 'nowrap'
                            }}>
                                <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#f59e0b' }} />
                                Prod · {formatCompactSyncTime(lastUpdatedInfo.production)}
                            </span>
                        )}
                    </div>
                </header>
            )}

            {/* Accessible Mobile Menu Drawer */}
            {mobileDrawerOpen && createPortal(
                <div
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        width: '100%',
                        height: '100vh',
                        zIndex: 10000,
                        background: 'rgba(0, 0, 0, 0.6)',
                        backdropFilter: 'blur(4px)',
                        display: 'flex',
                        justifyContent: 'flex-end',
                        animation: 'fadeIn 0.2s ease-out'
                    }}
                    onClick={() => setMobileDrawerOpen(false)}
                >
                    <div
                        style={{
                            width: '100%',
                            maxWidth: '340px',
                            height: '100%',
                            background: 'var(--bg-secondary)',
                            borderLeft: '1px solid var(--glass-border)',
                            display: 'flex',
                            flexDirection: 'column',
                            boxShadow: '-10px 0 25px rgba(0, 0, 0, 0.5)',
                            padding: '1.25rem',
                            overflowY: 'auto',
                            boxSizing: 'border-box'
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Drawer Header: User Profile & Close Button */}
                        <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            paddingBottom: '1rem',
                            borderBottom: '1px solid var(--glass-border)',
                            marginBottom: '1rem'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{
                                    width: '2.5rem',
                                    height: '2.5rem',
                                    borderRadius: '0.75rem',
                                    background: 'rgba(59, 130, 246, 0.1)',
                                    border: '1px solid rgba(59, 130, 246, 0.2)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'rgb(59, 130, 246)'
                                }}>
                                    <User size={20} />
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                                        {user?.email?.split('@')[0] || 'User'}
                                    </div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                                        {role || 'Staff'}
                                    </div>
                                </div>
                            </div>
                            <button
                                onClick={() => setMobileDrawerOpen(false)}
                                aria-label="Close menu"
                                style={{
                                    minWidth: '44px',
                                    minHeight: '44px',
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-secondary)',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    borderRadius: '0.5rem'
                                }}
                            >
                                <X size={22} />
                            </button>
                        </div>

                        {/* Actions List (Each min 44x44px touch target) */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', flex: 1 }}>
                            {/* 1. Theme Toggle */}
                            <button
                                onClick={() => { toggleTheme(); }}
                                style={{
                                    minHeight: '44px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.75rem',
                                    background: 'var(--glass-highlight)',
                                    border: '1px solid var(--glass-border)',
                                    borderRadius: '0.75rem',
                                    padding: '0.75rem 1rem',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.9rem',
                                    fontWeight: 500,
                                    cursor: 'pointer'
                                }}
                            >
                                {theme === 'dark' ? <Sun size={18} color="#fbbf24" /> : <Moon size={18} color="#60a5fa" />}
                                <span>Theme: {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                            </button>

                            {/* 2. Time & Attendance */}
                            {canAccessAttendance && (
                                <button
                                    onClick={() => { setMobileDrawerOpen(false); navigate('/attendance'); }}
                                    style={{
                                        minHeight: '44px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.75rem',
                                        background: 'var(--glass-highlight)',
                                        border: '1px solid var(--glass-border)',
                                        borderRadius: '0.75rem',
                                        padding: '0.75rem 1rem',
                                        color: 'var(--text-primary)',
                                        fontSize: '0.9rem',
                                        fontWeight: 500,
                                        cursor: 'pointer'
                                    }}
                                >
                                    <Clock size={18} color="#38bdf8" />
                                    <span>Time & Attendance</span>
                                </button>
                            )}

                            {/* 3. Download Report */}
                            <button
                                onClick={() => { setMobileDrawerOpen(false); handleDownloadReport(); }}
                                style={{
                                    minHeight: '44px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.75rem',
                                    background: 'linear-gradient(135deg, var(--accent-primary), #2563eb)',
                                    border: 'none',
                                    borderRadius: '0.75rem',
                                    padding: '0.75rem 1rem',
                                    color: 'white',
                                    fontSize: '0.9rem',
                                    fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                <Download size={18} />
                                <span>Download Report</span>
                            </button>

                            {/* 4. Sync Data */}
                            {props.isAdmin && (
                                <button
                                    disabled={props.isSyncing}
                                    onClick={async () => {
                                        if (props.onSync) {
                                            await props.onSync();
                                        }
                                    }}
                                    style={{
                                        minHeight: '44px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.75rem',
                                        background: 'var(--glass-highlight)',
                                        border: '1px solid var(--glass-border)',
                                        borderRadius: '0.75rem',
                                        padding: '0.75rem 1rem',
                                        color: 'var(--text-primary)',
                                        fontSize: '0.9rem',
                                        fontWeight: 500,
                                        cursor: 'pointer',
                                        opacity: props.isSyncing ? 0.7 : 1
                                    }}
                                >
                                    <RefreshCw size={18} style={{ animation: props.isSyncing ? 'spin 1s linear infinite' : 'none' }} />
                                    <span>{props.isSyncing ? 'Syncing...' : 'Sync Data'}</span>
                                </button>
                            )}

                            {/* 5. Refresh */}
                            <button
                                onClick={() => {
                                    setMobileDrawerOpen(false);
                                    const url = new URL(window.location.href);
                                    url.searchParams.set('refresh', new Date().getTime());
                                    window.location.href = url.toString();
                                }}
                                style={{
                                    minHeight: '44px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.75rem',
                                    background: 'var(--glass-highlight)',
                                    border: '1px solid var(--glass-border)',
                                    borderRadius: '0.75rem',
                                    padding: '0.75rem 1rem',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.9rem',
                                    fontWeight: 500,
                                    cursor: 'pointer'
                                }}
                            >
                                <RotateCw size={18} />
                                <span>Refresh Dashboard</span>
                            </button>

                            {/* 6. Admin Panel */}
                            {props.isAdmin && (
                                <button
                                    onClick={() => { setMobileDrawerOpen(false); navigate('/admin'); }}
                                    style={{
                                        minHeight: '44px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.75rem',
                                        background: 'rgba(59, 130, 246, 0.1)',
                                        border: '1px solid var(--glass-border)',
                                        borderRadius: '0.75rem',
                                        padding: '0.75rem 1rem',
                                        color: 'var(--accent-primary)',
                                        fontSize: '0.9rem',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    <Settings size={18} />
                                    <span>Admin Console</span>
                                </button>
                            )}

                            {/* 7. Modules / R&D Lab */}
                            {(props.isAdmin && alertSettings.rnd_module_enabled === 'true') && (
                                <button
                                    onClick={() => { setMobileDrawerOpen(false); navigate('/rnd'); }}
                                    style={{
                                        minHeight: '44px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.75rem',
                                        background: 'rgba(16, 185, 129, 0.1)',
                                        border: '1px solid var(--glass-border)',
                                        borderRadius: '0.75rem',
                                        padding: '0.75rem 1rem',
                                        color: '#10b981',
                                        fontSize: '0.9rem',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    <Package size={18} />
                                    <span>R&D Lab Module</span>
                                </button>
                            )}
                        </div>

                        {/* Logout Button */}
                        <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '1rem', marginTop: 'auto' }}>
                            <button
                                onClick={() => { setMobileDrawerOpen(false); logout(); }}
                                style={{
                                    minHeight: '44px',
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.75rem',
                                    background: 'rgba(239, 68, 68, 0.1)',
                                    border: '1px solid rgba(239, 68, 68, 0.25)',
                                    borderRadius: '0.75rem',
                                    padding: '0.75rem 1rem',
                                    color: '#ef4444',
                                    fontSize: '0.9rem',
                                    fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                <LogOut size={18} />
                                <span>Logout</span>
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Year Selectors */}
            <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {availableYears.map(year => (
                    <button
                        key={year}
                        onClick={() => handleSelectYear(year)}
                        style={{
                            background: selectedYear === year ? 'var(--accent-primary)' : 'var(--glass-highlight)',
                            color: selectedYear === year ? 'white' : 'var(--text-secondary)',
                            border: '1px solid var(--glass-border)',
                            padding: '0.4rem 1rem',
                            minHeight: '38px',
                            borderRadius: '0.5rem',
                            cursor: 'pointer',
                            fontSize: '0.9rem',
                            fontWeight: selectedYear === year ? '600' : '400',
                            transition: 'all 0.2s'
                        }}
                    >
                        {year}
                    </button>
                ))}
            </div>

            {/* Month Selectors (All 12 Months) */}
            <div className="touch-scroll-row custom-scrollbar" style={{ marginBottom: isSelectedMonthClosed ? '0.85rem' : '1.5rem', display: 'flex', gap: '0.5rem', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '0.5rem', width: '100%', maxWidth: '100%' }}>
                {['Overall', ...["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(m => m + ' ' + selectedYear)].map(month => {
                    const isClosedPill = month !== 'Overall' && closedMonths.includes(month);
                    return (
                        <button
                            key={month}
                            onClick={() => setSelectedMonth(month)}
                            title={isClosedPill ? `${month} is Closed & Frozen` : month}
                            style={{
                                background: selectedMonth === month ? 'var(--accent-primary)' : 'var(--glass-highlight)',
                                color: selectedMonth === month ? 'white' : 'var(--text-secondary)',
                                border: isClosedPill
                                    ? (selectedMonth === month ? '1px solid rgba(251, 191, 36, 0.9)' : '1px solid rgba(245, 158, 11, 0.45)')
                                    : '1px solid var(--glass-border)',
                                padding: '0.5rem 1rem',
                                borderRadius: '2rem',
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                                minHeight: '38px',
                                fontSize: '0.875rem',
                                transition: 'all 0.2s',
                                fontWeight: selectedMonth === month ? '600' : '400',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem'
                            }}
                        >
                            <span>{month === 'Overall' ? 'Overall' : month.replace(selectedYear, "'" + selectedYear.slice(-2))}</span>
                            {isClosedPill && <Lock size={11} color={selectedMonth === month ? '#fde68a' : '#fbbf24'} />}
                        </button>
                    );
                })}
            </div>

            {isSelectedMonthClosed && (
                <div style={{
                    marginBottom: '1.25rem',
                    padding: isMobile ? '0.65rem 0.8rem' : '0.65rem 1rem',
                    borderRadius: '0.75rem',
                    background: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.32)',
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    alignItems: isMobile ? 'stretch' : 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.6rem',
                    fontSize: isMobile ? '0.78rem' : '0.82rem'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#fde68a', flexWrap: 'wrap', lineHeight: 1.4 }}>
                        <Lock size={14} color="#fbbf24" style={{ flexShrink: 0 }} />
                        <strong>{selectedMonth} is Closed & Frozen</strong>
                        {selectedMonthClosingInfo?.closed_at && (
                            <span style={{ opacity: 0.85 }}>
                                (closed {new Date(selectedMonthClosingInfo.closed_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })})
                            </span>
                        )}
                        <span style={{ color: 'var(--text-secondary)' }}>
                            — {isAdmin ? 'Admin overrides are allowed and logged in the Monthly Closing Audit Trail.' : 'Data is read-only for this period.'}
                        </span>
                    </div>
                    {isAdmin && (
                        <button
                            onClick={() => navigate('/admin')}
                            style={{
                                padding: isMobile ? '0.5rem 0.75rem' : '0.32rem 0.75rem',
                                borderRadius: '0.45rem',
                                background: 'rgba(245, 158, 11, 0.18)',
                                border: '1px solid rgba(245, 158, 11, 0.45)',
                                color: '#fbbf24',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                width: isMobile ? '100%' : 'auto',
                                textAlign: 'center',
                                minHeight: isMobile ? '38px' : 'auto'
                            }}
                        >
                            Manage in Monthly Closing
                        </button>
                    )}
                </div>
            )}

            {/* Navigation Tabs */}
            <div className="touch-scroll-row custom-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '0.75rem' : '2rem', borderBottom: '1px solid var(--glass-border)', marginBottom: '2rem', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '0.5rem', width: '100%', maxWidth: '100%' }}>
                {hasPermission('dashboard.overview') && (
                    <button
                        onClick={() => setActiveTab('overview')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'overview' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'overview' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'overview' ? 600 : 400
                        }}
                    >
                        <LayoutDashboard size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Overview
                    </button>
                )}
                {hasPermission('dashboard.sales') && (
                    <button
                        onClick={() => setActiveTab('sales')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'sales' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'sales' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'sales' ? 600 : 400
                        }}
                    >
                        <DollarSign size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Sales
                    </button>
                )}
                {hasPermission('dashboard.expenses') && (
                    <button
                        onClick={() => setActiveTab('expenses')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'expenses' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'expenses' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'expenses' ? 600 : 400
                        }}
                    >
                        <CreditCard size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Expenses
                    </button>
                )}
                {hasPermission('dashboard.procurement') && (
                    <button
                        onClick={() => setActiveTab('procurement')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'procurement' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'procurement' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'procurement' ? 600 : 400
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center' }}>
                            <ShoppingCart size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                            Procurement
                        </div>
                    </button>
                )}
                {hasPermission('dashboard.stock') && (
                    <button
                        onClick={() => setActiveTab('stock')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'stock' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'stock' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'stock' ? 600 : 400
                        }}
                    >
                        <Layers size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Stock
                    </button>
                )}
                {hasPermission('dashboard.production') && (
                    <button
                        onClick={() => setActiveTab('production')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'production' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'production' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'production' ? 600 : 400
                        }}
                    >
                        <Factory size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Production
                    </button>
                )}
                {(isAdmin || hasPermission('batch.view')) && (
                    <button
                        onClick={() => setActiveTab('batch_management')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'batch_management' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'batch_management' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'batch_management' ? 600 : 400
                        }}
                    >
                        <Layers size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Batch ERP
                    </button>
                )}
                {hasPermission('dashboard.insights') && (
                    <button
                        onClick={() => setActiveTab('insights')}
                        style={{
                            background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                            color: activeTab === 'insights' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            borderBottom: activeTab === 'insights' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                            cursor: 'pointer', fontSize: '1rem', fontWeight: activeTab === 'insights' ? 600 : 400
                        }}
                    >
                        <Users size={18} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                        Customer
                    </button>
                )}
                {hasPermission('dashboard.simulator') && (
                    <button
                        onClick={() => setActiveTab('simulator')}
                        style={{
                            background: activeTab === 'simulator' ? 'var(--accent-primary)' : 'var(--glass-highlight)',
                            border: '1px solid var(--glass-border)',
                            padding: '0.5rem 1rem',
                            color: activeTab === 'simulator' ? 'white' : 'var(--text-primary)',
                            borderRadius: '0.5rem',
                            cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600,
                            transition: 'all 0.2s',
                            display: 'flex', alignItems: 'center', gap: '0.5rem'
                        }}
                    >
                        <Calculator size={18} />
                        Simulator
                    </button>
                )}

                {/* Executive Submenu Dropdown */}
                {(hasPermission('dashboard.ytd') || hasPermission('dashboard.profitHub') || isAdmin || hasPermission('dashboard.investments')) && (
                    <div style={{ position: 'relative' }}>
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setMenuCoords({ top: rect.bottom + 8, left: rect.left });
                                setShowExecutiveMenu(!showExecutiveMenu);
                            }}
                            style={{
                                background: 'none', border: 'none', padding: isMobile ? '0.6rem 0.5rem' : '0.5rem 0', minHeight: '44px', minWidth: '44px', flexShrink: 0,
                                color: ['ytd', 'profitHub', 'investments', 'payableRecon'].includes(activeTab) ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                borderBottom: ['ytd', 'profitHub', 'investments', 'payableRecon'].includes(activeTab) ? '2px solid var(--accent-primary)' : '2px solid transparent',
                                cursor: 'pointer', fontSize: '1rem', fontWeight: ['ytd', 'profitHub', 'investments', 'payableRecon'].includes(activeTab) ? 600 : 400,
                                display: 'flex', alignItems: 'center', gap: '0.25rem'
                            }}
                        >
                            <Briefcase size={18} style={{ marginRight: '0.25rem', verticalAlign: 'text-bottom' }} />
                            Executive
                            <ChevronDown size={14} style={{ transform: showExecutiveMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                        </button>
                        
                        {showExecutiveMenu && typeof document !== 'undefined' && createPortal(
                            isMobile ? (
                                <div 
                                    style={{ 
                                        position: 'fixed', 
                                        inset: 0, 
                                        zIndex: 99999, 
                                        background: 'rgba(0,0,0,0.65)', 
                                        backdropFilter: 'blur(4px)', 
                                        display: 'flex', 
                                        flexDirection: 'column', 
                                        justifyContent: 'flex-end',
                                        WebkitTapHighlightColor: 'transparent'
                                    }}
                                    onClick={() => setShowExecutiveMenu(false)}
                                >
                                    <div 
                                        style={{
                                            background: 'var(--bg-secondary)',
                                            borderTop: '1px solid var(--glass-border)',
                                            borderTopLeftRadius: '1.25rem',
                                            borderTopRightRadius: '1.25rem',
                                            padding: '1.25rem',
                                            paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
                                            boxShadow: '0 -10px 25px -5px rgba(0, 0, 0, 0.5)',
                                            maxHeight: '80vh',
                                            overflowY: 'auto'
                                        }}
                                        onClick={e => e.stopPropagation()}
                                    >
                                        <div style={{ width: '40px', height: '4px', borderRadius: '2px', background: 'var(--text-secondary)', opacity: 0.4, margin: '0 auto 1rem auto' }} />
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '1.1rem', color: 'var(--text-primary)' }}>
                                                <Briefcase size={20} color="#3b82f6" />
                                                Executive Operations
                                            </div>
                                            <button 
                                                onClick={() => setShowExecutiveMenu(false)}
                                                style={{ background: 'var(--glass-highlight)', border: 'none', color: 'var(--text-secondary)', width: '32px', height: '32px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                            >
                                                <X size={18} />
                                            </button>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                                            {(isAdmin || hasPermission('dashboard.ytd')) && (
                                                <button
                                                    onClick={() => { setActiveTab('ytd'); setShowExecutiveMenu(false); }}
                                                    style={{
                                                        background: activeTab === 'ytd' ? 'rgba(59, 130, 246, 0.15)' : 'var(--glass-highlight)',
                                                        border: `1px solid ${activeTab === 'ytd' ? '#3b82f6' : 'var(--glass-border)'}`,
                                                        borderRadius: '0.75rem',
                                                        padding: '0.9rem 1rem',
                                                        color: activeTab === 'ytd' ? '#3b82f6' : 'var(--text-primary)',
                                                        fontWeight: activeTab === 'ytd' ? 600 : 500,
                                                        cursor: 'pointer',
                                                        textAlign: 'left',
                                                        fontSize: '0.95rem',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.75rem',
                                                        minHeight: '48px',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    <TrendingUp size={20} color="#3b82f6" />
                                                    <div>
                                                        <div style={{ fontWeight: 600 }}>YTD Analysis</div>
                                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>Year-to-date business performance & margins</div>
                                                    </div>
                                                </button>
                                            )}
                                            {(isAdmin || hasPermission('dashboard.profitHub')) && (
                                                <button
                                                    onClick={() => { setActiveTab('profitHub'); setShowExecutiveMenu(false); }}
                                                    style={{
                                                        background: activeTab === 'profitHub' ? 'rgba(59, 130, 246, 0.15)' : 'var(--glass-highlight)',
                                                        border: `1px solid ${activeTab === 'profitHub' ? '#3b82f6' : 'var(--glass-border)'}`,
                                                        borderRadius: '0.75rem',
                                                        padding: '0.9rem 1rem',
                                                        color: activeTab === 'profitHub' ? '#3b82f6' : 'var(--text-primary)',
                                                        fontWeight: activeTab === 'profitHub' ? 600 : 500,
                                                        cursor: 'pointer',
                                                        textAlign: 'left',
                                                        fontSize: '0.95rem',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.75rem',
                                                        minHeight: '48px',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    <Target size={20} color="#10b981" />
                                                    <div>
                                                        <div style={{ fontWeight: 600 }}>Profit Hub</div>
                                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>Executive profit command & distribution</div>
                                                    </div>
                                                </button>
                                            )}
                                            {(isAdmin || hasPermission('dashboard.investments')) && (
                                                <button
                                                    onClick={() => { setActiveTab('investments'); setShowExecutiveMenu(false); }}
                                                    style={{
                                                        background: activeTab === 'investments' ? 'rgba(59, 130, 246, 0.15)' : 'var(--glass-highlight)',
                                                        border: `1px solid ${activeTab === 'investments' ? '#3b82f6' : 'var(--glass-border)'}`,
                                                        borderRadius: '0.75rem',
                                                        padding: '0.9rem 1rem',
                                                        color: activeTab === 'investments' ? '#3b82f6' : 'var(--text-primary)',
                                                        fontWeight: activeTab === 'investments' ? 600 : 500,
                                                        cursor: 'pointer',
                                                        textAlign: 'left',
                                                        fontSize: '0.95rem',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.75rem',
                                                        minHeight: '48px',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    <Briefcase size={20} color="#f59e0b" />
                                                    <div>
                                                        <div style={{ fontWeight: 600 }}>Investments</div>
                                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>Capital tracking & partner investment records</div>
                                                    </div>
                                                </button>
                                            )}
                                            {(isAdmin || hasPermission('dashboard.profitHub')) && (
                                                <button
                                                    onClick={() => { setActiveTab('payableRecon'); setShowExecutiveMenu(false); }}
                                                    style={{
                                                        background: activeTab === 'payableRecon' ? 'rgba(59, 130, 246, 0.15)' : 'var(--glass-highlight)',
                                                        border: `1px solid ${activeTab === 'payableRecon' ? '#3b82f6' : 'var(--glass-border)'}`,
                                                        borderRadius: '0.75rem',
                                                        padding: '0.9rem 1rem',
                                                        color: activeTab === 'payableRecon' ? '#3b82f6' : 'var(--text-primary)',
                                                        fontWeight: activeTab === 'payableRecon' ? 600 : 500,
                                                        cursor: 'pointer',
                                                        textAlign: 'left',
                                                        fontSize: '0.95rem',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.75rem',
                                                        minHeight: '48px',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    <Scale size={20} color="#38bdf8" />
                                                    <div>
                                                        <div style={{ fontWeight: 600 }}>Payable &amp; Cash Recon</div>
                                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>Supplier backlog &amp; cash-backed profit check</div>
                                                    </div>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div 
                                    style={{ position: 'fixed', inset: 0, zIndex: 99998 }}
                                    onClick={() => setShowExecutiveMenu(false)}
                                >
                                    <div 
                                        style={{
                                            position: 'fixed',
                                            top: `${menuCoords.top}px`,
                                            left: `${Math.max(10, Math.min(menuCoords.left, window.innerWidth - 195))}px`,
                                            background: 'var(--bg-secondary)',
                                            border: '1px solid var(--glass-border)',
                                            borderRadius: '0.75rem',
                                            padding: '0.5rem',
                                            zIndex: 99999,
                                            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
                                            minWidth: '180px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.25rem'
                                        }}
                                        onClick={e => e.stopPropagation()}
                                    >
                                        {(isAdmin || hasPermission('dashboard.ytd')) && (
                                            <button
                                                onClick={() => { setActiveTab('ytd'); setShowExecutiveMenu(false); }}
                                                style={{
                                                    background: activeTab === 'ytd' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                                                    border: 'none',
                                                    borderRadius: '0.5rem',
                                                    padding: '0.6rem 1rem',
                                                    color: activeTab === 'ytd' ? '#3b82f6' : 'var(--text-primary)',
                                                    fontWeight: activeTab === 'ytd' ? 600 : 400,
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    fontSize: '0.9rem',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.5rem',
                                                    transition: 'all 0.2s'
                                                }}
                                            >
                                                <TrendingUp size={16} />
                                                YTD Analysis
                                            </button>
                                        )}
                                        {(isAdmin || hasPermission('dashboard.profitHub')) && (
                                            <button
                                                onClick={() => { setActiveTab('profitHub'); setShowExecutiveMenu(false); }}
                                                style={{
                                                    background: activeTab === 'profitHub' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                                                    border: 'none',
                                                    borderRadius: '0.5rem',
                                                    padding: '0.6rem 1rem',
                                                    color: activeTab === 'profitHub' ? '#3b82f6' : 'var(--text-primary)',
                                                    fontWeight: activeTab === 'profitHub' ? 600 : 400,
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    fontSize: '0.9rem',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.5rem',
                                                    transition: 'all 0.2s'
                                                }}
                                            >
                                                <Target size={16} />
                                                Profit Hub
                                            </button>
                                        )}
                                        {(isAdmin || hasPermission('dashboard.investments')) && (
                                            <button
                                                onClick={() => { setActiveTab('investments'); setShowExecutiveMenu(false); }}
                                                style={{
                                                    background: activeTab === 'investments' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                                                    border: 'none',
                                                    borderRadius: '0.5rem',
                                                    padding: '0.6rem 1rem',
                                                    color: activeTab === 'investments' ? '#3b82f6' : 'var(--text-primary)',
                                                    fontWeight: activeTab === 'investments' ? 600 : 400,
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    fontSize: '0.9rem',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.5rem',
                                                    transition: 'all 0.2s'
                                                }}
                                            >
                                                <Briefcase size={16} />
                                                Investments
                                            </button>
                                        )}
                                        {(isAdmin || hasPermission('dashboard.profitHub')) && (
                                            <button
                                                onClick={() => { setActiveTab('payableRecon'); setShowExecutiveMenu(false); }}
                                                style={{
                                                    background: activeTab === 'payableRecon' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                                                    border: 'none',
                                                    borderRadius: '0.5rem',
                                                    padding: '0.6rem 1rem',
                                                    color: activeTab === 'payableRecon' ? '#3b82f6' : 'var(--text-primary)',
                                                    fontWeight: activeTab === 'payableRecon' ? 600 : 400,
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    fontSize: '0.9rem',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.5rem',
                                                    whiteSpace: 'nowrap',
                                                    transition: 'all 0.2s'
                                                }}
                                            >
                                                <Scale size={16} />
                                                Payable &amp; Cash Recon
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ),
                            document.body
                        )}
                    </div>
                )}
            </div >

            {/* Content */}
            <TransactionAmendmentBanner selectedMonth={selectedMonth} selectedYear={selectedYear} onRefreshData={onRefresh} />

            {
                activeTab === 'overview' && (
                    <>
                        <SummaryCards
                            data={filteredTransactions}
                            manualExpenses={manualExpenses}
                            overrideSales={salesRevenue}
                            overrideInvoiceCount={salesCount}
                            totalReturns={totalReturns}
                            serviceRevenue={serviceRevenue}
                            salesComparison={salesMomComparison}
                            customerBalance={customerBalanceTotal}
                            lastMonthPaidProfit={lastMonthPaidProfit}
                            pendingSupplierPayments={pendingSupplierPayments}
                            totalPaidToSuppliers={totalPaidToSuppliers}
                            currentMonthProfit={currentMonthProfit}
                            prevMonthProfit={prevMonthProfit}
                            isAdmin={isAdmin || hasPermission('dashboard.bank_balance')}
                            isOverall={selectedMonth === 'Overall'}
                        >
                            <PurchasePendingWidget 
                                purchases={props.purchaseData || []} 
                                supplierPayments={props.supplierPayments || []} 
                                selectedMonth={selectedMonth} 
                                selectedYear={selectedYear} 
                            />
                        </SummaryCards>

                        {(() => {
                            const alerts = [];
                            const now = new Date();
                            const currentCalMonth = `${monthNames[now.getMonth()]} ${now.getFullYear()}`;
                            const isCurrentMonth = selectedMonth === currentCalMonth;
                            const isEarlyMonthWindow = isCurrentMonth && (now.getDate() <= 10 || salesRevenue < 150000);
                            const netProfitVal = salesRevenue - grandTotalExpenses;
                            const netMarginPctVal = salesRevenue > 0 ? (netProfitVal / salesRevenue * 100) : 0;
                            const netMarginThreshold = parseFloat(alertSettings.alert_net_margin_threshold) || 15;
                            const isMarginHealthy = salesRevenue > 0 && netMarginPctVal >= netMarginThreshold;

                            // 1. Material Cost Alert (suppressed on zero sales, or during early-month bulk purchases when Net Margin is healthy)
                            if (alertSettings.alert_material_cost_enabled === 'true' && salesRevenue > 0) {
                                const materialCostPct = (materialStats.materialCost / salesRevenue) * 100;
                                const threshold = parseFloat(alertSettings.alert_material_cost_threshold) || 40;
                                const suppressEarlyBulkNoise = isEarlyMonthWindow && isMarginHealthy && materialCostPct <= (threshold + 15);
                                if (materialCostPct > threshold && !suppressEarlyBulkNoise) {
                                    alerts.push({
                                        id: 'material-cost',
                                        type: materialCostPct > (threshold + 10) ? 'critical' : 'warning',
                                        title: materialCostPct > (threshold + 10) ? 'Critical Material Cost Drag' : 'High Material Cost Warning',
                                        desc: `Raw Material Cost is at ${materialCostPct.toFixed(1)}% of Net Sales (₹${Number(materialStats.materialCost.toFixed(0)).toLocaleString('en-IN')} out of ₹${Number(salesRevenue.toFixed(0)).toLocaleString('en-IN')}).`,
                                        action: 'Check procurement prices or optimize raw ingredient usage ratios.'
                                    });
                                }
                            }

                            // 2. Labour Cost Alert (skip when zero sales)
                            if (alertSettings.alert_labour_cost_enabled === 'true' && salesRevenue > 0) {
                                const labourCostPct = (materialStats.labourCost / salesRevenue) * 100;
                                const threshold = parseFloat(alertSettings.alert_labour_cost_threshold) || 15;
                                if (labourCostPct > threshold) {
                                    alerts.push({
                                        id: 'labour-cost',
                                        type: labourCostPct > (threshold + 10) ? 'critical' : 'warning',
                                        title: labourCostPct > (threshold + 10) ? 'Critical Labour Cost Drag' : 'High Labour Cost Warning',
                                        desc: `Labour & Wages Cost is at ${labourCostPct.toFixed(1)}% of Net Sales (₹${Number(materialStats.labourCost.toFixed(0)).toLocaleString('en-IN')} out of ₹${Number(salesRevenue.toFixed(0)).toLocaleString('en-IN')}).`,
                                        action: 'Review attendance records, check staff scheduling or optimize labor productivity.'
                                    });
                                }
                            }

                            // 3. Profit Margin Alert (skip when zero sales — fixes empty-month false positive)
                            if (alertSettings.alert_net_margin_enabled === 'true' && salesRevenue > 0) {
                                if (netMarginPctVal < netMarginThreshold) {
                                    alerts.push({
                                        id: 'net-margin',
                                        type: netMarginPctVal < (netMarginThreshold - 5) ? 'critical' : 'warning',
                                        title: netMarginPctVal < (netMarginThreshold - 5) ? 'Critical Profit Margin Alert' : 'Low Profit Margin Warning',
                                        desc: `Overall Net Margin is at ${netMarginPctVal.toFixed(1)}% (₹${Number(netProfitVal.toFixed(0)).toLocaleString('en-IN')} Net Profit on ₹${Number(salesRevenue.toFixed(0)).toLocaleString('en-IN')} Net Sales).`,
                                        action: 'Examine overheads or consider dynamic selling price increases in the Cost Simulator.'
                                    });
                                }
                            }

                            // 4. Stock Alerts (distinguish Negative Discrepancy vs Out of Stock vs Low Stock)
                            currentStocks.forEach(item => {
                                if (item.enabled && item.val < item.threshold) {
                                    if (item.val < -0.05) {
                                        alerts.push({
                                            id: `stock-${item.id}`,
                                            type: 'critical',
                                            title: `${item.name} Stock Discrepancy (Negative)`,
                                            desc: `${item.name} balance is ${item.val.toFixed(1)} kg (below zero — Safety limit: ${item.threshold} kg).`,
                                            action: 'Verify missing Stock-In purchase logs in Production or record a Stock Adjustment.'
                                        });
                                    } else if (item.val <= 0.05) {
                                        alerts.push({
                                            id: `stock-${item.id}`,
                                            type: 'critical',
                                            title: `${item.name} Out of Stock`,
                                            desc: `${item.name} current stock is depleted at 0.0 kg (Safety limit: ${item.threshold} kg).`,
                                            action: 'Schedule fresh raw purchases or adjust production queues immediately.'
                                        });
                                    } else {
                                        alerts.push({
                                            id: `stock-${item.id}`,
                                            type: 'warning',
                                            title: `${item.name} Low Stock Alert`,
                                            desc: `${item.name} current stock is at ${item.val.toFixed(1)} kg (Safety limit: ${item.threshold} kg).`,
                                            action: 'Schedule replenishment purchase before stock drops below safety limit.'
                                        });
                                    }
                                }
                            });

                            // 5. Warranty Expiry Alerts
                            if (alertSettings.alert_warranty_expiry_enabled === 'true') {
                                assets.forEach(asset => {
                                    if (asset.warranty_expiry_date) {
                                        const expiry = new Date(asset.warranty_expiry_date);
                                        const diffTime = expiry - new Date();
                                        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                                        if (diffDays <= 30) {
                                            alerts.push({
                                                id: `warranty-${asset.id}`,
                                                type: diffDays < 0 ? 'critical' : 'warning',
                                                title: diffDays < 0 ? `Warranty Expired: ${asset.name}` : `Warranty Expiring Soon: ${asset.name}`,
                                                desc: diffDays < 0 
                                                    ? `Warranty expired on ${expiry.toLocaleDateString()} (Expired ${Math.abs(diffDays)} days ago).`
                                                    : `Warranty expires on ${expiry.toLocaleDateString()} (in ${diffDays} days).`,
                                                action: 'Verify machine health, perform checks or check renewal terms with the supplier.'
                                            });
                                        }
                                    }
                                });
                            }

                            // 6. Outstanding Partner Debt Alerts
                            if (alertSettings.alert_partner_debt_enabled === 'true') {
                                const threshold = parseFloat(alertSettings.alert_partner_debt_threshold) || 10000;
                                Object.entries(reimbursementSummary).forEach(([debtLabel, amount]) => {
                                    if (amount > threshold) {
                                        alerts.push({
                                            id: `debt-${debtLabel}`,
                                            type: 'warning',
                                            title: 'Outstanding Partner Settlement Required',
                                            desc: `${debtLabel}: ₹${Number(amount.toFixed(0)).toLocaleString()} is pending reimbursement.`,
                                            action: 'Access the Partner Settlement panel inside Investments tab to log a reimbursement.'
                                        });
                                    }
                                });
                            }

                            // 7. Invoice Sequence Gaps Alert (evaluated separately per invoice prefix, e.g., INV- vs GST-)
                            if (alertSettings.alert_invoice_gaps_enabled === 'true') {
                                const { series, allMissing } = analyzeInvoiceSequences(salesTransactions);
                                if (allMissing.length > 0) {
                                    const gappedRanges = series
                                        .filter(s => s.missing.length > 0)
                                        .map(s => s.rangeLabel)
                                        .join(', ');
                                    alerts.push({
                                        id: 'invoice-gaps',
                                        type: 'warning',
                                        title: 'Missing Invoice Sequence Gaps Detected',
                                        desc: `Found ${allMissing.length} missing invoice gap(s) (e.g. ${allMissing.slice(0, 3).join(', ')}${allMissing.length > 3 ? '...' : ''}) within ${gappedRanges} in the ${selectedMonth} ledger.`,
                                        action: 'Open Sales -> Invoices sub-view and click "Find Gaps" to inspect the full list of missing records.'
                                    });
                                }
                            }

                            if (alertSettings.alert_system_enabled !== 'true') return null;
                            if (alertsDismissed) return null;
                            if (alerts.length === 0) return null;

                            return (
                                <div className="glass-panel" style={{ padding: '1.5rem', marginBottom: '2rem', borderLeft: '4px solid #3b82f6', position: 'relative', zIndex: 20 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                            <ShieldAlert size={20} color="#3b82f6" />
                                            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                                                Executive Alerts & Actionable Insights
                                            </h3>
                                            {alerts.length > 0 && (
                                                <span style={{ fontSize: '0.75rem', background: '#3b82f6', color: 'white', padding: '0.15rem 0.5rem', borderRadius: '1rem', fontWeight: 600 }}>
                                                    {alerts.length} Active
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            onClick={() => setAlertsDismissed(true)}
                                            style={{
                                                background: 'none',
                                                border: 'none',
                                                color: '#ef4444',
                                                fontSize: '0.8rem',
                                                fontWeight: 500,
                                                cursor: 'pointer',
                                                padding: '0.25rem 0.5rem',
                                                borderRadius: '0.25rem',
                                                transition: 'background 0.2s'
                                            }}
                                            onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.08)'}
                                            onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                                        >
                                            Dismiss All
                                        </button>
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
                                        {alerts.map(alert => {
                                            const isCritical = alert.type === 'critical';
                                            return (
                                                <div
                                                    key={alert.id}
                                                    style={{
                                                        background: isCritical ? 'rgba(239, 68, 68, 0.03)' : 'rgba(245, 158, 11, 0.03)',
                                                        border: `1px solid ${isCritical ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)'}`,
                                                        borderRadius: '0.75rem',
                                                        padding: '1rem',
                                                        display: 'flex',
                                                        gap: '0.75rem',
                                                        position: 'relative',
                                                        transition: 'transform 0.2s, box-shadow 0.2s',
                                                        boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
                                                    }}
                                                    onMouseEnter={(e) => {
                                                        e.currentTarget.style.transform = 'translateY(-1px)';
                                                        e.currentTarget.style.boxShadow = '0 4px 6px rgba(0,0,0,0.04)';
                                                    }}
                                                    onMouseLeave={(e) => {
                                                        e.currentTarget.style.transform = 'none';
                                                        e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.02)';
                                                    }}
                                                >
                                                    {/* Icon */}
                                                    <div style={{
                                                        width: '36px',
                                                        height: '36px',
                                                        borderRadius: '0.5rem',
                                                        background: isCritical ? 'rgba(239, 68, 68, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        flexShrink: 0
                                                    }}>
                                                        <AlertTriangle size={18} color={isCritical ? '#ef4444' : '#f59e0b'} />
                                                    </div>

                                                    {/* Content */}
                                                    <div style={{ flex: 1 }}>
                                                        <h4 style={{ margin: '0 0 0.25rem 0', fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                                            {alert.title}
                                                        </h4>
                                                        <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.825rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                                            {alert.desc}
                                                        </p>
                                                        {alert.action && (
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.775rem', color: isCritical ? '#f87171' : '#eab308', fontWeight: 500 }}>
                                                                <Sparkles size={12} style={{ flexShrink: 0 }} />
                                                                <span>{alert.action}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Material Flow Analysis Section (Compact 4-Stage Connected Pipeline) */}
                        {(() => {
                            const fmtKg = (val, dec = 1) => Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: dec });
                            const rawOS = materialStats.rawOpeningStock || 0;
                            const procOS = materialStats.processedOpeningStock || 0;
                            const totalOpening = rawOS + procOS;

                            // Raw Material Mass Balance: Raw OS + Fresh Procurement = Total Raw Pool
                            const totalRawSupply = rawOS + (materialStats.procurement || 0);
                            const rawUsedInProd = materialStats.rawProductionInput || 0;
                            const procReusedInProd = materialStats.processedProductionInput || 0;
                            const rawConsumedPct = totalRawSupply > 0 ? (rawUsedInProd / totalRawSupply) * 100 : 0;
                            const estRawLeft = totalRawSupply - rawUsedInProd;

                            // Production Efficiency: Output / Total Input (Raw + Re-used Processed)
                            const yieldPct = materialStats.productionInput > 0 ? (materialStats.production / materialStats.productionInput) * 100 : 0;

                            // Finished Goods Mass Balance: Processed OS - Re-used in Prod + New Production = Net Available Finished
                            const unusedProcOS = procOS - procReusedInProd;
                            const totalAvailFinished = Math.max(0, procOS + (materialStats.production || 0) - procReusedInProd);
                            const sellThroughPct = totalAvailFinished > 0 ? (materialStats.sales / totalAvailFinished) * 100 : 0;
                            const estFinishedLeft = totalAvailFinished - (materialStats.sales || 0);
                            const avgRealizationPerKg = materialStats.sales > 0 ? (salesRevenue / materialStats.sales) : 0;

                            const rawSharePct = totalOpening > 0 ? Math.round((rawOS / totalOpening) * 100) : 0;
                            const procSharePct = totalOpening > 0 ? 100 - rawSharePct : 0;

                            const yieldColor = materialStats.productionInput <= 0
                                ? '#94a3b8'
                                : yieldPct >= 90 ? '#34d399' : yieldPct >= 60 ? '#fbbf24' : '#f43f5e';

                            const toggleHoverCard = (cardId) => {
                                setHoveredCard(prev => prev === cardId ? null : cardId);
                            };

                            const renderHoverList = (title, items, dotColorFn, maxItems = 8) => (
                                <div style={{
                                    position: 'absolute',
                                    top: '100%',
                                    left: 0,
                                    width: '100%',
                                    minWidth: '220px',
                                    background: 'var(--bg-secondary)',
                                    border: '1px solid var(--glass-border)',
                                    borderRadius: '0.6rem',
                                    padding: '0.7rem',
                                    zIndex: 1000,
                                    boxShadow: '0 10px 25px rgba(0, 0, 0, 0.5)',
                                    marginTop: '0.4rem',
                                    fontSize: '0.75rem',
                                    boxSizing: 'border-box'
                                }}>
                                    <p style={{ fontWeight: 700, margin: '0 0 0.45rem 0', color: 'var(--text-primary)', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.25rem' }}>
                                        {title}
                                    </p>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem', maxHeight: '200px', overflowY: 'auto' }}>
                                        {items.slice(0, maxItems).map((item, idx) => (
                                            <div key={idx} style={{ display: 'grid', gridTemplateColumns: '10px 1fr auto', alignItems: 'center', gap: '0.45rem', padding: '0.15rem 0' }}>
                                                <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: dotColorFn(item) }} />
                                                <span style={{ color: 'var(--text-primary)', fontSize: '0.76rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                    {String(item.name || '').replace(/^OS\s*-\s*/i, '')}
                                                </span>
                                                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.76rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                                    {fmtKg(item.weight, 2)} <span style={{ fontSize: '0.85em', color: 'var(--text-secondary)' }}>kg</span>
                                                </span>
                                            </div>
                                        ))}
                                        {items.length > maxItems && (
                                            <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontStyle: 'italic', marginTop: '0.2rem' }}>
                                                + {items.length - maxItems} more
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );

                            const renderInlineTop2 = (items, dotColor) => {
                                const list = items || [];
                                if (list.length === 0) {
                                    return <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', opacity: 0.65 }}>No items logged</div>;
                                }
                                return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
                                        {list.slice(0, 2).map((item, idx) => (
                                            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.4rem', fontSize: '0.74rem' }}>
                                                <span title={item.name} style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: dotColor, flexShrink: 0 }} />
                                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</span>
                                                </span>
                                                <span style={{ color: 'var(--text-primary)', fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                                                    {fmtKg(item.weight)} kg
                                                </span>
                                            </div>
                                        ))}
                                        {list.length > 2 && (
                                            <span style={{ fontSize: '0.67rem', color: dotColor, fontWeight: 600, opacity: 0.9 }}>
                                                +{list.length - 2} more ({isMobile ? 'tap' : 'hover'})
                                            </span>
                                        )}
                                    </div>
                                );
                            };

                            const arrowEl = !isMobile && (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', opacity: 0.45 }}>
                                    <ChevronRight size={17} />
                                </div>
                            );

                            const prodInputFormula = procReusedInProd > 0
                                ? `${fmtKg(rawUsedInProd)} kg Raw + ${fmtKg(procReusedInProd)} kg Peeled/Processed OS`
                                : `${fmtKg(rawUsedInProd)} kg Raw`;

                            const finishedPoolFormula = procReusedInProd > 0
                                ? `${fmtKg(materialStats.production)} kg Output + ${fmtKg(procOS)} kg Processed OS − ${fmtKg(procReusedInProd)} kg Re-used in Prod`
                                : `${fmtKg(materialStats.production)} kg Output + ${fmtKg(procOS)} kg Processed OS`;

                            return (
                                <div className="glass-panel" style={{ padding: isMobile ? '1rem' : '1.15rem 1.25rem', marginBottom: '1.75rem', position: 'relative', zIndex: 20 }}>
                                    {/* Compact Header + Live Executive KPI Pills */}
                                    <div style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        flexWrap: 'wrap',
                                        gap: '0.65rem',
                                        marginBottom: '0.95rem',
                                        paddingBottom: '0.7rem',
                                        borderBottom: '1px solid var(--glass-border)'
                                    }}>
                                        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
                                            <Activity size={18} color="#3b82f6" />
                                            Material Flow & Efficiency
                                        </h3>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                            {materialStats.productionInput > 0 && (
                                                <span
                                                    title={`Production Yield: ${fmtKg(materialStats.production)} kg output ÷ ${fmtKg(materialStats.productionInput)} kg input (${prodInputFormula})`}
                                                    style={{
                                                        padding: '0.2rem 0.55rem',
                                                        borderRadius: '999px',
                                                        background: `${yieldColor}1f`,
                                                        border: `1px solid ${yieldColor}4d`,
                                                        color: yieldColor,
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        whiteSpace: 'nowrap'
                                                    }}
                                                >
                                                    Yield: {yieldPct.toFixed(1)}%
                                                </span>
                                            )}
                                            {totalAvailFinished > 0 && (
                                                <span
                                                    title={`Finished Goods Sold: ${fmtKg(materialStats.sales, 2)} kg sold ÷ ${fmtKg(totalAvailFinished)} kg net available finished goods`}
                                                    style={{
                                                        padding: '0.2rem 0.55rem',
                                                        borderRadius: '999px',
                                                        background: 'rgba(59, 130, 246, 0.14)',
                                                        border: '1px solid rgba(59, 130, 246, 0.35)',
                                                        color: '#60a5fa',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        whiteSpace: 'nowrap'
                                                    }}
                                                >
                                                    Sold: {sellThroughPct.toFixed(1)}%
                                                </span>
                                            )}
                                            {avgRealizationPerKg > 0 && (
                                                <span
                                                    title={`Average Net Sales Price: ₹${Math.round(salesRevenue).toLocaleString('en-IN')} ÷ ${fmtKg(materialStats.sales, 2)} kg`}
                                                    style={{
                                                        padding: '0.2rem 0.55rem',
                                                        borderRadius: '999px',
                                                        background: 'rgba(16, 185, 129, 0.14)',
                                                        border: '1px solid rgba(16, 185, 129, 0.35)',
                                                        color: '#34d399',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        whiteSpace: 'nowrap'
                                                    }}
                                                >
                                                    Avg Price: ₹{Math.round(avgRealizationPerKg).toLocaleString('en-IN')}/kg
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* 4-Stage Connected Pipeline */}
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: isMobile ? '1fr' : '1fr auto 1fr auto 1fr auto 1fr',
                                        gap: isMobile ? '0.75rem' : '0.45rem',
                                        alignItems: 'stretch'
                                    }}>
                                        {/* STAGE 1: Opening Stock */}
                                        <div
                                            style={{
                                                background: 'rgba(34, 211, 238, 0.04)',
                                                padding: '0.85rem',
                                                borderRadius: '0.8rem',
                                                border: '1px solid var(--glass-border)',
                                                borderTop: '3px solid #22d3ee',
                                                position: 'relative',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '0.55rem',
                                                minWidth: 0
                                            }}
                                            onMouseEnter={() => !isMobile && setHoveredCard('openingStock')}
                                            onMouseLeave={() => !isMobile && setHoveredCard(null)}
                                            onClick={() => isMobile && toggleHoverCard('openingStock')}
                                        >
                                            {hoveredCard === 'openingStock' && materialStats.openingStockDetails?.length > 0 &&
                                                renderHoverList('Opening Stock Breakdown', materialStats.openingStockDetails, (it) => it.type === 'Raw' ? '#22d3ee' : '#f472b6', 10)
                                            }
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                                                <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.35px', color: '#22d3ee' }}>
                                                    1. Opening Stock
                                                </span>
                                                <span style={{ fontSize: '0.67rem', color: 'var(--text-secondary)' }}>Month Start</span>
                                            </div>
                                            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                                                {fmtKg(totalOpening)} <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>kg</span>
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', flex: 1 }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
                                                    <span style={{ color: '#22d3ee', fontWeight: 600 }}>Raw Materials</span>
                                                    <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtKg(rawOS)} kg</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
                                                    <span style={{ color: '#f472b6', fontWeight: 600 }}>Finished / Peeled</span>
                                                    <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtKg(procOS)} kg</span>
                                                </div>
                                            </div>
                                            <div
                                                title={procReusedInProd > 0
                                                    ? `${fmtKg(procReusedInProd)} kg of Processed/Peeled stock was fed back into production; ${fmtKg(Math.max(0, unusedProcOS))} kg remains directly in the Finished pool`
                                                    : 'Share of Opening Stock between Raw and Processed items'}
                                                style={{ marginTop: 'auto', paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.69rem', color: 'var(--text-secondary)' }}
                                            >
                                                {procReusedInProd > 0 ? (
                                                    <>
                                                        <span>Proc OS Re-used in Prod</span>
                                                        <strong style={{ color: '#f472b6' }}>{fmtKg(procReusedInProd)} kg</strong>
                                                    </>
                                                ) : (
                                                    <>
                                                        <span>Raw / Proc Split</span>
                                                        <strong style={{ color: 'var(--text-primary)' }}>
                                                            {totalOpening > 0 ? `${rawSharePct}% / ${procSharePct}%` : '—'}
                                                        </strong>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        {arrowEl}

                                        {/* STAGE 2: Raw Purchased & Raw Pool Balance */}
                                        <div
                                            style={{
                                                background: 'rgba(245, 158, 11, 0.04)',
                                                padding: '0.85rem',
                                                borderRadius: '0.8rem',
                                                border: '1px solid var(--glass-border)',
                                                borderTop: '3px solid #f59e0b',
                                                position: 'relative',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '0.55rem',
                                                minWidth: 0
                                            }}
                                            onMouseEnter={() => !isMobile && setHoveredCard('procurement')}
                                            onMouseLeave={() => !isMobile && setHoveredCard(null)}
                                            onClick={() => isMobile && toggleHoverCard('procurement')}
                                        >
                                            {hoveredCard === 'procurement' && materialStats.procurementDetails?.length > 0 &&
                                                renderHoverList('Procurement Breakdown', materialStats.procurementDetails, () => '#f59e0b')
                                            }
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                                                <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.35px', color: '#f59e0b' }}>
                                                    2. Raw Purchased
                                                </span>
                                                <span
                                                    title={`Total Raw Pool = ${fmtKg(rawOS)} kg Raw OS + ${fmtKg(materialStats.procurement)} kg Fresh Purchased`}
                                                    style={{ fontSize: '0.67rem', color: 'var(--text-secondary)' }}
                                                >
                                                    Pool: {fmtKg(totalRawSupply)} kg
                                                </span>
                                            </div>
                                            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#f59e0b', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                                                {fmtKg(materialStats.procurement)} <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>kg</span>
                                            </div>
                                            <div style={{ flex: 1 }}>
                                                {renderInlineTop2(materialStats.procurementDetails, '#f59e0b')}
                                            </div>
                                            <div
                                                title={`Raw Material Balance: ${fmtKg(rawUsedInProd)} kg used in production (${rawConsumedPct.toFixed(1)}%) out of ${fmtKg(totalRawSupply)} kg total raw pool → ${fmtKg(estRawLeft)} kg raw left`}
                                                style={{ marginTop: 'auto', paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}
                                            >
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.35rem', fontSize: '0.69rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                                                    <span>Used: <strong style={{ color: 'var(--text-primary)' }}>{fmtKg(rawUsedInProd)} kg</strong> ({rawConsumedPct.toFixed(1)}%)</span>
                                                    <strong style={{ color: estRawLeft < 0 ? '#f43f5e' : '#fbbf24', whiteSpace: 'nowrap' }}>
                                                        Left: {fmtKg(estRawLeft)} kg
                                                    </strong>
                                                </div>
                                                <div style={{ height: '3px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                                                    <div style={{ width: `${Math.min(100, Math.max(0, rawConsumedPct))}%`, height: '100%', background: rawConsumedPct > 100 ? '#f43f5e' : '#f59e0b', borderRadius: '999px' }} />
                                                </div>
                                            </div>
                                        </div>

                                        {arrowEl}

                                        {/* STAGE 3: Production (Input → Output + Net Finished Pool) */}
                                        <div
                                            style={{
                                                background: 'rgba(59, 130, 246, 0.05)',
                                                padding: '0.85rem',
                                                borderRadius: '0.8rem',
                                                border: '1px solid var(--glass-border)',
                                                borderTop: '3px solid #3b82f6',
                                                position: 'relative',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '0.55rem',
                                                minWidth: 0
                                            }}
                                            onMouseEnter={() => !isMobile && setHoveredCard('production')}
                                            onMouseLeave={() => !isMobile && setHoveredCard(null)}
                                            onClick={() => isMobile && toggleHoverCard('production')}
                                        >
                                            {hoveredCard === 'production' && materialStats.productionDetails?.length > 0 &&
                                                renderHoverList('Production Output Breakdown', materialStats.productionDetails, () => '#3b82f6')
                                            }
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                                                <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.35px', color: '#60a5fa' }}>
                                                    3. Production
                                                </span>
                                                <span
                                                    title={`Total Production Input: ${prodInputFormula}`}
                                                    style={{ fontSize: '0.67rem', color: 'var(--text-secondary)' }}
                                                >
                                                    In: {fmtKg(materialStats.productionInput)} kg
                                                </span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#60a5fa', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                                                    {fmtKg(materialStats.production)} <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>kg</span>
                                                </div>
                                                {materialStats.productionInput > 0 && (
                                                    <span style={{ fontSize: '0.69rem', fontWeight: 700, color: yieldColor }}>
                                                        {yieldPct.toFixed(1)}% yield
                                                    </span>
                                                )}
                                            </div>
                                            <div style={{ flex: 1 }}>
                                                {renderInlineTop2(materialStats.productionDetails, '#60a5fa')}
                                            </div>
                                            <div
                                                title={finishedPoolFormula}
                                                style={{ marginTop: 'auto', paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.35rem', fontSize: '0.69rem', color: 'var(--text-secondary)' }}
                                            >
                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {unusedProcOS > 0
                                                        ? `Net Finished (+${fmtKg(unusedProcOS)} OS)`
                                                        : procReusedInProd > 0
                                                            ? `Net Finished (−${fmtKg(procReusedInProd)} re-used)`
                                                            : 'Net Finished Pool'}
                                                </span>
                                                <strong style={{ color: '#a78bfa', whiteSpace: 'nowrap' }}>{fmtKg(totalAvailFinished)} kg</strong>
                                            </div>
                                        </div>

                                        {arrowEl}

                                        {/* STAGE 4: Sales Dispatched & Finished Stock Left */}
                                        <div
                                            style={{
                                                background: 'rgba(16, 185, 129, 0.05)',
                                                padding: '0.85rem',
                                                borderRadius: '0.8rem',
                                                border: '1px solid var(--glass-border)',
                                                borderTop: '3px solid #10b981',
                                                position: 'relative',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '0.55rem',
                                                minWidth: 0
                                            }}
                                            onMouseEnter={() => !isMobile && setHoveredCard('sales')}
                                            onMouseLeave={() => !isMobile && setHoveredCard(null)}
                                            onClick={() => isMobile && toggleHoverCard('sales')}
                                        >
                                            {hoveredCard === 'sales' && materialStats.salesDetails?.length > 0 &&
                                                renderHoverList(
                                                    'Sales Volume Breakdown',
                                                    materialStats.salesDetails,
                                                    (it) => {
                                                        const u = (it.name || '').toUpperCase();
                                                        return (u.includes('PASTE') || u.includes('PEELED') || u.includes('PROCESSED')) ? '#f472b6' : '#22d3ee';
                                                    }
                                                )
                                            }
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                                                <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.35px', color: '#34d399' }}>
                                                    4. Sales Volume
                                                </span>
                                                <span style={{ fontSize: '0.67rem', color: 'var(--text-secondary)' }}>Dispatched</span>
                                            </div>
                                            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#34d399', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                                                {fmtKg(materialStats.sales, 2)} <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>kg</span>
                                            </div>
                                            <div style={{ flex: 1 }}>
                                                {renderInlineTop2(materialStats.salesDetails, '#34d399')}
                                            </div>
                                            <div
                                                title={`Finished Goods Balance: ${fmtKg(materialStats.sales, 2)} kg sold (${sellThroughPct.toFixed(1)}%) out of ${fmtKg(totalAvailFinished)} kg net finished pool → ${fmtKg(estFinishedLeft)} kg left`}
                                                style={{ marginTop: 'auto', paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}
                                            >
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.35rem', fontSize: '0.69rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                                                    <span>Sold: <strong style={{ color: 'var(--text-primary)' }}>{sellThroughPct.toFixed(1)}%</strong></span>
                                                    <strong style={{ color: estFinishedLeft < 0 ? '#f43f5e' : '#34d399', whiteSpace: 'nowrap' }}>
                                                        Left: {fmtKg(estFinishedLeft)} kg
                                                    </strong>
                                                </div>
                                                <div style={{ height: '3px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                                                    <div style={{ width: `${Math.min(100, Math.max(0, sellThroughPct))}%`, height: '100%', background: estFinishedLeft < 0 ? '#f43f5e' : '#10b981', borderRadius: '999px' }} />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Batch Operations Summary Section */}
                        {(isAdmin || hasPermission('batch.view')) && (
                            <div className="glass-panel" style={{ padding: '1.5rem', marginBottom: '2rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                                    <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        <Layers size={20} color="#a78bfa" />
                                        Batch Operations & Traceability Summary
                                    </h3>
                                    <button 
                                        onClick={() => setActiveTab('batch_management')}
                                        className="btn-primary"
                                        style={{ padding: '0.4rem 1rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                                    >
                                        Open Batch ERP <ChevronRight size={14} />
                                    </button>
                                </div>

                                <div className="responsive-grid-4" style={{ marginBottom: '1.5rem' }}>
                                    <div style={{ background: 'var(--glass-highlight)', padding: '1rem', borderRadius: '1rem', border: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>In Production</span>
                                        <strong style={{ fontSize: '1.5rem', color: '#60a5fa' }}>{batchSummary.inProduction}</strong>
                                    </div>
                                    <div style={{ background: 'var(--glass-highlight)', padding: '1rem', borderRadius: '1rem', border: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>QC Clearance Pending</span>
                                        <strong style={{ fontSize: '1.5rem', color: '#fbbf24' }}>{batchSummary.pendingQc}</strong>
                                    </div>
                                    <div style={{ background: 'var(--glass-highlight)', padding: '1rem', borderRadius: '1rem', border: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Released Batches</span>
                                        <strong style={{ fontSize: '1.5rem', color: '#34d399' }}>{batchSummary.releasedCount}</strong>
                                    </div>
                                    <div style={{ background: 'var(--glass-highlight)', padding: '1rem', borderRadius: '1rem', border: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Average Yield %</span>
                                        <strong style={{ fontSize: '1.5rem', color: '#a78bfa' }}>{batchSummary.avgYield ? `${batchSummary.avgYield.toFixed(1)}%` : 'N/A'}</strong>
                                    </div>
                                </div>

                                <div>
                                    <h4 style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.75rem' }}>Active Manufacturing Batches</h4>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                        {batchSummary.recentBatches.length === 0 ? (
                                            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', padding: '1rem 0' }}>No active batches registered. Click "Open Batch ERP" to generate one.</div>
                                        ) : (
                                            batchSummary.recentBatches.map(b => (
                                                <div key={b.id} style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', background: 'rgba(255,255,255,0.02)', padding: '0.6rem 1rem', borderRadius: '0.5rem', border: '1px solid var(--glass-border)', fontSize: '0.825rem', gap: isMobile ? '0.5rem' : '1rem' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                                        <strong style={{ color: 'var(--text-primary)' }}>{b.batch_number}</strong>
                                                        <span style={{ color: 'var(--text-secondary)' }}>Product: {b.product_code}</span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{new Date(b.manufacturing_date).toLocaleDateString()}</span>
                                                        <span style={{
                                                            fontSize: '0.7rem', fontWeight: 600, padding: '0.15rem 0.5rem', borderRadius: '1rem',
                                                            background: b.quality_status === 'Passed' ? 'rgba(16, 185, 129, 0.1)' : (b.quality_status === 'Rejected' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(245, 158, 11, 0.1)'),
                                                            color: b.quality_status === 'Passed' ? '#10b981' : (b.quality_status === 'Rejected' ? '#ef4444' : '#f59e0b')
                                                        }}>
                                                            {b.quality_status}
                                                        </span>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        <Charts
                            transactions={filteredTransactions}
                            allTransactions={data.transactions}
                            discounts={filteredDiscounts}
                            allDiscounts={invoiceDiscounts}
                            selectedMonth={selectedMonth}
                            selectedYear={selectedYear}
                            targetMargin={parseFloat(alertSettings.alert_net_margin_threshold) || 15}
                        />
                    </>
                )
            }

            {
                activeTab === 'sales' && (
                    <div className="glass-panel" style={{ padding: '1.5rem' }}>
                        <div style={{ 
                            display: 'flex', 
                            flexDirection: isMobile ? 'column' : 'row',
                            alignItems: isMobile ? 'flex-start' : 'center',
                            gap: isMobile ? '1rem' : '0',
                            justifyContent: 'space-between', 
                            marginBottom: '1.5rem' 
                        }}>
                            <h3 style={{ margin: 0 }}>Sales Transactions</h3>
                            <div className="touch-scroll-row" style={{ 
                                display: 'flex', 
                                gap: '0.5rem', 
                                background: 'var(--glass-highlight)', 
                                padding: '0.25rem', 
                                borderRadius: '0.5rem',
                                maxWidth: '100%',
                                overflowX: 'auto',
                                WebkitOverflowScrolling: 'touch'
                            }}>
                                <button
                                    onClick={() => setSalesViewMode('summary')}
                                    style={{
                                        background: (salesViewMode === 'summary' || salesViewMode === 'daily') ? 'var(--glass-border)' : 'transparent',
                                        border: 'none',
                                        color: (salesViewMode === 'summary' || salesViewMode === 'daily') ? 'white' : 'var(--text-secondary)',
                                        padding: '0.5rem 1rem', borderRadius: '0.25rem',
                                        cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, transition: 'all 0.2s'
                                    }}
                                >
                                    <BarChart2 size={14} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                                    Daily
                                </button>
                                <button
                                    onClick={() => setSalesViewMode('item')}
                                    style={{
                                        background: salesViewMode === 'item' ? 'var(--glass-border)' : 'transparent',
                                        border: 'none',
                                        color: salesViewMode === 'item' ? 'white' : 'var(--text-secondary)',
                                        padding: '0.5rem 1rem', borderRadius: '0.25rem',
                                        cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, transition: 'all 0.2s'
                                    }}
                                >
                                    <Package size={14} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                                    Item Wise
                                </button>
                                <button
                                    onClick={() => setSalesViewMode('invoices')}
                                    style={{
                                        background: salesViewMode === 'invoices' ? 'var(--glass-border)' : 'transparent',
                                        border: 'none',
                                        color: salesViewMode === 'invoices' ? 'white' : 'var(--text-secondary)',
                                        padding: '0.5rem 1rem', borderRadius: '0.25rem',
                                        cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, transition: 'all 0.2s'
                                    }}
                                >
                                    <List size={14} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                                    Invoices
                                </button>
                                <button
                                    onClick={() => setSalesViewMode('returns')}
                                    style={{
                                        background: salesViewMode === 'returns' ? 'var(--glass-border)' : 'transparent',
                                        border: 'none',
                                        color: salesViewMode === 'returns' ? 'white' : 'var(--text-secondary)',
                                        padding: '0.5rem 1rem', borderRadius: '0.25rem',
                                        cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, transition: 'all 0.2s'
                                    }}
                                >
                                    <TrendingDown size={14} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                                    Returns
                                </button>
                                <button
                                    onClick={() => setSalesViewMode('discounts')}
                                    style={{
                                        background: salesViewMode === 'discounts' ? 'var(--glass-border)' : 'transparent',
                                        border: 'none',
                                        color: salesViewMode === 'discounts' ? 'white' : 'var(--text-secondary)',
                                        padding: '0.5rem 1rem', borderRadius: '0.25rem',
                                        cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, transition: 'all 0.2s'
                                    }}
                                >
                                    <Tag size={14} style={{ marginRight: '0.5rem', verticalAlign: 'text-bottom' }} />
                                    Discounts
                                </button>
                            </div>
                        </div>


                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
                            {/* [NEW] Today's Sales Card */}
                            <Card
                                title="Today's Total Sales"
                                value={todaySales}
                                icon={TrendingUp}
                                color="16, 185, 129"
                                type="sales"
                                subtext={new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                            />

                            <Card 
                                title="Total Sales (Net)" 
                                value={salesRevenue} 
                                icon={IndianRupee} 
                                color="16, 185, 129" 
                                type="sales" 
                                subtext={serviceRevenue > 0 ? `Includes ${formatCurrency(serviceRevenue)} from Charges` : undefined}
                            />

                            <Card title="Total Sales Returns" value={totalReturns} icon={TrendingDown} color="239, 68, 68" type="return" />

                            <Card title="Total Discounts" value={totalDiscounts} icon={Tag} color="234, 179, 8" type="expense" />

                            {/* Merged Avg Order + Daily Avg Sales */}
                            {(() => {
                                // Calculate Days
                                let days = 30; // Default
                                if (selectedMonth !== 'Overall') {
                                    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                                    const [mStr, yStr] = selectedMonth.split(' ');
                                    const mIdx = monthNames.indexOf(mStr);
                                    const y = parseInt(yStr);
                                    // Get days in month
                                    const daysInMonth = new Date(y, mIdx + 1, 0).getDate();

                                    // If current month, use days passed?
                                    const now = new Date();
                                    if (now.getFullYear() === y && now.getMonth() === mIdx) {
                                        days = now.getDate();
                                    } else {
                                        days = daysInMonth;
                                    }
                                } else {
                                    // Overall: Crude approximation or sum of all days in available data?
                                    // For now, let's just use 365 or not show it.
                                    // Actually user likely wants it for monthly view.
                                    days = 1; // Avoid division by zero
                                }

                                const dailyAvg = salesRevenue / (days || 1);

                                return (
                                    <Card
                                        title="Daily Average Sales"
                                        value={dailyAvg}
                                        subtext={"Avg Order Value: " + formatCurrency(avgOrderValue)}
                                        icon={BarChart2}
                                        color="59, 130, 246"
                                    />
                                );
                            })()}

                            {/* Merged Invoice Count + Per-Prefix Range */}
                            {(() => {
                                const { series } = analyzeInvoiceSequences(salesTransactions);
                                const rangeText = series.length > 0
                                    ? series.map(s => s.rangeLabel).join(' | ')
                                    : '-';

                                return (
                                    <Card
                                        title="Total Invoices"
                                        value={salesCount}
                                        subtext={series.length > 1 ? rangeText : `Range: ${rangeText}`}
                                        icon={List}
                                        color="245, 158, 11"
                                        isCurrency={false}
                                    />
                                );
                            })()}
                        </div>


                        {(salesViewMode === 'summary' || salesViewMode === 'item' || salesViewMode === 'daily') && (
                            <SalesSummaryTable
                                transactions={salesViewMode === 'item' ? physicalSalesTransactions : salesTransactions}
                                groupBy={salesViewMode === 'item' ? 'item' : 'date'}
                            />
                        )}

                        {salesViewMode === 'invoices' && (
                            <div className="glass-panel" style={{ padding: '1.5rem', marginTop: '2rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                        <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>All Invoices</h3>
                                        <button 
                                            onClick={() => setShowGapModal(true)}
                                            style={{
                                                background: 'rgba(245, 158, 11, 0.1)',
                                                border: '1px solid rgba(245, 158, 11, 0.25)',
                                                color: '#f59e0b',
                                                padding: '0.35rem 0.75rem',
                                                borderRadius: '0.375rem',
                                                cursor: 'pointer',
                                                fontSize: '0.75rem',
                                                fontWeight: 600,
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.4rem',
                                                transition: 'all 0.2s'
                                            }}
                                            onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(245, 158, 11, 0.18)'}
                                            onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(245, 158, 11, 0.1)'}
                                        >
                                            🔍 Find Gaps
                                        </button>
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
                                        <input 
                                            type="text" 
                                            placeholder="Search invoice or customer..." 
                                            value={invoiceSearch}
                                            onChange={(e) => setInvoiceSearch(e.target.value)}
                                            style={{ padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid var(--glass-border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', minWidth: isMobile ? '0' : '250px', flex: isMobile ? '1 1 180px' : 'none', boxSizing: 'border-box' }}
                                        />
                                        <select 
                                            value={invoiceSort} 
                                            onChange={(e) => setInvoiceSort(e.target.value)}
                                            style={{ padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid var(--glass-border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', cursor: 'pointer', flex: isMobile ? '1 1 120px' : 'none' }}
                                        >
                                            <optgroup label="Date Wise">
                                                <option value="date_desc">Date: Newest First</option>
                                                <option value="date_asc">Date: Oldest First</option>
                                            </optgroup>
                                            <optgroup label="Invoice Wise">
                                                <option value="invoice_asc">Invoice No: Low to High (Ascending)</option>
                                                <option value="invoice_desc">Invoice No: High to Low (Descending)</option>
                                            </optgroup>
                                            <optgroup label="Amount Wise">
                                                <option value="amount_desc">Amount: High to Low</option>
                                                <option value="amount_asc">Amount: Low to High</option>
                                            </optgroup>
                                            <optgroup label="Customer Wise">
                                                <option value="customer_asc">Customer: A to Z</option>
                                                <option value="customer_desc">Customer: Z to A</option>
                                            </optgroup>
                                        </select>
                                    </div>
                                </div>
                                {salesTransactions.length > 0 ? (
                                    <div style={{ overflowX: 'auto', maxHeight: '500px' }}>
                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                                            <thead style={{ position: 'sticky', top: 0, background: 'var(--bg-primary)', zIndex: 10 }}>
                                                <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}>
                                                    <th 
                                                        onClick={() => setInvoiceSort(prev => prev === 'date_desc' ? 'date_asc' : 'date_desc')}
                                                        style={{ textAlign: 'left', padding: '1rem', fontWeight: 500, cursor: 'pointer', userSelect: 'none' }}
                                                        title="Click to sort date wise"
                                                    >
                                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                                            Date
                                                            {invoiceSort === 'date_desc' && <ArrowDown size={14} color="#3b82f6" />}
                                                            {invoiceSort === 'date_asc' && <ArrowUp size={14} color="#3b82f6" />}
                                                            {!invoiceSort.startsWith('date') && <ArrowUpDown size={14} style={{ opacity: 0.35 }} />}
                                                        </div>
                                                    </th>
                                                    <th 
                                                        onClick={() => setInvoiceSort(prev => prev === 'invoice_asc' ? 'invoice_desc' : 'invoice_asc')}
                                                        style={{ textAlign: 'left', padding: '1rem', fontWeight: 500, cursor: 'pointer', userSelect: 'none' }}
                                                        title="Click to sort invoice wise"
                                                    >
                                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                                            Invoice No
                                                            {invoiceSort === 'invoice_asc' && <ArrowUp size={14} color="#3b82f6" />}
                                                            {invoiceSort === 'invoice_desc' && <ArrowDown size={14} color="#3b82f6" />}
                                                            {!invoiceSort.startsWith('invoice') && <ArrowUpDown size={14} style={{ opacity: 0.35 }} />}
                                                        </div>
                                                    </th>
                                                    <th 
                                                        onClick={() => setInvoiceSort(prev => prev === 'customer_asc' ? 'customer_desc' : 'customer_asc')}
                                                        style={{ textAlign: 'left', padding: '1rem', fontWeight: 500, cursor: 'pointer', userSelect: 'none' }}
                                                        title="Click to sort customer wise"
                                                    >
                                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                                            Customer
                                                            {invoiceSort === 'customer_asc' && <ArrowUp size={14} color="#3b82f6" />}
                                                            {invoiceSort === 'customer_desc' && <ArrowDown size={14} color="#3b82f6" />}
                                                            {!invoiceSort.startsWith('customer') && <ArrowUpDown size={14} style={{ opacity: 0.35 }} />}
                                                        </div>
                                                    </th>
                                                    <th 
                                                        onClick={() => setInvoiceSort(prev => prev === 'amount_desc' ? 'amount_asc' : 'amount_desc')}
                                                        style={{ textAlign: 'right', padding: '1rem', fontWeight: 500, cursor: 'pointer', userSelect: 'none' }}
                                                        title="Click to sort amount wise"
                                                    >
                                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'flex-end', width: '100%' }}>
                                                            Total Amount
                                                            {invoiceSort === 'amount_desc' && <ArrowDown size={14} color="#3b82f6" />}
                                                            {invoiceSort === 'amount_asc' && <ArrowUp size={14} color="#3b82f6" />}
                                                            {!invoiceSort.startsWith('amount') && <ArrowUpDown size={14} style={{ opacity: 0.35 }} />}
                                                        </div>
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {(() => {
                                                    const uniqueInvoices = new Map();
                                                    salesTransactions.forEach(t => {
                                                        if(!t.invoiceNo) return;
                                                        const key = String(t.invoiceNo).trim().toUpperCase();
                                                        if (!uniqueInvoices.has(key)) {
                                                            uniqueInvoices.set(key, {
                                                                invoiceNo: key,
                                                                parsedDate: t.parsedDate,
                                                                customerName: t.customerName,
                                                                parsedAmount: 0
                                                            });
                                                        }
                                                        uniqueInvoices.get(key).parsedAmount += (t.parsedAmount || 0);
                                                    });
                                                    
                                                    return Array.from(uniqueInvoices.values()).filter(inv => {
                                                        if(!invoiceSearch) return true;
                                                        const s = invoiceSearch.toLowerCase();
                                                        return (inv.invoiceNo || '').toLowerCase().includes(s) || (inv.customerName || '').toLowerCase().includes(s);
                                                    }).sort((a,b) => {
                                                        const parseInvoiceNum = (inv) => {
                                                            const match = String(inv || '').match(/(\d+)/);
                                                            return match ? parseInt(match[1], 10) : null;
                                                        };
                                                        const compareInvoicesNatural = (aInv, bInv, isAsc = true) => {
                                                            const numA = parseInvoiceNum(aInv);
                                                            const numB = parseInvoiceNum(bInv);
                                                            if (numA !== null && numB !== null && numA !== numB) {
                                                                return isAsc ? numA - numB : numB - numA;
                                                            }
                                                            return isAsc
                                                                ? String(aInv || '').localeCompare(String(bInv || ''), undefined, { numeric: true, sensitivity: 'base' })
                                                                : String(bInv || '').localeCompare(String(aInv || ''), undefined, { numeric: true, sensitivity: 'base' });
                                                        };

                                                        if (invoiceSort === 'date_desc') {
                                                            const dDiff = new Date(b.parsedDate) - new Date(a.parsedDate);
                                                            if (dDiff !== 0) return dDiff;
                                                            return compareInvoicesNatural(a.invoiceNo, b.invoiceNo, false);
                                                        }
                                                        if (invoiceSort === 'date_asc') {
                                                            const dDiff = new Date(a.parsedDate) - new Date(b.parsedDate);
                                                            if (dDiff !== 0) return dDiff;
                                                            return compareInvoicesNatural(a.invoiceNo, b.invoiceNo, true);
                                                        }
                                                        if (invoiceSort === 'invoice_asc') {
                                                            return compareInvoicesNatural(a.invoiceNo, b.invoiceNo, true);
                                                        }
                                                        if (invoiceSort === 'invoice_desc') {
                                                            return compareInvoicesNatural(a.invoiceNo, b.invoiceNo, false);
                                                        }
                                                        if (invoiceSort === 'amount_desc') return b.parsedAmount - a.parsedAmount;
                                                        if (invoiceSort === 'amount_asc') return a.parsedAmount - b.parsedAmount;
                                                        if (invoiceSort === 'customer_asc') return String(a.customerName || '').localeCompare(String(b.customerName || ''));
                                                        if (invoiceSort === 'customer_desc') return String(b.customerName || '').localeCompare(String(a.customerName || ''));
                                                        return 0;
                                                    }).map((inv, i) => {
                                                        const originalTxns = (data.transactions || []).filter(t => 
                                                            String(t.invoiceNo || '').trim().toUpperCase() === inv.invoiceNo &&
                                                            t.parsedType !== 'Sales Return' &&
                                                            t.parsedType !== 'Invoice Total'
                                                        );
                                                        return (
                                                            <tr key={i} style={{ borderBottom: '1px solid var(--glass-border)' }}>
                                                                <td style={{ padding: '1rem', color: 'var(--text-secondary)' }}>{inv.parsedDate}</td>
                                                                <td 
                                                                    style={{ padding: '1rem', fontWeight: 600, color: '#3b82f6', cursor: 'pointer', textDecoration: 'underline' }}
                                                                    onClick={() => setSelectedInvoiceDetails({ invoiceNo: inv.invoiceNo, amount: inv.parsedAmount, items: originalTxns, isReturn: false })}
                                                                    title="Click to view details"
                                                                >{inv.invoiceNo}</td>
                                                                <td style={{ padding: '1rem', color: 'var(--text-primary)' }}>{inv.customerName ? String(inv.customerName).toUpperCase() : '-'}</td>
                                                                <td style={{ padding: '1rem', textAlign: 'right', color: 'var(--success)', fontWeight: 600 }}>
                                                                    {formatCurrency(inv.parsedAmount)}
                                                                </td>
                                                            </tr>
                                                        );
                                                    });
                                                })()}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                        No invoices found for this period.
                                    </div>
                                )}
                            </div>
                        )}

                        {salesViewMode === 'returns' && (
                            <div className="glass-panel" style={{ padding: '1.5rem' }}>
                                <h3 style={{ marginBottom: '1rem', color: 'var(--text-primary)' }}>Detailed Sales Returns</h3>
                                {salesReturns.length > 0 ? (
                                    <div style={{ overflowX: 'auto' }}>
                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                                            <thead>
                                                <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}>
                                                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Date</th>
                                                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Invoice No</th>
                                                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Customer</th>
                                                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Returned Item</th>
                                                    <th style={{ textAlign: 'right', padding: '0.75rem' }}>Amount Returned</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {salesReturns.map((ret, i) => {
                                                    // Map to original item by doing lookback
                                                    const originalTxns = (data.transactions || []).filter(t => 
                                                        String(t.invoiceNo || '').trim().toUpperCase() === String(ret.invoiceNo || '').trim().toUpperCase() &&
                                                        t.parsedType !== 'Sales Return' &&
                                                        t.parsedType !== 'Invoice Total'
                                                    );
                                                    const resolvedItem = originalTxns.length === 1 
                                                        ? originalTxns[0].originalDesc 
                                                        : (originalTxns.length > 1 ? 'Multiple Items / Partial' : 'Unknown Item');
                                                    
                                                    return (
                                                        <tr key={i} style={{ borderBottom: '1px solid var(--glass-border)' }}>
                                                            <td style={{ padding: '0.75rem' }}>{ret.parsedDate}</td>
                                                            <td 
                                                                style={{ padding: '0.75rem', fontWeight: 500, color: '#3b82f6', cursor: 'pointer', textDecoration: 'underline' }}
                                                                onClick={() => setSelectedInvoiceDetails({ invoiceNo: ret.invoiceNo, amount: ret.parsedAmount, items: originalTxns, isReturn: true })}
                                                                title="Click to view original invoice items"
                                                            >{ret.invoiceNo}</td>
                                                            <td style={{ padding: '0.75rem' }}>{ret.customerName ? String(ret.customerName).toUpperCase() : '-'}</td>
                                                            <td style={{ padding: '0.75rem' }}>{resolvedItem}</td>
                                                            <td style={{ padding: '0.75rem', textAlign: 'right', color: '#ef4444', fontWeight: 500 }}>
                                                                {formatCurrency(ret.parsedAmount)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                        No sales returns found for this period.
                                    </div>
                                )}
                            </div>
                        )}

                        {salesViewMode === 'discounts' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                                <div className="glass-panel" style={{ padding: '1.5rem', border: '1px solid var(--glass-border)' }}>
                                    <h3 style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
                                        <Tag size={18} color="#eab308" />
                                        Apply Invoice Discount
                                    </h3>
                                    <form onSubmit={async (e) => {
                                        e.preventDefault();
                                        if(!discountForm.invoice_no || !discountForm.discount_amount) return;
                                        const discountMonth = isoDateToMonthYear(discountForm.discount_date);
                                        if (discountMonth && closedMonths.includes(discountMonth)) {
                                            if (!isAdmin) {
                                                alert(`${discountMonth} is CLOSED. Only an Administrator can add invoice discounts in a closed month.`);
                                                return;
                                            }
                                            if (!window.confirm(`${discountMonth} is CLOSED & FROZEN.\n\nAdding this invoice discount as Admin will be recorded in the Monthly Closing Audit Log. Continue?`)) {
                                                return;
                                            }
                                        }
                                        setDiscountLoading(true);
                                        const newDiscount = {
                                            invoice_no: discountForm.invoice_no,
                                            discount_amount: parseFloat(discountForm.discount_amount),
                                            discount_date: discountForm.discount_date,
                                            remarks: discountForm.remarks
                                        };
                                        const { data: newRow, error } = await supabase.from('invoice_discounts').insert([newDiscount]).select('*');
                                        if(!error && newRow && newRow.length > 0) {
                                            setInvoiceDiscounts(prev => [newRow[0], ...prev]);
                                            setDiscountForm({ invoice_no: '', discount_amount: '', discount_date: new Date().toISOString().split('T')[0], remarks: '' });
                                        } else {
                                            alert("Failed to save discount: " + error.message);
                                        }
                                        setDiscountLoading(false);
                                    }} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'end' }}>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Invoice No *</label>
                                            <input type="text" required value={discountForm.invoice_no} onChange={(e) => setDiscountForm({...discountForm, invoice_no: e.target.value})} style={{ width: '100%', padding: '0.75rem', background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', borderRadius: '0.5rem' }} placeholder="e.g. INV-100" />
                                            {discountForm.invoice_no && (
                                                <div style={{ fontSize: '0.75rem', marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                                    {matchedInvoiceData ? (
                                                        <>
                                                            <div style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 500 }}>
                                                                <Check size={14} />
                                                                Customer: {matchedInvoiceData.customerName}
                                                            </div>
                                                            {String(matchedInvoiceData.fullInvoiceNo).toUpperCase() !== String(discountForm.invoice_no).trim().toUpperCase() && (
                                                                <div 
                                                                    onClick={() => setDiscountForm({...discountForm, invoice_no: matchedInvoiceData.fullInvoiceNo})}
                                                                    style={{ color: '#3b82f6', cursor: 'pointer', textDecoration: 'underline', fontStyle: 'italic', display: 'inline-block' }}
                                                                    title="Click to use full invoice number"
                                                                >
                                                                    Apply full number: {matchedInvoiceData.fullInvoiceNo}
                                                                </div>
                                                            )}
                                                        </>
                                                    ) : (
                                                        <div style={{ color: 'var(--text-secondary)', opacity: 0.8 }}>Customer not found</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Discount Amount (₹) *</label>
                                            <input type="number" required min="0" step="0.01" value={discountForm.discount_amount} onChange={(e) => setDiscountForm({...discountForm, discount_amount: e.target.value})} style={{ width: '100%', padding: '0.75rem', background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', borderRadius: '0.5rem' }} placeholder="0.00" />
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Date</label>
                                            <input type="date" required value={discountForm.discount_date} onChange={(e) => setDiscountForm({...discountForm, discount_date: e.target.value})} style={{ width: '100%', padding: '0.75rem', background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', borderRadius: '0.5rem' }} />
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Remarks (Optional)</label>
                                            <input type="text" value={discountForm.remarks} onChange={(e) => setDiscountForm({...discountForm, remarks: e.target.value})} style={{ width: '100%', padding: '0.75rem', background: 'var(--bg-primary)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', borderRadius: '0.5rem' }} placeholder="Reason for discount" />
                                        </div>
                                        <button type="submit" disabled={discountLoading} style={{ background: '#eab308', color: '#111827', border: 'none', padding: '0.75rem', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer', height: '42px' }}>
                                            {discountLoading ? 'Applying...' : 'Apply Discount'}
                                        </button>
                                    </form>
                                </div>

                                <div className="glass-panel" style={{ padding: '1.5rem' }}>
                                    <h3 style={{ marginBottom: '1rem', color: 'var(--text-primary)' }}>Applied Discounts (Active Period)</h3>
                                    {filteredDiscounts.length > 0 ? (
                                        <div style={{ overflowX: 'auto' }}>
                                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                                                <thead>
                                                    <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}>
                                                        <th style={{ textAlign: 'left', padding: '0.75rem' }}>Date</th>
                                                        <th style={{ textAlign: 'left', padding: '0.75rem' }}>Invoice No</th>
                                                        <th style={{ textAlign: 'left', padding: '0.75rem' }}>Customer</th>
                                                        <th style={{ textAlign: 'right', padding: '0.75rem' }}>Discount Amount</th>
                                                        <th style={{ textAlign: 'left', padding: '0.75rem' }}>Remarks</th>
                                                        <th style={{ textAlign: 'right', padding: '0.75rem' }}>Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {filteredDiscounts.map((d, i) => {
                                                        const invNoMatch = String(d.invoice_no).trim().toUpperCase();
                                                        const pastTxns = (data.transactions || []).filter(t => 
                                                            String(t.invoiceNo || '').trim().toUpperCase() === invNoMatch &&
                                                            t.parsedType !== 'Sales Return' && t.parsedType !== 'Invoice Total'
                                                        );
                                                        const custFound = pastTxns.find(t => t.customerName);
                                                        const resolvedCust = custFound ? String(custFound.customerName).toUpperCase() : '-';
                                                        return (
                                                        <tr key={i} style={{ borderBottom: '1px solid var(--glass-border)' }}>
                                                            <td style={{ padding: '0.75rem' }}>{d.discount_date}</td>
                                                            <td style={{ padding: '0.75rem', fontWeight: 500, color: '#3b82f6' }}>{d.invoice_no}</td>
                                                            <td style={{ padding: '0.75rem' }}>{resolvedCust}</td>
                                                            <td style={{ padding: '0.75rem', textAlign: 'right', color: '#eab308', fontWeight: 500 }}>
                                                                {formatCurrency(d.discount_amount)}
                                                            </td>
                                                            <td style={{ padding: '0.75rem', color: 'var(--text-secondary)' }}>{d.remarks || '-'}</td>
                                                            <td style={{ padding: '0.75rem', textAlign: 'right' }}>
                                                                <button onClick={async () => {
                                                                    const discMonth = isoDateToMonthYear(d.discount_date);
                                                                    if (discMonth && closedMonths.includes(discMonth)) {
                                                                        if (!isAdmin) {
                                                                            alert(`${discMonth} is CLOSED. Only an Administrator can remove discounts from a closed month.`);
                                                                            return;
                                                                        }
                                                                        if (!window.confirm(`${discMonth} is CLOSED & FROZEN.\n\nRemoving this discount as Admin will be recorded in the Monthly Closing Audit Log. Continue?`)) {
                                                                            return;
                                                                        }
                                                                    } else if (!window.confirm('Remove this discount?')) {
                                                                        return;
                                                                    }
                                                                    const { error } = await supabase.from('invoice_discounts').delete().eq('id', d.id);
                                                                    if (!error) {
                                                                        setInvoiceDiscounts(prev => prev.filter(item => item.id !== d.id));
                                                                    } else {
                                                                        alert('Failed to remove discount: ' + error.message);
                                                                    }
                                                                }} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', textDecoration: 'underline' }}>Remove</button>
                                                            </td>
                                                        </tr>
                                                    );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                            No discounts applied for this period.
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                    </div>
                )
            }

            {
                activeTab === 'expenses' && (
                    <div className="animate-fade-in responsive-sidebar-layout">
                        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0, maxWidth: '100%' }}>
                            <div style={{ 
                                display: 'flex', 
                                flexDirection: isMobile ? 'column' : 'row', 
                                alignItems: isMobile ? 'stretch' : 'center', 
                                justifyContent: 'space-between', 
                                gap: isMobile ? '0.75rem' : '1rem', 
                                marginBottom: '1rem' 
                            }}>
                                <h2 style={{ margin: 0 }}>Expense Records</h2>
                                <div style={{ position: 'relative', width: isMobile ? '100%' : 'auto' }}>
                                    <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                                    <input
                                        type="text"
                                        placeholder="Filter expenses..."
                                        value={expenseSearch}
                                        onChange={(e) => setExpenseSearch(e.target.value)}
                                        style={{
                                            background: 'var(--glass-highlight)',
                                            border: '1px solid var(--glass-border)',
                                            padding: '0.5rem 0.5rem 0.5rem 2.5rem',
                                            borderRadius: '0.5rem',
                                            color: 'var(--text-primary)',
                                            outline: 'none',
                                            width: isMobile ? '100%' : '250px',
                                            boxSizing: 'border-box'
                                        }}
                                    />
                                </div>
                            </div>

                            {/* Total Outflow & Distribution Chart [MOVED UP] */}
                            <div style={{ 
                                display: 'flex', 
                                flexDirection: isMobile ? 'column' : 'row',
                                gap: '1.5rem', 
                                marginBottom: '1.5rem',
                                width: '100%',
                                boxSizing: 'border-box'
                            }}>
                                {/* Left: Total Summary */}
                                <div style={{
                                    flex: isMobile ? '1 1 100%' : '1 1 300px',
                                    width: '100%',
                                    maxWidth: '100%',
                                    boxSizing: 'border-box',
                                    minWidth: 0,
                                    background: 'var(--glass-highlight)',
                                    padding: isMobile ? '1.25rem' : '2rem',
                                    borderRadius: '1rem',
                                    border: '1px solid var(--danger)',
                                    boxShadow: '0 4px 6px -2px rgba(239, 68, 68, 0.05)',
                                    display: 'flex', flexDirection: 'column', justifyContent: 'center'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                                        <div>
                                            <div style={{ color: 'var(--danger)', fontSize: '1.125rem', fontWeight: 600, marginBottom: '0.25rem' }}>Total Outflow</div>
                                            <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Aggregated Expenses</div>
                                        </div>
                                        <div style={{ background: 'rgba(239, 68, 68, 0.2)', padding: '0.5rem', borderRadius: '0.5rem' }}>
                                            <IndianRupee size={24} color="#ef4444" />
                                        </div>
                                    </div>
                                    <div style={{ fontSize: isMobile ? '1.75rem' : '2.5rem', fontWeight: 'bold', color: 'var(--danger)', lineHeight: 1.1, wordBreak: 'break-word' }}>{formatCurrency(grandTotalExpenses)}</div>
                                    <div style={{ marginTop: '0.5rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                                        {expenseChartData.length} Categories Tracked
                                    </div>
                                    <div style={{
                                        marginTop: '1.5rem',
                                        display: 'grid',
                                        gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                                        width: '100%',
                                        gap: isMobile ? '0.75rem' : '1rem',
                                        borderTop: '1px solid rgba(239, 68, 68, 0.2)',
                                        paddingTop: '1.25rem'
                                    }}>
                                        <div style={{ background: 'rgba(249, 115, 22, 0.05)', padding: '0.75rem', borderRadius: '0.5rem', border: '1px solid rgba(249, 115, 22, 0.2)' }}>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Raw Materials</div>
                                            <div style={{ fontSize: isMobile ? '1.125rem' : '1.25rem', fontWeight: 600, color: '#f97316', wordBreak: 'break-word' }}>{formatCurrency(rawMaterialExpenses)}</div>
                                        </div>
                                        <div style={{ background: 'rgba(168, 85, 247, 0.05)', padding: '0.75rem', borderRadius: '0.5rem', border: '1px solid rgba(168, 85, 247, 0.2)' }}>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>All Other Expenses</div>
                                            <div style={{ fontSize: isMobile ? '1.125rem' : '1.25rem', fontWeight: 600, color: '#a855f7', wordBreak: 'break-word' }}>{formatCurrency(grandTotalExpenses - rawMaterialExpenses)}</div>
                                        </div>
                                    </div>
                                </div>

                                {/* Right: Distribution Chart */}
                                <div style={{
                                    flex: isMobile ? '1 1 100%' : '1 1 300px',
                                    width: '100%',
                                    maxWidth: '100%',
                                    boxSizing: 'border-box',
                                    minWidth: 0,
                                    background: 'var(--glass-highlight)',
                                    borderRadius: '1rem',
                                    border: '1px solid var(--glass-border)',
                                    height: isMobile ? '300px' : '280px',
                                    minHeight: isMobile ? '300px' : '250px',
                                    position: 'relative',
                                    padding: isMobile ? '0.5rem' : '1rem'
                                }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={expenseChartData}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={isMobile ? 38 : 60}
                                                outerRadius={isMobile ? 62 : 80}
                                                paddingAngle={5}
                                                dataKey="value"
                                                stroke="none"
                                                label={({ cx, x, y, name, percent }) => {
                                                    const displayName = isMobile && name && name.length > 8 ? `${name.slice(0, 7)}…` : name;
                                                    return (
                                                        <text x={x} y={y} fill="var(--text-secondary)" textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central" style={{ fontSize: isMobile ? '9px' : '10px', fontWeight: 500 }}>
                                                            {`${displayName} ${(percent * 100).toFixed(0)}%`}
                                                        </text>
                                                    );
                                                }}
                                                labelLine={{ stroke: 'var(--text-secondary)', strokeWidth: 1 }}
                                            >
                                                {expenseChartData.map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={entry.color} />
                                                ))}
                                            </Pie>
                                            <Tooltip
                                                formatter={(value) => formatCurrency(value)}
                                                contentStyle={{ background: 'rgba(17, 24, 39, 0.9)', border: 'none', borderRadius: '0.5rem', color: 'var(--text-primary)' }}
                                                itemStyle={{ color: 'var(--text-primary)' }}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>
                                    {/* Center Text Overlay */}
                                    <div style={{
                                        position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
                                        textAlign: 'center', pointerEvents: 'none'
                                    }}>
                                        <div style={{ fontSize: isMobile ? '0.7rem' : '0.75rem', color: 'var(--text-secondary)' }}>Expenses</div>
                                        <div style={{ fontWeight: 600, fontSize: isMobile ? '0.8rem' : '0.9rem', color: 'var(--text-primary)' }}>Distribution</div>
                                    </div>
                                </div>
                            </div>

                            {/* Expense Metrics [MOVED DOWN] */}
                            <div className="touch-scroll-row" style={{
                                display: 'flex',
                                flexWrap: 'nowrap',
                                overflowX: 'auto',
                                WebkitOverflowScrolling: 'touch',
                                paddingBottom: '0.5rem',
                                gap: '1rem',
                                marginBottom: '1.5rem',
                                width: '100%',
                                boxSizing: 'border-box'
                            }}>
                                {/* Raw Material & Water Combined Box */}
                                <div
                                    onClick={() => setSelectedExpenseCategory(prev => prev === 'Material' ? null : 'Material')}
                                    style={{
                                        flex: '0 0 auto',
                                        minWidth: isMobile ? '230px' : '260px',
                                        background: selectedExpenseCategory === 'Material' ? 'rgba(249, 115, 22, 0.15)' : 'var(--glass-highlight)',
                                        borderRadius: '0.5rem',
                                        border: `1px solid ${selectedExpenseCategory === 'Material' ? '#f97316' : 'rgba(249, 115, 22, 0.2)'}`,
                                        cursor: 'pointer', transition: 'all 0.2s',
                                        overflow: 'hidden'
                                    }}
                                >
                                    {/* Header */}
                                    <div style={{ padding: '1rem 1rem 0.5rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Raw Materials</div>
                                        <Leaf size={16} color="#f97316" />
                                    </div>

                                    {/* Content Split */}
                                    <div style={{ display: 'flex', borderTop: '1px solid rgba(249, 115, 22, 0.1)' }}>
                                        {/* Core Material */}
                                        <div style={{ flex: 1, padding: '0.75rem 1rem' }}>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Core Material</div>
                                            <div style={{ fontSize: '1.25rem', fontWeight: 'bold', color: '#f97316' }}>
                                                {formatCurrency(rawMaterialExpenses - waterExpenses)}
                                            </div>
                                        </div>

                                        {/* Water (Separator Line) */}
                                        <div style={{ width: '1px', background: 'rgba(249, 115, 22, 0.1)' }}></div>

                                        {/* Water */}
                                        <div style={{ flex: 1, padding: '0.75rem 1rem' }}>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Water</div>
                                            <div style={{ fontSize: '1.25rem', fontWeight: 'bold', color: '#3b82f6' }}>
                                                {formatCurrency(waterExpenses)}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Salary + Manual Salary */}
                                <div
                                    onClick={() => setSelectedExpenseCategory(prev => prev === 'Labour' ? null : 'Labour')}
                                    style={{
                                        flex: '0 0 auto',
                                        minWidth: isMobile ? '160px' : '180px',
                                        background: selectedExpenseCategory === 'Labour' ? 'rgba(59, 130, 246, 0.15)' : 'var(--glass-highlight)',
                                        padding: '1rem', borderRadius: '0.5rem',
                                        border: `1px solid ${selectedExpenseCategory === 'Labour' ? '#3b82f6' : 'rgba(59, 130, 246, 0.2)'}`,
                                        cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Salary & Wages</div>
                                        <Users size={16} color="#3b82f6" />
                                    </div>
                                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#3b82f6' }}>{formatCurrency(finalSalaryExpenses)}</div>
                                    {manualSalaryCalc > 0 && (
                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                                            Includes {formatCurrency(manualSalaryCalc)} Manual
                                        </div>
                                    )}
                                </div>

                                {/* Packaging Materials */}
                                <div
                                    onClick={() => setSelectedExpenseCategory(prev => prev === 'Packaging' ? null : 'Packaging')}
                                    style={{
                                        flex: '0 0 auto',
                                        minWidth: isMobile ? '160px' : '180px',
                                        background: selectedExpenseCategory === 'Packaging' ? 'rgba(236, 72, 153, 0.15)' : 'var(--glass-highlight)',
                                        padding: '1rem', borderRadius: '0.5rem',
                                        border: `1px solid ${selectedExpenseCategory === 'Packaging' ? '#ec4899' : 'rgba(236, 72, 153, 0.2)'}`,
                                        cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Packaging</div>
                                        <Package size={16} color="#ec4899" />
                                    </div>
                                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#ec4899' }}>{formatCurrency(packagingExpenses)}</div>
                                </div>

                                {/* Bills & Rent [NEW] */}
                                <div
                                    onClick={() => setSelectedExpenseCategory(prev => prev === 'Bills' ? null : 'Bills')}
                                    style={{
                                        flex: '0 0 auto',
                                        minWidth: isMobile ? '160px' : '180px',
                                        background: selectedExpenseCategory === 'Bills' ? 'rgba(14, 165, 233, 0.15)' : 'var(--glass-highlight)',
                                        padding: '1rem', borderRadius: '0.5rem',
                                        border: `1px solid ${selectedExpenseCategory === 'Bills' ? '#0ea5e9' : 'rgba(14, 165, 233, 0.2)'}`,
                                        cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Bills & Rent</div>
                                        <Wallet size={16} color="#0ea5e9" />
                                    </div>
                                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#0ea5e9' }}>{formatCurrency(billsAndRentExpenses)}</div>
                                </div>

                                {/* Marketing Expenses [NEW] */}
                                <div
                                    onClick={() => setSelectedExpenseCategory(prev => prev === 'Marketing' ? null : 'Marketing')}
                                    style={{
                                        flex: '0 0 auto',
                                        minWidth: isMobile ? '160px' : '180px',
                                        background: selectedExpenseCategory === 'Marketing' ? 'rgba(234, 179, 8, 0.15)' : 'var(--glass-highlight)',
                                        padding: '1rem', borderRadius: '0.5rem',
                                        border: `1px solid ${selectedExpenseCategory === 'Marketing' ? '#eab308' : 'rgba(234, 179, 8, 0.2)'}`,
                                        cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Marketing</div>
                                        <TrendingUp size={16} color="#eab308" />
                                    </div>
                                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#eab308' }}>{formatCurrency(marketingExpenses)}</div>
                                </div>

                                {/* Other Expenses */}
                                <div
                                    onClick={() => setSelectedExpenseCategory(prev => prev === 'Other' ? null : 'Other')}
                                    style={{
                                        flex: '0 0 auto',
                                        minWidth: isMobile ? '160px' : '180px',
                                        background: selectedExpenseCategory === 'Other' ? 'rgba(168, 85, 247, 0.15)' : 'var(--glass-highlight)',
                                        padding: '1rem', borderRadius: '0.5rem',
                                        border: `1px solid ${selectedExpenseCategory === 'Other' ? '#a855f7' : 'rgba(168, 85, 247, 0.2)'}`,
                                        cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Other Expenses</div>
                                        <Tag size={16} color="#a855f7" />
                                    </div>
                                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#a855f7' }}>{formatCurrency(finalOtherExpenses)}</div>
                                </div>

                            </div>
                            <div className="glass-panel" style={{
                                background: 'var(--glass-highlight)',
                                border: '1px solid var(--glass-border)',
                                borderRadius: '1rem',
                                overflow: 'hidden',
                                display: 'flex', flexDirection: 'column',
                                height: '500px' // Fixed height for scrolling
                            }}>
                                <div style={{
                                    padding: '1rem',
                                    background: 'var(--bg-primary)',
                                    borderBottom: '1px solid var(--glass-border)',
                                    fontWeight: 600,
                                    color: 'var(--text-primary)',
                                    display: 'flex', 
                                    flexDirection: isMobile ? 'column' : 'row',
                                    gap: isMobile ? '0.75rem' : '1rem',
                                    justifyContent: 'space-between',
                                    alignItems: isMobile ? 'stretch' : 'center'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                        <span>Expense Summary (Item Wise)</span>
                                        {selectedExpenseCategory && (
                                            <button
                                                onClick={() => setSelectedExpenseCategory(null)}
                                                style={{
                                                    fontSize: '0.75rem',
                                                    background: 'var(--glass-highlight)',
                                                    border: '1px solid var(--glass-border)',
                                                    padding: '0.25rem 0.5rem',
                                                    borderRadius: '0.25rem',
                                                    color: 'var(--text-primary)',
                                                    cursor: 'pointer',
                                                    display: 'flex', alignItems: 'center', gap: '0.25rem'
                                                }}
                                            >
                                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#fff' }}></span>
                                                Filter: {selectedExpenseCategory} ✕
                                            </button>
                                        )}
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', justifyContent: isMobile ? 'space-between' : 'flex-end', flexWrap: 'wrap' }}>
                                        <div style={{ display: 'flex', gap: '0.25rem', background: 'var(--glass-border)', padding: '0.2rem', borderRadius: '0.5rem' }}>
                                            <button
                                                onClick={() => {
                                                    setExpenseListView('datewise');
                                                    setExpenseSort({ key: 'date', direction: 'desc' });
                                                }}
                                                style={{
                                                    background: expenseListView === 'datewise' ? '#3b82f6' : 'transparent',
                                                    border: 'none', color: expenseListView === 'datewise' ? '#fff' : 'var(--text-secondary)',
                                                    padding: '0.35rem 0.6rem', borderRadius: '0.3rem', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s', fontWeight: 500, minHeight: '36px'
                                                }}
                                            >
                                                Datewise
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setExpenseListView('detailed');
                                                    if (expenseSort.key === 'date') setExpenseSort({ key: 'total', direction: 'desc' });
                                                }}
                                                style={{
                                                    background: expenseListView === 'detailed' ? '#3b82f6' : 'transparent',
                                                    border: 'none', color: expenseListView === 'detailed' ? '#fff' : 'var(--text-secondary)',
                                                    padding: '0.35rem 0.6rem', borderRadius: '0.3rem', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s', fontWeight: 500, minHeight: '36px'
                                                }}
                                            >
                                                Detailed
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setExpenseListView('compact');
                                                    if (expenseSort.key === 'date') setExpenseSort({ key: 'total', direction: 'desc' });
                                                }}
                                                style={{
                                                    background: expenseListView === 'compact' ? '#3b82f6' : 'transparent',
                                                    border: 'none', color: expenseListView === 'compact' ? '#fff' : 'var(--text-secondary)',
                                                    padding: '0.35rem 0.6rem', borderRadius: '0.3rem', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s', fontWeight: 500, minHeight: '36px'
                                                }}
                                            >
                                                Compact
                                            </button>
                                        </div>
                                        <span style={{ fontSize: '0.75rem', background: 'var(--glass-border)', padding: '0.25rem 0.5rem', borderRadius: '0.25rem', color: 'var(--text-secondary)' }}>
                                            {Object.keys(
                                                expenseTransactions.reduce((acc, t) => {
                                                    const k = t.originalDesc || 'Uncategorized';
                                                    acc[k] = 1;
                                                    return acc;
                                                }, {})
                                            ).length} Items
                                        </span>
                                    </div>
                                </div>
                                <div style={{
                                    display: 'grid', 
                                    gridTemplateColumns: expenseListView === 'datewise' 
                                        ? (isMobile ? '75px minmax(0, 1fr) 95px' : '120px minmax(200px, 2fr) 120px') 
                                        : (expenseListView === 'detailed' 
                                            ? (isMobile ? 'minmax(0, 1fr) 110px' : 'minmax(200px, 1.5fr) minmax(130px, 1fr) 100px minmax(140px, 1fr)') 
                                            : (isMobile ? 'minmax(0, 1fr) 45px 90px' : 'minmax(250px, 2fr) 100px 120px')),
                                    padding: '0.75rem',
                                    borderBottom: '1px solid var(--glass-border)',
                                    fontSize: isMobile ? '0.75rem' : '0.875rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase'
                                }}>
                                    {expenseListView === 'datewise' ? (
                                        <>
                                            <div onClick={() => setExpenseSort(p => ({ key: 'date', direction: p.key === 'date' && p.direction === 'desc' ? 'asc' : 'desc' }))} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                                                Date {expenseSort.key === 'date' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                            </div>
                                            <div onClick={() => setExpenseSort(p => ({ key: 'type', direction: p.key === 'type' && p.direction === 'asc' ? 'desc' : 'asc' }))} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                                                Expense Details {expenseSort.key === 'type' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                            </div>
                                            <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setExpenseSort(p => ({ key: 'total', direction: p.key === 'total' && p.direction === 'desc' ? 'asc' : 'desc' }))}>
                                                Amount {expenseSort.key === 'total' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                            </div>
                                        </>
                                    ) : expenseListView === 'detailed' ? (
                                        isMobile ? (
                                            <>
                                                <div onClick={() => setExpenseSort(p => ({ key: 'type', direction: p.key === 'type' && p.direction === 'asc' ? 'desc' : 'asc' }))} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                                                    Item / Details {expenseSort.key === 'type' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                                </div>
                                                <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setExpenseSort(p => ({ key: 'total', direction: p.key === 'total' && p.direction === 'desc' ? 'asc' : 'desc' }))}>
                                                    Total {expenseSort.key === 'total' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <div onClick={() => setExpenseSort(p => ({ key: 'type', direction: p.key === 'type' && p.direction === 'asc' ? 'desc' : 'asc' }))} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                                                    Item / Category {expenseSort.key === 'type' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                                </div>
                                                <div onClick={() => setExpenseSort(p => ({ key: 'count', direction: p.key === 'count' && p.direction === 'desc' ? 'asc' : 'desc' }))} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                                                    Stats {expenseSort.key === 'count' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                                </div>
                                                <div style={{ cursor: 'pointer' }} onClick={() => setExpenseSort(p => ({ key: 'total', direction: p.key === 'total' && p.direction === 'desc' ? 'asc' : 'desc' }))}>
                                                    Impact
                                                </div>
                                                <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setExpenseSort(p => ({ key: 'total', direction: p.key === 'total' && p.direction === 'desc' ? 'asc' : 'desc' }))}>
                                                    Total {expenseSort.key === 'total' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                                </div>
                                            </>
                                        )
                                    ) : (
                                        <>
                                            <div onClick={() => setExpenseSort(p => ({ key: 'type', direction: p.key === 'type' && p.direction === 'asc' ? 'desc' : 'asc' }))} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                                                Item Name {expenseSort.key === 'type' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                            </div>
                                            <div style={{ textAlign: 'center', cursor: 'pointer' }} onClick={() => setExpenseSort(p => ({ key: 'count', direction: p.key === 'count' && p.direction === 'desc' ? 'asc' : 'desc' }))}>
                                                Count {expenseSort.key === 'count' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                            </div>
                                            <div style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setExpenseSort(p => ({ key: 'total', direction: p.key === 'total' && p.direction === 'desc' ? 'asc' : 'desc' }))}>
                                                Total {expenseSort.key === 'total' && (expenseSort.direction === 'asc' ? '↑' : '↓')}
                                            </div>
                                        </>
                                    )}
                                </div>
                                <div className="custom-scrollbar" style={{ overflowY: 'auto', flex: 1 }}>
                                    {(() => {
                                        const getCategoryInfo = (keyName) => {
                                            const nameUpper = keyName.toUpperCase();
                                            const typePart = nameUpper.split(' - ')[0].trim();
                                            
                                            const materialKeywords = ['GINGER', 'GARLIC', 'JAYAKODI', 'SENTHIL', 'SVG', 'PK', 'PURCHASE', 'POONDU', 'DESI 3A', 'DESI 4A'];
                                            const labourKeywords = ['SALARY', 'LABOUR', 'WAGES', 'EMPLOYEE', 'DRIVER', 'BATA', 'ADVANCE', 'BONUS', 'OT', 'OVERTIME', 'STAFF', 'COOK'];
                                            const packagingKeywords = ['POUCH', 'BOX', 'LABEL', 'PACKING', 'PACKAGING', 'ALUMINIUM', 'FOIL', 'COVER', 'TAPE', 'CARRY BAG', 'STICKER'];
                                            const waterKeywords = ['WATER', 'CAN WATER', 'WATER CAN'];
                                            const billsKeywords = ['RENT', 'EB BILL', 'ELECTRICITY', 'POWER', 'INTERNET', 'WIFI', 'BROADBAND', 'PHONE', 'RECHARGE', 'BILL'];
                                            const marketingKeywords = ['PROMO', 'FACEBOOK', 'INSTAGRAM', 'GOOGLE', 'MARKETING', 'ADS', 'CAMPAIGN', 'ADVERTISEMENT'];

                                            const isWaterType = typePart === 'WATER CANE' || waterKeywords.some(k => nameUpper.includes(k));
                                            const isLabourType = ['SALARY', 'WAGES', 'SALARY ADVANCE'].includes(typePart) || (labourKeywords.some(k => nameUpper.includes(k)) && !nameUpper.includes('OTHER EXP'));
                                            const isPackagingType = typePart === 'PACKING MATERIALS' || packagingKeywords.some(k => nameUpper.includes(k));
                                            const isBillType = ['BILLS', 'RENT'].includes(typePart) || billsKeywords.some(k => nameUpper.includes(k));
                                            const isMarketingType = marketingKeywords.some(k => nameUpper.includes(k)) && !nameUpper.includes('ESSENTIAL') && !nameUpper.includes('INVOICE DISCOUNT');
                                            const isExplicitOther = nameUpper.includes('OTHER EXP') || typePart === 'OTHER EXP';

                                            let category = 'Other';
                                            let badgeColor = 'var(--text-secondary)';
                                            let badgeBg = 'var(--glass-border)';

                                            if (isWaterType) { category = 'Water'; badgeColor = '#06b6d4'; badgeBg = 'rgba(6, 182, 212, 0.1)'; }
                                            else if (materialKeywords.some(k => nameUpper.includes(k)) && !nameUpper.includes('OTHER EXP') && typePart !== 'ESSENTIAL ITEMS') { category = 'Material'; badgeColor = '#f97316'; badgeBg = 'rgba(249, 115, 22, 0.1)'; }
                                            else if (isLabourType) { category = 'Labour'; badgeColor = '#3b82f6'; badgeBg = 'rgba(59, 130, 246, 0.1)'; }
                                            else if (isPackagingType) { category = 'Packaging'; badgeColor = '#ec4899'; badgeBg = 'rgba(236, 72, 153, 0.1)'; }
                                            else if (isBillType) { category = 'Bills'; badgeColor = '#8b5cf6'; badgeBg = 'rgba(139, 92, 246, 0.1)'; }
                                            else if (isMarketingType && !isExplicitOther) { category = 'Marketing'; badgeColor = '#eab308'; badgeBg = 'rgba(234, 179, 8, 0.1)'; }
                                            
                                            return { category, badgeColor, badgeBg };
                                        };

                                        // Inline Aggregation Logic
                                        const summary = {};
                                        let grandTotal = 0;

                                        expenseTransactions.forEach(t => {
                                            const amount = Math.abs(t.parsedAmount || 0);
                                            grandTotal += amount;

                                            const key = t.originalDesc || 'Uncategorized';
                                            if (!summary[key]) {
                                                // Split Logic: "Type - Receiver"
                                                const parts = key.split(' - ');
                                                const type = parts[0];
                                                const receiver = parts.length > 1 ? parts.slice(1).join(' - ') : '-';

                                                const catInfo = getCategoryInfo(key);

                                                summary[key] = {
                                                    name: key, type, receiver, category: catInfo.category, badgeColor: catInfo.badgeColor, badgeBg: catInfo.badgeBg,
                                                    total: 0, count: 0, latestDate: ''
                                                };
                                            }

                                            summary[key].total += amount;
                                            summary[key].count += 1;

                                            // Track Latest Date
                                            if (t.parsedDate) {
                                                if (!summary[key].latestDate || t.parsedDate > summary[key].latestDate) {
                                                    summary[key].latestDate = t.parsedDate;
                                                }
                                            }
                                        });

                                        let sortedItems = Object.values(summary);

                                        // Sorting Logic
                                        sortedItems.sort((a, b) => {
                                            let valA = a[expenseSort.key];
                                            let valB = b[expenseSort.key];

                                            // Special handling for derived metrics
                                            if (expenseSort.key === 'avg') {
                                                valA = a.total / a.count;
                                                valB = b.total / b.count;
                                            }

                                            // Case insensitive for strings
                                            if (typeof valA === 'string') valA = valA.toLowerCase();
                                            if (typeof valB === 'string') valB = valB.toLowerCase();

                                            if (valA < valB) return expenseSort.direction === 'asc' ? -1 : 1;
                                            if (valA > valB) return expenseSort.direction === 'asc' ? 1 : -1;
                                            return 0;
                                        });

                                        // 2. Filter by Selected Category
                                        if (selectedExpenseCategory) {
                                            sortedItems = sortedItems.filter(item => {
                                                // Handle "Water" as part of Material visually if needed, but strictly it's a category
                                                if (selectedExpenseCategory === 'Material') return item.category === 'Material' || item.category === 'Water';
                                                return item.category === selectedExpenseCategory;
                                            });
                                        }

                                        if (expenseListView === 'datewise') {
                                            let datewiseItems = [...expenseTransactions];
                                            
                                            // Apply Category Filter
                                            if (selectedExpenseCategory) {
                                                datewiseItems = datewiseItems.filter(t => {
                                                    const key = t.originalDesc || 'Uncategorized';
                                                    const catInfo = getCategoryInfo(key);
                                                    if (selectedExpenseCategory === 'Material') return catInfo.category === 'Material' || catInfo.category === 'Water';
                                                    return catInfo.category === selectedExpenseCategory;
                                                });
                                            }

                                            // Sort transactions
                                            datewiseItems.sort((a, b) => {
                                                if (expenseSort.key === 'date') {
                                                    const dA = a.parsedDate || '';
                                                    const dB = b.parsedDate || '';
                                                    return expenseSort.direction === 'asc' ? dA.localeCompare(dB) : dB.localeCompare(dA);
                                                }
                                                if (expenseSort.key === 'amount' || expenseSort.key === 'total') {
                                                    const amtA = Math.abs(a.parsedAmount || 0);
                                                    const amtB = Math.abs(b.parsedAmount || 0);
                                                    return expenseSort.direction === 'asc' ? amtA - amtB : amtB - amtA;
                                                }
                                                const nA = (a.originalDesc || '').toLowerCase();
                                                const nB = (b.originalDesc || '').toLowerCase();
                                                return expenseSort.direction === 'asc' ? nA.localeCompare(nB) : nB.localeCompare(nA);
                                            });

                                            if (datewiseItems.length === 0) {
                                                return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No transactions found.</div>;
                                            }

                                            // Format Date Helper
                                            const formatDateStr = (dateStr) => {
                                                if (!dateStr) return 'Unknown Date';
                                                try {
                                                    const d = new Date(dateStr);
                                                    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
                                                } catch(e) { return dateStr; }
                                            };

                                            return datewiseItems.map((t, i) => {
                                                const key = t.originalDesc || 'Uncategorized';
                                                const amount = Math.abs(t.parsedAmount || 0);
                                                const catInfo = getCategoryInfo(key);
                                                
                                                const parts = key.split(' - ');
                                                const type = parts[0];
                                                const receiver = parts.length > 1 ? parts.slice(1).join(' - ') : '-';

                                                return (
                                                    <div key={i} style={{
                                                        display: 'grid', 
                                                        gridTemplateColumns: isMobile ? '75px minmax(0, 1fr) 95px' : '120px minmax(200px, 2fr) 120px', 
                                                        padding: '0.75rem',
                                                        borderBottom: '1px solid var(--glass-border)', fontSize: isMobile ? '0.75rem' : '0.875rem', alignItems: 'center',
                                                        background: i % 2 === 0 ? 'transparent' : 'var(--glass-highlight)',
                                                        gap: isMobile ? '0.35rem' : '0.5rem'
                                                    }}>
                                                        <div style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: isMobile ? '0.7rem' : '0.875rem' }}>
                                                            {formatDateStr(t.parsedDate)}
                                                        </div>
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0 }}>
                                                            <div style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={key}>
                                                                {type}
                                                            </div>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                                <span style={{
                                                                    fontSize: '0.65rem', padding: '0.1rem 0.3rem', borderRadius: '0.25rem',
                                                                    background: catInfo.badgeBg, color: catInfo.badgeColor, fontWeight: 600
                                                                }}>
                                                                    {catInfo.category.toUpperCase()}
                                                                </span>
                                                                {receiver !== '-' && (
                                                                    <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: isMobile ? '110px' : '200px' }} title={receiver}>Paid: {receiver}</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div style={{ textAlign: 'right', color: 'var(--danger)', fontWeight: 600, fontSize: isMobile ? '0.8rem' : '0.875rem' }}>
                                                            {formatCurrency(amount)}
                                                        </div>
                                                    </div>
                                                );
                                            });
                                        }

                                        if (sortedItems.length === 0) {
                                            return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No expenses found.</div>;
                                        }

                                        return sortedItems.map((item, i) => {
                                            const avgCost = item.total / item.count;
                                            const contribution = (item.total / grandTotal) * 100;

                                            if (expenseListView === 'compact') {
                                                return (
                                                    <div key={i} style={{
                                                        display: 'grid', 
                                                        gridTemplateColumns: isMobile ? 'minmax(0, 1fr) 45px 90px' : 'minmax(250px, 2fr) 100px 120px', 
                                                        padding: '0.75rem',
                                                        borderBottom: '1px solid var(--glass-border)', fontSize: isMobile ? '0.75rem' : '0.875rem', alignItems: 'center',
                                                        background: i % 2 === 0 ? 'transparent' : 'var(--glass-highlight)',
                                                        gap: isMobile ? '0.35rem' : '0.5rem'
                                                    }}>
                                                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                                                            <div style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.name}>
                                                                {item.name}
                                                            </div>
                                                            {item.receiver !== '-' && (
                                                                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                                    Paid to: {item.receiver}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                                                            {item.count}
                                                        </div>
                                                        <div style={{ textAlign: 'right', color: 'var(--danger)', fontWeight: 500, fontSize: isMobile ? '0.8rem' : '0.875rem' }}>
                                                            {formatCurrency(item.total)}
                                                        </div>
                                                    </div>
                                                );
                                            }

                                            return (
                                                <div key={i} style={{
                                                    display: 'grid', 
                                                    gridTemplateColumns: isMobile ? 'minmax(0, 1fr) 110px' : 'minmax(200px, 1.5fr) minmax(130px, 1fr) 100px minmax(140px, 1fr)', 
                                                    padding: isMobile ? '0.75rem' : '1rem',
                                                    borderBottom: '1px solid var(--glass-border)', fontSize: isMobile ? '0.8rem' : '0.875rem', alignItems: 'center',
                                                    background: i % 2 === 0 ? 'transparent' : 'var(--glass-highlight)',
                                                    gap: isMobile ? '0.5rem' : '0'
                                                }}>
                                                    {/* Item, Category & Mobile Stats */}
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: 0 }}>
                                                        <div style={{ color: 'var(--text-primary)', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.name}>
                                                            {item.type}
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                            <span style={{
                                                                fontSize: '0.65rem', padding: '0.1rem 0.35rem', borderRadius: '0.25rem',
                                                                background: item.badgeBg, color: item.badgeColor, fontWeight: 600
                                                            }}>
                                                                {item.category.toUpperCase()}
                                                            </span>
                                                            {item.receiver !== '-' && (
                                                                <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: isMobile ? '100px' : '120px' }} title={item.receiver}>
                                                                    {item.receiver}
                                                                </span>
                                                            )}
                                                            {isMobile && (
                                                                <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem' }}>
                                                                    • {item.count} txns
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Stats (Count & Avg) - Desktop only */}
                                                    {!isMobile && (
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                                                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                                                                {item.count} txns
                                                            </span>
                                                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                                                                Avg: {formatCurrency(avgCost)}
                                                            </span>
                                                        </div>
                                                    )}

                                                    {/* Contribution Bar - Desktop only */}
                                                    {!isMobile && (
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingRight: '1rem' }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                                                <span>Impact</span>
                                                                <span>{contribution.toFixed(1)}%</span>
                                                            </div>
                                                            <div style={{ width: '100%', height: '4px', background: 'var(--glass-border)', borderRadius: '2px', overflow: 'hidden' }}>
                                                                <div style={{ width: `${contribution}%`, height: '100%', background: item.badgeColor, borderRadius: '2px' }} />
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Total & Recency (with Mobile Impact) */}
                                                    <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.15rem' }}>
                                                        <div style={{ color: 'var(--danger)', fontWeight: 600, fontSize: isMobile ? '0.85rem' : '1rem' }}>
                                                            {formatCurrency(item.total)}
                                                        </div>
                                                        {isMobile && (
                                                            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                                                                {contribution.toFixed(1)}% impact
                                                            </div>
                                                        )}
                                                        {item.latestDate && (
                                                            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                                                                {formatLastUpdated(item.latestDate)}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        });
                                    })()}
                                </div>
                            </div>
                        </div>
                    </div >
                )
            }





            <Suspense fallback={<TabLoadingFallback />}>
            {activeTab === 'stock' && <StockDashboard productionData={props.productionData} salesData={filteredTransactions} procurementData={props.summaryData} selectedMonth={selectedMonth} selectedYear={selectedYear} isAdmin={isAdmin} closedMonths={closedMonths} closingsByMonth={closingsByMonth} />}
            {activeTab === 'production' && (
                <ProductionDashboard
                    data={props.productionData}
                    selectedMonth={selectedMonth}
                    selectedYear={selectedYear}
                    isAdmin={isAdmin}
                    role={role}
                    closedMonths={closedMonths}
                    closingsByMonth={closingsByMonth}
                    onRefreshProduction={props.onRefreshProduction || onRefresh}
                />
            )}
            {
                activeTab === 'procurement' && (
                    <ProcurementDashboard
                        stockIn={props.productionData?.stockIn || []}
                        purchases={props.purchaseData || []}
                        summaryData={props.summaryData || []}
                        supplierPayments={props.supplierPayments || []}
                        selectedMonth={selectedMonth}
                        selectedYear={selectedYear}
                    />
                )
            }

            {activeTab === 'insights' && <CustomerInsights selectedMonth={selectedMonth} selectedYear={selectedYear} />}

            {
                activeTab === 'simulator' && (
                    <CostSimulator
                        previousMonthStats={previousMonthStats}
                        selectedMonth={selectedMonth}
                    />
                )
            }

            {/* [NEW] Batch Management ERP Module */}
            {
                activeTab === 'batch_management' && (isAdmin || hasPermission('batch.view')) && (
                    <BatchManager onBack={() => setActiveTab('overview')} />
                )
            }

            {/* [NEW] YTD Analysis */}
            {
                activeTab === 'ytd' && (isAdmin || hasPermission('dashboard.ytd')) && (
                    <YearlyAnalysis
                        selectedYear={selectedYear}
                        selectedMonth={selectedMonth}
                        transactions={data?.transactions || []}
                        productionData={props.productionData}
                        purchaseData={props.purchaseData || []}
                        summaryData={props.summaryData || []}
                        invoiceDiscounts={invoiceDiscounts}
                        closedMonths={closedMonths}
                        closingsByMonth={closingsByMonth}
                    />
                )
            }

            {/* [NEW] Profit Hub */}
            {
                activeTab === 'profitHub' && (isAdmin || hasPermission('dashboard.profitHub')) && (
                    <YearlyAnalysis
                        selectedYear={selectedYear}
                        selectedMonth={selectedMonth}
                        transactions={data?.transactions || []}
                        productionData={props.productionData}
                        purchaseData={props.purchaseData || []}
                        summaryData={props.summaryData || []}
                        invoiceDiscounts={invoiceDiscounts}
                        forceTab="profitHub"
                        closedMonths={closedMonths}
                        closingsByMonth={closingsByMonth}
                    />
                )
            }

            {/* [NEW] Investments Dashboard */}
            {
                activeTab === 'investments' && (isAdmin || hasPermission('dashboard.investments')) && (
                    <InvestmentsDashboard isAdmin={isAdmin} canWrite={isAdmin || hasPermission('dashboard.investments.write')} />
                )
            }

            {/* [NEW] Separate Payable & Cash Reconciliation Page */}
            {
                activeTab === 'payableRecon' && (isAdmin || hasPermission('dashboard.profitHub')) && (
                    <PayableReconciliationDashboard
                        purchases={props.purchaseData || []}
                        supplierPayments={props.supplierPayments || []}
                        selectedMonth={selectedMonth}
                        selectedYear={selectedYear}
                        currentMonthProfit={currentMonthProfit}
                        prevMonthProfit={prevMonthProfit}
                        customerBalance={customerBalanceTotal}
                        lastMonthPaidProfit={lastMonthPaidProfit}
                    />
                )
            }
            </Suspense>

            {showGapModal && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem', backdropFilter: 'blur(4px)' }} onClick={() => setShowGapModal(false)}>
                    <div className="glass-panel" style={{ background: 'var(--bg-secondary)', padding: '2rem', borderRadius: '1rem', border: '1px solid var(--glass-border)', maxWidth: '550px', width: '100%', maxHeight: '75vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                            <h3 style={{ margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <span style={{ color: '#f59e0b' }}>⚠️</span> Invoice Sequence Gaps
                            </h3>
                            <button onClick={() => setShowGapModal(false)} style={{ background: 'var(--glass-border)', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '1.25rem', width: '30px', height: '30px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>&times;</button>
                        </div>
                        
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0 0 1.5rem 0', lineHeight: 1.4 }}>
                            Analyzing invoice number sequence gaps for the active period: <strong>{selectedMonth}</strong>. Gaps indicate invoice numbers that are missing in the sequence.
                        </p>
                        
                        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
                            {(() => {
                                const { series, allMissing } = analyzeInvoiceSequences(salesTransactions);

                                if (series.length === 0) {
                                    return <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>No invoices found in this period to analyze.</div>;
                                }

                                return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                        {/* Per-Series Summary Cards */}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                                            {series.map(s => (
                                                <div key={s.prefix} style={{ display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: '0.75rem', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', padding: '0.75rem 1rem', borderRadius: '0.5rem' }}>
                                                    <div>
                                                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                            {s.prefix.replace(/-$/, '')} Series ({s.count} invoices)
                                                        </div>
                                                        <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.15rem' }}>
                                                            {s.rangeLabel}
                                                        </div>
                                                    </div>
                                                    <div style={{
                                                        fontSize: '0.82rem',
                                                        fontWeight: 700,
                                                        padding: '0.25rem 0.65rem',
                                                        borderRadius: '999px',
                                                        background: s.missing.length > 0 ? 'rgba(239, 68, 68, 0.14)' : 'rgba(16, 185, 129, 0.14)',
                                                        color: s.missing.length > 0 ? '#f87171' : '#34d399',
                                                        border: `1px solid ${s.missing.length > 0 ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`
                                                    }}>
                                                        {s.missing.length > 0 ? `${s.missing.length} Missing` : 'Intact'}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {allMissing.length > 0 ? (
                                            <div>
                                                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                                                    Missing Invoice Numbers ({allMissing.length}):
                                                </div>
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', maxHeight: '200px', overflowY: 'auto', padding: '0.5rem', background: 'rgba(0,0,0,0.15)', borderRadius: '0.5rem' }}>
                                                    {allMissing.map((inv, idx) => (
                                                        <span key={idx} style={{ padding: '0.25rem 0.5rem', background: 'rgba(239, 68, 68, 0.1)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 500 }}>
                                                            {inv}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : (
                                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '1.75rem', background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.15)', borderRadius: '0.5rem', gap: '0.5rem', textAlign: 'center' }}>
                                                <span style={{ fontSize: '1.5rem' }}>✅</span>
                                                <div style={{ fontSize: '0.88rem', fontWeight: 600, color: '#10b981' }}>No gaps found in {series.length > 1 ? 'any invoice series' : 'sequence'}!</div>
                                                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                                                    Every invoice across {series.map(s => s.rangeLabel).join(' and ')} is accounted for in your ledger.
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                        
                        <div style={{ marginTop: '1.5rem', textAlign: 'right' }}>
                            <button onClick={() => setShowGapModal(false)} style={{ background: 'var(--glass-highlight)', color: 'var(--text-primary)', border: '1px solid var(--glass-border)', padding: '0.5rem 1.5rem', borderRadius: '0.5rem', cursor: 'pointer', fontWeight: 500 }}>Close</button>
                        </div>
                    </div>
                </div>
            )}
            
            {selectedInvoiceDetails && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem', backdropFilter: 'blur(4px)' }} onClick={() => setSelectedInvoiceDetails(null)}>
                    <div className="glass-panel" style={{ background: 'var(--bg-secondary)', padding: '2rem', borderRadius: '1rem', border: '1px solid var(--glass-border)', maxWidth: '600px', width: '100%', maxHeight: '80vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                            <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>Original Invoice Details: {selectedInvoiceDetails.invoiceNo}</h3>
                            <button onClick={() => setSelectedInvoiceDetails(null)} style={{ background: 'var(--glass-border)', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '1.25rem', width: '30px', height: '30px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s' }}>&times;</button>
                        </div>
                        
                        <div style={{ marginBottom: '1rem', fontSize: '1rem', color: selectedInvoiceDetails.isReturn ? '#ef4444' : '#10b981', fontWeight: 600 }}>
                            {selectedInvoiceDetails.isReturn ? 'Total Returned Amount: ' : 'Total Invoice Amount: '} {formatCurrency(selectedInvoiceDetails.amount)}
                        </div>
                        
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '1.5rem', lineHeight: 1.5 }}>{selectedInvoiceDetails.isReturn ? 'Because Excel does not explicitly specify which quantities were returned, here are the original items sold on this invoice for your reference:' : 'Here are the individual items parsed from this invoice:'}</p>
                        
                        <div style={{ overflowX: 'auto', flex: 1, minHeight: 0 }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                                <thead style={{ position: 'sticky', top: 0, background: 'var(--bg-secondary)', zIndex: 1 }}>
                                    <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}>
                                        <th style={{ textAlign: 'left', padding: '0.75rem' }}>Item</th>
                                        <th style={{ textAlign: 'right', padding: '0.75rem' }}>Qty</th>
                                        <th style={{ textAlign: 'right', padding: '0.75rem' }}>Original Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {selectedInvoiceDetails.items.length > 0 ? selectedInvoiceDetails.items.map((it, idx) => (
                                        <tr key={idx} style={{ borderBottom: '1px solid var(--glass-border)' }}>
                                            <td style={{ padding: '0.75rem', color: 'var(--text-primary)' }}>{it.originalDesc || it.name}</td>
                                            <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--text-primary)' }}>{it.parsedQty || '1'}</td>
                                            <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--text-primary)' }}>{formatCurrency(it.parsedAmount)}</td>
                                        </tr>
                                    )) : (
                                        <tr><td colSpan="3" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No original items found in ledger for this invoice.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                        <div style={{ marginTop: '2rem', textAlign: 'right', flexShrink: 0 }}>
                            <button onClick={() => setSelectedInvoiceDetails(null)} style={{ background: 'var(--glass-highlight)', color: 'var(--text-primary)', border: '1px solid var(--glass-border)', padding: '0.5rem 1.5rem', borderRadius: '0.5rem', cursor: 'pointer', fontWeight: 500, transition: 'all 0.2s' }}>Close</button>
                        </div>
                    </div>
                </div>
            )}

        </div >
        </>
    );
};


export default Dashboard;
