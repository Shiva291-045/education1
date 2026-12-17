const { loadEnv } = require('./loadEnv');
loadEnv();

let client = null;
let mongoDb = null;
let connecting = null;
let reconnectTimer = null;
let intentionallyClosed = false;

const TRANSIENT_ERROR_PATTERNS = [
  'SSL alert',
  'tlsv1 alert',
  'ERR_SSL',
  'MongoNetworkError',
  'MongoServerSelectionError',
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'socket',
  'timed out'
];

function isTransientMongoError(err) {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function') {
    if (err.hasErrorLabel('RetryableError') || err.hasErrorLabel('ResetPool') || err.hasErrorLabel('SystemOverloadedError')) {
      return true;
    }
  }
  const msg = `${err.name || ''} ${err.code || ''} ${err.message || ''}`;
  return TRANSIENT_ERROR_PATTERNS.some((pat) => msg.includes(pat));
}

function stripMongoId(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const { _id, ...rest } = doc;
  return rest;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getMongoClientOptions() {
  return {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 30000,
    minPoolSize: 2,
    maxPoolSize: 10,
    maxIdleTimeMS: 120000,
    retryReads: true,
    retryWrites: true,
    family: 4
  };
}

async function ensureIndexSafe(col, keys, options = {}) {
  try {
    await col.createIndex(keys, options);
  } catch (err) {
    // Ignore equivalent index already existing with different options/name (codes 85, 86)
    if (err && (err.code === 85 || err.code === 86 || String(err.message).includes('already exists'))) {
      return;
    }
    console.warn(`[MongoDB] Index warning on ${col.collectionName}:`, err.message);
  }
}

async function withMongoRetry(fn, label = 'operation', maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isTransientMongoError(err)) {
        await sleep(200 * attempt);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function getMongoUri() {
  return (process.env.MONGODB_URI || process.env.MONGO_URI || '').trim();
}

function isMongoConfigured() {
  return Boolean(getMongoUri());
}

function isMongoConnected() {
  return Boolean(mongoDb);
}

function getMongoDb() {
  return mongoDb;
}

function getCollection(name) {
  return mongoDb ? mongoDb.collection(name) : null;
}

async function connectMongo(options = {}) {
  if (mongoDb) return mongoDb;
  if (connecting) return connecting;

  const uri = getMongoUri();
  if (!uri) {
    console.log('[MongoDB] MONGODB_URI is not set. Portal data will use local persistence until MongoDB Atlas is configured in .env.');
    return null;
  }

  const maxAttempts = Number(options.maxAttempts) || 8;
  const maxTotalWaitMs = Number(options.maxTotalWaitMs) || 20000;
  intentionallyClosed = false;

  connecting = (async () => {
    const { MongoClient } = require('mongodb');
    const dbName = process.env.MONGODB_DB_NAME || 'education';
    const delays = [300, 500, 800, 1200, 1500, 2000, 2500];
    const startMs = Date.now();
    let serverSelectionFailures = 0;
    let lastErr = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const mongoClient = new MongoClient(uri, getMongoClientOptions());
      try {
        await mongoClient.connect();
        const db = mongoClient.db(dbName);
        await db.command({ ping: 1 });

        mongoDb = db;
        client = mongoClient;

        if (reconnectTimer) {
          clearInterval(reconnectTimer);
          reconnectTimer = null;
        }

        // 1. Users Collection
        const users = mongoDb.collection('users');
        await ensureIndexSafe(users, { id: 1 }, { unique: true });
        await ensureIndexSafe(users, { mobileNumber: 1 });
        await ensureIndexSafe(users, { employeeId: 1 }, { sparse: true });

        // 2. Sessions Collection
        const sessions = mongoDb.collection('sessions');
        await ensureIndexSafe(sessions, { sessionId: 1 }, { unique: true });
        await ensureIndexSafe(sessions, { expiresAt: 1 }, { expireAfterSeconds: 0 });

        // 3. Teacher Service Records Collection
        const teacherRecords = mongoDb.collection('teacher_service_records');
        await ensureIndexSafe(teacherRecords, { treasuryCode: 1 }, { unique: true, sparse: true });
        await ensureIndexSafe(teacherRecords, { employeeId: 1 }, { sparse: true });

        // 4. School Strength Collections
        await ensureIndexSafe(mongoDb.collection('school_strength_district'), { code: 1 }, { unique: true });
        await ensureIndexSafe(mongoDb.collection('school_strength_mandal'), { mandal: 1 }, { unique: true });
        await ensureIndexSafe(mongoDb.collection('school_strength_mandal_breakdown'), { mandal: 1 }, { unique: true });

        // 5. Mobile Import Collection (education.mobile_import)
        try {
          const mobileImport = mongoDb.collection('mobile_import');
          await ensureIndexSafe(mobileImport, { 'TREASURY CODE': 1 });
          await ensureIndexSafe(mobileImport, { 'treasuryCode': 1 });
          await loadMobileImportCache();
        } catch (e) {
          console.warn('[MongoDB] mobile_import index setup note:', e.message);
        }

        const retryNote = attempt > 1 ? ` (succeeded after ${attempt} attempts)` : '';
        console.log(`[MongoDB] Connected successfully to Atlas cluster (${mongoDb.databaseName})${retryNote}.`);
        console.log('[MongoDB] Collections verified: users, sessions, teacher_service_records, school_strength_*, mobile_import.');
        return mongoDb;
      } catch (err) {
        lastErr = err;
        try { await mongoClient.close(); } catch (_) {}

        if (err && err.name === 'MongoServerSelectionError') {
          serverSelectionFailures++;
        }
        const elapsed = Date.now() - startMs;
        const canRetry =
          attempt < maxAttempts &&
          elapsed < maxTotalWaitMs &&
          serverSelectionFailures < 2 &&
          isTransientMongoError(err);

        if (canRetry) {
          const delayMs = delays[Math.min(attempt - 1, delays.length - 1)];
          console.warn(`[MongoDB] Transient handshake/network error on attempt ${attempt}/${maxAttempts} (${err.message.split('\n')[0]}). Retrying in ${delayMs}ms...`);
          await sleep(delayMs);
          continue;
        }
        throw err;
      }
    }

    throw lastErr || new Error('MongoDB connection failed after maximum retry attempts.');
  })();

  try {
    return await connecting;
  } catch (err) {
    mongoDb = null;
    client = null;
    console.error('[MongoDB] Connection failed:', err.message);
    if (String(err.message).includes('SSL alert') || err.name === 'MongoServerSelectionError') {
      console.error('[MongoDB] Hint: Ensure MongoDB Atlas -> Network Access allows your server outbound IP (add 0.0.0.0/0 for cloud hosts like Render).');
    }
    throw err;
  } finally {
    connecting = null;
  }
}

function scheduleReconnect(intervalMs = 30000) {
  if (reconnectTimer || intentionallyClosed || !isMongoConfigured() || isMongoConnected()) {
    return;
  }
  reconnectTimer = setInterval(async () => {
    if (intentionallyClosed || isMongoConnected()) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
      return;
    }
    try {
      const db = await connectMongo({ maxAttempts: 4 });
      if (db) {
        console.log('[MongoDB] Background reconnect succeeded.');
        clearInterval(reconnectTimer);
        reconnectTimer = null;
      }
    } catch (_) {
      // Keep waiting for next interval
    }
  }, intervalMs);
  if (typeof reconnectTimer.unref === 'function') {
    reconnectTimer.unref();
  }
}

