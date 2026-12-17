const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = path.join(__dirname, 'education_db.json');

// Initial clean database state: ONLY genuine authentication data and session store
const defaultState = {
  users: [],
  sessions: [],
  notifications: [
    {
      id: "NOTIF-1",
      date: "15 Sep 2025",
      category: "Examinations",
      title: "SSC Public Examinations – Time Table Released",
      tagColor: "blue",
      isNew: true,
      fileUrl: "#"
    },
    {
      id: "NOTIF-2",
      date: "12 Sep 2025",
      category: "Teachers",
      title: "Teacher Transfers – Guidelines and Format",
      tagColor: "amber",
      isNew: true,
      fileUrl: "#"
    },
    {
      id: "NOTIF-3",
      date: "08 Sep 2025",
      category: "Schools",
      title: "School Infrastructure Grants – Utilization Certificates",
      tagColor: "blue",
      isNew: true,
      fileUrl: "#"
    },
    {
      id: "NOTIF-4",
      date: "01 Sep 2025",
      category: "General",
      title: "Revised Academic Calendar for 2025-26",
      tagColor: "cyan",
      isNew: true,
      fileUrl: "#"
    }
  ],
  statistics: {
    schools: "1,248",
    teachers: "3,842",
    students: "1,45,620",
    mandals: "29",
    passPercentage: "94.2%",
    governmentSchools: "385",
    studentsPerTeacher: "378",
    schoolsWithDigitalFacilities: "72%"
  }
};

class Database {
  constructor() {
    this.init();
  }

