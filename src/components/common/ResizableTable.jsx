import React, { useState, useCallback, useRef, useEffect } from 'react';

/**
 * Reusable hook for smooth, persistent drag-to-resize HTML table columns.
 *
 * @param {string} storageKey - Unique localStorage key per table layout
 * @param {Array<{ key: string, defaultWidth: number, minWidth?: number }>} columns
 */
export function useResizableColumns(storageKey, columns) {
    const columnsRef = useRef(columns);
    columnsRef.current = columns;

    const getDefaultMap = useCallback(() => {
        const map = {};
        columnsRef.current.forEach((col) => {
            map[col.key] = col.defaultWidth;
        });
        return map;
    }, []);

    const loadSavedState = useCallback(() => {
        const defaults = {};
        columnsRef.current.forEach((col) => {
            defaults[col.key] = col.defaultWidth;
        });
        if (typeof window === 'undefined' || !storageKey) {
            return { widths: defaults, isCustomized: false };
        }
        try {
            const raw = window.localStorage.getItem(storageKey);
            if (!raw) return { widths: defaults, isCustomized: false };
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') {
                return { widths: defaults, isCustomized: false };
            }
            const merged = { ...defaults };
            let hasValidSaved = false;
            columnsRef.current.forEach((col) => {
                const val = Number(parsed[col.key]);
                const minW = col.minWidth || 60;
                if (Number.isFinite(val) && val >= minW) {
                    merged[col.key] = Math.round(val);
                    hasValidSaved = true;
                }
            });
            return { widths: merged, isCustomized: hasValidSaved };
        } catch {
            return { widths: defaults, isCustomized: false };
        }
    }, [storageKey]);

    const [state, setState] = useState(() => loadSavedState());
    const [resizingKey, setResizingKey] = useState(null);

    // Reload when storageKey changes (e.g., switching table mode in WorkflowV2Board)
    useEffect(() => {
        setState(loadSavedState());
    }, [loadSavedState]);

    const persistWidths = useCallback(
        (nextWidths) => {
            if (typeof window === 'undefined' || !storageKey) return;
            try {
                window.localStorage.setItem(storageKey, JSON.stringify(nextWidths));
            } catch {
                // Ignore storage quota errors
            }
        },
        [storageKey]
    );

    const startResize = useCallback(
        (colKey, event) => {
            event.preventDefault();
            event.stopPropagation();

            const isTouch = event.type === 'touchstart';
            const startX = isTouch ? event.touches[0].clientX : event.clientX;
            const colDef = columnsRef.current.find((c) => c.key === colKey);
            const minWidth = colDef?.minWidth || 60;

            // Snapshot live rendered <th> widths on first customization so there is zero jump
            let baseWidths = { ...state.widths };
            const thEl = event.currentTarget.closest('th');
            const trEl = thEl?.parentElement;
            if (!state.isCustomized && trEl) {
                const thChildren = Array.from(trEl.children);
                if (thChildren.length === columnsRef.current.length) {
                    const domWidths = {};
                    columnsRef.current.forEach((col, idx) => {
                        const rectW = Math.round(thChildren[idx].getBoundingClientRect().width);
                        domWidths[col.key] = Math.max(col.minWidth || 60, rectW || col.defaultWidth);
                    });
                    baseWidths = domWidths;
                }
            }

            const startColWidth = baseWidths[colKey] || colDef?.defaultWidth || 120;
            setResizingKey(colKey);
            setState({ widths: baseWidths, isCustomized: true });

            const prevUserSelect = document.body.style.userSelect;
            const prevCursor = document.body.style.cursor;
            document.body.style.userSelect = 'none';
            document.body.style.cursor = 'col-resize';

            let latestWidths = baseWidths;

            const handleMove = (moveEvent) => {
                const clientX = moveEvent.touches ? moveEvent.touches[0].clientX : moveEvent.clientX;
                const deltaX = clientX - startX;
                const nextWidth = Math.max(minWidth, Math.round(startColWidth + deltaX));
                latestWidths = { ...baseWidths, [colKey]: nextWidth };
                setState({ widths: latestWidths, isCustomized: true });
            };

            const handleEnd = () => {
                document.body.style.userSelect = prevUserSelect;
                document.body.style.cursor = prevCursor;
                setResizingKey(null);
                persistWidths(latestWidths);
                window.removeEventListener('mousemove', handleMove);
                window.removeEventListener('mouseup', handleEnd);
                window.removeEventListener('touchmove', handleMove);
                window.removeEventListener('touchend', handleEnd);
            };

            if (isTouch) {
                window.addEventListener('touchmove', handleMove, { passive: false });
                window.addEventListener('touchend', handleEnd);
            } else {
                window.addEventListener('mousemove', handleMove);
                window.addEventListener('mouseup', handleEnd);
            }
        },
        [state.widths, state.isCustomized, persistWidths]
    );

    const resetSingleColumn = useCallback(
        (colKey, event) => {
            if (event) {
                event.preventDefault();
                event.stopPropagation();
            }
            const colDef = columnsRef.current.find((c) => c.key === colKey);
            if (!colDef) return;
            setState((prev) => {
                const next = { ...prev.widths, [colKey]: colDef.defaultWidth };
                persistWidths(next);
                return { widths: next, isCustomized: true };
            });
        },
        [persistWidths]
    );

    const resetAllColumns = useCallback(() => {
        const defaults = getDefaultMap();
        setState({ widths: defaults, isCustomized: false });
        if (typeof window !== 'undefined' && storageKey) {
            try {
                window.localStorage.removeItem(storageKey);
            } catch {
                // Ignore
            }
        }
    }, [getDefaultMap, storageKey]);

    const totalWidth = columns.reduce(
        (sum, col) => sum + (state.widths[col.key] || col.defaultWidth || 120),
        0
    );

    const getTableStyle = useCallback(
        (extraStyle = {}) => ({
            borderCollapse: 'collapse',
            tableLayout: 'fixed',
            width: state.isCustomized ? `${totalWidth}px` : '100%',
            minWidth: state.isCustomized ? undefined : `${totalWidth}px`,
            ...extraStyle,
        }),
        [state.isCustomized, totalWidth]
    );

    return {
        widths: state.widths,
        isCustomized: state.isCustomized,
        resizingKey,
        totalWidth,
        startResize,
        resetSingleColumn,
        resetAllColumns,
        getTableStyle,
    };
}