async function closeMongo() {
  intentionallyClosed = true;
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
    reconnectTimer = null;
  }
  connecting = null;
  mongoDb = null;
  if (client) {
    try {
      await client.close();
    } catch (err) {
      console.warn('[MongoDB] Close warning:', err.message);
    }
    client = null;
  }
}

// -------------------------------------------------------------
// MongoDB Atlas Persistence Helpers for Database Layer
// -------------------------------------------------------------

async function syncUserToMongo(userDoc) {
  if (!mongoDb || !userDoc || !userDoc.id) return;
  try {
    const col = mongoDb.collection('users');
    const cleanDoc = stripMongoId(userDoc);
    await withMongoRetry(
      () => col.updateOne({ id: userDoc.id }, { $set: cleanDoc }, { upsert: true }),
      'syncUserToMongo'
    );
  } catch (err) {
    console.error('[MongoDB] Error saving user to Atlas:', err.message);
  }
}

async function removeUserFromMongo(userId) {
  if (!mongoDb || !userId) return;
  try {
    const col = mongoDb.collection('users');
    await withMongoRetry(() => col.deleteOne({ id: userId }), 'removeUserFromMongo');
  } catch (err) {
    console.error('[MongoDB] Error deleting user from Atlas:', err.message);
  }
}

async function syncSessionToMongo(sessionDoc, { throwOnError = false } = {}) {
  if (!mongoDb || !sessionDoc || !sessionDoc.sessionId) {
    return { synced: false, skipped: true };
  }
  try {
    const col = mongoDb.collection('sessions');
    const cleanDoc = stripMongoId(sessionDoc);
    await withMongoRetry(
      () => col.updateOne({ sessionId: sessionDoc.sessionId }, { $set: cleanDoc }, { upsert: true }),
      'syncSessionToMongo'
    );
    return { synced: true };
  } catch (err) {
    console.error('[MongoDB] Error saving session to Atlas:', err.message);
    if (throwOnError) {
      throw err;
    }
    return { synced: false, error: err.message };
  }
}

