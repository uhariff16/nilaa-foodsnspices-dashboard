import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    X, Plus, Trash2, Save, Calendar, ChevronLeft, ChevronRight,
    Lock, AlertCircle, Package, Factory, ArrowDownCircle, RefreshCw
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const getLocalISODate = (dateObj = new Date()) => {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

export const getMonthYearLabel = (isoDate) => {
    if (!isoDate || typeof isoDate !== 'string') return '';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return '';
    const year = parts[0];
    const monthIdx = parseInt(parts[1], 10) - 1;
    if (isNaN(monthIdx) || monthIdx < 0 || monthIdx > 11) return '';
    return `${MONTH_ABBR[monthIdx]} ${year}`;
};

export const formatDisplayDate = (isoDate) => {
    if (!isoDate) return '';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    if (isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
};

export const getEntryAgeDays = (isoDate) => {
    if (!isoDate || typeof isoDate !== 'string') return 0;
    const parts = isoDate.split('-');
    if (parts.length !== 3) return 0;
    const entry = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    if (isNaN(entry.getTime())) return 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    entry.setHours(0, 0, 0, 0);
    return Math.floor((today.getTime() - entry.getTime()) / (1000 * 60 * 60 * 24));
};

export const isEntryAgeLocked = (isoDate, lockConfig) => {
    if (!lockConfig?.enabled) return false;
    const maxDays = Math.max(0, Number(lockConfig.days ?? 7));
    return getEntryAgeDays(isoDate) > maxDays;
};

export const SECTION_CONFIG = [
    {
        key: 'stock_in',
        dataKey: 'stockIn',
        title: 'Stock In Log',
        subtitle: 'Raw Material Received',
        color: '#60a5fa',
        bgTint: 'rgba(96, 165, 250, 0.08)',
        borderTint: 'rgba(96, 165, 250, 0.3)',
        icon: ArrowDownCircle,
        quickMaterials: ['Ginger', 'Garlic'],
        extraMaterials: [
            'OS - Ginger',
            'OS - Garlic',
            'OS - Ginger Peeled',
            'OS - Garlic Peeled',
            'OS - Ginger Garlic Paste'
        ]
    },
    {
        key: 'usage',
        dataKey: 'preProduction',
        title: 'Production Input',
        subtitle: 'Material Issued to Process',
        color: '#fbbf24',
        bgTint: 'rgba(251, 191, 36, 0.08)',
        borderTint: 'rgba(251, 191, 36, 0.3)',
        icon: Package,
        quickMaterials: ['Garlic', 'Ginger'],
        extraMaterials: ['Ginger Peeled', 'Garlic Peeled']
    },
    {
        key: 'production',
        dataKey: 'postProduction',
        title: 'Finished Output',
        subtitle: 'Peeled & Paste Produced',
        color: '#34d399',
        bgTint: 'rgba(52, 211, 153, 0.08)',
        borderTint: 'rgba(52, 211, 153, 0.3)',
        icon: Factory,
        quickMaterials: ['Ginger Garlic Paste', 'Garlic Peeled', 'Garlic Paste', 'Ginger Paste'],
        extraMaterials: ['Ginger Peeled']
    }
];

export const buildMaterialOptions = (sectionCfg, historicalItems = []) => {
    const seen = new Set();
    const ordered = [];

    const pushUnique = (name) => {
        const clean = String(name || '').trim();
        if (!clean) return;
        const norm = clean.toLowerCase();
        if (!seen.has(norm)) {
            seen.add(norm);
            ordered.push(clean);
        }
    };

    sectionCfg.quickMaterials.forEach(pushUnique);
    sectionCfg.extraMaterials.forEach(pushUnique);
    (historicalItems || []).forEach(item => pushUnique(item.material));

    return ordered;
};

const DailyProductionEntryModal = ({
    isOpen,
    onClose,
    onSaved,
    existingData = {},
    lockedMonths = [],
    entryLockConfig = { enabled: true, days: 7 },
    isAdmin = false,
    isMobile = false
}) => {
    const [entryDate, setEntryDate] = useState(() => getLocalISODate());
    const [activeMobileTab, setActiveMobileTab] = useState('stock_in');
    const [remarks, setRemarks] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    // Per-section draft input (currently typed material + weight)
    const [drafts, setDrafts] = useState({
        stock_in: { material: 'Ginger', customMaterial: '', isCustom: false, weight: '' },
        usage: { material: 'Garlic', customMaterial: '', isCustom: false, weight: '' },
        production: { material: 'Ginger Garlic Paste', customMaterial: '', isCustom: false, weight: '' }
    });

    // Queued entries waiting to be saved: { id, type, material, weight }
    const [queuedEntries, setQueuedEntries] = useState([]);

    const weightInputRefs = useRef({});

    // Reset transient errors when opening and lock background scroll
    useEffect(() => {
        if (!isOpen) return;
        setErrorMsg('');
        setEntryDate(getLocalISODate());
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [isOpen]);

    // Escape key to close safely
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !isSaving) {
                if (queuedEntries.length > 0) {
                    if (window.confirm(`Discard ${queuedEntries.length} unsaved queued entr${queuedEntries.length === 1 ? 'y' : 'ies'}?`)) {
                        setQueuedEntries([]);
                        onClose();
                    }
                } else {
                    onClose();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, isSaving, queuedEntries.length, onClose]);

    const materialOptionsBySection = useMemo(() => {
        const map = {};
        SECTION_CONFIG.forEach(cfg => {
            map[cfg.key] = buildMaterialOptions(cfg, existingData[cfg.dataKey]);
        });
        return map;
    }, [existingData]);

    const existingForDate = useMemo(() => {
        const res = { stock_in: [], usage: [], production: [] };
        SECTION_CONFIG.forEach(cfg => {
            const list = existingData[cfg.dataKey] || [];
            res[cfg.key] = list.filter(item => item.date === entryDate);
        });
        return res;
    }, [existingData, entryDate]);

    const entryMonthLabel = getMonthYearLabel(entryDate);
    const isMonthLocked = Boolean(entryMonthLabel && lockedMonths.includes(entryMonthLabel));
    const isMonthLockedForUser = !isAdmin && isMonthLocked;
    const isPastLockWindow = isEntryAgeLocked(entryDate, entryLockConfig);
    const isAgeLockedForUser = !isAdmin && isPastLockWindow;
    const isDateLocked = isMonthLockedForUser || isAgeLockedForUser;
    const todayISO = getLocalISODate();

    const shiftDate = (deltaDays) => {
        const parts = entryDate.split('-');
        if (parts.length !== 3) return;
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        d.setDate(d.getDate() + deltaDays);
        setEntryDate(getLocalISODate(d));
        setErrorMsg('');
    };

    const updateDraft = (sectionKey, patch) => {
        setDrafts(prev => ({
            ...prev,
            [sectionKey]: { ...prev[sectionKey], ...patch }
        }));
        setErrorMsg('');
    };

    const selectQuickMaterial = (sectionKey, material) => {
        updateDraft(sectionKey, { material, isCustom: false, customMaterial: '' });
        setTimeout(() => {
            weightInputRefs.current[sectionKey]?.focus();
        }, 0);
    };

    const resolveDraftEntry = (sectionKey) => {
        const d = drafts[sectionKey];
        const weightNum = parseFloat(d.weight);
        if (!d.weight || isNaN(weightNum) || weightNum <= 0) return null;
        const mat = (d.isCustom ? d.customMaterial : d.material).trim();
        if (!mat) return null;
        return {
            id: `${sectionKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: sectionKey,
            material: mat,
            weight: Number(weightNum.toFixed(2))
        };
    };

    const handleQueueDraft = (sectionKey) => {
        if (isDateLocked) {
            setErrorMsg(
                isMonthLocked
                    ? `${entryMonthLabel} is locked. Choose an unlocked date.`
                    : `Entries older than ${entryLockConfig.days} day${entryLockConfig.days === 1 ? '' : 's'} are locked. Only Admin can add or edit older entries.`
            );
            return;
        }
        const d = drafts[sectionKey];
        const mat = (d.isCustom ? d.customMaterial : d.material).trim();
        const weightNum = parseFloat(d.weight);

        if (!mat) {
            setErrorMsg('Please select or enter a material name.');
            return;
        }
        if (!d.weight || isNaN(weightNum) || weightNum <= 0) {
            setErrorMsg('Please enter a valid weight greater than 0 kg.');
            return;
        }

        const entry = {
            id: `${sectionKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: sectionKey,
            material: mat,
            weight: Number(weightNum.toFixed(2))
        };

        setQueuedEntries(prev => [...prev, entry]);
        updateDraft(sectionKey, { weight: '' });
        setTimeout(() => {
            weightInputRefs.current[sectionKey]?.focus();
        }, 0);
    };

    const handleRemoveQueued = (id) => {
        setQueuedEntries(prev => prev.filter(item => item.id !== id));
    };

    // Collect queued entries + any valid typed-but-not-yet-queued drafts
    const getAllPendingEntries = () => {
        const pending = [...queuedEntries];
        SECTION_CONFIG.forEach(cfg => {
            const implicit = resolveDraftEntry(cfg.key);
            if (implicit) pending.push(implicit);
        });
        return pending;
    };

    const pendingEntries = getAllPendingEntries();

    // Live Day Preview Stats (Existing for Date + New Pending)
    const dayPreview = useMemo(() => {
        const sumSection = (key) => {
            const existingSum = (existingForDate[key] || []).reduce((s, i) => s + Number(i.weight || 0), 0);
            const newSum = pendingEntries.filter(e => e.type === key).reduce((s, i) => s + Number(i.weight || 0), 0);
            return { existingSum, newSum, total: existingSum + newSum };
        };
        const stockIn = sumSection('stock_in');
        const input = sumSection('usage');
        const output = sumSection('production');
        const efficiency = input.total > 0 ? ((output.total / input.total) * 100).toFixed(1) : '0.0';
        return { stockIn, input, output, efficiency };
    }, [existingForDate, pendingEntries]);

    const handleSaveAll = async () => {
        if (isDateLocked) {
            setErrorMsg(
                isMonthLocked
                    ? `${entryMonthLabel} is currently LOCKED. Entries cannot be added for this month.`
                    : `Entries older than ${entryLockConfig.days} day${entryLockConfig.days === 1 ? '' : 's'} are locked. Only Admin can add or modify older entries.`
            );
            return;
        }

        // Validate if user typed partial custom material with weight
        for (const cfg of SECTION_CONFIG) {
            const d = drafts[cfg.key];
            if (d.weight && parseFloat(d.weight) > 0 && d.isCustom && !d.customMaterial.trim()) {
                setErrorMsg(`Please enter a custom material name for ${cfg.title}.`);
                return;
            }
        }

        const toInsert = getAllPendingEntries();
        if (toInsert.length === 0) {
            setErrorMsg('Enter at least one weight in Kgs before saving.');
            return;
        }

        if (isMonthLocked && isAdmin) {
            const ok = window.confirm(
                `${entryMonthLabel} is CLOSED & FROZEN.\n\nSaving ${toInsert.length} production entr${toInsert.length === 1 ? 'y' : 'ies'} as Admin will be recorded in the Monthly Closing Audit Log. Continue?`
            );
            if (!ok) return;
        }

        setIsSaving(true);
        setErrorMsg('');

        try {
            const cleanRemarks = remarks.trim() || 'Manual Daily Entry';
            const rows = toInsert.map(item => ({
                date: entryDate,
                type: item.type,
                material: item.material,
                weight: item.weight,
                remarks: cleanRemarks
            }));

            const { error } = await supabase
                .from('production_logs')
                .insert(rows);

            if (error) throw error;

            setQueuedEntries([]);
            setRemarks('');
            setDrafts(prev => ({
                stock_in: { ...prev.stock_in, weight: '' },
                usage: { ...prev.usage, weight: '' },
                production: { ...prev.production, weight: '' }
            }));

            if (onSaved) {
                await onSaved({ count: rows.length, date: entryDate });
            }
            onClose();
        } catch (err) {
            console.error('Error saving daily production entries:', err);
            setErrorMsg(err.message || 'Failed to save entries. Check your role permissions.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleRequestClose = () => {
        if (isSaving) return;
        if (queuedEntries.length > 0) {
            if (!window.confirm(`Discard ${queuedEntries.length} unsaved queued entr${queuedEntries.length === 1 ? 'y' : 'ies'}?`)) {
                return;
            }
            setQueuedEntries([]);
        }
        onClose();
    };

    if (!isOpen) return null;

    const renderSectionCard = (cfg) => {
        const Icon = cfg.icon;
        const draft = drafts[cfg.key];
        const allOptions = materialOptionsBySection[cfg.key] || [];
        const sectionQueued = queuedEntries.filter(e => e.type === cfg.key);
        const sectionExisting = existingForDate[cfg.key] || [];
        const newSubtotal = sectionQueued.reduce((s, i) => s + i.weight, 0) + (resolveDraftEntry(cfg.key)?.weight || 0);
        const existingSubtotal = sectionExisting.reduce((s, i) => s + Number(i.weight || 0), 0);

        return (
            <div
                key={cfg.key}
                style={{
                    background: 'rgba(15, 23, 42, 0.55)',
                    border: `1px solid ${cfg.borderTint}`,
                    borderRadius: '0.85rem',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    minHeight: isMobile ? '300px' : '340px'
                }}
            >
                {/* Column Header */}
                <div style={{
                    padding: '0.85rem 1rem',
                    background: cfg.bgTint,
                    borderBottom: `1px solid ${cfg.borderTint}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Icon size={18} color={cfg.color} />
                        <div>
                            <div style={{ fontWeight: 700, fontSize: '0.95rem', color: cfg.color }}>{cfg.title}</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{cfg.subtitle}</div>
                        </div>
                    </div>
                    {newSubtotal > 0 && (
                        <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: cfg.color,
                            background: 'rgba(0,0,0,0.35)',
                            border: `1px solid ${cfg.borderTint}`,
                            padding: '0.2rem 0.5rem',
                            borderRadius: '999px'
                        }}>
                            +{newSubtotal.toFixed(1)} kg
                        </span>
                    )}
                </div>

                {/* Quick Input Area */}
                <div style={{ padding: '0.85rem', borderBottom: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {/* One-tap Quick Material Chips */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                        {cfg.quickMaterials.map(mat => {
                            const active = !draft.isCustom && draft.material === mat;
                            return (
                                <button
                                    key={mat}
                                    type="button"
                                    disabled={isDateLocked}
                                    onClick={() => selectQuickMaterial(cfg.key, mat)}
                                    style={{
                                        padding: '0.3rem 0.6rem',
                                        borderRadius: '999px',
                                        fontSize: '0.74rem',
                                        fontWeight: active ? 700 : 500,
                                        cursor: isDateLocked ? 'not-allowed' : 'pointer',
                                        border: active ? `1px solid ${cfg.color}` : '1px solid var(--glass-border)',
                                        background: active ? cfg.bgTint : 'rgba(255,255,255,0.03)',
                                        color: active ? cfg.color : 'var(--text-secondary)',
                                        transition: 'all 0.15s ease'
                                    }}
                                >
                                    {mat}
                                </button>
                            );
                        })}
                    </div>

                    {/* Full Material Selector (includes historical + Opening Stock + Custom) */}
                    <select
                        disabled={isDateLocked}
                        value={draft.isCustom ? '__CUSTOM__' : draft.material}
                        onChange={(e) => {
                            if (e.target.value === '__CUSTOM__') {
                                updateDraft(cfg.key, { isCustom: true, customMaterial: '' });
                            } else {
                                updateDraft(cfg.key, { isCustom: false, material: e.target.value, customMaterial: '' });
                                setTimeout(() => weightInputRefs.current[cfg.key]?.focus(), 0);
                            }
                        }}
                        style={{
                            width: '100%',
                            padding: '0.5rem 0.65rem',
                            borderRadius: '0.5rem',
                            background: 'var(--bg-primary, #0f172a)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-primary)',
                            fontSize: '0.82rem',
                            cursor: isDateLocked ? 'not-allowed' : 'pointer'
                        }}
                    >
                        {allOptions.map(m => (
                            <option key={m} value={m} style={{ background: '#1e293b', color: '#f8fafc' }}>
                                {m}
                            </option>
                        ))}
                        <option value="__CUSTOM__" style={{ background: '#1e293b', color: '#fbbf24' }}>
                            + Custom Material...
                        </option>
                    </select>

                    {draft.isCustom && (
                        <input
                            type="text"
                            disabled={isDateLocked}
                            placeholder="Type material name..."
                            value={draft.customMaterial}
                            onChange={(e) => updateDraft(cfg.key, { customMaterial: e.target.value })}
                            style={{
                                width: '100%',
                                padding: '0.5rem 0.65rem',
                                borderRadius: '0.5rem',
                                background: 'var(--bg-primary, #0f172a)',
                                border: `1px solid ${cfg.color}`,
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem'
                            }}
                        />
                    )}

                    {/* Weight (Kgs) + Add to List Row */}
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                        <div style={{ position: 'relative', flex: 1 }}>
                            <input
                                ref={(el) => { weightInputRefs.current[cfg.key] = el; }}
                                type="number"
                                step="0.01"
                                min="0.01"
                                inputMode="decimal"
                                disabled={isDateLocked}
                                placeholder="Weight (Kgs)"
                                value={draft.weight}
                                onChange={(e) => updateDraft(cfg.key, { weight: e.target.value })}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleQueueDraft(cfg.key);
                                    }
                                }}
                                style={{
                                    width: '100%',
                                    padding: '0.55rem 2.4rem 0.55rem 0.7rem',
                                    borderRadius: '0.5rem',
                                    background: 'var(--bg-primary, #0f172a)',
                                    border: '1px solid var(--glass-border)',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.95rem',
                                    fontWeight: 600,
                                    fontFamily: 'monospace'
                                }}
                            />
                            <span style={{
                                position: 'absolute',
                                right: '0.65rem',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                fontSize: '0.72rem',
                                color: 'var(--text-secondary)',
                                pointerEvents: 'none'
                            }}>
                                kg
                            </span>
                        </div>
                        <button
                            type="button"
                            disabled={isDateLocked}
                            onClick={() => handleQueueDraft(cfg.key)}
                            title="Add row to today's batch (or press Enter)"
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                padding: '0 0.85rem',
                                borderRadius: '0.5rem',
                                background: cfg.color,
                                color: '#0f172a',
                                border: 'none',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                cursor: isDateLocked ? 'not-allowed' : 'pointer',
                                opacity: isDateLocked ? 0.5 : 1,
                                whiteSpace: 'nowrap'
                            }}
                        >
                            <Plus size={16} /> Add
                        </button>
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', opacity: 0.8 }}>
                        Tip: Type Kgs &amp; press <strong>Enter</strong> to add multiple batches quickly.
                    </div>
                </div>

                {/* Queued + Already Logged Lists */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '0.65rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }} className="custom-scrollbar">
                    {/* Queued New Entries */}
                    <div>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: cfg.color, marginBottom: '0.35rem', display: 'flex', justifyContent: 'space-between' }}>
                            <span>New Entries ({sectionQueued.length})</span>
                            {sectionQueued.length > 0 && (
                                <span>{sectionQueued.reduce((s, i) => s + i.weight, 0).toFixed(1)} kg</span>
                            )}
                        </div>
                        {sectionQueued.length === 0 ? (
                            <div style={{
                                fontSize: '0.76rem',
                                color: 'var(--text-secondary)',
                                opacity: 0.65,
                                padding: '0.5rem',
                                borderRadius: '0.4rem',
                                border: '1px dashed var(--glass-border)',
                                textAlign: 'center'
                            }}>
                                No rows queued yet
                            </div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                {sectionQueued.map((item) => (
                                    <div
                                        key={item.id}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '0.5rem',
                                            padding: '0.45rem 0.6rem',
                                            borderRadius: '0.45rem',
                                            background: cfg.bgTint,
                                            border: `1px solid ${cfg.borderTint}`,
                                            fontSize: '0.82rem'
                                        }}
                                    >
                                        <span style={{ color: 'var(--text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {item.material}
                                        </span>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                                            <span style={{ color: cfg.color, fontWeight: 700, fontFamily: 'monospace' }}>
                                                {item.weight.toFixed(1)} kg
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveQueued(item.id)}
                                                title="Remove row"
                                                style={{
                                                    background: 'transparent',
                                                    border: 'none',
                                                    color: '#f87171',
                                                    cursor: 'pointer',
                                                    padding: '0.15rem',
                                                    display: 'flex',
                                                    alignItems: 'center'
                                                }}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Already Logged on Selected Date */}
                    {sectionExisting.length > 0 && (
                        <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '0.6rem' }}>
                            <div style={{ fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)', marginBottom: '0.35rem', display: 'flex', justifyContent: 'space-between' }}>
                                <span>Already Logged ({sectionExisting.length})</span>
                                <span>{existingSubtotal.toFixed(1)} kg</span>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                {sectionExisting.map((item, idx) => (
                                    <div
                                        key={item.id || idx}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            padding: '0.32rem 0.5rem',
                                            borderRadius: '0.35rem',
                                            background: 'rgba(255,255,255,0.03)',
                                            fontSize: '0.78rem',
                                            color: 'var(--text-secondary)'
                                        }}
                                    >
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.material}</span>
                                        <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{Number(item.weight).toFixed(1)} kg</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    return createPortal(
        <div
            onClick={(e) => { if (e.target === e.currentTarget) handleRequestClose(); }}
            style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: '100vw',
                height: '100vh',
                background: 'rgba(2, 6, 23, 0.8)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10000,
                padding: isMobile ? '0.5rem' : '1.25rem'
            }}
        >
            <div
                className="glass-panel"
                style={{
                    width: '100%',
                    maxWidth: '1120px',
                    maxHeight: isMobile ? '94vh' : '88vh',
                    display: 'flex',
                    flexDirection: 'column',
                    border: '1px solid rgba(96, 165, 250, 0.35)',
                    borderRadius: '1rem',
                    overflow: 'hidden',
                    background: '#0f172a',
                    boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)'
                }}
            >
                {/* Modal Top Header */}
                <div style={{
                    padding: isMobile ? '0.9rem 1rem' : '1.1rem 1.5rem',
                    borderBottom: '1px solid var(--glass-border)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    background: 'rgba(30, 41, 59, 0.65)'
                }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: isMobile ? '1.05rem' : '1.25rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Calendar size={20} color="#60a5fa" />
                            Daily Production Entry
                        </h2>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                            Record Stock In, Production Input &amp; Finished Output directly — updates dashboard live
                        </div>
                    </div>

                    {/* Date Picker & Quick Navigation */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={() => shiftDate(-1)}
                            title="Previous Day"
                            style={{
                                padding: '0.45rem 0.55rem',
                                borderRadius: '0.5rem',
                                background: 'rgba(255,255,255,0.06)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center'
                            }}
                        >
                            <ChevronLeft size={16} />
                        </button>
                        <input
                            type="date"
                            value={entryDate}
                            onChange={(e) => {
                                if (e.target.value) {
                                    setEntryDate(e.target.value);
                                    setErrorMsg('');
                                }
                            }}
                            style={{
                                padding: '0.42rem 0.7rem',
                                borderRadius: '0.5rem',
                                background: 'var(--bg-primary, #020617)',
                                border: isDateLocked ? '1px solid #ef4444' : '1px solid rgba(96, 165, 250, 0.45)',
                                color: 'var(--text-primary)',
                                fontWeight: 600,
                                fontSize: '0.85rem',
                                fontFamily: 'monospace'
                            }}
                        />
                        <button
                            type="button"
                            onClick={() => shiftDate(1)}
                            title="Next Day"
                            style={{
                                padding: '0.45rem 0.55rem',
                                borderRadius: '0.5rem',
                                background: 'rgba(255,255,255,0.06)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center'
                            }}
                        >
                            <ChevronRight size={16} />
                        </button>
                        {entryDate !== todayISO && (
                            <button
                                type="button"
                                onClick={() => { setEntryDate(todayISO); setErrorMsg(''); }}
                                style={{
                                    padding: '0.42rem 0.7rem',
                                    borderRadius: '0.5rem',
                                    background: 'rgba(96, 165, 250, 0.15)',
                                    border: '1px solid rgba(96, 165, 250, 0.4)',
                                    color: '#60a5fa',
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                Today
                            </button>
                        )}
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginLeft: '0.25rem', display: isMobile ? 'none' : 'inline' }}>
                            {formatDisplayDate(entryDate)}
                        </span>

                        <button
                            type="button"
                            onClick={handleRequestClose}
                            title="Close"
                            style={{
                                marginLeft: '0.5rem',
                                padding: '0.4rem',
                                borderRadius: '0.5rem',
                                background: 'transparent',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-secondary)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center'
                            }}
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Locked Month / Age Lock / Error Alert */}
                {(isDateLocked || errorMsg) && (
                    <div style={{
                        padding: '0.65rem 1.25rem',
                        background: 'rgba(239, 68, 68, 0.14)',
                        borderBottom: '1px solid rgba(239, 68, 68, 0.35)',
                        color: '#fca5a5',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem'
                    }}>
                        {isDateLocked ? <Lock size={16} /> : <AlertCircle size={16} />}
                        <span>
                            {isMonthLockedForUser
                                ? `${entryMonthLabel} is CLOSED & FROZEN. Only an Administrator can add entries for a closed month.`
                                : isAgeLockedForUser
                                    ? `This date is older than the ${entryLockConfig.days}-day lock window. Only Admin can add or edit entries past this period.`
                                    : errorMsg}
                        </span>
                    </div>
                )}

                {/* Admin Override Notice when entering in a Closed Month or past staff lock window */}
                {!isDateLocked && isAdmin && (isMonthLocked || isPastLockWindow) && (
                    <div style={{
                        padding: '0.5rem 1.25rem',
                        background: 'rgba(245, 158, 11, 0.12)',
                        borderBottom: '1px solid rgba(245, 158, 11, 0.3)',
                        color: '#fcd34d',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem'
                    }}>
                        <Lock size={14} />
                        <span>
                            {isMonthLocked
                                ? `Admin Override (${entryMonthLabel} is CLOSED): Entries saved here are automatically recorded in the Monthly Closing Audit Log.`
                                : `Admin Override: This date is older than the ${entryLockConfig.days}-day staff lock window. Non-admin users are locked out from editing it.`}
                        </span>
                    </div>
                )}

                {/* Mobile 3-Tab Switcher */}
                {isMobile && (
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr 1fr',
                        gap: '0.35rem',
                        padding: '0.6rem 0.75rem 0',
                        background: 'rgba(15, 23, 42, 0.9)'
                    }}>
                        {SECTION_CONFIG.map(cfg => {
                            const active = activeMobileTab === cfg.key;
                            const count = queuedEntries.filter(e => e.type === cfg.key).length;
                            return (
                                <button
                                    key={cfg.key}
                                    type="button"
                                    onClick={() => setActiveMobileTab(cfg.key)}
                                    style={{
                                        padding: '0.5rem 0.35rem',
                                        borderRadius: '0.5rem',
                                        border: active ? `1px solid ${cfg.color}` : '1px solid var(--glass-border)',
                                        background: active ? cfg.bgTint : 'rgba(255,255,255,0.03)',
                                        color: active ? cfg.color : 'var(--text-secondary)',
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    {cfg.key === 'stock_in' ? 'Stock In' : cfg.key === 'usage' ? 'Input' : 'Output'}
                                    {count > 0 && ` (${count})`}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Main 3-Column Body */}
                <div style={{
                    flex: 1,
                    overflowY: 'auto',
                    padding: isMobile ? '0.75rem' : '1.15rem 1.5rem',
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))',
                    gap: '1rem'
                }}>
                    {SECTION_CONFIG
                        .filter(cfg => !isMobile || cfg.key === activeMobileTab)
                        .map(renderSectionCard)}
                </div>

                {/* Footer: Live Day Summary + Remarks + Save All */}
                <div style={{
                    padding: isMobile ? '0.85rem 1rem' : '1rem 1.5rem',
                    borderTop: '1px solid var(--glass-border)',
                    background: 'rgba(30, 41, 59, 0.7)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.75rem'
                }}>
                    {/* Live Preview & Remarks Row */}
                    <div style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem'
                    }}>
                        {/* Day Running Totals */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.85rem', fontSize: '0.8rem' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>
                                Day Preview:
                            </span>
                            <span style={{ color: '#60a5fa', fontWeight: 600 }}>
                                Stock In: {dayPreview.stockIn.total.toFixed(1)} kg
                            </span>
                            <span style={{ color: '#fbbf24', fontWeight: 600 }}>
                                Input: {dayPreview.input.total.toFixed(1)} kg
                            </span>
                            <span style={{ color: '#34d399', fontWeight: 600 }}>
                                Output: {dayPreview.output.total.toFixed(1)} kg
                            </span>
                            <span style={{
                                color: '#a78bfa',
                                fontWeight: 700,
                                background: 'rgba(167, 139, 250, 0.14)',
                                padding: '0.15rem 0.5rem',
                                borderRadius: '999px'
                            }}>
                                Eff: {dayPreview.efficiency}%
                            </span>
                        </div>

                        {/* Optional Remarks */}
                        <input
                            type="text"
                            disabled={isDateLocked}
                            placeholder="Optional note / remarks (defaults to Manual Daily Entry)"
                            value={remarks}
                            onChange={(e) => setRemarks(e.target.value)}
                            style={{
                                flex: isMobile ? '1 1 100%' : '0 1 320px',
                                padding: '0.45rem 0.7rem',
                                borderRadius: '0.5rem',
                                background: 'var(--bg-primary, #020617)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem'
                            }}
                        />
                    </div>

                    {/* Action Buttons */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.75rem' }}>
                        <button
                            type="button"
                            onClick={handleRequestClose}
                            disabled={isSaving}
                            style={{
                                padding: '0.6rem 1.25rem',
                                borderRadius: '0.6rem',
                                background: 'transparent',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-secondary)',
                                fontWeight: 600,
                                fontSize: '0.875rem',
                                cursor: 'pointer'
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveAll}
                            disabled={isSaving || isDateLocked || pendingEntries.length === 0}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                padding: '0.65rem 1.5rem',
                                borderRadius: '0.6rem',
                                background: pendingEntries.length > 0 && !isDateLocked
                                    ? 'linear-gradient(135deg, #3b82f6, #10b981)'
                                    : 'rgba(148, 163, 184, 0.2)',
                                border: 'none',
                                color: pendingEntries.length > 0 && !isDateLocked ? '#ffffff' : 'var(--text-secondary)',
                                fontWeight: 700,
                                fontSize: '0.9rem',
                                cursor: (isSaving || isDateLocked || pendingEntries.length === 0) ? 'not-allowed' : 'pointer',
                                opacity: isSaving ? 0.75 : 1,
                                boxShadow: pendingEntries.length > 0 && !isDateLocked ? '0 6px 18px rgba(59, 130, 246, 0.35)' : 'none'
                            }}
                        >
                            {isSaving ? (
                                <>
                                    <RefreshCw size={16} className="animate-spin" />
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <Save size={16} />
                                    Save {pendingEntries.length > 0 ? `${pendingEntries.length} Entr${pendingEntries.length === 1 ? 'y' : 'ies'}` : 'Entries'}
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default DailyProductionEntryModal;