  init() {
    try {
      if (!fs.existsSync(DB_FILE)) {
        fs.writeFileSync(DB_FILE, JSON.stringify(defaultState, null, 2), 'utf8');
      } else {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        // Ensure no fake official records exist
        if (parsed.official_records) {
          delete parsed.official_records;
        }
        if (!parsed.users) parsed.users = [];
        if (!parsed.sessions) parsed.sessions = [];
        if (parsed.webauthnChallenges) delete parsed.webauthnChallenges;
        // Remove otps array if present (OTP workflow completely removed)
        if (parsed.otps) delete parsed.otps;
        parsed.users = parsed.users.map(u => {
          const { passkeys, _id, ...rest } = u;
          return rest;
        });

        fs.writeFileSync(DB_FILE, JSON.stringify(parsed, null, 2), 'utf8');
      }
    } catch (err) {
      console.error('Error initializing database:', err);
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultState, null, 2), 'utf8');
    }
  }

  read() {
    try {
      if (!fs.existsSync(DB_FILE)) {
        this.init();
      }
      const stat = fs.statSync(DB_FILE);
      if (this._cache && this._lastMtimeMs === stat.mtimeMs) {
        return this._cache;
      }
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (!data.sessions) data.sessions = [];
      if (!data.users) data.users = [];
      this._cache = data;
      this._lastMtimeMs = stat.mtimeMs;
      return data;
    } catch (err) {
      console.error('Database read error:', err);
      return defaultState;
    }
  }

  write(data) {
    try {
      const tempPath = `${DB_FILE}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tempPath, DB_FILE);
      this._cache = data;
      try { this._lastMtimeMs = fs.statSync(DB_FILE).mtimeMs; } catch (_) {}
      return true;
    } catch (err) {
      console.error('Database write error:', err);
      fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
      this._cache = data;
      try { this._lastMtimeMs = fs.statSync(DB_FILE).mtimeMs; } catch (_) {}
      return true;
    }
  }

  // ==========================================
  // USER AUTHENTICATION PERSISTENCE
  // ==========================================
  getUserByMobile(mobileNumber) {
    const data = this.read();
    const cleanMobile = (mobileNumber || '').trim().replace(/\D/g, '').slice(-10);
    return data.users.find(u => {
      const uMob = (u.mobileNumber || '').replace(/\D/g, '').slice(-10);
      return uMob === cleanMobile;
    }) || null;
  }

  getUserByEmployeeId(employeeId) {
    const data = this.read();
    const cleanId = (employeeId || '').trim().toUpperCase();
    return data.users.find(u => (u.employeeId || '').toUpperCase() === cleanId) || null;
  }

  getUserByIdentifier(identifier) {
    if (!identifier) return null;
    const clean = identifier.trim();
    // Try employee ID first
    let user = this.getUserByEmployeeId(clean);
    if (!user) {
      // Try mobile number
      user = this.getUserByMobile(clean);
    }
    if (!user) {
      // Try ID
      user = this.getUserById(clean);
    }
    return user;
  }

  getUserById(id) {
    const data = this.read();
    return data.users.find(u => u.id === id) || null;
  }

  async getUserByIdAsync(id) {
    const localUser = this.getUserById(id);
    if (localUser) return localUser;
    try {
      const mongo = require('./mongo');
      if (mongo.isMongoConnected()) {
        const remoteUser = await mongo.getUserByIdFromMongo(id);
        if (remoteUser) {
          const data = this.read();
          if (!data.users.some(u => u.id === remoteUser.id)) {
            data.users.push(remoteUser);
            this.write(data);
          }
          return remoteUser;
        }
      }
    } catch (_) {}
    return null;
  }

  createUser(userData) {
    const data = this.read();
    const newUser = {
      id: `USER-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
      fullName: userData.fullName.trim(),
      role: userData.role,
      mobileNumber: userData.mobileNumber.trim(),
      employeeId: userData.employeeId ? userData.employeeId.trim().toUpperCase() : null,
      mandal: userData.mandal ? userData.mandal.trim().toUpperCase() : null,
      passwordHash: userData.passwordHash,
      accountStatus: userData.accountStatus || 'PENDING_VERIFICATION',
      officialDataLinked: false,
      officialProfileId: null,
      createdAt: new Date().toISOString(),
      lastLogin: new Date().toISOString()
    };
    data.users.push(newUser);
    this.write(data);
    try {
      const mongo = require('./mongo');
      mongo.syncUserToMongo(newUser);
    } catch (e) {}
    return newUser;
  }

  upsertTeacherUser(employee) {
    const data = this.read();
    let user = data.users.find(u => (u.employeeId || '').toUpperCase() === employee.employeeId.toUpperCase());
    if (!user) {
      user = {
        id: `TCH-${employee.employeeId}`,
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        role: 'Teacher',
        mobileNumber: employee.mobileNumber,
        accountStatus: 'ACTIVE',
        officialDataLinked: true,
        designation: employee.designation,
        schoolName: employee.schoolName,
        mandal: employee.mandal,
        createdAt: new Date().toISOString(),
        lastLogin: new Date().toISOString()
      };
      data.users.push(user);
    } else {
      user.lastLogin = new Date().toISOString();
      user.fullName = employee.fullName;
      user.mobileNumber = employee.mobileNumber;
      user.accountStatus = employee.accountStatus || 'ACTIVE';
      user.designation = employee.designation;
      user.schoolName = employee.schoolName;
      user.mandal = employee.mandal;
    }
    this.write(data);
    try {
      const mongo = require('./mongo');
      mongo.syncUserToMongo(user);
    } catch (e) {}
    return user;
  }

  updateUser(id, updates) {
    const data = this.read();
    const index = data.users.findIndex(u => u.id === id);
    if (index === -1) return null;
    data.users[index] = { ...data.users[index], ...updates };
    this.write(data);
    try {
      const mongo = require('./mongo');
      mongo.syncUserToMongo(data.users[index]);
    } catch (e) {}
    return data.users[index];
  }

  updateUserLastLogin(id) {
    return this.updateUser(id, { lastLogin: new Date().toISOString() });
  }

  // ==========================================
  // SERVER-SIDE SESSION MANAGEMENT
  // ==========================================
  createSession(userId, role, metadata = {}) {
    const sessionId = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const expiresAt = now + (24 * 60 * 60 * 1000); // 24 hours validity

    const session = {
      sessionId,
      userId,
      role,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      metadata
    };

    const data = this.read();
    if (!data.sessions) data.sessions = [];
    // Prune expired sessions
    data.sessions = data.sessions.filter(s => s.expiresAt > now);
    data.sessions.push(session);
    this.write(data);
    return session;
  }

  async createSessionAsync(userId, role, metadata = {}) {
    const session = this.createSession(userId, role, metadata);
    const mongo = require('./mongo');
    if (!mongo.isMongoConnected()) {
      return session;
    }

    try {
      const result = await mongo.syncSessionToMongo(session, { throwOnError: true });
      if (!result || !result.synced) {
        throw new Error((result && result.error) || 'MongoDB session write was not acknowledged.');
      }
      return session;
    } catch (err) {
      // Roll back local session so caller does not treat an unsynced session as persisted to Atlas
      const data = this.read();
      if (Array.isArray(data.sessions)) {
        data.sessions = data.sessions.filter(s => s.sessionId !== session.sessionId);
        this.write(data);
      }
      console.error('[DB] Failed to synchronize session to MongoDB Atlas:', err.message);
      const syncErr = new Error(`Failed to persist session to database: ${err.message}`);
      syncErr.code = 'MONGO_SESSION_SYNC_FAILED';
      throw syncErr;
    }
  }

  getSession(sessionId) {
    if (!sessionId) return null;
    const data = this.read();
    if (!data.sessions) return null;
    const session = data.sessions.find(s => s.sessionId === sessionId);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      this.destroySession(sessionId);
      return null;
    }
    return session;
  }

  async getSessionAsync(sessionId) {
    if (!sessionId) return null;
    const localSess = this.getSession(sessionId);
    if (localSess) return localSess;
    try {
      const mongo = require('./mongo');
      if (mongo.isMongoConnected()) {
        const remoteSess = await mongo.getSessionFromMongo(sessionId);
        if (remoteSess && remoteSess.expiresAt > Date.now()) {
          const data = this.read();
          if (!data.sessions) data.sessions = [];
          if (!data.sessions.some(s => s.sessionId === remoteSess.sessionId)) {
            data.sessions.push(remoteSess);
            this.write(data);
          }
          return remoteSess;
        }
      }
    } catch (_) {}
    return null;
  }

  destroySession(sessionId) {
    if (!sessionId) return false;
    const data = this.read();
    if (!data.sessions) return true;
    data.sessions = data.sessions.filter(s => s.sessionId !== sessionId);
    this.write(data);
    try {
      const mongo = require('./mongo');
      mongo.removeSessionFromMongo(sessionId);
    } catch (e) {}
    return true;
  }

  async destroySessionAsync(sessionId) {
    if (!sessionId) return false;
    const data = this.read();
    if (data.sessions) {
      data.sessions = data.sessions.filter(s => s.sessionId !== sessionId);
      this.write(data);
    }
    try {
      const mongo = require('./mongo');
      if (mongo.isMongoConnected()) {
        await mongo.removeSessionFromMongo(sessionId);
      }
    } catch (_) {}
    return true;
  }

  async syncFromMongo() {
    try {
      const mongo = require('./mongo');
      if (!mongo.isMongoConnected()) return;
      const state = await mongo.loadFromMongo();
      if (!state) return;
      const data = this.read();
      let changed = false;
      const atlasUserMap = new Map();
      const usersToPush = [];

      if (Array.isArray(state.users) && state.users.length > 0) {
        state.users.forEach(rawUser => {
          const { passkeys, ...u } = mongo.stripMongoId(rawUser);
          atlasUserMap.set(u.id, u);
          const idx = data.users.findIndex(existing => existing.id === u.id);
          if (idx >= 0) {
            const { passkeys: _oldPasskeys, ...existingClean } = data.users[idx];
            const isOfficialAccount = Boolean(u.id && u.id.startsWith('OFFICIAL-'));
            const keepLocalOfficial = isOfficialAccount && existingClean.passwordHash && (
              existingClean.passwordHash !== u.passwordHash ||
              existingClean.mandal !== u.mandal ||
              existingClean.mobileNumber !== u.mobileNumber
            );
            const localLoginMs = existingClean.lastLogin ? Date.parse(existingClean.lastLogin) || 0 : 0;
            const remoteLoginMs = u.lastLogin ? Date.parse(u.lastLogin) || 0 : 0;

            if (keepLocalOfficial) {
              const merged = {
                ...u,
                ...existingClean,
                lastLogin: remoteLoginMs > localLoginMs ? u.lastLogin : existingClean.lastLogin
              };
              usersToPush.push({ ...merged });
              data.users[idx] = merged;
            } else if (localLoginMs > remoteLoginMs) {
              // Preserve newer local user state and push upward instead of regressing timestamps
              const merged = { ...u, ...existingClean };
              usersToPush.push({ ...merged });
              data.users[idx] = merged;
            } else {
              data.users[idx] = { ...existingClean, ...u };
            }
          } else {
            data.users.push(u);
          }
          changed = true;
        });
      }

      // Push any local-only users (registered or seeded while offline) to MongoDB Atlas
      data.users.forEach(localUser => {
        if (localUser && localUser.id && !atlasUserMap.has(localUser.id)) {
          usersToPush.push(localUser);
        }
      });

      if (usersToPush.length > 0) {
        const pushedCount = await mongo.syncUsersUpToMongo(usersToPush);
        if (pushedCount > 0) {
          console.log(`[MongoDB] Upward-synced ${pushedCount} local user record(s) to MongoDB Atlas.`);
        }
      }

      if (Array.isArray(state.sessions) && state.sessions.length > 0) {
        const now = Date.now();
        state.sessions.forEach(rawSess => {
          const s = mongo.stripMongoId(rawSess);
          if (s.expiresAt > now && !data.sessions.some(existing => existing.sessionId === s.sessionId)) {
            data.sessions.push(s);
            changed = true;
          }
        });
      }

      // Sync active local-only sessions up to MongoDB Atlas
      const now = Date.now();
      const atlasSessionIds = new Set((state.sessions || []).map(s => s.sessionId));
      for (const localSess of (data.sessions || [])) {
        if (localSess && localSess.sessionId && localSess.expiresAt > now && !atlasSessionIds.has(localSess.sessionId)) {
          await mongo.syncSessionToMongo(localSess);
        }
      }

      if (changed) {
        this.write(data);
        console.log(`[MongoDB] Synchronized ${data.users.length} users with MongoDB Atlas.`);
      }
    } catch (err) {
      console.warn('[MongoDB] Sync error:', err.message);
    }
  }

  getPortalData() {
    const data = this.read();
    return {
      statistics: data.statistics,
      notifications: data.notifications
    };
  }
}

module.exports = new Database();