async function getSessionFromMongo(sessionId) {
  if (!mongoDb || !sessionId) return null;
  try {
    const col = mongoDb.collection('sessions');
    const doc = await withMongoRetry(
      () => col.findOne({ sessionId, expiresAt: { $gt: Date.now() } }),
      'getSessionFromMongo'
    );
    return stripMongoId(doc);
  } catch (err) {
    console.warn('[MongoDB] Error fetching session from Atlas:', err.message);
    return null;
  }
}

async function getUserByIdFromMongo(userId) {
  if (!mongoDb || !userId) return null;
  try {
    const col = mongoDb.collection('users');
    const doc = await withMongoRetry(
      () => col.findOne({ id: userId }),
      'getUserByIdFromMongo'
    );
    if (!doc) return null;
    const { passkeys, ...clean } = stripMongoId(doc);
    return clean;
  } catch (err) {
    console.warn('[MongoDB] Error fetching user from Atlas:', err.message);
    return null;
  }
}

async function removeSessionFromMongo(sessionId) {
  if (!mongoDb || !sessionId) return;
  try {
    const col = mongoDb.collection('sessions');
    await withMongoRetry(() => col.deleteOne({ sessionId }), 'removeSessionFromMongo');
  } catch (err) {
    console.error('[MongoDB] Error deleting session from Atlas:', err.message);
  }
}

async function syncTeacherRecordToMongo(recordDoc) {
  if (!mongoDb || !recordDoc || !recordDoc.treasuryCode) return;
  try {
    const col = mongoDb.collection('teacher_service_records');
    const cleanDoc = stripMongoId(recordDoc);
    await withMongoRetry(
      () => col.updateOne({ treasuryCode: recordDoc.treasuryCode }, { $set: cleanDoc }, { upsert: true }),
      'syncTeacherRecordToMongo'
    );
  } catch (err) {
    console.error('[MongoDB] Error saving teacher record to Atlas:', err.message);
  }
}

async function getTeacherRecordFromMongo(treasuryCode) {
  if (!mongoDb || !treasuryCode) return null;
  try {
    const col = mongoDb.collection('teacher_service_records');
    const doc = await withMongoRetry(
      () => col.findOne({ treasuryCode: String(treasuryCode) }),
      'getTeacherRecordFromMongo'
    );
    return stripMongoId(doc);
  } catch (err) {
    console.error('[MongoDB] Error fetching teacher record from Atlas:', err.message);
    return null;
  }
}

