import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { CaretTextarea } from './CaretTextarea.jsx';
import { applyTextDiffToYText, formatBytes, randomLocalId } from '../utils/helpers.js';

const BLOCK_TYPES = [
  { value: 'paragraph', label: 'Text', placeholder: 'Type something collaboratively…' },
  { value: 'heading1', label: 'Heading 1', placeholder: 'Heading 1' },
  { value: 'heading2', label: 'Heading 2', placeholder: 'Heading 2' },
  { value: 'todo', label: 'To-do', placeholder: 'Action item…' },
  { value: 'bullet', label: 'Bullet', placeholder: 'List item…' },
  { value: 'quote', label: 'Quote', placeholder: 'Add a quote or callout…' },
  { value: 'code', label: 'Code', placeholder: '// Write a code snippet…' }
];

function snapshotBlocksFromYdoc(ydoc) {
  if (!ydoc) return { title: '', blocks: [] };
  const meta = ydoc.getMap('meta');
  const title = String(meta.get('title') ?? '');
  const yBlocks = ydoc.getArray('blocks');
  const blocks = [];

  for (let i = 0; i < yBlocks.length; i += 1) {
    const m = yBlocks.get(i);
    if (!m || typeof m.get !== 'function') continue;
    const content = m.get('content');
    blocks.push({
      id: String(m.get('id') || `idx_${i}`),
      type: String(m.get('type') || 'paragraph'),
      checked: Boolean(m.get('checked')),
      text: content ? content.toString() : ''
    });
  }
  return { title, blocks };
}

