export function getInitials(name = '?') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatTimeAgo(dateInput) {
  if (!dateInput) return 'just now';
  const diffSec = Math.floor((Date.now() - new Date(dateInput).getTime()) / 1000);
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(dateInput).toLocaleDateString();
}

export function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Compute minimal single splice diff (prefix/suffix) and apply it to a Y.Text
// so concurrent edits in the SAME block preserve each other cleanly!
export function applyTextDiffToYText(yText, nextValue) {
  const prev = yText.toString();
  if (prev === nextValue) return;

  let start = 0;
  const minLen = Math.min(prev.length, nextValue.length);
  while (start < minLen && prev[start] === nextValue[start]) {
    start += 1;
  }

  let prevEnd = prev.length;
  let nextEnd = nextValue.length;
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === nextValue[nextEnd - 1]) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  const deleteCount = prevEnd - start;
  const insertStr = nextValue.slice(start, nextEnd);

  if (deleteCount > 0) yText.delete(start, deleteCount);
  if (insertStr.length > 0) yText.insert(start, insertStr);
}

export function randomLocalId(prefix = 'blk') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
}
