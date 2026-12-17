const db = require('../db');
const authConfig = require('../config/authConfig');
const schoolStrengthService = require('../services/schoolStrengthService');

async function getSessionUser(req, { allowPreview = true } = {}) {
  const fromCookie = authConfig.getCookie(req, 'deo_session_id');
  let sessionId = fromCookie;
  if (!sessionId) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      sessionId = authHeader.split(' ')[1];
    }
  }

  if (sessionId) {
    const session = await db.getSessionAsync(sessionId);
    if (session && session.userId) {
      const user = await db.getUserByIdAsync(session.userId);
      if (user) return user;
    }
  }

  // Check preview role header only for read-only views (never for write mutations)
  if (allowPreview) {
    const previewRole = req.headers['x-preview-role'];
    const previewMandal = req.headers['x-preview-mandal'];
    if (previewRole) {
      return {
        id: 'PREVIEW-USER',
        role: previewRole.toUpperCase(),
        mandal: previewMandal ? previewMandal.toUpperCase() : (previewRole.toUpperCase() === 'MEO' ? 'JANGAON' : null),
        fullName: `Preview ${previewRole} User`
      };
    }
  }

  return null;
}

class SchoolStrengthController {
  /**
   * GET /api/schools/information and /api/schools/strength
   * Query params: ?mandal=...&management=...&stage=...
   */
  async getStrengthDashboard(req, res) {
    try {
      const user = await getSessionUser(req);
      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required. Please log in as DEO, APO, or MEO to access school strength records."
        });
      }

      const role = (user.role || '').toUpperCase();
      const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
      const isMeo = (role === 'MEO');
      if (!isDeoOrApo && !isMeo) {
        return res.status(403).json({
          success: false,
          message: "Access Denied: School strength records are strictly restricted to authenticated DEO, APO, and authorized MEO officers."
        });
      }

      const urlObj = new URL(req.url, 'http://localhost');
      const query = {
        mandal: urlObj.searchParams.get('mandal'),
        school: urlObj.searchParams.get('school'),
        management: urlObj.searchParams.get('management'),
        stage: urlObj.searchParams.get('stage')
      };

      const result = schoolStrengthService.getDashboardData(query, user);
      if (!result.success) {
        return res.status(result.status || 403).json(result);
      }

      return res.status(200).json(result);
    } catch (err) {
      console.error('[SchoolStrengthController] Error in getStrengthDashboard:', err);
      return res.status(500).json({ success: false, message: "Internal server error fetching school strength records." });
    }
  }

  /**
   * GET /api/schools/information/mandal/:mandal
   */
  async getMandalStrength(req, res, mandalParam) {
    try {
      const user = await getSessionUser(req);
      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required."
        });
      }

      const role = (user.role || '').toUpperCase();
      const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
      const isMeo = (role === 'MEO');
      if (!isDeoOrApo && !isMeo) {
        return res.status(403).json({
          success: false,
          message: "Access Denied: School strength records are strictly restricted to authenticated DEO, APO, and authorized MEO officers."
        });
      }

      const decodedMandal = decodeURIComponent(mandalParam).trim();
      const userMandal = (user.mandal || '').trim().toUpperCase();
      if (isMeo && decodedMandal.toUpperCase() !== userMandal) {
        return res.status(403).json({
          success: false,
          message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from viewing or accessing records for ${decodedMandal}.`
        });
      }

      const result = schoolStrengthService.getDashboardData({ mandal: decodedMandal }, user);
      if (!result.success) {
        return res.status(result.status || 403).json(result);
      }

      return res.status(200).json(result);
    } catch (err) {
      console.error('[SchoolStrengthController] Error in getMandalStrength:', err);
      return res.status(500).json({ success: false, message: "Internal server error." });
    }
  }

  /**
   * PUT /api/schools/information/mandal/:mandal
   * Body: { [managementName]: strengthValue, ... }
   */
  async updateMandal(req, res, mandalParam) {
    try {
      const user = await getSessionUser(req, { allowPreview: false });
      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required. Please log in to edit mandal strength particulars."
        });
      }

      const role = (user.role || '').toUpperCase();
      const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
      const isMeo = (role === 'MEO');
      if (!isDeoOrApo && !isMeo) {
        return res.status(403).json({
          success: false,
          message: "Access Denied: You do not have permission to edit school strength data."
        });
      }

      const decodedMandal = decodeURIComponent(mandalParam).trim();
      const updates = req.body || {};

      const result = schoolStrengthService.updateMandalData(decodedMandal, updates, user);
      return res.status(result.status || (result.success ? 200 : 400)).json(result);
    } catch (err) {
      console.error('[SchoolStrengthController] Error in updateMandal:', err);
      return res.status(500).json({ success: false, message: "Internal server error updating mandal particulars." });
    }
  }

  /**
   * PUT /api/schools/information/district/:code
   * Body: { schoolsCount, stages: { ... }, mandal?: string }
   */
  async updateDistrict(req, res, codeParam) {
    try {
      const user = await getSessionUser(req, { allowPreview: false });
      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required. Active login session required to edit schools particulars."
        });
      }

      const role = (user.role || '').toUpperCase();
      const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
      const isMeo = (role === 'MEO');
      if (!isDeoOrApo && !isMeo) {
        return res.status(403).json({
          success: false,
          message: "Access Denied: Schools Information editing is strictly restricted to authenticated DEO, APO, and assigned MEO officers."
        });
      }

      let targetMandal = null;
      if (req.query && req.query.mandal) {
        targetMandal = req.query.mandal;
      } else if (req.url) {
        try {
          const urlObj = new URL(req.url, 'http://localhost');
          targetMandal = urlObj.searchParams.get('mandal');
        } catch (_) {}
      }
      if (!targetMandal && req.body && req.body.mandal) {
        targetMandal = req.body.mandal;
      }
      if (!targetMandal && req.headers && req.headers['x-preview-mandal']) {
        targetMandal = req.headers['x-preview-mandal'];
      }
      if (!targetMandal && isMeo && user.mandal) {
        targetMandal = user.mandal;
      }

      const updates = req.body || {};
      const result = schoolStrengthService.updateDistrictData(codeParam, updates, user, targetMandal);
      return res.status(result.status || (result.success ? 200 : 400)).json(result);
    } catch (err) {
      console.error('[SchoolStrengthController] Error in updateDistrict:', err);
      return res.status(500).json({ success: false, message: "Internal server error updating district particulars." });
    }
  }

  /**
   * GET /api/schools/search
   * Public endpoint for "Find a School" search widget.
   * Query params: ?mandal=...&type=...
   */
  async searchSchools(req, res) {
    try {
      let mandal = '';
      let type = '';

      if (req.query) {
        mandal = req.query.mandal || '';
        type = req.query.type || '';
      } else if (req.url) {
        const urlObj = new URL(req.url, 'http://localhost');
        mandal = urlObj.searchParams.get('mandal') || '';
        type = urlObj.searchParams.get('type') || '';
      }

      const schools = schoolStrengthService.searchSchools(mandal, type);
      return res.status(200).json({
        success: true,
        count: schools.length,
        schools
      });
    } catch (err) {
      console.error('[SchoolStrengthController] Error in searchSchools:', err);
      return res.status(500).json({
        success: false,
        message: "Error searching schools",
        schools: []
      });
    }
  }
}

module.exports = new SchoolStrengthController();
