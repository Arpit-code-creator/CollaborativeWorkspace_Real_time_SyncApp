import crypto from 'node:crypto';
import * as Y from 'yjs';
import { generateInitialKeys } from './fractionalIndex.js';

export function makeId(prefix = 'blk') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function buildDocumentYjsState(title, blocks = []) {
  const doc = new Y.Doc();
  doc.transact(() => {
    const meta = doc.getMap('meta');
    meta.set('title', title || 'Untitled Page');

    const yBlocks = doc.getArray('blocks');
    for (const blk of blocks) {
      const yBlock = new Y.Map();
      yBlock.set('id', blk.id || makeId('blk'));
      yBlock.set('type', blk.type || 'paragraph');
      yBlock.set('checked', Boolean(blk.checked));
      const yText = new Y.Text();
      if (blk.text) yText.insert(0, blk.text);
      yBlock.set('content', yText);
      yBlocks.push([yBlock]);
    }

    if (yBlocks.length === 0) {
      const yBlock = new Y.Map();
      yBlock.set('id', makeId('blk'));
      yBlock.set('type', 'paragraph');
      yBlock.set('checked', false);
      yBlock.set('content', new Y.Text());
      yBlocks.push([yBlock]);
    }
  });

  const state = Buffer.from(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}

export function extractDocumentSummary(ydoc) {
  const meta = ydoc.getMap('meta');
  const title = String(meta.get('title') || 'Untitled Page').trim() || 'Untitled Page';
  const yBlocks = ydoc.getArray('blocks');
  const previewBlocks = [];
  let wordCount = 0;
  const snippetParts = [];

  for (let i = 0; i < yBlocks.length; i += 1) {
    const b = yBlocks.get(i);
    if (!b || typeof b.get !== 'function') continue;
    const type = String(b.get('type') || 'paragraph');
    const content = b.get('content');
    const text = content ? content.toString() : '';
    if (text.trim()) {
      const words = text.trim().split(/\s+/).length;
      wordCount += words;
      if (snippetParts.length < 3) snippetParts.push(text.trim());
    }
    if (previewBlocks.length < 18) {
      previewBlocks.push({ type, text: text.slice(0, 200) });
    }
  }

  return {
    title: title.slice(0, 140),
    excerpt: snippetParts.join(' · ').slice(0, 240),
    previewBlocks,
    wordCount
  };
}

export function buildBoardYjsState(columns = [], cards = []) {
  const doc = new Y.Doc();
  doc.transact(() => {
    const yCols = doc.getArray('columns');
    const yCards = doc.getMap('cards');

    const defaultCols =
      columns.length > 0
        ? columns
        : [
            { id: 'col_todo', title: 'To Do', color: '#64748B' },
            { id: 'col_progress', title: 'In Progress', color: '#4F46E5' },
            { id: 'col_review', title: 'Review', color: '#D97706' },
            { id: 'col_done', title: 'Done', color: '#059669' }
          ];

    for (const col of defaultCols) {
      const yCol = new Y.Map();
      yCol.set('id', col.id);
      yCol.set('title', col.title);
      yCol.set('color', col.color || '#64748B');
      yCols.push([yCol]);
    }

    // Group cards by column to assign clean fractional keys
    const byCol = new Map();
    for (const card of cards) {
      if (!byCol.has(card.columnId)) byCol.set(card.columnId, []);
      byCol.get(card.columnId).push(card);
    }

    for (const [, list] of byCol.entries()) {
      const keys = generateInitialKeys(list.length);
      list.forEach((card, idx) => {
        const yCard = new Y.Map();
        const id = card.id || makeId('card');
        yCard.set('id', id);
        yCard.set('columnId', card.columnId);
        yCard.set('order', keys[idx]);
        yCard.set('title', card.title);
        yCard.set('description', card.description || '');
        yCard.set('priority', card.priority || 'medium');
        yCard.set('label', card.label || 'Feature');
        yCard.set('assignee', card.assignee || '');
        yCard.set('updatedAt', Date.now());
        yCard.set('updatedBy', card.updatedBy || 'System');
        yCards.set(id, yCard);
      });
    }
  });

  const state = Buffer.from(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}

export function extractBoardStats(ydoc) {
  const yCards = ydoc.getMap('cards');
  return { cardCount: yCards.size };
}
