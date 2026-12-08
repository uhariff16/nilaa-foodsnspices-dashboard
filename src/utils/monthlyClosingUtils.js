import { supabase } from '../lib/supabaseClient';

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Profit post-payout variance & carry-forward starts from Jan 2027 onwards;
// 2026 and prior paid payouts remain settled as-is.
export const PROFIT_CARRY_FORWARD_START_YEAR = 2027;

export const isCarryForwardEligibleMonth = (monthYear) => {
    if (!monthYear || typeof monthYear !== 'string') return false;
    const parts = monthYear.trim().split(' ');
    const year = parseInt(parts[1], 10);
    return !isNaN(year) && year >= PROFIT_CARRY_FORWARD_START_YEAR;
};

export const isoDateToMonthYear = (isoDate) => {
    if (!isoDate || typeof isoDate !== 'string') return '';
    const clean = isoDate.split('T')[0];
    const parts = clean.split('-');
    if (parts.length !== 3) return '';
    const year = parts[0];
    const mIdx = parseInt(parts[1], 10) - 1;
    if (isNaN(mIdx) || mIdx < 0 || mIdx > 11) return '';
    return `${MONTH_NAMES[mIdx]} ${year}`;
};

export const monthYearToPeriodStart = (monthYear) => {
    if (!monthYear || typeof monthYear !== 'string') return null;
    const [mStr, yStr] = monthYear.trim().split(' ');
    const mIdx = MONTH_NAMES.indexOf(mStr);
    if (mIdx === -1 || !yStr) return null;
    return `${yStr}-${String(mIdx + 1).padStart(2, '0')}-01`;
};

export const getNextMonthYear = (monthYear) => {
    const [mStr, yStr] = String(monthYear || '').trim().split(' ');
    let mIdx = MONTH_NAMES.indexOf(mStr);
    let year = parseInt(yStr, 10);
    if (mIdx === -1 || isNaN(year)) return '';
    mIdx += 1;
    if (mIdx > 11) {
        mIdx = 0;
        year += 1;
    }
    return `${MONTH_NAMES[mIdx]} ${year}`;
};

export const findNextOpenMonthYear = (fromMonthYear, closedSet) => {
    let candidate = getNextMonthYear(fromMonthYear);
    for (let i = 0; i < 24; i++) {
        if (!candidate) break;
        if (!closedSet.has(candidate)) return candidate;
        candidate = getNextMonthYear(candidate);
    }
    return candidate || '';
};

/**
 * Loads authoritative monthly_closings rows along with a merged closedMonths array
 * (gracefully falls back to system_settings.locked_months if migration hasn't been applied yet).
 */
export const fetchMonthlyClosingState = async () => {
    const closingsByMonth = {};
    const closedSet = new Set();
    let tableReady = true;

    try {
        const { data, error } = await supabase
            .from('monthly_closings')
            .select('*')
            .order('period_start', { ascending: false });

        if (error) {
            tableReady = false;
        } else if (Array.isArray(data)) {
            data.forEach(row => {
                closingsByMonth[row.month_year] = row;
                if (row.status === 'closed') closedSet.add(row.month_year);
            });
        }
    } catch (err) {
        tableReady = false;
    }

    // Also merge legacy system_settings.locked_months for full backward compatibility
    try {
        const { data: setting } = await supabase
            .from('system_settings')
            .select('value')
            .eq('key', 'locked_months')
            .maybeSingle();
        if (setting?.value) {
            const parsed = JSON.parse(setting.value);
            if (Array.isArray(parsed)) {
                parsed.forEach(m => {
                    // If monthly_closings explicitly marks it 'open' (reopened), trust monthly_closings
                    if (closingsByMonth[m]) {
                        if (closingsByMonth[m].status === 'closed') closedSet.add(m);
                    } else {
                        closedSet.add(m);
                    }
                });
            }
        }
    } catch (err) {
        // ignore parse errors
    }

    return {
        tableReady,
        closingsByMonth,
        closedMonths: Array.from(closedSet),
        closedSet
    };
};
