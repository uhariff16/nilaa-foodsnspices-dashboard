
import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
    Package, Factory, TrendingUp, AlertCircle, Settings, Clock, Zap,
    PlusCircle, ArrowDownCircle, ArrowUpCircle, Plus, Edit2, Trash2,
    Check, X, Lock, CheckCircle, Calendar, ArrowRight, ChevronDown, ChevronUp
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { fetchMonthlyClosingState } from '../utils/monthlyClosingUtils';
import ReconciliationDiscrepancyBanner from './ReconciliationDiscrepancyBanner';
import DailyProductionEntryModal, {
    SECTION_CONFIG,
    buildMaterialOptions,
    getLocalISODate,
    getMonthYearLabel,
    isEntryAgeLocked
} from './DailyProductionEntryModal';

// Images (Relative paths assuming they are in the public/assets or accessible)
// Since we generated them, we'll assume they are served. If not, we fall back to icons.
// For now, I will use the path convention used in the system, or just pass the absolute path for local render if possible, 
// but for a React app typically these go in `public`.
// I will use the file:// protocol if this is a local electron-like renderer, or relative.
// Given strict browser security, local file paths often fail. I will assume standard import or specific path handling.
// For this environment, I'll use the 'file:///' prefix with the absolute path I know, as the user environment seems local.

import GINGER_IMG from '../assets/ginger.png';
import GARLIC_IMG from '../assets/garlic.png';