/**
 * Renders <colgroup> matching the current column widths.
 */
export function ResizableColGroup({ columns, widths }) {
    return (
        <colgroup>
            {columns.map((col) => (
                <col
                    key={col.key}
                    style={{ width: `${widths[col.key] || col.defaultWidth}px` }}
                />
            ))}
        </colgroup>
    );
}

/**
 * Table header cell (<th>) with an interactive drag handle on its right border.
 */
export function ResizableTh({
    colKey,
    resizer,
    style,
    children,
    className,
    onClick,
    title,
}) {
    const [hovered, setHovered] = useState(false);
    const isActive = resizer.resizingKey === colKey;

    return (
        <th
            className={className}
            onClick={onClick}
            title={title}
            style={{
                position: 'relative',
                userSelect: 'none',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                boxSizing: 'border-box',
                paddingRight: '14px',
                ...style,
            }}
        >
            {children}
            <div
                role="separator"
                aria-orientation="vertical"
                title="Drag to resize column • Double-click to reset"
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onMouseDown={(e) => resizer.startResize(colKey, e)}
                onTouchStart={(e) => resizer.startResize(colKey, e)}
                onDoubleClick={(e) => resizer.resetSingleColumn(colKey, e)}
                onClick={(e) => e.stopPropagation()}
                style={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    bottom: 0,
                    width: '9px',
                    cursor: 'col-resize',
                    zIndex: 25,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    touchAction: 'none',
                }}
            >
                <span
                    style={{
                        display: 'block',
                        width: isActive || hovered ? '3px' : '1.5px',
                        height: isActive || hovered ? '100%' : '58%',
                        borderRadius: '2px',
                        background: isActive
                            ? '#4f46e5'
                            : hovered
                            ? '#6366f1'
                            : '#cbd5e1',
                        transition: isActive ? 'none' : 'all 0.12s ease',
                    }}
                />
            </div>
        </th>
    );
}
