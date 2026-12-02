import { Router } from 'express';
import {
  addOrganizationMember,
  createOrganization,
  deleteOrganizationMember,
  getOrganizationDetails,
  getOrganizationMembers,
  listMyOrganizations,
  updateMemberRole,
  updateOrganization,
} from '../controllers/organizationController.js';
import {
  authenticate,
  requireOrgMember,
  requireOrgRole,
} from '../middleware/authMiddleware.js';
import { validate } from '../validators/eventValidator.js';
import {
  addMemberSchema,
  createOrganizationSchema,
  memberParamsSchema,
  organizationIdParamSchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
} from '../validators/organizationValidator.js';

const router = Router();

router.use(authenticate);

// Organization creation & user-scoped listing
router.post(
  '/',
  validate({ body: createOrganizationSchema }),
  createOrganization
);
router.get('/', listMyOrganizations);

// Organization-scoped endpoints
router.get(
  '/:organizationId',
  validate({ params: organizationIdParamSchema }),
  requireOrgMember,
  getOrganizationDetails
);

router.patch(
  '/:organizationId',
  validate({
    params: organizationIdParamSchema,
    body: updateOrganizationSchema,
  }),
  requireOrgMember,
  requireOrgRole('owner'),
  updateOrganization
);

// Owner-only staff membership management
router.get(
  '/:organizationId/members',
  validate({ params: organizationIdParamSchema }),
  requireOrgMember,
  requireOrgRole('owner'),
  getOrganizationMembers
);

router.post(
  '/:organizationId/members',
  validate({
    params: organizationIdParamSchema,
    body: addMemberSchema,
  }),
  requireOrgMember,
  requireOrgRole('owner'),
  addOrganizationMember
);

router.patch(
  '/:organizationId/members/:memberId',
  validate({
    params: memberParamsSchema,
    body: updateMemberRoleSchema,
  }),
  requireOrgMember,
  requireOrgRole('owner'),
  updateMemberRole
);

router.delete(
  '/:organizationId/members/:memberId',
  validate({ params: memberParamsSchema }),
  requireOrgMember,
  requireOrgRole('owner'),
  deleteOrganizationMember
);

export default router;