const MetricCard = ({ title, value, subtext, icon: Icon, trend, image, color, background, borderColor, ...props }) => {
    const themeColor = color || '#60a5fa'; // Default Blue
    return (
        <div style={{
            background: background || 'rgba(255, 255, 255, 0.03)',
            border: `1px solid ${borderColor || 'rgba(255, 255, 255, 0.1)'}`,
            borderRadius: '1rem',
            padding: '1.5rem',
            position: 'relative',
            // Overflow hidden removed to allow tooltips/popups if needed, but mainly to avoid clipping.
            // box-sizing border-box is default.
            display: 'flex',
            flexDirection: 'column',
            minHeight: '200px',
            height: '100%' // Ensure it stretches fills the grid cell for alignment
        }}>
            <div style={{
                position: 'absolute', top: 0, right: 0, padding: '1rem', opacity: 0.1, color: themeColor
            }}>
                {Icon && <Icon size={60} />}
            </div>

            {/* Helper Image Overlay if provided */}
            {image && (
                <div style={{
                    position: 'absolute', top: '1rem', right: '1rem', width: '60px', height: '60px',
                    opacity: 0.8, borderRadius: '50%', overflow: 'hidden', border: '2px solid var(--glass-border)'
                }}>
                    <img src={image} alt="icon" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
            )}

            {props.CustomElement}

            <div style={{ position: 'relative', zIndex: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                    <div style={{
                        padding: '0.5rem', borderRadius: '0.5rem',
                        background: `${themeColor}33`, // 20% opacity using hex if possible, or simple approximation
                        backgroundColor: `color-mix(in srgb, ${themeColor}, transparent 80%)`,
                        color: themeColor
                    }}>
                        {Icon && <Icon size={20} />}
                    </div>
                    <h3 style={{ color: 'var(--text-secondary)', fontSize: '1.1rem', fontWeight: 600, margin: 0 }}>{title}</h3>
                </div>
                <div style={{ fontSize: '1.875rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                    {value}
                </div>
                <div style={{
                    fontSize: '0.75rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.25rem',
                    color: trend === 'up' ? '#34d399' : trend === 'down' ? '#f43f5e' : 'var(--text-secondary)'
                }}>
                    {subtext}
                </div>
            </div>
        </div>
    );
};

// [NEW] Stock Adjustment Modal Component
const StockAdjustmentModal = ({ isOpen, onClose, onSave, isAdmin }) => {
    const [formData, setFormData] = useState({
        date: new Date().toISOString().split('T')[0],
        material: 'GINGER RAW',
        weight: '',
        remarks: ''
    });
    const [isSaving, setIsSaving] = useState(false);

    if (!isOpen) return null;

    const materials = [
        'GINGER RAW', 'GARLIC RAW',
        'GINGER PEELED', 'GARLIC PEELED'
    ];

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!formData.weight || isNaN(formData.weight)) {
            alert("Please enter a valid weight.");
            return;
        }

        setIsSaving(true);
        try {
            const { error } = await supabase
                .from('production_logs')
                .insert([{
                    date: formData.date,
                    type: 'adjustment',
                    material: formData.material,
                    weight: parseFloat(formData.weight),
                    remarks: formData.remarks || 'Manual Adjustment'
                }]);

            if (error) throw error;
            
            alert("Adjustment recorded successfully!");
            onSave();
            onClose();
        } catch (err) {
            console.error("Error saving adjustment:", err);
            alert("Failed to save adjustment: " + err.message);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center',
            justifyContent: 'center', zIndex: 9999, backdropFilter: 'blur(4px)'
        }}>
            <div className="glass-panel" style={{ width: '90%', maxWidth: '450px', padding: '2rem', border: '1px solid var(--accent-color)' }}>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem', color: 'var(--accent-color)' }}>
                    <PlusCircle size={24} /> Stock Adjustment
                </h2>

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Adjustment Date</label>
                        <input
                            type="date"
                            value={formData.date}
                            onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)'
                            }}
                            required
                        />
                    </div>

                     <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Material Type</label>
                        <select
                            value={formData.material}
                            onChange={(e) => setFormData({ ...formData, material: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)'
                            }}
                        >
                            {materials.map(m => (
                                <option key={m} value={m} style={{ background: '#1f2937', color: '#f3f4f6' }}>
                                    {m}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>
                            Weight Change (Kg)
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginLeft: '0.5rem' }}>
                                (Use negative for loss/damage)
                            </span>
                        </label>
                        <input
                            type="number"
                            step="0.01"
                            placeholder="e.g. -5.2"
                            value={formData.weight}
                            onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)'
                            }}
                            required
                        />
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Remarks</label>
                        <textarea
                            placeholder="Reason for adjustment..."
                            value={formData.remarks}
                            onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem', height: '80px',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)', resize: 'none'
                            }}
                        />
                    </div>

                    <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                flex: 1, padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'transparent', border: '1px solid var(--glass-border)',
                                color: 'var(--text-secondary)', cursor: 'pointer'
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving}
                            style={{
                                flex: 2, padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--accent-color)', border: 'none',
                                color: 'white', fontWeight: 600, cursor: 'pointer',
                                opacity: isSaving ? 0.7 : 1
                            }}
                        >
                            {isSaving ? 'Processing...' : 'Record Adjustment'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const PhysicalCountModal = ({ isOpen, onClose, onSave, isAdmin }) => {
    const [formData, setFormData] = useState({
        date: new Date().toISOString().split('T')[0],
        material: 'GINGER RAW',
        weight: '',
        remarks: ''
    });
    const [isSaving, setIsSaving] = useState(false);

    if (!isOpen) return null;

    const materials = [
        'GINGER RAW', 'GARLIC RAW',
        'GINGER PEELED', 'GARLIC PEELED'
    ];

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!formData.weight || isNaN(formData.weight) || parseFloat(formData.weight) < 0) {
            alert("Please enter a valid positive physical count.");
            return;
        }

        setIsSaving(true);
        try {
            const { error } = await supabase
                .from('production_logs')
                .insert([{
                    date: formData.date,
                    type: 'physical_count',
                    material: formData.material,
                    weight: parseFloat(formData.weight),
                    remarks: formData.remarks || 'Physical Stock Count'
                }]);

            if (error) throw error;

            alert("Physical count recorded successfully!");
            onSave();
            onClose();
        } catch (err) {
            console.error("Error saving physical count:", err);
            alert("Failed to save physical count: " + err.message);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center',
            justifyContent: 'center', zIndex: 9999, backdropFilter: 'blur(4px)'
        }}>
            <div className="glass-panel" style={{ width: '90%', maxWidth: '450px', padding: '2rem', border: '1px solid #10b981' }}>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem', color: '#10b981' }}>
                    <PlusCircle size={24} /> Physical Stock Count
                </h2>

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Count Date</label>
                        <input
                            type="date"
                            value={formData.date}
                            onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)'
                            }}
                            required
                        />
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Material Type</label>
                        <select
                            value={formData.material}
                            onChange={(e) => setFormData({ ...formData, material: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)'
                            }}
                        >
                            {materials.map(m => (
                                <option key={m} value={m} style={{ background: '#1f2937', color: '#f3f4f6' }}>
                                    {m}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>
                            Physical Weight (Kg)
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginLeft: '0.5rem' }}>
                                (Must be a positive value)
                            </span>
                        </label>
                        <input
                            type="number"
                            step="0.01"
                            placeholder="e.g. 150.5"
                            value={formData.weight}
                            onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)'
                            }}
                            required
                        />
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Remarks</label>
                        <textarea
                            placeholder="e.g. June End Stock Take..."
                            value={formData.remarks}
                            onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                            style={{
                                width: '100%', padding: '0.75rem', borderRadius: '0.5rem', height: '80px',
                                background: 'var(--glass-highlight)', border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)', resize: 'none'
                            }}
                        />
                    </div>

                    <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                flex: 1, padding: '0.75rem', borderRadius: '0.5rem',
                                background: 'transparent', border: '1px solid var(--glass-border)',
                                color: 'var(--text-secondary)', cursor: 'pointer'
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving}
                            style={{
                                flex: 2, padding: '0.75rem', borderRadius: '0.5rem',
                                background: '#10b981', border: 'none',
                                color: 'white', fontWeight: 600, cursor: 'pointer',
                                opacity: isSaving ? 0.7 : 1
                            }}
                        >
                            {isSaving ? 'Processing...' : 'Record Count'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

// Standalone Log Table with Inline Quick-Add, Edit & Delete
const ProductionLogTable = ({
    title,
    typeKey,
    count,
    color,
    items,
    materialOptions = [],
    defaultMaterial = '',
    canAdd = false,
    canEdit = false,
    canDelete = false,
    isAdmin = false,
    lockedMonths = [],
    entryLockConfig = { enabled: true, days: 7 },
    onMutated,
    onNotify
}) => {
    const [showQuickAdd, setShowQuickAdd] = useState(false);
    const [quickDate, setQuickDate] = useState(() => getLocalISODate());
    const [quickMaterial, setQuickMaterial] = useState(defaultMaterial || materialOptions[0] || '');
    const [quickCustomMat, setQuickCustomMat] = useState('');
    const [quickIsCustom, setQuickIsCustom] = useState(false);
    const [quickWeight, setQuickWeight] = useState('');
    const [isAdding, setIsAdding] = useState(false);

    const [editingId, setEditingId] = useState(null);
    const [editDate, setEditDate] = useState('');
    const [editMaterial, setEditMaterial] = useState('');
    const [editWeight, setEditWeight] = useState('');
    const [isUpdating, setIsUpdating] = useState(false);
    const [deletingId, setDeletingId] = useState(null);

    const quickWeightRef = useRef(null);

    const formatDateFull = (isoString) => {
        if (!isoString) return '';
        const parts = isoString.split('-');
        if (parts.length !== 3) return isoString;
        return `${parts[2]}-${parts[1]}-${parts[0]}`;
    };

    const isMonthLocked = (isoDate) => {
        const label = getMonthYearLabel(isoDate);
        return Boolean(label && lockedMonths.includes(label));
    };

    const isMonthLockedForUser = (isoDate) => {
        return !isAdmin && isMonthLocked(isoDate);
    };

    const isAgeLockedForUser = (isoDate) => {
        return !isAdmin && isEntryAgeLocked(isoDate, entryLockConfig);
    };

    const getLockReason = (isoDate) => {
        if (isMonthLockedForUser(isoDate)) {
            return `${getMonthYearLabel(isoDate)} is CLOSED & FROZEN. Only Admin can modify entries in a closed month.`;
        }
        if (isAgeLockedForUser(isoDate)) {
            const d = entryLockConfig?.days ?? 7;
            return `Entries older than ${d} day${d === 1 ? '' : 's'} are locked. Only Admin can add, edit, or delete them.`;
        }
        return null;
    };

    const handleToggleQuickAdd = () => {
        setShowQuickAdd(prev => {
            const next = !prev;
            if (next) {
                setQuickDate(getLocalISODate());
                setQuickWeight('');
                setTimeout(() => quickWeightRef.current?.focus(), 0);
            }
            return next;
        });
    };

    const handleQuickAddSubmit = async (e) => {
        e.preventDefault();
        const lockReason = getLockReason(quickDate);
        if (lockReason) {
            onNotify?.('error', lockReason);
            return;
        }

        const mat = (quickIsCustom ? quickCustomMat : quickMaterial).trim();
        const wt = parseFloat(quickWeight);
        if (!mat) {
            onNotify?.('error', 'Please select or enter a material name.');
            return;
        }
        if (!quickWeight || isNaN(wt) || wt <= 0) {
            onNotify?.('error', 'Please enter a valid weight greater than 0 kg.');
            return;
        }
        if (isAdmin && isMonthLocked(quickDate)) {
            const mLabel = getMonthYearLabel(quickDate);
            if (!window.confirm(`${mLabel} is CLOSED & FROZEN.\n\nAdding this production entry as Admin will be recorded in the Monthly Closing Audit Log. Continue?`)) {
                return;
            }
        }

        setIsAdding(true);
        try {
            const { error } = await supabase
                .from('production_logs')
                .insert([{
                    date: quickDate,
                    type: typeKey,
                    material: mat,
                    weight: Number(wt.toFixed(2)),
                    remarks: 'Manual Daily Entry'
                }]);

            if (error) throw error;

            setQuickWeight('');
            if (quickIsCustom) {
                setQuickCustomMat('');
                setQuickIsCustom(false);
                setQuickMaterial(mat);
            }
            await onMutated?.({ action: 'add', count: 1, date: quickDate, material: mat, weight: wt });
            setTimeout(() => quickWeightRef.current?.focus(), 0);
        } catch (err) {
            console.error('Quick add failed:', err);
            onNotify?.('error', `Failed to save entry: ${err.message}`);
        } finally {
            setIsAdding(false);
        }
    };

    const startEdit = (item) => {
        setEditingId(item.id);
        setEditDate(item.date);
        setEditMaterial(item.material);
        setEditWeight(String(item.weight));
    };

    const cancelEdit = () => {
        setEditingId(null);
        setEditDate('');
        setEditMaterial('');
        setEditWeight('');
    };

    const handleSaveEdit = async (item) => {
        const origLock = getLockReason(item.date);
        const newLock = getLockReason(editDate);
        if (origLock || newLock) {
            onNotify?.('error', origLock || newLock);
            return;
        }
        const wt = parseFloat(editWeight);
        const mat = String(editMaterial || '').trim();
        if (!editDate || !mat || isNaN(wt) || wt <= 0) {
            onNotify?.('error', 'Please provide a valid date, material, and positive weight.');
            return;
        }
        if (isAdmin && (isMonthLocked(item.date) || isMonthLocked(editDate))) {
            const mLabel = getMonthYearLabel(isMonthLocked(item.date) ? item.date : editDate);
            if (!window.confirm(`${mLabel} is CLOSED & FROZEN.\n\nEditing this production entry as Admin will be recorded in the Monthly Closing Audit Log. Continue?`)) {
                return;
            }
        }

        setIsUpdating(true);
        try {
            const { error } = await supabase
                .from('production_logs')
                .update({
                    date: editDate,
                    material: mat,
                    weight: Number(wt.toFixed(2))
                })
                .eq('id', item.id);

            if (error) throw error;

            cancelEdit();
            await onMutated?.({ action: 'edit', date: editDate, material: mat, weight: wt });
        } catch (err) {
            console.error('Inline edit failed:', err);
            onNotify?.('error', `Failed to update record: ${err.message}`);
        } finally {
            setIsUpdating(false);
        }
    };

    const handleDelete = async (item) => {
        const lockReason = getLockReason(item.date);
        if (lockReason) {
            onNotify?.('error', lockReason);
            return;
        }
        const closedWarn = (isAdmin && isMonthLocked(item.date))
            ? `\n\nWARNING: ${getMonthYearLabel(item.date)} is CLOSED & FROZEN. This Admin deletion will be recorded in the Monthly Closing Audit Log.`
            : '';
        if (!window.confirm(`Delete ${Number(item.weight).toFixed(1)} kg of "${item.material}" on ${formatDateFull(item.date)}?${closedWarn}`)) {
            return;
        }

        setDeletingId(item.id);
        try {
            const { error } = await supabase
                .from('production_logs')
                .delete()
                .eq('id', item.id);

            if (error) throw error;

            await onMutated?.({ action: 'delete', date: item.date, material: item.material, weight: item.weight });
        } catch (err) {
            console.error('Inline delete failed:', err);
            onNotify?.('error', `Failed to delete record: ${err.message}`);
        } finally {
            setDeletingId(null);
        }
    };

    const showActionsCol = canEdit || canDelete;
    const gridCols = showActionsCol ? '86px 1fr 62px 50px' : '90px 1fr 70px';

    return (
        <div style={{
            background: 'var(--glass-highlight)',
            border: '1px solid var(--glass-border)',
            borderRadius: '1rem',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            minHeight: '400px'
        }}>
            {/* Table Header */}
            <div style={{
                padding: '0.9rem 1rem',
                background: 'var(--glass-highlight)',
                borderBottom: '1px solid var(--glass-border)',
                fontWeight: 600,
                color: color,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem'
            }}>
                <span>{title}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span style={{ fontSize: '0.75rem', background: 'var(--glass-border)', padding: '0.12rem 0.5rem', borderRadius: '0.25rem', color: 'var(--text-primary)' }}>
                        {count} Records
                    </span>
                    {canAdd && (
                        <button
                            type="button"
                            onClick={handleToggleQuickAdd}
                            title={`Quick add entry to ${title}`}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.2rem',
                                padding: '0.2rem 0.55rem',
                                borderRadius: '0.35rem',
                                border: `1px solid ${color}`,
                                background: showQuickAdd ? color : 'transparent',
                                color: showQuickAdd ? '#0f172a' : color,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease'
                            }}
                        >
                            {showQuickAdd ? <X size={12} /> : <Plus size={12} />}
                            {showQuickAdd ? 'Close' : 'Add'}
                        </button>
                    )}
                </div>
            </div>

            {/* Inline Quick-Add Strip */}
            {canAdd && showQuickAdd && (
                <form
                    onSubmit={handleQuickAddSubmit}
                    style={{
                        padding: '0.65rem 0.75rem',
                        background: 'rgba(15, 23, 42, 0.7)',
                        borderBottom: `1px solid ${color}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.45rem'
                    }}
                >
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
                        <input
                            type="date"
                            value={quickDate}
                            onChange={(e) => setQuickDate(e.target.value)}
                            required
                            style={{
                                width: '100%',
                                padding: '0.35rem 0.45rem',
                                borderRadius: '0.35rem',
                                background: 'var(--bg-primary, #020617)',
                                border: (isMonthLockedForUser(quickDate) || isAgeLockedForUser(quickDate)) ? '1px solid #ef4444' : (isMonthLocked(quickDate) ? '1px solid #f59e0b' : '1px solid var(--glass-border)'),
                                color: 'var(--text-primary)',
                                fontSize: '0.75rem',
                                fontFamily: 'monospace'
                            }}
                        />
                        <select
                            value={quickIsCustom ? '__CUSTOM__' : quickMaterial}
                            onChange={(e) => {
                                if (e.target.value === '__CUSTOM__') {
                                    setQuickIsCustom(true);
                                    setQuickCustomMat('');
                                } else {
                                    setQuickIsCustom(false);
                                    setQuickMaterial(e.target.value);
                                    setTimeout(() => quickWeightRef.current?.focus(), 0);
                                }
                            }}
                            style={{
                                width: '100%',
                                padding: '0.35rem 0.45rem',
                                borderRadius: '0.35rem',
                                background: 'var(--bg-primary, #020617)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                fontSize: '0.75rem'
                            }}
                        >
                            {materialOptions.map(m => (
                                <option key={m} value={m} style={{ background: '#1e293b', color: '#f8fafc' }}>{m}</option>
                            ))}
                            <option value="__CUSTOM__" style={{ background: '#1e293b', color: '#fbbf24' }}>+ Custom...</option>
                        </select>
                    </div>
                    {quickIsCustom && (
                        <input
                            type="text"
                            placeholder="Custom material name..."
                            value={quickCustomMat}
                            onChange={(e) => setQuickCustomMat(e.target.value)}
                            required
                            style={{
                                width: '100%',
                                padding: '0.35rem 0.5rem',
                                borderRadius: '0.35rem',
                                background: 'var(--bg-primary, #020617)',
                                border: `1px solid ${color}`,
                                color: 'var(--text-primary)',
                                fontSize: '0.75rem'
                            }}
                        />
                    )}
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <input
                            ref={quickWeightRef}
                            type="number"
                            step="0.01"
                            min="0.01"
                            inputMode="decimal"
                            placeholder="Weight (Kgs)"
                            value={quickWeight}
                            onChange={(e) => setQuickWeight(e.target.value)}
                            required
                            style={{
                                flex: 1,
                                padding: '0.38rem 0.55rem',
                                borderRadius: '0.35rem',
                                background: 'var(--bg-primary, #020617)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem',
                                fontWeight: 600,
                                fontFamily: 'monospace'
                            }}
                        />
                        <button
                            type="submit"
                            disabled={isAdding || isMonthLockedForUser(quickDate) || isAgeLockedForUser(quickDate)}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                padding: '0 0.75rem',
                                borderRadius: '0.35rem',
                                background: color,
                                color: '#0f172a',
                                border: 'none',
                                fontWeight: 700,
                                fontSize: '0.76rem',
                                cursor: (isAdding || isMonthLockedForUser(quickDate) || isAgeLockedForUser(quickDate)) ? 'not-allowed' : 'pointer',
                                opacity: (isAdding || isMonthLockedForUser(quickDate) || isAgeLockedForUser(quickDate)) ? 0.5 : 1
                            }}
                        >
                            <Check size={14} /> {isAdding ? '...' : 'Save'}
                        </button>
                    </div>
                </form>
            )}

            {/* Column Headers */}
            <div style={{
                display: 'grid', gridTemplateColumns: gridCols, gap: '0.4rem', padding: '0.5rem 0.75rem',
                borderBottom: '1px solid var(--glass-border)',
                fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase'
            }}>
                <div>Date</div>
                <div>Material</div>
                <div style={{ textAlign: 'right' }}>Kgs</div>
                {showActionsCol && <div style={{ textAlign: 'right' }}>Act</div>}
            </div>

            {/* Rows */}
            <div style={{ overflowY: 'auto', flex: 1, paddingBottom: '0.5rem' }} className="custom-scrollbar">
                {items.length === 0 ? (
                    <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem', opacity: 0.7 }}>
                        No records for this period.
                    </div>
                ) : items.map((item, i) => {
                    const matUpper = String(item.material).trim().toUpperCase();
                    const isHighlightOS = matUpper.startsWith('OS') || matUpper.includes('OPENING') || matUpper.includes('B/F');
                    const rowColor = isHighlightOS ? '#f59e0b' : '#e5e7eb';
                    const weightColor = isHighlightOS ? '#f59e0b' : color;
                    const rowLocked = isMonthLocked(item.date);
                    const rowAgeLocked = isEntryAgeLocked(item.date, entryLockConfig);
                    const isManaged = Boolean(item.isReconciliationManaged);
                    const isRowLockedForUser = isManaged || !item.id || (!isAdmin && (rowLocked || rowAgeLocked));
                    const isEditingThis = editingId !== null && item.id && editingId === item.id;

                    if (isEditingThis) {
                        return (
                            <div
                                key={item.id || i}
                                style={{
                                    padding: '0.55rem 0.65rem',
                                    borderBottom: `1px solid ${color}`,
                                    background: 'rgba(15, 23, 42, 0.85)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.4rem'
                                }}
                            >
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem' }}>
                                    <input
                                        type="date"
                                        value={editDate}
                                        onChange={(e) => setEditDate(e.target.value)}
                                        style={{
                                            width: '100%', padding: '0.3rem 0.4rem', borderRadius: '0.3rem',
                                            background: 'var(--bg-primary, #020617)', border: '1px solid var(--glass-border)',
                                            color: 'var(--text-primary)', fontSize: '0.74rem', fontFamily: 'monospace'
                                        }}
                                    />
                                    <input
                                        type="text"
                                        list={`mat-list-${typeKey}`}
                                        value={editMaterial}
                                        onChange={(e) => setEditMaterial(e.target.value)}
                                        style={{
                                            width: '100%', padding: '0.3rem 0.4rem', borderRadius: '0.3rem',
                                            background: 'var(--bg-primary, #020617)', border: '1px solid var(--glass-border)',
                                            color: 'var(--text-primary)', fontSize: '0.74rem'
                                        }}
                                    />
                                    <datalist id={`mat-list-${typeKey}`}>
                                        {materialOptions.map(m => <option key={m} value={m} />)}
                                    </datalist>
                                </div>
                                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0.01"
                                        value={editWeight}
                                        onChange={(e) => setEditWeight(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleSaveEdit(item);
                                            } else if (e.key === 'Escape') {
                                                cancelEdit();
                                            }
                                        }}
                                        style={{
                                            flex: 1, padding: '0.3rem 0.45rem', borderRadius: '0.3rem',
                                            background: 'var(--bg-primary, #020617)', border: `1px solid ${color}`,
                                            color: 'var(--text-primary)', fontSize: '0.8rem', fontWeight: 600, fontFamily: 'monospace'
                                        }}
                                    />
                                    <button
                                        type="button"
                                        disabled={isUpdating}
                                        onClick={() => handleSaveEdit(item)}
                                        title="Save changes"
                                        style={{
                                            padding: '0.32rem 0.55rem', borderRadius: '0.3rem', border: 'none',
                                            background: '#10b981', color: '#0f172a', fontWeight: 700,
                                            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.72rem'
                                        }}
                                    >
                                        <Check size={13} /> Save
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isUpdating}
                                        onClick={cancelEdit}
                                        title="Cancel"
                                        style={{
                                            padding: '0.32rem 0.45rem', borderRadius: '0.3rem',
                                            border: '1px solid var(--glass-border)', background: 'transparent',
                                            color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center'
                                        }}
                                    >
                                        <X size={13} />
                                    </button>
                                </div>
                            </div>
                        );
                    }

                    return (
                        <div key={item.id || i} style={{
                            display: 'grid', gridTemplateColumns: gridCols, gap: '0.4rem', padding: '0.48rem 0.75rem',
                            borderBottom: '1px solid var(--glass-border)',
                            fontSize: '0.84rem',
                            alignItems: 'center'
                        }}>
                            <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>{formatDateFull(item.date)}</div>
                            <div style={{ color: rowColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.remarks ? `${item.material} — ${item.remarks}` : item.material}>
                                {item.material}
                            </div>
                            <div style={{ textAlign: 'right', color: weightColor, fontWeight: 500 }}>
                                {Number(item.weight).toFixed(1)}
                            </div>
                            {showActionsCol && (
                                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.25rem' }}>
                                    {isRowLockedForUser ? (
                                        <span
                                            title={
                                                isManaged
                                                    ? 'Managed via Excel Reconciliation (locked from direct edit)'
                                                    : rowLocked
                                                        ? 'Month is locked in System Settings'
                                                        : (!isAdmin && rowAgeLocked)
                                                            ? `Locked after ${entryLockConfig?.days ?? 7} day${(entryLockConfig?.days ?? 7) === 1 ? '' : 's'} — Only Admin can edit or delete`
                                                            : 'Read-only record'
                                            }
                                            style={{ color: (!isAdmin && rowAgeLocked) ? '#f59e0b' : 'var(--text-secondary)', opacity: (!isAdmin && rowAgeLocked) ? 0.85 : 0.45, display: 'flex', alignItems: 'center', padding: '0.15rem' }}
                                        >
                                            <Lock size={12} />
                                        </span>
                                    ) : (
                                        <>
                                            {canEdit && (
                                                <button
                                                    type="button"
                                                    onClick={() => startEdit(item)}
                                                    title={isAdmin && rowAgeLocked ? `Locked for staff (>${entryLockConfig?.days ?? 7}d) — Admin can edit` : 'Edit record'}
                                                    style={{
                                                        background: 'transparent', border: 'none',
                                                        color: isAdmin && rowAgeLocked ? '#fbbf24' : '#94a3b8',
                                                        cursor: 'pointer', padding: '0.15rem', display: 'flex', alignItems: 'center'
                                                    }}
                                                >
                                                    <Edit2 size={13} />
                                                </button>
                                            )}
                                            {canDelete && (
                                                <button
                                                    type="button"
                                                    disabled={deletingId === item.id}
                                                    onClick={() => handleDelete(item)}
                                                    title={isAdmin && rowAgeLocked ? `Locked for staff (>${entryLockConfig?.days ?? 7}d) — Admin can delete` : 'Delete record'}
                                                    style={{
                                                        background: 'transparent', border: 'none', color: '#f87171',
                                                        cursor: deletingId === item.id ? 'wait' : 'pointer',
                                                        padding: '0.15rem', display: 'flex', alignItems: 'center',
                                                        opacity: deletingId === item.id ? 0.4 : 0.85
                                                    }}
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

const ProductionDashboard = ({ data = {}, selectedMonth, selectedYear, isAdmin, role, onRefreshProduction, closedMonths: propClosedMonths = null }) => {
    const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 1024);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);


    const [showSettings, setShowSettings] = useState(false);
    const [showDailyEntry, setShowDailyEntry] = useState(false);
    const [expandedPerfCards, setExpandedPerfCards] = useState({});
    const [lockedMonths, setLockedMonths] = useState([]);
    const [entryLockConfig, setEntryLockConfig] = useState({ enabled: true, days: 7 });
    const [toast, setToast] = useState(null);
    const toastTimerRef = useRef(null);
    const [adjustments, setAdjustments] = useState([]);
    const [wastageSettings, setWastageSettings] = useState(() => {
        const saved = localStorage.getItem('productionWastageSettings');
        return saved ? JSON.parse(saved) : { ginger: 10, garlic: 3 };
    });

    // Role capabilities: authorized roles can add/edit/delete within the configured lock window;
    // once past the lock window, ONLY Admin can edit or delete.
    const isAdminUser = Boolean(isAdmin || role === 'admin');
    const canAddEntry = Boolean(isAdminUser || role === 'financial_controller' || role === 'data_entry');
    const canEditEntry = canAddEntry;
    const canDeleteEntry = canAddEntry;

    const showToast = (type, message) => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ type, message });
        toastTimerRef.current = setTimeout(() => setToast(null), 5500);
    };

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    // Fetch Locked Months (merged from monthly_closings + system_settings) & Production Entry Auto-Lock config
    useEffect(() => {
        const fetchLockSettings = async () => {
            try {
                const [settingsRes, closingState] = await Promise.all([
                    supabase
                        .from('system_settings')
                        .select('key, value')
                        .in('key', ['locked_months', 'production_entry_lock_enabled', 'production_entry_lock_days']),
                    fetchMonthlyClosingState()
                ]);

                const settingsRows = settingsRes?.data;
                const mergedClosed = new Set(closingState?.closedMonths || []);
                if (Array.isArray(propClosedMonths)) {
                    propClosedMonths.forEach(m => mergedClosed.add(m));
                }

                if (Array.isArray(settingsRows)) {
                    let enabled = true;
                    let days = 7;
                    settingsRows.forEach(row => {
                        if (row.key === 'production_entry_lock_enabled') {
                            enabled = row.value !== 'false';
                        } else if (row.key === 'production_entry_lock_days') {
                            const parsedDays = parseInt(row.value, 10);
                            if (!isNaN(parsedDays) && parsedDays >= 0) days = parsedDays;
                        }
                    });
                    setEntryLockConfig({ enabled, days });
                }
                setLockedMonths(Array.from(mergedClosed));
            } catch (err) {
                console.error('Error fetching production lock settings:', err);
            }
        };
        fetchLockSettings();
    }, [propClosedMonths]);

    // Material dropdown options merged with existing historical entries
    const materialOptionsMap = useMemo(() => {
        const map = {};
        SECTION_CONFIG.forEach(cfg => {
            map[cfg.key] = buildMaterialOptions(cfg, data[cfg.dataKey]);
        });
        return map;
    }, [data]);

    const handleProductionMutated = async ({ action = 'add', count = 1, date, material, weight } = {}) => {
        if (onRefreshProduction) {
            await onRefreshProduction();
        }
        const entryMonth = getMonthYearLabel(date);
        const isOutsideSelectedMonth = selectedMonth && selectedMonth !== 'Overall' && entryMonth && entryMonth !== selectedMonth;
        const formattedDate = date ? date.split('-').reverse().join('-') : '';

        if (action === 'add') {
            const baseMsg = count > 1
                ? `Saved ${count} production entries for ${formattedDate}.`
                : `Added ${Number(weight).toFixed(1)} kg ${material} for ${formattedDate}.`;
            const hint = isOutsideSelectedMonth
                ? ` Switch month filter to ${entryMonth} to view in tables.`
                : '';
            showToast('success', baseMsg + hint);
        } else if (action === 'edit') {
            showToast('success', `Updated record (${material} — ${Number(weight).toFixed(1)} kg).`);
        } else if (action === 'delete') {
            showToast('success', `Deleted record (${material} — ${Number(weight).toFixed(1)} kg).`);
        }
    };

    // Fetch Manual Adjustments from DB
    const fetchAdjustments = async () => {
        try {
            const { data: logs, error } = await supabase
                .from('production_logs')
                .select('*')
                .eq('type', 'adjustment')
                .order('date', { ascending: false });

            if (error) throw error;
            setAdjustments(logs || []);
        } catch (err) {
            console.error("Error fetching adjustments:", err);
        }
    };

    useEffect(() => {
        fetchAdjustments();
    }, []);

    // Save handler
    const saveSettings = () => {
        localStorage.setItem('productionWastageSettings', JSON.stringify(wastageSettings));
        setShowSettings(false);
        // Force calculation update via state change is automatic
        alert("Wastage Settings Saved & Calculations Updated!");
    };
    // Data processing starts immediately (Hooks must be unconditional)

    // Filter data based on selection
    // Filter data based on selection
    const filterByMonth = (items) => {
        if (!items) return [];
        if (selectedMonth === 'Overall') {
            // Strict Year Filtering
            if (selectedYear) {
                return items.filter(item => item.date && item.date.startsWith(selectedYear));
            }
            return items;
        }
        const [selMonth, selYear] = selectedMonth.split(' ');
        const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
        const targetPrefix = `${selYear}-${monthMap[selMonth]}`;
        return items.filter(item => item.date && item.date.startsWith(targetPrefix));
    };

    const stockIn = useMemo(() => filterByMonth(data.stockIn), [data, selectedMonth, selectedYear]);
    const preProd = useMemo(() => filterByMonth(data.preProduction), [data, selectedMonth, selectedYear]);
    const postProd = useMemo(() => filterByMonth(data.postProduction), [data, selectedMonth, selectedYear]);

    // KPI Calculations
    const totalStockVal = stockIn.reduce((sum, item) => sum + item.weight, 0);
    const totalOutput = postProd.reduce((sum, item) => sum + item.weight, 0);

    // Ginger & Garlic Specifics
    let gingerIn = 0, gingerOut = 0;
    let garlicIn = 0, garlicOut = 0;
    const normalizeStr = (str) => String(str).toLowerCase();

    // Prepare Split Lists for "Production Input" Box
    const gingerUsageList = [];
    const garlicUsageList = [];

    // --- Stock Logic: Cumulative Balance ---
    // Efficiently calculate Opening + In - Out up to selected month end
    const cumulativeBalances = useMemo(() => {
        if (!data.stockIn || !data.preProduction) return { ginger: 0, garlic: 0 };

        let limitDate = '9999-12-31'; // Default: Include Everything

        if (selectedMonth !== 'Overall') {
            const [selMonth, selYear] = selectedMonth.split(' ');
            const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
            // Calculate "Next Month" prefix to filter strictly < Next Month
            let mInt = parseInt(monthMap[selMonth]);
            let yInt = parseInt(selYear);

            mInt++;
            if (mInt > 12) { mInt = 1; yInt++; }

            const mStr = String(mInt).padStart(2, '0');
            limitDate = `${yInt}-${mStr}`; // e.g., "2024-12"
        }

        // Helper for cumulative sum
        const calcSum = (items, key) => items.reduce((sum, item) => {
            // Include if item.date < limitDate (Strictly less than start of next month)
            // item.date (YYYY-MM-DD) < "YYYY-MM" works for comparison
            if (item.date && item.date < limitDate) {
                const mat = normalizeStr(item.material);
                if (mat.includes(key)) return sum + item.weight;
            }
            return sum;
        }, 0);

        const gingerInTotal = calcSum(data.stockIn, 'ginger');
        const garlicInTotal = calcSum(data.stockIn, 'garlic');
        const gingerOutTotal = calcSum(data.preProduction, 'ginger');
        const garlicOutTotal = calcSum(data.preProduction, 'garlic');

        return {
            ginger: gingerInTotal - gingerOutTotal,
            garlic: garlicInTotal - garlicOutTotal
        };

    }, [data, selectedMonth, selectedYear]);

    // --- Production Logic: Flow (Selected Month Only) ---
    // --- Production Input Logic ---
    // User Request: Pre Production(excel) = Production Input(dashboard)
    // We simply sum the filtered preProd array.
    const totalPreProd = preProd.reduce((sum, item) => sum + item.weight, 0);
    const sortedPreProd = [...preProd].sort((a, b) => b.date.localeCompare(a.date));

    // Helper to identify Opening Stock - MADE MORE ROBUST FOR DEBUGGING
    const isOS = (item) => {
        if (!item || !item.material) return false;
        // Fix: Convert to string safely before trim to prevent crash on numbers
        const matUpper = String(item.material).trim().toUpperCase();
        if (matUpper.includes('PASTE') || matUpper.includes('PEELED')) return false;

        // Broader checks for Opening Stock
        const isOpening =
            matUpper.startsWith('OS') ||
            matUpper.startsWith('O.S') ||
            matUpper.includes('OPENING') ||
            matUpper.includes('B/F');

        return isOpening;
    };

    // DEBUG: Normalize Helper (Ensuring we have it if it was missing/hard to find, or just use local)
    // If it already exists, this might shadow it, but if it's 'var' or function it might be fine.
    // Safest is to use a local name if we aren't sure.


    // Helper: Normalize String (Renamed to avoid conflict)
    const localNormalizeStr = (str) => String(str || '').toLowerCase().trim();

    // Calculate Monthly Ledger for Stock (Sequential)
    const monthlyStockLedger = useMemo(() => {
        if (!data.stockIn || !data.preProduction) return {};


        // 1. Gather all unique months and sort them
        const allDates = [
            ...data.stockIn.map(i => i.date),
            ...data.preProduction.map(i => i.date)
        ].filter(d => d);

        // Helper to get YYYY-MM
        const getMonthKey = (dateStr) => {
            // dateStr is YYYY-MM-DD
            return dateStr.substring(0, 7);
        };

        const uniqueMonths = [...new Set(allDates.map(getMonthKey))].sort();

        const ledger = {};
        let runningRawGinger = 0;
        let runningRawGarlic = 0;
        let runningPeeledGinger = 0;
        let runningPeeledGarlic = 0;

        uniqueMonths.forEach(monthKey => {
            // Filter items for this month
            const inItemsAll = (data.stockIn || []).filter(i => i.date && i.date.startsWith(monthKey));
            const usageItems = (data.preProduction || []).filter(i => i.date && i.date.startsWith(monthKey));
            const prodItems = (data.postProduction || []).filter(i => i.date && i.date.startsWith(monthKey));
            const monthAdjustments = adjustments.filter(i => i.date && i.date.startsWith(monthKey));

            // 1. RAW STOCK CALCULATION
            const osItems = inItemsAll.filter(isOS);
            const purchaseItems = inItemsAll.filter(i => !isOS(i));

            const explicitGingerOS = osItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('ginger') && !norm.includes('garlic') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);
            const explicitGarlicOS = osItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('garlic') && !norm.includes('ginger') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);

            const gingerIn = purchaseItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('ginger') && !norm.includes('garlic') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);
            const garlicIn = purchaseItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('garlic') && !norm.includes('ginger') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);

            const gingerRawAdjustment = monthAdjustments.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('ginger') && norm.includes('raw')) ? acc + i.weight : acc;
            }, 0);
            const garlicRawAdjustment = monthAdjustments.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('garlic') && norm.includes('raw')) ? acc + i.weight : acc;
            }, 0);

            const gingerOpening = explicitGingerOS > 0 ? explicitGingerOS : runningRawGinger;
            const garlicOpening = explicitGarlicOS > 0 ? explicitGarlicOS : runningRawGarlic;

            const gingerTotalRawIn = gingerOpening + gingerIn + gingerRawAdjustment;
            const garlicTotalRawIn = garlicOpening + garlicIn + garlicRawAdjustment;

            const gingerWastage = usageItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                if (norm.includes('ginger') && !norm.includes('garlic') && !norm.includes('paste') && !norm.includes('peeled')) {
                    return acc + i.weight;
                }
                return acc;
            }, 0);
            const garlicWastage = usageItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                if (norm.includes('garlic') && !norm.includes('ginger') && !norm.includes('paste') && !norm.includes('peeled')) {
                    return acc + i.weight;
                }
                return acc;
            }, 0);

            const gingerRawClosing = gingerTotalRawIn - gingerWastage;
            const garlicRawClosing = garlicTotalRawIn - garlicWastage;

            // 2. PROCESS (PEELED) STOCK CALCULATION
            const gingerPeeledIn = usageItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                if (norm.includes('ginger') && norm.includes('peeled')) {
                    return acc + i.weight;
                }
                // If weight not explicitly logged as PEELED, we estimate based on usage - wastage
                if (norm.includes('ginger') && !norm.includes('garlic') && !norm.includes('paste') && !norm.includes('peeled')) {
                    return acc + (i.weight * (1 - wastageSettings.ginger / 100));
                }
                return acc;
            }, 0);

            const garlicPeeledIn = usageItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                if (norm.includes('garlic') && norm.includes('peeled')) {
                    return acc + i.weight;
                }
                if (norm.includes('garlic') && !norm.includes('ginger') && !norm.includes('paste') && !norm.includes('peeled')) {
                    return acc + (i.weight * (1 - wastageSettings.garlic / 100));
                }
                return acc;
            }, 0);

            const gingerPeeledOut = prodItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('ginger') && !norm.includes('garlic')) ? acc + i.weight : acc;
            }, 0);
            const garlicPeeledOut = prodItems.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('garlic') && !norm.includes('ginger')) ? acc + i.weight : acc;
            }, 0);

            const gingerPeeledAdjustment = monthAdjustments.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('ginger') && norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);
            const garlicPeeledAdjustment = monthAdjustments.reduce((acc, i) => {
                const norm = localNormalizeStr(i.material);
                return (norm.includes('garlic') && norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);

            const gingerPeeledOpening = runningPeeledGinger;
            const garlicPeeledOpening = runningPeeledGarlic;

            const gingerPeeledClosing = gingerPeeledOpening + gingerPeeledIn - gingerPeeledOut + gingerPeeledAdjustment;
            const garlicPeeledClosing = garlicPeeledOpening + garlicPeeledIn - garlicPeeledOut + garlicPeeledAdjustment;

            runningRawGinger = gingerRawClosing;
            runningRawGarlic = garlicRawClosing;
            runningPeeledGinger = gingerPeeledClosing;
            runningPeeledGarlic = garlicPeeledClosing;

            ledger[monthKey] = {
                ginger: { opening: gingerOpening, in: gingerIn, out: gingerWastage, closing: gingerRawClosing, adjustment: gingerRawAdjustment },
                garlic: { opening: garlicOpening, in: garlicIn, out: garlicWastage, closing: garlicRawClosing, adjustment: garlicRawAdjustment },
                peeled: {
                    ginger: { opening: gingerPeeledOpening, in: gingerPeeledIn, out: gingerPeeledOut, closing: gingerPeeledClosing, adjustment: gingerPeeledAdjustment },
                    garlic: { opening: garlicPeeledOpening, in: garlicPeeledIn, out: garlicPeeledOut, closing: garlicPeeledClosing, adjustment: garlicPeeledAdjustment }
                }
            };
        });

        // 'Overall' key for latest closing
        ledger['Overall'] = {
            ginger: { closing: runningRawGinger },
            garlic: { closing: runningRawGarlic }
        };

        return ledger;
    }, [data, wastageSettings]); // Re-calculate when settings change

    // Determine Stock Value based on Selection
    let gingerBalance = 0;
    let garlicBalance = 0;
    let balanceLabel = "Total Purchase (Stock In)";
    let availableLabel = "Currently Available";

    let gingerAvailable = 0;
    let garlicAvailable = 0;
    let gingerWastageDisp = 0;
    let garlicWastageDisp = 0;

    let gingerOpening = 0;
    let garlicOpening = 0;

    if (selectedMonth === 'Overall') {
        // --- OVERALL VIEW (Yearly Filtered) ---

        // 1. Calculate Totals (Purchased / Opening) based on Year
        if (data.stockIn) {
            const yearItems = data.stockIn.filter(i => i.date && i.date.startsWith(selectedYear));
            const purchaseItems = yearItems.filter(i => !isOS(i));
            const osItems = yearItems.filter(isOS);
            const earliestOSMonth = osItems.length > 0
                ? [...osItems].sort((a, b) => a.date.localeCompare(b.date))[0].date.substring(0, 7)
                : null;
            const yearStartOSItems = earliestOSMonth
                ? osItems.filter(i => i.date.substring(0, 7) === earliestOSMonth)
                : [];

            gingerBalance = purchaseItems.reduce((acc, i) => {
                const norm = normalizeStr(i.material);
                return (norm.includes('ginger') && !norm.includes('garlic') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);
            garlicBalance = purchaseItems.reduce((acc, i) => {
                const norm = normalizeStr(i.material);
                return (norm.includes('garlic') && !norm.includes('ginger') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);

            gingerOpening = yearStartOSItems.reduce((acc, i) => {
                const norm = normalizeStr(i.material);
                return (norm.includes('ginger') && !norm.includes('garlic') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);
            garlicOpening = yearStartOSItems.reduce((acc, i) => {
                const norm = normalizeStr(i.material);
                return (norm.includes('garlic') && !norm.includes('ginger') && !norm.includes('paste') && !norm.includes('peeled')) ? acc + i.weight : acc;
            }, 0);
        }

        // 2. Determine Available Stock (Closing of Last Active Month in Selection)
        const yearMonths = Object.keys(monthlyStockLedger)
            .filter(k => k.startsWith(selectedYear) && k !== 'Overall')
            .sort();

        if (yearMonths.length > 0) {
            const lastMonthKey = yearMonths[yearMonths.length - 1];
            if (monthlyStockLedger[lastMonthKey]) {
                gingerAvailable = monthlyStockLedger[lastMonthKey].ginger.closing;
                garlicAvailable = monthlyStockLedger[lastMonthKey].garlic.closing;
                // Accumulate wastage for the whole year? No, maybe just show latest month's impact or N/A
                // For Overall, showing total wastage might be confusing vs closing stock.
                // Let's sum up wastage for the selected year for display
                yearMonths.forEach(mKey => {
                    if (monthlyStockLedger[mKey]) {
                        gingerWastageDisp += monthlyStockLedger[mKey].ginger.wastage || 0;
                        garlicWastageDisp += monthlyStockLedger[mKey].garlic.wastage || 0;
                    }
                });
            }
        } else {
            // No data for this year
            gingerAvailable = 0;
            garlicAvailable = 0;
        }

    } else {
        // --- MONTHLY VIEW ---
        const [sMonth, sYear] = selectedMonth.split(' ');
        const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
        const key = `${sYear}-${monthMap[sMonth]}`;

        if (monthlyStockLedger[key]) {
            gingerBalance = monthlyStockLedger[key].ginger.in;
            garlicBalance = monthlyStockLedger[key].garlic.in;
            gingerAvailable = monthlyStockLedger[key].ginger.closing;
            garlicAvailable = monthlyStockLedger[key].garlic.closing;
            gingerOpening = monthlyStockLedger[key].ginger.opening;
            garlicOpening = monthlyStockLedger[key].garlic.opening;
            gingerWastageDisp = monthlyStockLedger[key].ginger.wastage || 0;
            garlicWastageDisp = monthlyStockLedger[key].garlic.wastage || 0;
        }
    }


    const efficiency = totalPreProd > 0 ? ((totalOutput / totalPreProd) * 100).toFixed(1) : 0;

    // Sort logs by date desc
    const sortedStockIn = [...stockIn].sort((a, b) => b.date.localeCompare(a.date));
    const sortedPostProd = [...postProd].sort((a, b) => b.date.localeCompare(a.date));

    // Helper: Format Date to DD-MM-YYYY
    const formatDateFull = (isoString) => {
        if (!isoString) return '';
        const [yyyy, mm, dd] = isoString.split('-');
        return `${dd}-${mm}-${yyyy}`;
    };



    // Real-time stats for Today, Yesterday, and Weekly (Last 7 Days)
    // Real-time stats for Today, Yesterday, and Weekly (Last 7 Days)
    const realTimeStats = useMemo(() => {
        // Use raw data to ensure stats are correct regardless of selected view
        const rawPre = data.preProduction || [];
        const rawPost = data.postProduction || [];

        const getStatsForRange = (startDateStr, endDateStr, label) => {
            const inRange = (dStr) => dStr >= startDateStr && dStr <= endDateStr;
            const pProd = rawPre.filter(i => inRange(i.date));
            const pPost = rawPost.filter(i => inRange(i.date));

            const input = pProd.reduce((a, b) => a + b.weight, 0);
            const output = pPost.reduce((a, b) => a + b.weight, 0);
            const eff = input > 0 ? ((output / input) * 100).toFixed(1) : 0;

            // Simple Breakdown for tooltip/display
            const getBd = (list) => {
                const bd = {};
                list.forEach(i => {
                    const name = i.material || i.name || 'Unknown';
                    bd[name] = (bd[name] || 0) + i.weight;
                });
                return Object.entries(bd).sort((a, b) => b[1] - a[1]);
            };

            // Date Range Formatting
            const startFmt = new Date(startDateStr).toLocaleDateString('en-IN', { month: 'short', day: '2-digit' });
            const endFmt = new Date(endDateStr).toLocaleDateString('en-IN', { month: 'short', day: '2-digit' });
            const dateRangeLabel = startDateStr === endDateStr ? `(${startFmt})` : `(${startFmt} - ${endFmt})`;

            return { input, output, efficiency: eff, label, inputBreakdown: getBd(pProd), outputBreakdown: getBd(pPost), dateRangeLabel };
        };

        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);
        const weekStart = new Date(today);
        weekStart.setDate(today.getDate() - 6);

        const toStr = (d) => {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${dd}`;
        };

        return {
            today: getStatsForRange(toStr(today), toStr(today), "Today"),
            yesterday: getStatsForRange(toStr(yesterday), toStr(yesterday), "Previous Day"),
            weekly: getStatsForRange(toStr(weekStart), toStr(today), "Last 7 Days")
        };
    }, [data.preProduction, data.postProduction]);

    // Calculate Output Breakdown
    const outputBreakdown = useMemo(() => {
        const breakdown = {};
        postProd.forEach(item => {
            const name = item.material || 'Thej Paste'; // Fallback if name missing
            breakdown[name] = (breakdown[name] || 0) + item.weight;
        });
        return Object.entries(breakdown).sort((a, b) => b[1] - a[1]); // Sort by weight desc
    }, [postProd]);

    // Calculate Input Breakdown
    const inputBreakdown = useMemo(() => {
        const breakdown = {};
        preProd.forEach(item => {
            const name = item.material || 'Unknown Material';
            breakdown[name] = (breakdown[name] || 0) + item.weight;
        });
        return Object.entries(breakdown).sort((a, b) => b[1] - a[1]);
    }, [preProd]);

    const renderToast = () => toast && (
        <div
            className="animate-fade-in"
            style={{
                marginBottom: '1rem',
                padding: '0.75rem 1rem',
                borderRadius: '0.75rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                border: toast.type === 'error' ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(16, 185, 129, 0.4)',
                background: toast.type === 'error' ? 'rgba(239, 68, 68, 0.14)' : 'rgba(16, 185, 129, 0.14)',
                color: toast.type === 'error' ? '#fca5a5' : '#6ee7b7',
                fontSize: '0.85rem',
                fontWeight: 600
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                {toast.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle size={18} />}
                <span>{toast.message}</span>
            </div>
            <button
                type="button"
                onClick={() => setToast(null)}
                style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
                <X size={16} />
            </button>
        </div>
    );

    const renderActionBar = () => (canAddEntry || isAdmin) && (
        <div style={{
            display: 'flex',
            justifyContent: isMobile ? 'stretch' : 'flex-end',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: isMobile ? '0.55rem' : '0.75rem',
            marginBottom: '1.25rem'
        }}>
            {canAddEntry && entryLockConfig.enabled && (
                <div
                    title={`Manual entries older than ${entryLockConfig.days} day${entryLockConfig.days === 1 ? '' : 's'} lock automatically — only Admin can edit or delete them. Configurable in Admin Console → System Settings.`}
                    style={{
                        display: 'flex', alignItems: 'center', justifyContent: isMobile ? 'center' : 'flex-start', gap: '0.4rem',
                        padding: '0.45rem 0.85rem', borderRadius: '0.65rem',
                        background: 'rgba(245, 158, 11, 0.1)',
                        border: '1px solid rgba(245, 158, 11, 0.28)',
                        color: '#fbbf24', fontSize: '0.76rem', fontWeight: 600,
                        width: isMobile ? '100%' : 'auto',
                        boxSizing: 'border-box'
                    }}
                >
                    <Lock size={13} />
                    <span>Auto-Lock: {entryLockConfig.days}d{isAdminUser ? ' (Admin Override)' : ''}</span>
                </div>
            )}
            {canAddEntry && (
                <button
                    type="button"
                    onClick={() => setShowDailyEntry(true)}
                    style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem',
                        background: 'linear-gradient(135deg, #3b82f6, #10b981)',
                        border: 'none',
                        color: '#ffffff', padding: isMobile ? '0.65rem 0.9rem' : '0.6rem 1.2rem', borderRadius: '0.65rem',
                        cursor: 'pointer', fontSize: isMobile ? '0.84rem' : '0.875rem', fontWeight: 700,
                        boxShadow: '0 4px 14px rgba(59, 130, 246, 0.3)',
                        flex: isMobile ? '1 1 calc(50% - 0.3rem)' : 'none',
                        minHeight: isMobile ? '42px' : 'auto',
                        whiteSpace: 'nowrap'
                    }}
                >
                    <Calendar size={16} /> + Daily Entry
                </button>
            )}
            {isAdmin && (
                <button
                    type="button"
                    onClick={() => setShowSettings(!showSettings)}
                    style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem',
                        background: showSettings ? 'var(--accent-color)' : 'var(--glass-highlight)',
                        border: '1px solid var(--glass-border)',
                        color: 'var(--text-primary)', padding: isMobile ? '0.65rem 0.9rem' : '0.6rem 1.15rem', borderRadius: '0.65rem',
                        cursor: 'pointer', fontSize: isMobile ? '0.84rem' : '0.875rem', fontWeight: 500,
                        flex: isMobile ? '1 1 calc(50% - 0.3rem)' : 'none',
                        minHeight: isMobile ? '42px' : 'auto',
                        whiteSpace: 'nowrap'
                    }}
                >
                    <Settings size={16} /> {isMobile ? 'Wastage' : 'Production Wastage'}
                </button>
            )}
        </div>
    );

    const dailyEntryModalEl = (
        <DailyProductionEntryModal
            isOpen={showDailyEntry}
            onClose={() => setShowDailyEntry(false)}
            onSaved={({ count, date }) => handleProductionMutated({ action: 'add', count, date })}
            existingData={data}
            lockedMonths={lockedMonths}
            entryLockConfig={entryLockConfig}
            isAdmin={isAdminUser}
            isMobile={isMobile}
        />
    );

    if (stockIn.length === 0 && preProd.length === 0 && postProd.length === 0) {
        return (
            <div className="animate-fade-in">
                <ReconciliationDiscrepancyBanner selectedMonth={selectedMonth} selectedYear={selectedYear} />
                {renderToast()}
                {renderActionBar()}
                <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '18rem', padding: '2rem', color: 'var(--text-secondary)', textAlign: 'center', border: '1px solid var(--glass-border)' }}>
                    <Package size={48} style={{ marginBottom: '1rem', opacity: 0.5 }} />
                    <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}>No production data found for period: {selectedMonth}</p>
                    <p style={{ fontSize: '0.875rem', marginTop: '0.5rem', marginBottom: '1.25rem' }}>
                        {canAddEntry
                            ? 'Start logging today\'s Stock In, Production Input, and Finished Output directly — no Excel needed.'
                            : 'No production logs have been recorded for this period yet.'}
                    </p>
                    {canAddEntry && (
                        <button
                            type="button"
                            onClick={() => setShowDailyEntry(true)}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '0.5rem',
                                background: 'linear-gradient(135deg, #3b82f6, #10b981)',
                                border: 'none', color: '#ffffff',
                                padding: '0.7rem 1.5rem', borderRadius: '0.75rem',
                                cursor: 'pointer', fontSize: '0.9rem', fontWeight: 700,
                                boxShadow: '0 6px 18px rgba(59, 130, 246, 0.35)'
                            }}
                        >
                            <Plus size={18} /> Add Daily Production Entry
                        </button>
                    )}
                </div>
                {dailyEntryModalEl}
            </div>
        );
    }

    return (
        <div className="animate-fade-in">
            {/* Stage 3D: Persistent Discrepancy Alert Banner */}
            <ReconciliationDiscrepancyBanner selectedMonth={selectedMonth} selectedYear={selectedYear} />
            {renderToast()}
            {/* Action Controls (Daily Entry + Wastage Settings) */}
            {renderActionBar()}


            {/* Admin Settings Panel */}
            {isAdmin && showSettings && (
                <div className="glass-panel" style={{ padding: '1.5rem', marginBottom: '2rem', border: '1px solid var(--accent-color)' }}>
                    <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
                        <Settings size={18} /> Configure Production Wastage
                    </h3>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
                        Define the percentage of weight lost during pre-production (peeling/cleaning).
                        This will reduce the "Available" stock by increasing the calculated usage.
                    </p>

                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Ginger Wastage (%)</label>
                            <input
                                type="number"
                                value={wastageSettings.ginger}
                                onChange={(e) => setWastageSettings({ ...wastageSettings, ginger: parseFloat(e.target.value) || 0 })}
                                style={{ width: '100%', padding: '0.75rem', borderRadius: '0.5rem', background: 'var(--glass-highlight)', border: 'none', color: 'var(--text-primary)' }}
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' }}>Garlic Wastage (%)</label>
                            <input
                                type="number"
                                value={wastageSettings.garlic}
                                onChange={(e) => setWastageSettings({ ...wastageSettings, garlic: parseFloat(e.target.value) || 0 })}
                                style={{ width: '100%', padding: '0.75rem', borderRadius: '0.5rem', background: 'var(--glass-highlight)', border: 'none', color: 'var(--text-primary)' }}
                            />
                        </div>
                    </div>

                    <button
                        onClick={saveSettings}
                        className="btn-primary"
                        style={{ marginTop: '1.5rem', width: '100%', justifyContent: 'center' }}
                    >
                        Save & Recalculate Stocks
                    </button>
                </div>
            )}

            {/* KPIs Grid */}
            <div style={{
                display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem'
            }}>
                <MetricCard
                    title="Ginger Stock"
                    value={
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginTop: '2rem' }}>
                            {selectedMonth !== 'Overall' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#f59e0b', fontWeight: 500 }}>
                                    <span>Opening:</span>
                                    <span>{gingerOpening.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                                </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: gingerBalance < 0 ? '#ef4444' : '#38bdf8', fontWeight: 500 }}>
                                <span>Purchased:</span>
                                <span>{gingerBalance.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                             </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                                <span>Total In:</span>
                                <span>{(gingerOpening + gingerBalance).toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                            </div>

                            {/* Explicit Wastage Row */}
                            {gingerWastageDisp > 0 && (
                                <>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                                        <span>Less: Issued to Production:</span>
                                        <span>- {gingerWastageDisp.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: '#ff6b6b', fontWeight: 500, paddingLeft: '0.75rem', opacity: 0.9 }}>
                                        <span>└ Includes {wastageSettings.ginger}% Peeling Loss:</span>
                                        <span>- {(gingerWastageDisp * (wastageSettings.ginger / 100)).toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                                    </div>
                                </>
                            )}

                            <div style={{
                                display: 'flex', justifyContent: 'space-between', fontSize: '1.25rem', color: gingerAvailable < 0 ? 'var(--danger)' : 'var(--text-primary)', fontWeight: 700,
                                borderTop: '1px solid var(--glass-border)', paddingTop: '0.3rem', marginTop: '0.1rem'
                            }}>
                                <span>Available:</span>
                                <span title={`(Opening + Purchased) - Usage - Wastage`}>{gingerAvailable.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                            </div>
                        </div>
                    }


                    trend="neutral"
                    image={GINGER_IMG}
                />
                <MetricCard
                    title="Garlic Stock"
                    value={
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginTop: '2rem' }}>
                            {selectedMonth !== 'Overall' && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#f59e0b', fontWeight: 500 }}>
                                    <span>Opening:</span>
                                    <span>{garlicOpening.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                                </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: garlicBalance < 0 ? '#ef4444' : '#38bdf8', fontWeight: 500 }}>
                                <span>Purchased:</span>
                                <span>{garlicBalance.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                                <span>Total In:</span>
                                <span>{(garlicOpening + garlicBalance).toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                            </div>

                            {/* Explicit Wastage Row */}
                            {garlicWastageDisp > 0 && (
                                <>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                                        <span>Less: Issued to Production:</span>
                                        <span>- {garlicWastageDisp.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: '#ff6b6b', fontWeight: 500, paddingLeft: '0.75rem', opacity: 0.9 }}>
                                        <span>└ Includes {wastageSettings.garlic}% Peeling Loss:</span>
                                        <span>- {(garlicWastageDisp * (wastageSettings.garlic / 100)).toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                                    </div>
                                </>
                            )}

                            <div style={{
                                display: 'flex', justifyContent: 'space-between', fontSize: '1.25rem', color: garlicAvailable < 0 ? 'var(--danger)' : 'var(--text-primary)', fontWeight: 700,
                                borderTop: '1px solid var(--glass-border)', paddingTop: '0.3rem', marginTop: '0.1rem'
                            }}>
                                <span>Available:</span>
                                <span title={`(Opening + Purchased) - Usage - Wastage`}>{garlicAvailable.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kg</span>
                            </div>
                        </div>
                    }


                    trend="neutral"
                    image={GARLIC_IMG}
                />
            </div>

            {/* Unified Production Performance (Compact 4-Column Comparison Grid) */}
            <div className="glass-panel" style={{ padding: isMobile ? '1rem' : '1.15rem 1.25rem', marginBottom: '1.5rem', border: '1px solid var(--glass-border)' }}>
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    marginBottom: '0.9rem',
                    paddingBottom: '0.7rem',
                    borderBottom: '1px solid var(--glass-border)'
                }}>
                    <h3 style={{ fontSize: '1.05rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0, fontWeight: 700 }}>
                        <TrendingUp size={19} color="#fbbf24" /> Production Performance
                    </h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#60a5fa', display: 'inline-block' }} />
                            Input
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#34d399', display: 'inline-block' }} />
                            Output
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#a78bfa', display: 'inline-block' }} />
                            Conversion %
                        </span>
                    </div>
                </div>

                {(() => {
                    const fmtKg = (val) => Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
                    const cleanRange = (str) => String(str || '').replace(/^\(|\)$/g, '').trim();

                    // Logic to calculate Overall Date Range - show full month if selected
                    const getOverallRange = () => {
                        if (selectedMonth !== 'Overall') {
                            const [selMonth, selYear] = selectedMonth.split(' ');
                            const monthMap = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
                            const lastDay = new Date(selYear, parseInt(monthMap[selMonth]), 0).getDate();
                            return `01 ${selMonth} - ${lastDay} ${selMonth}`;
                        }
                        const allDates = [...preProd, ...postProd].map(i => i.date).filter(Boolean);
                        if (allDates.length === 0) return '';
                        allDates.sort();
                        const start = allDates[0];
                        const end = allDates[allDates.length - 1];
                        const sFmt = new Date(start).toLocaleDateString('en-IN', { month: 'short', day: '2-digit' });
                        const eFmt = new Date(end).toLocaleDateString('en-IN', { month: 'short', day: '2-digit' });
                        return start === end ? sFmt : `${sFmt} - ${eFmt}`;
                    };
                    const overallRange = getOverallRange();

                    // Calculate Previous Month Efficiency for Date-Aligned Comparison
                    let efficiencyDiff = null;
                    let prevEfficiencyVal = null;
                    let prevDateRangeLabel = '';
                    if (selectedMonth !== 'Overall') {
                        const [selMonth, selYear] = selectedMonth.split(' ');
                        const monthMap = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

                        const currentMonthIndex = monthMap[selMonth];
                        const currentYear = parseInt(selYear);

                        let prevMonthIndex = currentMonthIndex - 1;
                        let prevYear = currentYear;
                        if (prevMonthIndex < 0) {
                            prevMonthIndex = 11;
                            prevYear--;
                        }

                        const prevMonthPrefix = `${prevYear}-${String(prevMonthIndex + 1).padStart(2, '0')}`;
                        let maxDay = 31;
                        const currentMonthPrefix = `${currentYear}-${String(currentMonthIndex + 1).padStart(2, '0')}`;

                        const currentDates = [
                            ...(data.preProduction || []).filter(i => i.date && i.date.startsWith(currentMonthPrefix)).map(i => i.date),
                            ...(data.postProduction || []).filter(i => i.date && i.date.startsWith(currentMonthPrefix)).map(i => i.date)
                        ];

                        if (currentDates.length > 0) {
                            currentDates.sort();
                            const lastDate = currentDates[currentDates.length - 1];
                            maxDay = parseInt(lastDate.split('-')[2]);
                        }

                        const prevMonthName = Object.keys(monthMap).find(key => monthMap[key] === prevMonthIndex);
                        prevDateRangeLabel = `01 ${prevMonthName} - ${String(maxDay).padStart(2, '0')} ${prevMonthName}`;

                        const prevPreProd = data.preProduction ? data.preProduction.filter(i => {
                            if (!i.date || !i.date.startsWith(prevMonthPrefix)) return false;
                            return parseInt(i.date.split('-')[2]) <= maxDay;
                        }) : [];

                        const prevPostProd = data.postProduction ? data.postProduction.filter(i => {
                            if (!i.date || !i.date.startsWith(prevMonthPrefix)) return false;
                            return parseInt(i.date.split('-')[2]) <= maxDay;
                        }) : [];

                        if (prevPreProd.length > 0 && prevPostProd.length > 0) {
                            const prevInput = prevPreProd.reduce((sum, item) => sum + item.weight, 0);
                            const prevOutput = prevPostProd.reduce((sum, item) => sum + item.weight, 0);
                            const prevEff = prevInput > 0 ? (prevOutput / prevInput) * 100 : 0;
                            const currEff = parseFloat(efficiency);

                            prevEfficiencyVal = prevEff.toFixed(1);
                            efficiencyDiff = (currEff - prevEff).toFixed(1);
                        }
                    }

                    const periodCards = [
                        {
                            key: 'today',
                            title: 'Today',
                            dateLabel: cleanRange(realTimeStats.today.dateRangeLabel),
                            icon: Zap,
                            accent: '#60a5fa',
                            bgTint: 'rgba(37, 99, 235, 0.06)',
                            input: realTimeStats.today.input,
                            output: realTimeStats.today.output,
                            efficiency: realTimeStats.today.efficiency,
                            inputBreakdown: realTimeStats.today.inputBreakdown,
                            outputBreakdown: realTimeStats.today.outputBreakdown,
                            isToday: true
                        },
                        {
                            key: 'yesterday',
                            title: 'Previous Day',
                            dateLabel: cleanRange(realTimeStats.yesterday.dateRangeLabel),
                            icon: Clock,
                            accent: '#fbbf24',
                            bgTint: 'rgba(245, 158, 11, 0.04)',
                            input: realTimeStats.yesterday.input,
                            output: realTimeStats.yesterday.output,
                            efficiency: realTimeStats.yesterday.efficiency,
                            inputBreakdown: realTimeStats.yesterday.inputBreakdown,
                            outputBreakdown: realTimeStats.yesterday.outputBreakdown
                        },
                        {
                            key: 'weekly',
                            title: 'Weekly (7d)',
                            dateLabel: cleanRange(realTimeStats.weekly.dateRangeLabel),
                            icon: Factory,
                            accent: '#34d399',
                            bgTint: 'rgba(16, 185, 129, 0.04)',
                            input: realTimeStats.weekly.input,
                            output: realTimeStats.weekly.output,
                            efficiency: realTimeStats.weekly.efficiency,
                            inputBreakdown: realTimeStats.weekly.inputBreakdown,
                            outputBreakdown: realTimeStats.weekly.outputBreakdown
                        },
                        {
                            key: 'overall',
                            title: selectedMonth === 'Overall' ? 'Overall' : `${selectedMonth.split(' ')[0]} Overall`,
                            dateLabel: overallRange,
                            icon: TrendingUp,
                            accent: '#a78bfa',
                            bgTint: 'rgba(139, 92, 246, 0.05)',
                            input: totalPreProd,
                            output: totalOutput,
                            efficiency: efficiency,
                            inputBreakdown: inputBreakdown,
                            outputBreakdown: outputBreakdown,
                            momDiff: efficiencyDiff,
                            prevEff: prevEfficiencyVal,
                            prevRange: prevDateRangeLabel
                        }
                    ];

                    const MAX_INLINE_ITEMS = 3;

                    const toggleCardExpand = (cardKey) => {
                        setExpandedPerfCards(prev => ({ ...prev, [cardKey]: !prev[cardKey] }));
                    };

                    const renderMiniBreakdown = (label, items, dotColor, isExpanded) => {
                        const list = items || [];
                        const visible = isExpanded ? list : list.slice(0, MAX_INLINE_ITEMS);
                        const hiddenCount = Math.max(0, list.length - MAX_INLINE_ITEMS);

                        return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
                                <div style={{
                                    fontSize: '0.64rem',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.4px',
                                    color: 'var(--text-secondary)',
                                    fontWeight: 700,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    marginBottom: '0.08rem'
                                }}>
                                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: dotColor, display: 'inline-block' }} />
                                    {label}
                                </div>
                                {visible.length > 0 ? visible.map(([name, weight]) => (
                                    <div key={name} style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'baseline',
                                        gap: '0.4rem',
                                        fontSize: '0.75rem',
                                        lineHeight: 1.35
                                    }}>
                                        <span
                                            title={name}
                                            style={{
                                                color: 'var(--text-secondary)',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                                minWidth: 0
                                            }}
                                        >
                                            {name}
                                        </span>
                                        <span style={{ color: 'var(--text-primary)', fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                                            {fmtKg(weight)} kg
                                        </span>
                                    </div>
                                )) : (
                                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', opacity: 0.6 }}>—</div>
                                )}
                                {hiddenCount > 0 && !isExpanded && (
                                    <span style={{ fontSize: '0.67rem', color: dotColor, fontWeight: 600, opacity: 0.9 }}>
                                        +{hiddenCount} more
                                    </span>
                                )}
                            </div>
                        );
                    };

                    return (
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(240px, 1fr))',
                            gap: '0.9rem',
                            alignItems: 'stretch'
                        }}>
                            {periodCards.map(card => {
                                const IconComp = card.icon;
                                const effNum = parseFloat(card.efficiency) || 0;
                                const hasData = (card.input || 0) > 0 || (card.output || 0) > 0;
                                const effColor = !hasData
                                    ? '#94a3b8'
                                    : effNum >= 90
                                        ? '#34d399'
                                        : effNum >= 60
                                            ? '#fbbf24'
                                            : '#f43f5e';
                                const effBg = !hasData
                                    ? 'rgba(148, 163, 184, 0.12)'
                                    : effNum >= 90
                                        ? 'rgba(16, 185, 129, 0.14)'
                                        : effNum >= 60
                                            ? 'rgba(245, 158, 11, 0.14)'
                                            : 'rgba(244, 63, 94, 0.14)';
                                const barPct = hasData ? Math.min(100, Math.max(4, effNum)) : 0;
                                const isExpanded = Boolean(expandedPerfCards[card.key]);
                                const hasOverflow =
                                    (card.inputBreakdown?.length || 0) > MAX_INLINE_ITEMS ||
                                    (card.outputBreakdown?.length || 0) > MAX_INLINE_ITEMS;

                                return (
                                    <div
                                        key={card.key}
                                        style={{
                                            background: card.bgTint,
                                            borderRadius: '0.85rem',
                                            padding: '0.95rem',
                                            border: '1px solid var(--glass-border)',
                                            borderTop: `3px solid ${card.accent}`,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.7rem',
                                            minWidth: 0
                                        }}
                                    >
                                        {/* Row 1: Period Header & Efficiency Pill */}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.35rem',
                                                    color: card.accent,
                                                    fontSize: '0.78rem',
                                                    fontWeight: 800,
                                                    textTransform: 'uppercase',
                                                    letterSpacing: '0.35px'
                                                }}>
                                                    <IconComp size={14} />
                                                    <span>{card.title}</span>
                                                </div>
                                                {card.dateLabel && (
                                                    <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: '0.12rem', opacity: 0.85 }}>
                                                        {card.dateLabel}
                                                    </div>
                                                )}
                                            </div>

                                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.18rem', flexShrink: 0 }}>
                                                <span
                                                    title="Conversion Efficiency (Output ÷ Input)"
                                                    style={{
                                                        padding: '0.18rem 0.5rem',
                                                        borderRadius: '999px',
                                                        background: effBg,
                                                        border: `1px solid ${effColor}44`,
                                                        color: effColor,
                                                        fontSize: '0.78rem',
                                                        fontWeight: 800,
                                                        fontVariantNumeric: 'tabular-nums',
                                                        lineHeight: 1.2
                                                    }}
                                                >
                                                    {hasData ? `${card.efficiency}%` : '0%'}
                                                </span>
                                                {card.momDiff !== undefined && card.momDiff !== null && (
                                                    <span
                                                        title={`Last month (${card.prevRange}): ${card.prevEff}%`}
                                                        style={{
                                                            fontSize: '0.65rem',
                                                            fontWeight: 700,
                                                            color: parseFloat(card.momDiff) >= 0 ? '#34d399' : '#f43f5e',
                                                            whiteSpace: 'nowrap'
                                                        }}
                                                    >
                                                        {parseFloat(card.momDiff) > 0 ? '↗ +' : parseFloat(card.momDiff) < 0 ? '↘ ' : ''}
                                                        {card.momDiff}% MoM
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Row 2: Compact Input → Output Flow + Mini Conversion Bar */}
                                        <div style={{
                                            background: 'rgba(15, 23, 42, 0.35)',
                                            borderRadius: '0.6rem',
                                            padding: '0.55rem 0.7rem',
                                            border: '1px solid rgba(255,255,255,0.05)'
                                        }}>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: '0.45rem' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.62rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>Input</div>
                                                    <div style={{ fontSize: '1.08rem', fontWeight: 800, color: hasData ? card.accent : 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                                                        {fmtKg(card.input)} <span style={{ fontSize: '0.72rem', fontWeight: 600, opacity: 0.75 }}>kg</span>
                                                    </div>
                                                </div>
                                                <ArrowRight size={14} color="var(--text-secondary)" style={{ opacity: 0.55 }} />
                                                <div style={{ textAlign: 'right' }}>
                                                    <div style={{ fontSize: '0.62rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>Output</div>
                                                    <div style={{ fontSize: '1.08rem', fontWeight: 800, color: hasData ? '#34d399' : 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                                                        {fmtKg(card.output)} <span style={{ fontSize: '0.72rem', fontWeight: 600, opacity: 0.75 }}>kg</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div style={{
                                                marginTop: '0.45rem',
                                                height: '4px',
                                                borderRadius: '999px',
                                                background: 'rgba(255,255,255,0.07)',
                                                overflow: 'hidden'
                                            }}>
                                                <div style={{
                                                    width: `${barPct}%`,
                                                    height: '100%',
                                                    borderRadius: '999px',
                                                    background: effColor,
                                                    transition: 'width 0.35s ease'
                                                }} />
                                            </div>
                                        </div>

                                        {/* Row 3: Inline Material Breakdowns (or Clean Empty State) */}
                                        {hasData ? (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', flex: 1 }}>
                                                {renderMiniBreakdown('Raw Material Used', card.inputBreakdown, card.accent, isExpanded)}
                                                <div style={{ borderTop: '1px dashed rgba(255,255,255,0.08)' }} />
                                                {renderMiniBreakdown('Finished Goods', card.outputBreakdown, '#34d399', isExpanded)}

                                                {hasOverflow && (
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCardExpand(card.key)}
                                                        style={{
                                                            marginTop: 'auto',
                                                            alignSelf: 'flex-start',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '0.25rem',
                                                            background: 'rgba(255,255,255,0.04)',
                                                            border: '1px solid var(--glass-border)',
                                                            borderRadius: '0.4rem',
                                                            padding: '0.2rem 0.5rem',
                                                            color: card.accent,
                                                            fontSize: '0.68rem',
                                                            fontWeight: 700,
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        {isExpanded ? (
                                                            <>Show less <ChevronUp size={12} /></>
                                                        ) : (
                                                            <>Show all materials <ChevronDown size={12} /></>
                                                        )}
                                                    </button>
                                                )}
                                            </div>
                                        ) : (
                                            <div style={{
                                                flex: 1,
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                textAlign: 'center',
                                                padding: '0.85rem 0.5rem',
                                                gap: '0.5rem',
                                                color: 'var(--text-secondary)',
                                                fontSize: '0.76rem'
                                            }}>
                                                <span style={{ opacity: 0.75 }}>
                                                    No production logged {card.isToday ? 'today yet' : 'for this period'}.
                                                </span>
                                                {card.isToday && canAddEntry && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowDailyEntry(true)}
                                                        style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '0.3rem',
                                                            padding: '0.32rem 0.7rem',
                                                            borderRadius: '0.45rem',
                                                            background: 'rgba(96, 165, 250, 0.14)',
                                                            border: '1px solid rgba(96, 165, 250, 0.35)',
                                                            color: '#60a5fa',
                                                            fontSize: '0.72rem',
                                                            fontWeight: 700,
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        <Plus size={13} /> Log Today's Entry
                                                    </button>
                                                )}
                                            </div>
                                        )}

                                        {/* Optional MoM Footer on Overall */}
                                        {card.prevEff !== undefined && card.prevEff !== null && (
                                            <div style={{
                                                marginTop: 'auto',
                                                paddingTop: '0.45rem',
                                                borderTop: '1px solid rgba(255,255,255,0.06)',
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                fontSize: '0.67rem',
                                                color: 'var(--text-secondary)'
                                            }}>
                                                <span>Prev ({card.prevRange})</span>
                                                <strong style={{ color: 'var(--text-primary)' }}>{card.prevEff}%</strong>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    );
                })()}
            </div>

            {/* Data Tables - 3 Column Layout */}
            <div style={{
                display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem', height: isMobile ? 'auto' : '600px'
            }}>
                <ProductionLogTable
                    title="Stock In Log"
                    typeKey="stock_in"
                    count={sortedStockIn.length}
                    color="#60a5fa"
                    items={sortedStockIn}
                    materialOptions={materialOptionsMap.stock_in}
                    defaultMaterial="Ginger"
                    canAdd={canAddEntry}
                    canEdit={canEditEntry}
                    canDelete={canDeleteEntry}
                    isAdmin={isAdminUser}
                    lockedMonths={lockedMonths}
                    entryLockConfig={entryLockConfig}
                    onMutated={handleProductionMutated}
                    onNotify={showToast}
                />
                <ProductionLogTable
                    title="Production Input"
                    typeKey="usage"
                    count={sortedPreProd.length}
                    color="#fbbf24"
                    items={sortedPreProd}
                    materialOptions={materialOptionsMap.usage}
                    defaultMaterial="Garlic"
                    canAdd={canAddEntry}
                    canEdit={canEditEntry}
                    canDelete={canDeleteEntry}
                    isAdmin={isAdminUser}
                    lockedMonths={lockedMonths}
                    entryLockConfig={entryLockConfig}
                    onMutated={handleProductionMutated}
                    onNotify={showToast}
                />
                <ProductionLogTable
                    title="Finished Output"
                    typeKey="production"
                    count={sortedPostProd.length}
                    color="#34d399"
                    items={sortedPostProd}
                    materialOptions={materialOptionsMap.production}
                    defaultMaterial="Ginger Garlic Paste"
                    canAdd={canAddEntry}
                    canEdit={canEditEntry}
                    canDelete={canDeleteEntry}
                    isAdmin={isAdminUser}
                    lockedMonths={lockedMonths}
                    entryLockConfig={entryLockConfig}
                    onMutated={handleProductionMutated}
                    onNotify={showToast}
                />
            </div>

            {/* Daily Production Entry Sheet Modal */}
            {dailyEntryModalEl}
        </div>
    );
};



export default ProductionDashboard;
