import React, { useEffect, useLayoutEffect, useRef } from 'react';

function hexToRgba(hex = '#4F46E5', alpha = 0.24) {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(79,70,229,${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Renders the text mirror with colored remote selections and floating carets.
 * Supports multiple simultaneous collaborators typing in the exact same block.
 */
function renderMirrorSegments(text, cursors = []) {
  const len = text.length;
  // Normalize cursor positions inside bounds
  const normalized = cursors
    .map((c) => {
      const start = Math.max(0, Math.min(len, Number(c.cursor?.start ?? 0)));
      const end = Math.max(0, Math.min(len, Number(c.cursor?.end ?? start)));
      return {
        key: c.socketId || c.userId,
        name: c.name || 'User',
        color: c.avatarColor || '#4F46E5',
        start: Math.min(start, end),
        end: Math.max(start, end),
        caretPos: end
      };
    })
    .filter((c) => c.key);

  if (normalized.length === 0) {
    return text + '\n';
  }

  // Gather all boundary indices
  const points = new Set([0, len]);
  for (const c of normalized) {
    points.add(c.start);
    points.add(c.end);
    points.add(c.caretPos);
  }
  const sorted = Array.from(points).sort((a, b) => a - b);

  const elements = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const pos = sorted[i];

    // Insert any carets anchored at this exact index
    for (const c of normalized) {
      if (c.caretPos === pos) {
        elements.push(
          <span key={`caret-${c.key}-${pos}`} className="remote-caret">
            <span
              className="remote-caret-bar"
              style={{ backgroundColor: c.color }}
            />
            <span
              className="remote-caret-label"
              style={{ backgroundColor: c.color }}
            >
              {c.name.split(' ')[0]}
            </span>
          </span>
        );
      }
    }

    if (i < sorted.length - 1) {
      const nextPos = sorted[i + 1];
      if (nextPos > pos) {
        const slice = text.slice(pos, nextPos);
        // Find if any remote selection covers this range
        const activeSel = normalized.find((c) => c.start <= pos && c.end >= nextPos);
        if (activeSel) {
          elements.push(
            <span
              key={`sel-${pos}-${nextPos}`}
              className="remote-sel"
              style={{ backgroundColor: hexToRgba(activeSel.color, 0.28) }}
            >
              {slice}
            </span>
          );
        } else {
          elements.push(<React.Fragment key={`txt-${pos}`}>{slice}</React.Fragment>);
        }
      }
    }
  }

  // Trailing newline keeps mirror height matched with textarea when text ends with '\n'
  elements.push('\n');
  return elements;
}

export function CaretTextarea({
  blockId,
  value,
  placeholder,
  disabled,
  checked,
  remoteCursors = [],
  onChange,
  onCursorChange,
  onKeyDown,
  registerRef
}) {
  const taRef = useRef(null);

  useEffect(() => {
    if (registerRef) {
      registerRef(blockId, taRef.current);
      return () => registerRef(blockId, null);
    }
    return undefined;
  }, [blockId, registerRef]);

  // Auto-resize height to match wrapped content exactly
  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 24)}px`;
  }, [value, remoteCursors.length]);

  const emitSelection = (el) => {
    if (!el || !onCursorChange) return;
    onCursorChange({
      blockId,
      start: el.selectionStart ?? 0,
      end: el.selectionEnd ?? 0
    });
  };

  return (
    <div className="caret-editor-wrap">
      <div className="caret-mirror" aria-hidden="true">
        {renderMirrorSegments(value, remoteCursors)}
      </div>
      <textarea
        ref={taRef}
        rows={1}
        className={`caret-textarea ${checked ? 'is-checked' : ''}`}
        value={value}
        placeholder={placeholder}
        readOnly={disabled}
        spellCheck={true}
        onChange={(e) => {
          onChange(e.target.value);
          emitSelection(e.target);
        }}
        onSelect={(e) => emitSelection(e.target)}
        onClick={(e) => emitSelection(e.target)}
        onKeyUp={(e) => emitSelection(e.target)}
        onFocus={(e) => emitSelection(e.target)}
        onKeyDown={(e) => onKeyDown?.(e, taRef.current)}
      />
    </div>
  );
}