async function initialSeedIfEmpty(initialData) {
  if (!mongoDb) return;
  try {
    const usersCol = mongoDb.collection('users');
    const userCount = await usersCol.countDocuments();
    if (userCount === 0 && initialData && Array.isArray(initialData.users) && initialData.users.length > 0) {
      console.log(`[MongoDB] Initializing Atlas with ${initialData.users.length} existing users from local store...`);
      await usersCol.insertMany(initialData.users.map(stripMongoId));
      console.log('[MongoDB] ✓ Users seeded successfully into MongoDB Atlas.');
    }

    const recCol = mongoDb.collection('teacher_service_records');
    const recCount = await recCol.countDocuments();
    if (recCount === 0) {
      const teacherService = require('./services/teacherService');
      const sample1 = teacherService.SAMPLE_RECORD_2126324;
      const sample2 = teacherService.SAMPLE_RECORD_100234;
      const samples = [sample1, sample2].filter(Boolean);
      if (samples.length > 0) {
        console.log(`[MongoDB] Initializing Atlas with ${samples.length} official Teacher Service Records...`);
        await recCol.insertMany(samples.map(stripMongoId));
        console.log('[MongoDB] ✓ Teacher Service Records seeded successfully into MongoDB Atlas.');
      }
    }

    // Seed school strength collections if incomplete
    if (initialData) {
      await seedSchoolStrengthIfIncomplete(initialData);
    }

    // Seed mobile_import collection if empty
    await seedMobileImportIfEmpty();
  } catch (err) {
    console.error('[MongoDB] Seed warning:', err.message);
  }
}

async function seedSchoolStrengthIfIncomplete(localData) {
  if (!mongoDb || !localData) return;
  try {
    const distCol = mongoDb.collection('school_strength_district');
    const mandalCol = mongoDb.collection('school_strength_mandal');
    const breakdownCol = mongoDb.collection('school_strength_mandal_breakdown');

    if (Array.isArray(localData.school_strength_district) && localData.school_strength_district.length > 0) {
      const distCount = await distCol.countDocuments();
      if (distCount < localData.school_strength_district.length) {
        const ops = localData.school_strength_district.map(d => ({
          updateOne: {
            filter: { code: Number(d.code) },
            update: { $set: stripMongoId(d) },
            upsert: true
          }
        }));
        await withMongoRetry(() => distCol.bulkWrite(ops, { ordered: false }), 'seedDistrictStrength');
        console.log(`[MongoDB] ✓ Synced ${ops.length} school_strength_district records to Atlas.`);
      }
    }

    if (Array.isArray(localData.school_strength_mandal) && localData.school_strength_mandal.length > 0) {
      const mandalCount = await mandalCol.countDocuments();
      if (mandalCount < localData.school_strength_mandal.length) {
        const ops = localData.school_strength_mandal.map(m => ({
          updateOne: {
            filter: { mandal: m.mandal },
            update: { $set: stripMongoId(m) },
            upsert: true
          }
        }));
        await withMongoRetry(() => mandalCol.bulkWrite(ops, { ordered: false }), 'seedMandalStrength');
        console.log(`[MongoDB] ✓ Synced ${ops.length} school_strength_mandal records to Atlas.`);
      }
    }

    if (localData.school_strength_mandal_breakdown && typeof localData.school_strength_mandal_breakdown === 'object') {
      const keys = Object.keys(localData.school_strength_mandal_breakdown);
      const bCount = await breakdownCol.countDocuments();
      if (keys.length > 0 && bCount < keys.length) {
        const ops = keys.map(mandal => ({
          updateOne: {
            filter: { mandal },
            update: { $set: { mandal, records: localData.school_strength_mandal_breakdown[mandal] } },
            upsert: true
          }
        }));
        await withMongoRetry(() => breakdownCol.bulkWrite(ops, { ordered: false }), 'seedMandalBreakdown');
        console.log(`[MongoDB] ✓ Synced ${ops.length} school_strength_mandal_breakdown records to Atlas.`);
      }
    }
  } catch (err) {
    console.warn('[MongoDB] School strength seed warning:', err.message);
  }
}