export function BlockEditor({
  ydoc,
  documentMeta,
  canEdit,
  remoteCursors,
  telemetry,
  syncStatus,
  idbReady,
  emitCursor,
  onUndo,
  onRedo,
  onReadOnlyAttempt
}) {
  const [state, setState] = useState({ title: '', blocks: [] });
  const inputRefs = useRef(new Map());

  const registerRef = useCallback((id, el) => {
    if (el) inputRefs.current.set(id, el);
    else inputRefs.current.delete(id);
  }, []);

  // Observe Y.Doc deeply so remote CRDT updates & local edits re-render instantly
  useEffect(() => {
    if (!ydoc) {
      setState({ title: documentMeta?.title || '', blocks: [] });
      return undefined;
    }

    const syncFromDoc = () => {
      setState(snapshotBlocksFromYdoc(ydoc));
    };

    const yBlocks = ydoc.getArray('blocks');
    const yMeta = ydoc.getMap('meta');

    syncFromDoc();
    yBlocks.observeDeep(syncFromDoc);
    yMeta.observe(syncFromDoc);

    return () => {
      yBlocks.unobserveDeep(syncFromDoc);
      yMeta.unobserve(syncFromDoc);
    };
  }, [ydoc, documentMeta?.id]);

  // Group remote cursors by blockId for crisp per-block overlay rendering
  const cursorsByBlock = useMemo(() => {
    const map = {};
    for (const entry of Object.values(remoteCursors || {})) {
      const bid = entry?.cursor?.blockId;
      if (!bid) continue;
      if (!map[bid]) map[bid] = [];
      map[bid].push(entry);
    }
    return map;
  }, [remoteCursors]);

  const wordCount = useMemo(() => {
    return state.blocks.reduce((sum, b) => {
      const t = b.text.trim();
      return sum + (t ? t.split(/\s+/).length : 0);
    }, 0);
  }, [state.blocks]);

  const findBlockMapById = useCallback(
    (blockId) => {
      if (!ydoc) return { index: -1, map: null };
      const yBlocks = ydoc.getArray('blocks');
      for (let i = 0; i < yBlocks.length; i += 1) {
        const m = yBlocks.get(i);
        if (m && m.get('id') === blockId) {
          return { index: i, map: m };
        }
      }
      return { index: -1, map: null };
    },
    [ydoc]
  );

  const ensureCanEdit = () => {
    if (!canEdit) {
      onReadOnlyAttempt?.();
      return false;
    }
    return true;
  };

  const handleTitleChange = (nextTitle) => {
    if (!ensureCanEdit() || !ydoc) return;
    ydoc.transact(() => {
      ydoc.getMap('meta').set('title', nextTitle);
    }, 'local');
  };

  const handleBlockTextChange = (blockId, nextText) => {
    if (!ensureCanEdit() || !ydoc) return;
    const { map } = findBlockMapById(blockId);
    if (!map) return;
    const yText = map.get('content');
    if (!yText) return;
    ydoc.transact(() => {
      applyTextDiffToYText(yText, nextText);
    }, 'local');
  };

  const handleBlockTypeChange = (blockId, nextType) => {
    if (!ensureCanEdit() || !ydoc) return;
    const { map } = findBlockMapById(blockId);
    if (!map) return;
    ydoc.transact(() => {
      map.set('type', nextType);
    }, 'local');
  };

  const handleToggleTodo = (blockId) => {
    if (!ensureCanEdit() || !ydoc) return;
    const { map } = findBlockMapById(blockId);
    if (!map) return;
    ydoc.transact(() => {
      map.set('checked', !Boolean(map.get('checked')));
    }, 'local');
  };

  const insertBlockAfter = (afterIndex = null, type = 'paragraph', initialText = '') => {
    if (!ensureCanEdit() || !ydoc) return null;
    const yBlocks = ydoc.getArray('blocks');
    const newId = randomLocalId('blk');

    ydoc.transact(() => {
      const yBlock = new Y.Map();
      yBlock.set('id', newId);
      yBlock.set('type', type);
      yBlock.set('checked', false);
      const yText = new Y.Text();
      if (initialText) yText.insert(0, initialText);
      yBlock.set('content', yText);

      if (afterIndex === null || afterIndex >= yBlocks.length - 1) {
        yBlocks.push([yBlock]);
      } else {
        yBlocks.insert(afterIndex + 1, [yBlock]);
      }
    }, 'local');

    setTimeout(() => {
      const el = inputRefs.current.get(newId);
      if (el) {
        el.focus();
        el.setSelectionRange(0, 0);
      }
    }, 25);

    return newId;
  };

  const deleteBlock = (blockId) => {
    if (!ensureCanEdit() || !ydoc) return;
    const yBlocks = ydoc.getArray('blocks');
    if (yBlocks.length <= 1) {
      handleBlockTextChange(blockId, '');
      return;
    }
    const { index } = findBlockMapById(blockId);
    if (index === -1) return;

    const focusTargetId =
      index > 0 ? state.blocks[index - 1]?.id : state.blocks[index + 1]?.id;

    ydoc.transact(() => {
      yBlocks.delete(index, 1);
    }, 'local');

    if (focusTargetId) {
      setTimeout(() => {
        const el = inputRefs.current.get(focusTargetId);
        if (el) {
          el.focus();
          const end = el.value.length;
          el.setSelectionRange(end, end);
        }
      }, 20);
    }
  };

  const moveBlock = (index, direction) => {
    if (!ensureCanEdit() || !ydoc) return;
    const yBlocks = ydoc.getArray('blocks');
    const target = index + direction;
    if (target < 0 || target >= yBlocks.length) return;

    const current = state.blocks[index];
    if (!current) return;

    ydoc.transact(() => {
      yBlocks.delete(index, 1);
      const clone = new Y.Map();
      clone.set('id', current.id);
      clone.set('type', current.type);
      clone.set('checked', current.checked);
      const yText = new Y.Text();
      if (current.text) yText.insert(0, current.text);
      clone.set('content', yText);
      yBlocks.insert(target, [clone]);
    }, 'local');
  };

  const handleBlockKeyDown = (e, block, index, el) => {
    // Allow Shift+Enter or newlines inside code blocks
    if (e.key === 'Enter' && !e.shiftKey && block.type !== 'code') {
      e.preventDefault();
      if (!ensureCanEdit()) return;

      const pos = el?.selectionStart ?? block.text.length;
      const before = block.text.slice(0, pos);
      const after = block.text.slice(pos);
      const nextType =
        block.type === 'bullet' || block.type === 'todo' ? block.type : 'paragraph';

      if (after.length > 0) {
        handleBlockTextChange(block.id, before);
      }
      insertBlockAfter(index, nextType, after);
    } else if (e.key === 'Backspace' && block.text === '' && state.blocks.length > 1) {
      e.preventDefault();
      deleteBlock(block.id);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) onRedo?.();
      else onUndo?.();
    }
  };

  const displayTitle = state.title || documentMeta?.title || 'Untitled Page';

  return (
    <div className="editor-container">
      <div className="editor-meta-row">
        <span className="editor-meta-chip">CRDT · Yjs</span>
        <span className="editor-meta-chip">Rev #{telemetry.revision || documentMeta?.revision || 1}</span>
        <span className="editor-meta-chip">{formatBytes(telemetry.stateBytes)}</span>
        <span className="editor-meta-chip">{wordCount} words</span>
        <span className="editor-meta-chip">
          {idbReady ? 'IndexedDB ready' : 'Loading local cache…'}
        </span>
      </div>

      <input
        type="text"
        className="editor-title-input"
        value={displayTitle}
        placeholder="Untitled Page"
        readOnly={!canEdit}
        onChange={(e) => handleTitleChange(e.target.value)}
        aria-label="Document title"
      />

      {canEdit && (
        <div className="editor-toolbar" role="toolbar" aria-label="Block formatting toolbar">
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'heading1')}
          >
            + H1
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'heading2')}
          >
            + H2
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'paragraph')}
          >
            + Text
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'todo')}
          >
            ☑ To-do
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'bullet')}
          >
            • Bullet
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'quote')}
          >
            “ Quote
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => insertBlockAfter(null, 'code')}
          >
            {'</>'} Code
          </button>
          <span className="toolbar-divider" />
          <button type="button" className="toolbar-btn" onClick={onUndo} title="Undo (Ctrl+Z)">
            ↶ Undo
          </button>
          <button type="button" className="toolbar-btn" onClick={onRedo} title="Redo (Ctrl+Shift+Z)">
            ↷ Redo
          </button>
        </div>
      )}

      <div className="blocks-list">
        {state.blocks.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', padding: '20px 8px', fontSize: 14 }}>
            {syncStatus === 'syncing'
              ? 'Syncing document state from server…'
              : 'Empty page. Add a block below to start collaborating.'}
          </div>
        ) : (
          state.blocks.map((block, index) => {
            const typeMeta = BLOCK_TYPES.find((t) => t.value === block.type) || BLOCK_TYPES[0];
            const blockCursors = cursorsByBlock[block.id] || [];
            const firstRemoteColor = blockCursors[0]?.avatarColor;

            return (
              <div
                key={block.id}
                className={`block-row block-type-${block.type} ${
                  blockCursors.length > 0 ? 'is-remote-focused' : ''
                }`}
                style={firstRemoteColor ? { '--remote-color': firstRemoteColor } : undefined}
              >
                {canEdit && (
                  <div className="block-controls">
                    <select
                      className="block-type-select"
                      value={block.type}
                      aria-label="Block type"
                      onChange={(e) => handleBlockTypeChange(block.id, e.target.value)}
                    >
                      {BLOCK_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="block-ctrl-btn"
                      title="Move up"
                      onClick={() => moveBlock(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="block-ctrl-btn"
                      title="Move down"
                      onClick={() => moveBlock(index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="block-ctrl-btn"
                      title="Delete block"
                      onClick={() => deleteBlock(block.id)}
                    >
                      ×
                    </button>
                  </div>
                )}

                {block.type === 'todo' && (
                  <div className="block-gutter">
                    <input
                      type="checkbox"
                      className="block-checkbox"
                      checked={block.checked}
                      disabled={!canEdit}
                      onChange={() => handleToggleTodo(block.id)}
                      aria-label="Toggle task complete"
                    />
                  </div>
                )}

                {block.type === 'bullet' && (
                  <div className="block-gutter" aria-hidden="true">
                    •
                  </div>
                )}

                <div className="block-content-wrap">
                  <CaretTextarea
                    blockId={block.id}
                    value={block.text}
                    placeholder={typeMeta.placeholder}
                    disabled={!canEdit}
                    checked={block.type === 'todo' && block.checked}
                    remoteCursors={blockCursors}
                    onChange={(val) => handleBlockTextChange(block.id, val)}
                    onCursorChange={emitCursor}
                    onKeyDown={(e, el) => handleBlockKeyDown(e, block, index, el)}
                    registerRef={registerRef}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>

      {canEdit && (
        <button
          type="button"
          className="add-block-btn"
          onClick={() => insertBlockAfter(null, 'paragraph')}
        >
          + Add block
        </button>
      )}

      <div className="editor-footer-hint">
        <span>Press Enter to create a new block · Backspace on empty block deletes it</span>
        <span>
          {telemetry.lastSyncedAt
            ? `Last converged at ${telemetry.lastSyncedAt}`
            : 'Ready for real-time sync'}
        </span>
      </div>
    </div>
  );
}
