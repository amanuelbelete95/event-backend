import {
  addOrganizationMemberByEmail,
  createOrganizationWithOwner,
  findOrganizationWithMembership,
  findOrganizationsByUserId,
  listOrganizationMembers,
  removeOrganizationMember,
  updateOrganizationById,
  updateOrganizationMemberRole,
} from '../repositories/organizationRepository.js';

const handleOrganizationPgError = (res, error, operation) => {
  if (error?.code === '22P02') {
    return res.status(400).json({
      message: 'Bad Request: Invalid UUID or parameter syntax.',
      code: 400,
    });
  }

  if (error?.code === '23505') {
    return res.status(409).json({
      message: 'Conflict: Duplicate slug or organization membership.',
      code: 409,
    });
  }

  if (error?.code === '23502' || error?.code === '23503' || error?.code === '23514') {
    return res.status(400).json({
      message: 'Bad Request: Operation violates database constraints.',
      code: 400,
    });
  }

  console.error(`organizationController.${operation} error:`, error);
  return res.status(500).json({
    message: 'Internal Server Error: An unexpected error occurred.',
    code: 500,
  });
};

export const createOrganization = async (req, res) => {
  try {
    const { name, slug } = req.body;

    const result = await createOrganizationWithOwner({
      name,
      slug,
      ownerUserId: req.user.id,
    });

    if (result.status === 'slug_conflict') {
      return res.status(409).json({
        message: 'Conflict: An organization with this slug already exists.',
        code: 409,
      });
    }

    return res.status(201).json({
      message: 'Organization created successfully.',
      organization: result.organization,
      membership: result.membership,
    });
  } catch (error) {
    return handleOrganizationPgError(res, error, 'createOrganization');
  }
};

export const listMyOrganizations = async (req, res) => {
  try {
    const organizations = await findOrganizationsByUserId(req.user.id);
    return res.status(200).json(organizations);
  } catch (error) {
    return handleOrganizationPgError(res, error, 'listMyOrganizations');
  }
};

export const getOrganizationDetails = async (req, res) => {
  try {
    const organization = await findOrganizationWithMembership({
      organizationId: req.membership.organizationId,
      userId: req.user.id,
    });

    if (!organization) {
      return res.status(404).json({
        message: `Organization with ID ${req.membership.organizationId} not found.`,
        code: 404,
      });
    }

    return res.status(200).json(organization);
  } catch (error) {
    return handleOrganizationPgError(res, error, 'getOrganizationDetails');
  }
};

export const updateOrganization = async (req, res) => {
  try {
    const updated = await updateOrganizationById({
      organizationId: req.membership.organizationId,
      name: req.body.name,
      slug: req.body.slug,
    });

    if (!updated) {
      return res.status(404).json({
        message: `Organization with ID ${req.membership.organizationId} not found.`,
        code: 404,
      });
    }

    return res.status(200).json({
      message: 'Organization updated successfully.',
      organization: updated,
    });
  } catch (error) {
    return handleOrganizationPgError(res, error, 'updateOrganization');
  }
};

export const getOrganizationMembers = async (req, res) => {
  try {
    const members = await listOrganizationMembers(
      req.membership.organizationId
    );
    return res.status(200).json(members);
  } catch (error) {
    return handleOrganizationPgError(res, error, 'getOrganizationMembers');
  }
};

export const addOrganizationMember = async (req, res) => {
  try {
    const { email, role } = req.body;

    const result = await addOrganizationMemberByEmail({
      organizationId: req.membership.organizationId,
      email,
      role,
      invitedBy: req.user.id,
    });

    if (result.status === 'user_not_found') {
      return res.status(404).json({
        message: `User with email '${email}' not found.`,
        code: 404,
      });
    }

    if (result.status === 'already_member') {
      return res.status(409).json({
        message: 'Conflict: User is already a member of this organization.',
        code: 409,
      });
    }

    return res.status(201).json({
      message: 'Member added successfully.',
      member: result.member,
    });
  } catch (error) {
    return handleOrganizationPgError(res, error, 'addOrganizationMember');
  }
};

export const updateMemberRole = async (req, res) => {
  try {
    const { memberId } = req.params;
    const { role } = req.body;

    const result = await updateOrganizationMemberRole({
      organizationId: req.membership.organizationId,
      memberId,
      role,
    });

    if (result.status === 'not_found') {
      return res.status(404).json({
        message: `Member with ID ${memberId} not found in this organization.`,
        code: 404,
      });
    }

    if (result.status === 'last_owner_conflict') {
      return res.status(409).json({
        message:
          'Conflict: Cannot demote the last owner of the organization.',
        code: 409,
      });
    }

    return res.status(200).json({
      message: 'Member role updated successfully.',
      member: result.member,
    });
  } catch (error) {
    return handleOrganizationPgError(res, error, 'updateMemberRole');
  }
};

export const deleteOrganizationMember = async (req, res) => {
  try {
    const { memberId } = req.params;

    const result = await removeOrganizationMember({
      organizationId: req.membership.organizationId,
      memberId,
    });

    if (result.status === 'not_found') {
      return res.status(404).json({
        message: `Member with ID ${memberId} not found in this organization.`,
        code: 404,
      });
    }

    if (result.status === 'last_owner_conflict') {
      return res.status(409).json({
        message:
          'Conflict: Cannot remove the last owner of the organization.',
        code: 409,
      });
    }

    return res.status(200).json({
      message: 'Member removed successfully.',
      member: result.member,
    });
  } catch (error) {
    return handleOrganizationPgError(res, error, 'deleteOrganizationMember');
  }
};