async function syncSchoolStrengthToMongo({ districtRecord, districtList, mandalRecord, mandalList, breakdownMandal, breakdownRecords } = {}) {
  if (!mongoDb) return;
  try {
    if (districtRecord) {
      const col = mongoDb.collection('school_strength_district');
      await withMongoRetry(
        () => col.updateOne({ code: Number(districtRecord.code) }, { $set: stripMongoId(districtRecord) }, { upsert: true }),
        'syncDistrictRecord'
      );
    } else if (Array.isArray(districtList) && districtList.length > 0) {
      const col = mongoDb.collection('school_strength_district');
      const ops = districtList.map(d => ({
        updateOne: { filter: { code: Number(d.code) }, update: { $set: stripMongoId(d) }, upsert: true }
      }));
      await withMongoRetry(() => col.bulkWrite(ops, { ordered: false }), 'syncDistrictList');
    }

    if (mandalRecord) {
      const col = mongoDb.collection('school_strength_mandal');
      await withMongoRetry(
        () => col.updateOne({ mandal: mandalRecord.mandal }, { $set: stripMongoId(mandalRecord) }, { upsert: true }),
        'syncMandalRecord'
      );
    } else if (Array.isArray(mandalList) && mandalList.length > 0) {
      const col = mongoDb.collection('school_strength_mandal');
      const ops = mandalList.map(m => ({
        updateOne: { filter: { mandal: m.mandal }, update: { $set: stripMongoId(m) }, upsert: true }
      }));
      await withMongoRetry(() => col.bulkWrite(ops, { ordered: false }), 'syncMandalList');
    }

    if (breakdownMandal && Array.isArray(breakdownRecords)) {
      const col = mongoDb.collection('school_strength_mandal_breakdown');
      await withMongoRetry(
        () => col.updateOne(
          { mandal: breakdownMandal },
          { $set: { mandal: breakdownMandal, records: breakdownRecords, updatedAt: new Date().toISOString() } },
          { upsert: true }
        ),
        'syncBreakdownMandal'
      );
    }
  } catch (err) {
    console.error('[MongoDB] Error saving school strength to Atlas:', err.message);
  }
}

async function loadSchoolStrengthFromMongo() {
  if (!mongoDb) return null;
  try {
    const distCol = mongoDb.collection('school_strength_district');
    const mandalCol = mongoDb.collection('school_strength_mandal');
    const breakdownCol = mongoDb.collection('school_strength_mandal_breakdown');

    const [district, mandal, breakdownDocs] = await Promise.all([
      withMongoRetry(() => distCol.find({}).sort({ code: 1 }).toArray(), 'loadDistrictStrength'),
      withMongoRetry(() => mandalCol.find({}).sort({ mandal: 1 }).toArray(), 'loadMandalStrength'),
      withMongoRetry(() => breakdownCol.find({}).toArray(), 'loadMandalBreakdown')
    ]);

    const breakdown = {};
    (breakdownDocs || []).forEach(doc => {
      if (doc && doc.mandal && Array.isArray(doc.records)) {
        breakdown[doc.mandal] = doc.records;
      }
    });

    return {
      school_strength_district: (district || []).map(stripMongoId),
      school_strength_mandal: (mandal || []).map(stripMongoId),
      school_strength_mandal_breakdown: breakdown
    };
  } catch (err) {
    console.warn('[MongoDB] Error loading school strength from Atlas:', err.message);
    return null;
  }
}

// -------------------------------------------------------------
// MongoDB Atlas education.mobile_import Helpers
// -------------------------------------------------------------

let mobileImportCache = null;

function cleanMobileVal(raw) {
  if (raw === undefined || raw === null) return null;
  let str = String(raw).trim();
  if (!str || str === '-' || str === '—') return null;
  if (str.endsWith('.0')) {
    str = str.slice(0, -2);
  }
  return str;
}

