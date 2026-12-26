import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { generateKeyBetween } from '../utils/fractionalIndex.js';
import { randomLocalId } from '../utils/helpers.js';

function snapshotBoardFromYdoc(ydoc) {
  if (!ydoc) return { columns: [], cards: [] };
  const yCols = ydoc.getArray('columns');
  const yCards = ydoc.getMap('cards');

  const columns = [];
  for (let i = 0; i < yCols.length; i += 1) {
    const c = yCols.get(i);
    if (!c || typeof c.get !== 'function') continue;
    columns.push({
      id: String(c.get('id')),
      title: String(c.get('title') || 'Column'),
      color: String(c.get('color') || '#64748B')
    });
  }

  const cards = [];
  yCards.forEach((v, k) => {
    if (!v || typeof v.get !== 'function') return;
    cards.push({
      id: String(v.get('id') || k),
      columnId: String(v.get('columnId') || ''),
      order: String(v.get('order') || 'a0'),
      title: String(v.get('title') || 'Untitled'),
      description: String(v.get('description') || ''),
      priority: String(v.get('priority') || 'medium'),
      label: String(v.get('label') || 'Task'),
      assignee: String(v.get('assignee') || ''),
      updatedBy: String(v.get('updatedBy') || ''),
      updatedAt: Number(v.get('updatedAt') || 0)
    });
  });

  return { columns, cards };
}

