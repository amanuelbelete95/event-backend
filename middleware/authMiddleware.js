import jwt from 'jsonwebtoken';
import pool from '../db.js';
import { isValidUuidV4 } from '../validators/eventValidator.js';

/**
 * Verifies the Bearer JWT and populates req.user.
 */
export const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      message: 'Unauthorized: Bearer token is required.',
      code: 401,
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      message: 'Unauthorized: Bearer token is required.',
      code: 401,
    });
  }

  if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is not defined in environment variables');
    return res.status(500).json({
      message: 'Internal Server Error: Authentication is misconfigured.',
      code: 500,
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.id || !isValidUuidV4(decoded.id) || typeof decoded.email !== 'string') {
      return res.status(401).json({
        message: 'Unauthorized: Invalid user identity in token.',
        code: 401,
      });
    }

    req.user = {
      id: decoded.id,
      email: decoded.email,
      activeOrganizationId: decoded.activeOrganizationId ?? null,
    };

    return next();
  } catch (error) {
    return res.status(401).json({
      message: 'Unauthorized: Invalid or expired token.',
      code: 401,
    });
  }
};

/**
 * Resolves organizationId from params, x-organization-id header, or req.user.activeOrganizationId,
 * verifies the organization exists (404) and the user is a member (403), and populates req.membership.
 */
export const requireOrgMember = async (req, res, next) => {
  try {
    const rawOrgId =
      req.params?.organizationId ??
      req.headers['x-organization-id'] ??
      req.user?.activeOrganizationId;

    if (!rawOrgId) {
      return res.status(400).json({
        message:
          'Bad Request: organizationId is required via route param, x-organization-id header, or activeOrganizationId.',
        code: 400,
      });
    }

    if (!isValidUuidV4(rawOrgId)) {
      return res.status(400).json({
        message: 'Bad Request: organizationId must be a valid UUID v4.',
        code: 400,
      });
    }

    const organizationId = rawOrgId.trim();

    const result = await pool.query(
      `SELECT
         o.id AS organization_id,
         om.role
       FROM organizations o
       LEFT JOIN organization_members om
         ON om.organization_id = o.id
        AND om.user_id = $2
       WHERE o.id = $1`,
      [organizationId, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: `Organization with ID ${organizationId} not found.`,
        code: 404,
      });
    }

    const memberRole = result.rows[0].role;
    if (!memberRole) {
      return res.status(403).json({
        message:
          'Forbidden: You do not belong to the specified organization.',
        code: 403,
      });
    }

    req.membership = {
      organizationId,
      role: memberRole,
    };
    req.organizationId = organizationId;
    req.organizationRole = memberRole;

    return next();
  } catch (error) {
    if (error?.code === '22P02') {
      return res.status(400).json({
        message: 'Bad Request: Invalid UUID format.',
        code: 400,
      });
    }

    console.error('requireOrgMember error:', error);
    return res.status(500).json({
      message: 'Internal Server Error: An unexpected error occurred.',
      code: 500,
    });
  }
};

/**
 * Enforces that req.membership.role matches one of allowedRoles.
 * Must run after requireOrgMember.
 */
export const requireOrgRole =
  (...allowedRoles) =>
  (req, res, next) => {
    const roles = allowedRoles.flat();
    const currentRole = req.membership?.role;

    if (!currentRole || !roles.includes(currentRole)) {
      return res.status(403).json({
        message: `Forbidden: Requires organization role (${roles.join(' or ')}).`,
        code: 403,
      });
    }

    return next();
  };

/**
 * Convenience middleware combining requireOrgMember + requireOrgRole.
 */
export const resolveOrganization =
  (allowedRoles = ['owner', 'admin', 'scanner']) =>
  async (req, res, next) =>
    requireOrgMember(req, res, (err) => {
      if (err) return next(err);
      return requireOrgRole(allowedRoles)(req, res, next);
    });