function extractMobileVal(doc) {
  if (!doc) return null;
  const raw = doc['MOBILE_NO'] !== undefined ? doc['MOBILE_NO']
    : (doc['MOBILE NO.'] !== undefined ? doc['MOBILE NO.']
    : (doc['MOBILE NO'] !== undefined ? doc['MOBILE NO']
    : (doc['MOBILE_NO.'] !== undefined ? doc['MOBILE_NO.']
    : (doc['mobile_no'] !== undefined ? doc['mobile_no']
    : (doc['mobileNumber'] !== undefined ? doc['mobileNumber']
    : (doc['mobile'] !== undefined ? doc['mobile'] : null))))));
  return cleanMobileVal(raw);
}

function extractTreasuryCodeVal(doc) {
  if (!doc) return null;
  const raw = doc['TREASURY CODE'] !== undefined ? doc['TREASURY CODE']
    : (doc[' TREASURY CODE'] !== undefined ? doc[' TREASURY CODE']
    : (doc['TREASURY_CODE'] !== undefined ? doc['TREASURY_CODE']
    : (doc['treasuryCode'] !== undefined ? doc['treasuryCode']
    : (doc['employeeId'] !== undefined ? doc['employeeId'] : null))));
  if (raw === undefined || raw === null) return null;
  return String(raw).trim();
}

async function loadMobileImportCache() {
  if (!mongoDb) return null;
  try {
    const col = mongoDb.collection('mobile_import');
    const count = await col.countDocuments();
    if (count === 0) {
      return null;
    }
    const docs = await col.find({}).toArray();
    const cache = new Map();
    for (const doc of docs) {
      const code = extractTreasuryCodeVal(doc);
      const mobile = extractMobileVal(doc);
      if (code && mobile && !mobile.includes('*') && !mobile.includes('X')) {
        cache.set(code, mobile);
      }
    }
    mobileImportCache = cache;
    console.log(`[MongoDB] Loaded ${cache.size} phone numbers from education.mobile_import into memory cache.`);
    return mobileImportCache;
  } catch (err) {
    console.warn('[MongoDB] Warning loading mobile_import cache:', err.message);
    return null;
  }
}

async function seedMobileImportIfEmpty() {
  if (!mongoDb) return;
  try {
    const mobileCol = mongoDb.collection('mobile_import');
    const mobileCount = await mobileCol.countDocuments();
    if (mobileCount === 0) {
      const path = require('path');
      const fs = require('fs');
      const excelPath = path.join(__dirname, '..', 'TEST MANDAL WISE T DATA (1).xlsx');
      if (fs.existsSync(excelPath)) {
        const xlsx = require('xlsx');
        const wb = xlsx.readFile(excelPath);
        const map = new Map();
        for (const name of wb.SheetNames) {
          const rows = xlsx.utils.sheet_to_json(wb.Sheets[name]);
          rows.forEach(r => {
            const code = extractTreasuryCodeVal(r);
            const mobile = extractMobileVal(r);
            if (code && mobile && !mobile.includes('*') && !mobile.includes('X')) {
              map.set(code, {
                'TREASURY CODE': isNaN(Number(code)) ? code : Number(code),
                'MOBILE_NO': isNaN(Number(mobile)) ? mobile : Number(mobile),
                'TEACHER_NAME': r[" TEACHER'S NAME"] || r.TEACHERS_NAME || '',
                'MANDAL': r[' MANDAL'] || r.MANDAL || ''
              });
            }
          });
        }
        if (map.size > 0) {
          console.log(`[MongoDB] Initializing Atlas mobile_import with ${map.size} teacher mobile records...`);
          await mobileCol.insertMany([...map.values()]);
          console.log('[MongoDB] ✓ mobile_import collection seeded successfully into Atlas.');
          await loadMobileImportCache();
        }
      }
    }
  } catch (e) {
    console.warn('[MongoDB] Mobile import seed warning:', e.message);
  }
}

/**
 * Fetch authentic mobile number from education.mobile_import collection in MongoDB Atlas.
 * Matches treasuryCode with TREASURY CODE handling both String and Number conversion robustly.
 */
