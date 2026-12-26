export function getMemberRole(workspace, userId) {
  if (!workspace || !userId) return null;
  const uid = String(userId);
  if (String(workspace.ownerId) === uid) return 'owner';
  const entry = workspace.members?.find((m) => String(m.userId?._id || m.userId) === uid);
  return entry ? entry.role : null;
}

export function canView(role) {
  return role === 'owner' || role === 'editor' || role === 'viewer';
}

export function canEdit(role) {
  return role === 'owner' || role === 'editor';
}

export function canManage(role) {
  return role === 'owner';
}
