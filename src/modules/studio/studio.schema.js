import Joi from 'joi';
import { STUDIO_ROLES, STUDIO_WORKSPACES } from './studio.rules.js';

const branchIds = Joi.array().items(Joi.string().guid()).max(100);
const workspaces = Joi.array().items(Joi.string().valid(...STUDIO_WORKSPACES)).max(10);

export const inviteSchema = Joi.object({
  email: Joi.string().trim().email().max(254).required(),
  role: Joi.string().valid(...STUDIO_ROLES).required(),
  branchIds: branchIds.default([]),
  workspaces: workspaces.default([]),
});

export const updateSchema = Joi.object({
  role: Joi.string().valid(...STUDIO_ROLES),
  branchIds,
  workspaces,
}).or('role', 'branchIds', 'workspaces');