export function KanbanBoard({
  ydoc,
  canEdit,
  user,
  remotePointers,
  emitPointer,
  onReadOnlyAttempt
}) {
  const boardRef = useRef(null);
  const lastPointerSentRef = useRef(0);

  const [board, setBoard] = useState({ columns: [], cards: [] });
  const [draggingCardId, setDraggingCardId] = useState(null);
  const [dragOverColId, setDragOverColId] = useState(null);
  const [addingColId, setAddingColId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftPriority, setDraftPriority] = useState('medium');
  const [draftLabel, setDraftLabel] = useState('Feature');
  const [editingCardId, setEditingCardId] = useState(null);

  useEffect(() => {
    if (!ydoc) {
      setBoard({ columns: [], cards: [] });
      return undefined;
    }

    const sync = () => setBoard(snapshotBoardFromYdoc(ydoc));
    const yCols = ydoc.getArray('columns');
    const yCards = ydoc.getMap('cards');

    sync();
    yCols.observeDeep(sync);
    yCards.observeDeep(sync);
    return () => {
      yCols.unobserveDeep(sync);
      yCards.unobserveDeep(sync);
    };
  }, [ydoc]);

  // Group & deterministically sort cards by fractional index key, then card id
  const cardsByCol = useMemo(() => {
    const grouped = {};
    for (const col of board.columns) grouped[col.id] = [];
    for (const card of board.cards) {
      if (!grouped[card.columnId]) grouped[card.columnId] = [];
      grouped[card.columnId].push(card);
    }
    for (const colId of Object.keys(grouped)) {
      grouped[colId].sort((a, b) => {
        if (a.order !== b.order) return a.order < b.order ? -1 : 1;
        return a.id < b.id ? -1 : 1;
      });
    }
    return grouped;
  }, [board]);

  const handleMouseMove = (e) => {
    const now = Date.now();
    if (now - lastPointerSentRef.current < 45) return;
    lastPointerSentRef.current = now;

    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !emitPointer) return;
    emitPointer({
      x: Math.round(e.clientX - rect.left),
      y: Math.round(e.clientY - rect.top)
    });
  };

  const ensureCanEdit = () => {
    if (!canEdit) {
      onReadOnlyAttempt?.();
      return false;
    }
    return true;
  };

  const handleAddCard = (e, columnId) => {
    e.preventDefault();
    if (!ensureCanEdit() || !ydoc) return;
    const title = draftTitle.trim();
    if (!title) return;

    const colCards = cardsByCol[columnId] || [];
    const lastOrder = colCards.length > 0 ? colCards[colCards.length - 1].order : null;
    const nextOrder = generateKeyBetween(lastOrder, null);
    const id = randomLocalId('card');

    ydoc.transact(() => {
      const yCard = new Y.Map();
      yCard.set('id', id);
      yCard.set('columnId', columnId);
      yCard.set('order', nextOrder);
      yCard.set('title', title.slice(0, 120));
      yCard.set('description', draftDesc.trim().slice(0, 260));
      yCard.set('priority', draftPriority);
      yCard.set('label', draftLabel.trim().slice(0, 24) || 'Task');
      yCard.set('assignee', user?.name?.split(' ')[0] || '');
      yCard.set('updatedAt', Date.now());
      yCard.set('updatedBy', user?.name || 'User');
      ydoc.getMap('cards').set(id, yCard);
    }, 'local');

    setDraftTitle('');
    setDraftDesc('');
    setAddingColId(null);
  };

  const handleDeleteCard = (cardId) => {
    if (!ensureCanEdit() || !ydoc) return;
    ydoc.transact(() => {
      ydoc.getMap('cards').delete(cardId);
    }, 'local');
  };

  const moveCard = (cardId, targetColId, beforeCardId = null) => {
    if (!ensureCanEdit() || !ydoc) return;
    const yCards = ydoc.getMap('cards');
    const yCard = yCards.get(cardId);
    if (!yCard) return;

    const targetList = (cardsByCol[targetColId] || []).filter((c) => c.id !== cardId);
    let newOrder;

    if (beforeCardId) {
      const idx = targetList.findIndex((c) => c.id === beforeCardId);
      if (idx === -1) {
        const last = targetList[targetList.length - 1];
        newOrder = generateKeyBetween(last?.order || null, null);
      } else {
        const prev = idx > 0 ? targetList[idx - 1] : null;
        const next = targetList[idx];
        newOrder = generateKeyBetween(prev?.order || null, next?.order || null);
      }
    } else {
      const last = targetList[targetList.length - 1];
      newOrder = generateKeyBetween(last?.order || null, null);
    }

    ydoc.transact(() => {
      yCard.set('columnId', targetColId);
      yCard.set('order', newOrder);
      yCard.set('updatedAt', Date.now());
      yCard.set('updatedBy', user?.name || 'User');
    }, 'local');
  };

  const handleUpdateCardTitle = (cardId, title) => {
    if (!ensureCanEdit() || !ydoc) return;
    const yCard = ydoc.getMap('cards').get(cardId);
    if (!yCard) return;
    ydoc.transact(() => {
      yCard.set('title', title);
      yCard.set('updatedAt', Date.now());
      yCard.set('updatedBy', user?.name || 'User');
    }, 'local');
  };

  const handleCardDropOnCard = (e, targetColId, targetCardId) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = e.dataTransfer.getData('text/plain') || draggingCardId;
    setDragOverColId(null);
    setDraggingCardId(null);
    if (!draggedId || draggedId === targetCardId) return;
    moveCard(draggedId, targetColId, targetCardId);
  };

  const handleDropOnColumn = (e, targetColId) => {
    e.preventDefault();
    const draggedId = e.dataTransfer.getData('text/plain') || draggingCardId;
    setDragOverColId(null);
    setDraggingCardId(null);
    if (!draggedId) return;
    moveCard(draggedId, targetColId, null);
  };

  return (
    <div
      className="kanban-view"
      ref={boardRef}
      onMouseMove={handleMouseMove}
    >
      {/* Live Remote Pointers Overlay */}
      {Object.values(remotePointers || {}).map((p) => {
        if (!p?.pointer) return null;
        return (
          <div
            key={p.socketId}
            className="live-pointer"
            style={{
              transform: `translate(${p.pointer.x}px, ${p.pointer.y}px)`
            }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M1 1L6.5 14L8.5 8.5L14 6.5L1 1Z"
                fill={p.avatarColor || '#4F46E5'}
                stroke="#ffffff"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
            <div
              className="live-pointer-tag"
              style={{ backgroundColor: p.avatarColor || '#4F46E5' }}
            >
              {p.name?.split(' ')[0] || 'User'}
            </div>
          </div>
        );
      })}

      <div className="kanban-header">
        <div>
          <h1 className="kanban-title">Multiplayer Kanban Board</h1>
          <div className="kanban-subtitle">
            Drag cards between columns · Ordered with base-62 fractional indexing so concurrent moves never collide
          </div>
        </div>
        <div className="editor-meta-row" style={{ marginBottom: 0 }}>
          <span className="editor-meta-chip">{board.cards.length} cards</span>
          <span className="editor-meta-chip">CRDT · Y.Map</span>
        </div>
      </div>

      <div className="kanban-board">
        {board.columns.map((col) => {
          const cards = cardsByCol[col.id] || [];
          const isOver = dragOverColId === col.id;

          return (
            <section
              key={col.id}
              className={`kanban-column ${isOver ? 'is-drag-over' : ''}`}
              onDragOver={(e) => {
                if (!canEdit) return;
                e.preventDefault();
                if (dragOverColId !== col.id) setDragOverColId(col.id);
              }}
              onDragLeave={() => {
                if (dragOverColId === col.id) setDragOverColId(null);
              }}
              onDrop={(e) => handleDropOnColumn(e, col.id)}
            >
              <div className="kanban-col-header">
                <div className="kanban-col-title-group">
                  <span
                    className="kanban-col-dot"
                    style={{ backgroundColor: col.color }}
                  />
                  <span>{col.title}</span>
                  <span className="kanban-col-count">{cards.length}</span>
                </div>
              </div>

              <div className="kanban-cards-list">
                {cards.map((card) => (
                  <article
                    key={card.id}
                    className={`kanban-card ${draggingCardId === card.id ? 'is-dragging' : ''}`}
                    draggable={canEdit}
                    onDragStart={(e) => {
                      if (!canEdit) return;
                      setDraggingCardId(card.id);
                      e.dataTransfer.setData('text/plain', card.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDraggingCardId(null);
                      setDragOverColId(null);
                    }}
                    onDragOver={(e) => {
                      if (!canEdit) return;
                      e.preventDefault();
                    }}
                    onDrop={(e) => handleCardDropOnCard(e, col.id, card.id)}
                  >
                    <div className="kanban-card-top">
                      <span className="kanban-label">{card.label}</span>
                      <span className={`priority-pill priority-${card.priority}`}>
                        {card.priority}
                      </span>
                    </div>

                    {editingCardId === card.id && canEdit ? (
                      <input
                        className="input"
                        style={{ height: 30, fontSize: 13, marginBottom: 6 }}
                        value={card.title}
                        autoFocus
                        onChange={(e) => handleUpdateCardTitle(card.id, e.target.value)}
                        onBlur={() => setEditingCardId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            setEditingCardId(null);
                          }
                        }}
                      />
                    ) : (
                      <h4
                        className="kanban-card-title"
                        onDoubleClick={() => {
                          if (canEdit) setEditingCardId(card.id);
                        }}
                        title={canEdit ? 'Double-click to rename' : ''}
                      >
                        {card.title}
                      </h4>
                    )}

                    {card.description && (
                      <p className="kanban-card-desc">{card.description}</p>
                    )}

                    <div className="kanban-card-footer">
                      <span className="kanban-order-key" title="Fractional index key">
                        key:{card.order}
                      </span>
                      <div className="kanban-card-actions">
                        {card.assignee && <span>{card.assignee}</span>}
                        {canEdit && (
                          <button
                            type="button"
                            className="block-ctrl-btn"
                            title="Delete card"
                            onClick={() => handleDeleteCard(card.id)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>

              {canEdit &&
                (addingColId === col.id ? (
                  <form
                    className="kanban-add-form"
                    onSubmit={(e) => handleAddCard(e, col.id)}
                  >
                    <input
                      className="input"
                      style={{ height: 32, fontSize: 12.5 }}
                      placeholder="Card title…"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      autoFocus
                    />
                    <input
                      className="input"
                      style={{ height: 30, fontSize: 12 }}
                      placeholder="Short description (optional)"
                      value={draftDesc}
                      onChange={(e) => setDraftDesc(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <select
                        className="select"
                        style={{ flex: 1 }}
                        value={draftPriority}
                        onChange={(e) => setDraftPriority(e.target.value)}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                      <input
                        className="input"
                        style={{ flex: 1, height: 32, fontSize: 12 }}
                        placeholder="Label"
                        value={draftLabel}
                        onChange={(e) => setDraftLabel(e.target.value)}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setAddingColId(null)}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="btn btn-primary btn-sm">
                        Add Card
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="kanban-add-trigger"
                    onClick={() => {
                      setAddingColId(col.id);
                      setDraftTitle('');
                      setDraftDesc('');
                    }}
                  >
                    + Add card
                  </button>
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