async function getMobileFromImport(treasuryCode) {
  if (!treasuryCode) return null;
  const strCode = String(treasuryCode).trim();

  // 1. In-memory cache check
  if (mobileImportCache && mobileImportCache.has(strCode)) {
    return mobileImportCache.get(strCode);
  }

  // 2. Direct MongoDB collection query
  if (mongoDb) {
    try {
      const col = mongoDb.collection('mobile_import');
      const numCode = Number(strCode);
      const orConditions = [
        { 'TREASURY CODE': strCode },
        { 'TREASURY CODE': ` ${strCode}` },
        { ' TREASURY CODE': strCode },
        { 'TREASURY_CODE': strCode },
        { 'treasuryCode': strCode }
      ];
      if (!isNaN(numCode)) {
        orConditions.push({ 'TREASURY CODE': numCode });
        orConditions.push({ ' TREASURY CODE': numCode });
        orConditions.push({ 'TREASURY_CODE': numCode });
        orConditions.push({ 'treasuryCode': numCode });
      }

      const doc = await withMongoRetry(() => col.findOne({ $or: orConditions }), 'getMobileFromImport');
      if (doc) {
        const mobile = extractMobileVal(doc);
        if (mobile && !mobile.includes('*') && !mobile.includes('X')) {
          if (!mobileImportCache) mobileImportCache = new Map();
          mobileImportCache.set(strCode, mobile);
          return mobile;
        }
      }
    } catch (err) {
      console.warn('[MongoDB] Error querying mobile_import collection:', err.message);
    }
  }

  return null;
}

async function loadFromMongo() {
  if (!mongoDb) return null;
  try {
    const usersCol = mongoDb.collection('users');
    const sessionsCol = mongoDb.collection('sessions');
    const now = Date.now();
    // Clean expired sessions and legacy passkeys fields in Atlas quietly
    try {
      await sessionsCol.deleteMany({ expiresAt: { $lte: now } });
      await usersCol.updateMany({ passkeys: { $exists: true } }, { $unset: { passkeys: '' } });
    } catch (_) {}

    const users = (await withMongoRetry(() => usersCol.find({}).toArray(), 'loadUsers')).map(stripMongoId);
    const sessions = (await withMongoRetry(() => sessionsCol.find({ expiresAt: { $gt: now } }).toArray(), 'loadSessions')).map(stripMongoId);
    return { users, sessions };
  } catch (err) {
    console.error('[MongoDB] Error loading state from Atlas:', err.message);
    return null;
  }
}

async function syncUsersUpToMongo(usersList) {
  if (!mongoDb || !Array.isArray(usersList) || usersList.length === 0) return 0;
  try {
    const col = mongoDb.collection('users');
    const ops = usersList
      .filter(u => u && u.id)
      .map(u => ({
        updateOne: {
          filter: { id: u.id },
          update: { $set: stripMongoId(u) },
          upsert: true
        }
      }));
    if (ops.length === 0) return 0;
    await withMongoRetry(() => col.bulkWrite(ops, { ordered: false }), 'syncUsersUpToMongo');
    return ops.length;
  } catch (err) {
    console.warn('[MongoDB] Error syncing local users up to Atlas:', err.message);
    return 0;
  }
}

async function pingMongo() {
  if (!mongoDb) return false;
  try {
    await withMongoRetry(() => mongoDb.command({ ping: 1 }), 'pingMongo', 2);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  getMongoUri,
  getMongoClientOptions,
  isTransientMongoError,
  isMongoConfigured,
  isMongoConnected,
  getMongoDb,
  getCollection,
  connectMongo,
  scheduleReconnect,
  closeMongo,
  pingMongo,
  withMongoRetry,
  stripMongoId,
  syncUserToMongo,
  syncUsersUpToMongo,
  getUserByIdFromMongo,
  removeUserFromMongo,
  syncSessionToMongo,
  getSessionFromMongo,
  removeSessionFromMongo,
  syncTeacherRecordToMongo,
  getTeacherRecordFromMongo,
  syncSchoolStrengthToMongo,
  loadSchoolStrengthFromMongo,
  seedSchoolStrengthIfIncomplete,
  initialSeedIfEmpty,
  loadFromMongo,
  getMobileFromImport,
  loadMobileImportCache
};
