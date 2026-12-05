import { badRequest } from '../../shared/errors/errors.js';

export const STUDIO_ROLES = Object.freeze([
  'none',
  'branch_admin',
  'workspace_admin',
  'super_admin',
]);

/**
 * Workspaces a workspace admin can be granted.
 *
 * `general` is deliberately absent. It holds the shared content -- every
 * testimony, the visitor and contact message tables, and studio accounts
 * themselves -- so it stays with super admins. The database check constraint
 * on studio_workspace_access still allows it, so opening it later is a change
 * to this list rather than a migration.
 */
export const STUDIO_WORKSPACES = Object.freeze(['app', 'kharis', 'kp2']);

const unique = (values) => [...new Set((values ?? []).map(String).filter(Boolean))];

/**
 * The role, branches and workspaces a studio account ends up with after a
 * change. A branch admin needs at least one branch and a workspace admin at
 * least one workspace; every other role keeps neither, so demoting an account
 * clears what it used to reach rather than leaving rows behind.
 */
export function planAccessChange({ actorId, target, change, superAdminCount }) {
  const nextRole = change.role ?? target.role;
  if (!STUDIO_ROLES.includes(nextRole)) throw badRequest('Unknown role.');

  if (target.id === actorId && nextRole !== target.role) {
    throw badRequest("You can't change your own role.");
  }
  if (target.role === 'super_admin' && nextRole !== 'super_admin' && superAdminCount <= 1) {
    throw badRequest('There must be at least one super admin.');
  }

  const branchIds = nextRole === 'branch_admin' ? unique(change.branchIds ?? target.branchIds) : [];
  if (nextRole === 'branch_admin' && branchIds.length === 0) {
    throw badRequest('A branch admin needs at least one branch.');
  }

  const workspaces =
    nextRole === 'workspace_admin' ? unique(change.workspaces ?? target.workspaces) : [];
  if (nextRole === 'workspace_admin' && workspaces.length === 0) {
    throw badRequest('A workspace admin needs at least one website.');
  }
  const unknown = workspaces.filter((workspace) => !STUDIO_WORKSPACES.includes(workspace));
  if (unknown.length) throw badRequest(`Unknown website: ${unknown.join(', ')}`);

  return { role: nextRole, branchIds, workspaces };
}

export function checkAccountDelete({ actorId, target, superAdminCount }) {
  if (target.id === actorId) throw badRequest("You can't delete your own account.");
  if (target.role === 'super_admin' && superAdminCount <= 1) {
    throw badRequest('There must be at least one super admin.');
  }
}

export function toAccount(authUser, access) {
  return {
    id: authUser.id,
    email: authUser.email ?? access?.email ?? '',
    role: STUDIO_ROLES.includes(access?.role) ? access.role : 'none',
    branchIds: access?.branchIds ?? [],
    workspaces: access?.workspaces ?? [],
    createdAt: authUser.created_at ?? null,
    lastSignInAt: authUser.last_sign_in_at ?? null,
  };
}
