const fs = require('fs');
const path = require('path');
const xlsx = require('xlsx');
const mongo = require('../mongo');

const OVERRIDES_FILE = path.join(__dirname, '..', 'data', 'teacher_profile_overrides.json');

const MANDAL_MAPPINGS = {
  'GHANPUR STN': 'GANPUR (STN)',
  'GHANPUR_STN': 'GANPUR (STN)',
  'GANPUR (STN)': 'GANPUR (STN)',
  'PALAKURTHY': 'PALAKURTHI',
  'PALAKURTHI': 'PALAKURTHI',
  'RAGHUNATHPALLY': 'RAGHUNATHPALLE',
  'RAGHUNATHPALLE': 'RAGHUNATHPALLE',
  'BACHANNAPET': 'BACHANNAPETA',
  'BACHANNAPETA': 'BACHANNAPETA',
  'DEVARUPPALA': 'DEVARUPPULA',
  'DEVARUPPULA': 'DEVARUPPULA',
  'TARIGOPOULA': 'THARIGOPPULA',
  'THARIGOPPULA': 'THARIGOPPULA',
  'JAFFERGADH': 'ZAFFERGADH',
  'ZAFARGADH': 'ZAFFERGADH',
  'ZAFFERGADH': 'ZAFFERGADH'
};

const OFFICIAL_12_MANDALS = [
  "BACHANNAPETA", "CHILPUR", "DEVARUPPULA", "GANPUR (STN)",
  "JANGAON", "KODAKANDLA", "LINGALAGHANPUR", "NARMETTA",
  "PALAKURTHI", "RAGHUNATHPALLE", "THARIGOPPULA", "ZAFFERGADH"
];

function normalizeMandal(m) {
  if (!m) return 'JANGAON';
  const clean = String(m).trim().toUpperCase();
  return MANDAL_MAPPINGS[clean] || clean;
}

function fmtDate(val) {
  if (!val || val === '0000-00-00' || String(val).trim() === '' || String(val).trim() === '-') return '-';
  if (typeof val === 'number') {
    const d = new Date((val - 25569) * 86400000);
    const day = String(d.getUTCDate()).padStart(2, '0');
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${day}-${m}-${d.getUTCFullYear()}`;
  }
  const str = String(val).trim();
  if (/^\d{5}$/.test(str)) {
    const n = parseInt(str, 10);
    const d = new Date((n - 25569) * 86400000);
    const day = String(d.getUTCDate()).padStart(2, '0');
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${day}-${m}-${d.getUTCFullYear()}`;
  }
  return str;
}

function parseRetirementDate(val) {
  if (!val || val === '-' || val === '0000-00-00') return null;
  const parts = String(val).trim().split('-');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (isNaN(day) || isNaN(month) || isNaN(year)) return null;
  return new Date(year, month - 1, day, 23, 59, 59, 999);
}

function maskAccountNumber(acc) {
  if (!acc || acc === '-') return '-';
  const str = String(acc).replace(/\s+/g, '');
  if (str.length <= 4) return str;
  return `XXXX XXXX ${str.slice(-4)}`;
}

function maskMobileNumber(phone) {
  if (!phone || phone === '-' || phone === '—') return '-';
  const str = String(phone).trim();
  if (str.includes('*') || str.includes('X') || str.includes('x')) {
    return str;
  }
  const digits = str.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `******${digits.slice(-4)}`;
  }
  return str;
}

function normalizeName(name) {
  return String(name || "").trim().toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

class TeacherDirectoryService {
  constructor() {
    this.teachers = [];
    this.teachersMap = new Map(); // treasuryCode -> teacher
    this.overrides = {};
    this.fallbackMobileMap = new Map();
    this.isLoaded = false;
    this.init();
  }

  init() {
    this.loadOverrides();
    this.loadFallbackMobileMap();
    this.loadExcelData();
  }

  loadFallbackMobileMap() {
    this.fallbackMobileMap = new Map();
    try {
      const candidatePaths = [
        path.join(__dirname, '..', '..', 'TEST MANDAL WISE T DATA (1).xlsx'),
        path.join(__dirname, '..', '..', 'TEST MANDAL WISE T DATA.xlsx')
      ];
      const found = candidatePaths.find(p => fs.existsSync(p));
      if (found) {
        const wb = xlsx.readFile(found);
        for (const name of wb.SheetNames) {
          const rows = xlsx.utils.sheet_to_json(wb.Sheets[name]);
          rows.forEach(r => {
            const code = String(r[' TREASURY CODE'] || r.TREASURY_CODE || r.treasuryCode || '').trim();
            const mobile = String(r[' MOBILE NO.'] || r.MOBILE_NO || r.mobileNumber || '').trim();
            if (code && mobile && !mobile.includes('*') && !mobile.includes('X') && mobile !== '-') {
              this.fallbackMobileMap.set(code, mobile);
            }
          });
        }
        console.log(`[TEACHER DIRECTORY] Indexed ${this.fallbackMobileMap.size} authentic fallback mobile numbers.`);
      }
    } catch (e) {
      console.warn('[TEACHER DIRECTORY] Fallback mobile map note:', e.message);
    }
  }

  loadOverrides() {
    try {
      if (fs.existsSync(OVERRIDES_FILE)) {
        const raw = fs.readFileSync(OVERRIDES_FILE, 'utf8');
        this.overrides = JSON.parse(raw);
      } else {
        const dir = path.dirname(OVERRIDES_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        this.overrides = {};
        fs.writeFileSync(OVERRIDES_FILE, JSON.stringify({}, null, 2));
      }
    } catch (e) {
      console.error('[TEACHER DIRECTORY] Error loading overrides:', e.message);
      this.overrides = {};
    }
  }

  saveOverrides() {
    try {
      const dir = path.dirname(OVERRIDES_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(OVERRIDES_FILE, JSON.stringify(this.overrides, null, 2));
    } catch (e) {
      console.error('[TEACHER DIRECTORY] Error saving overrides:', e.message);
    }
  }

  loadExcelData() {
    try {
      const candidatePaths = [
        path.join(__dirname, '..', '..', 'TEST MANDAL WISE T DATA (1).xlsx'),
        path.join(__dirname, '..', '..', 'TEST MANDAL WISE T DATA.xlsx'),
        path.join(__dirname, '..', '..', 'Teacher_Data_Masked.xlsx')
      ];

      let filePath = candidatePaths.find(p => fs.existsSync(p));
      if (!filePath) {
        console.warn('[TEACHER DIRECTORY] Teacher Excel file not found on disk. Initializing empty dataset.');
        this.teachers = [];
        this.teachersMap = new Map();
        return;
      }

      console.log(`[TEACHER DIRECTORY] Loading teachers dataset from: ${path.basename(filePath)}`);
      const wb = xlsx.readFile(filePath);
      const sheetName = wb.SheetNames.includes('empList') ? 'empList' : wb.SheetNames[0];
      const rawRows = xlsx.utils.sheet_to_json(wb.Sheets[sheetName]);

      const list = [];
      const map = new Map();

      rawRows.forEach((r, idx) => {
        const treasuryCode = String(r[' TREASURY CODE'] || r.TREASURY_CODE || r.treasuryCode || '').trim();
        const teacherName = String(r[" TEACHER'S NAME"] || r.TEACHERS_NAME || r.teacherName || '').trim();
        if (!treasuryCode && !teacherName) return; // skip empty rows

        const mandal = normalizeMandal(r[' MANDAL'] || r.MANDAL || r.mandal);
        const designation = String(r[' DESIGNATION'] || r.DESIGNATION || r.designation || '').trim();
        const schoolName = String(r[' SCHOOL NAME'] || r.SCHOOL_NAME || r.schoolName || '').trim();
        const schoolDiseCode = String(r[' DISE CODE'] || r.DISE_CODE || r.diseCode || '').trim();
        const medium = String(r[' MEDIUM'] || r.MEDIUM || r.medium || '').trim();
        const gender = String(r[' GENDER'] || r.GENDER || r.gender || '').trim().toUpperCase();
        const dateOfBirth = fmtDate(r[' DATE OF BIRTH'] || r.DATE_OF_BIRTH);
        const age = String(r['AGE'] || r.age || '').trim() || '-';
        const dateOfRetirement = fmtDate(r['DATE OF RETIREMENT'] || r.DATE_OF_RETIREMENT);
        const remainingDaysToRetire = String(r['REMAINING DAYS TO RETIRE'] || r.REMAINING_DAYS_TO_RETIRE || '').trim() || '-';
        const caste = String(r[' CASTE'] || r.CASTE || r.caste || '').trim() || '-';
        const rawMobile = String(r[' MOBILE NO.'] || r.MOBILE_NO || r.mobileNumber || '').trim();
        let mobileNumber = rawMobile || '-';
        if (!mobileNumber || mobileNumber === '-' || mobileNumber.includes('*') || mobileNumber.includes('X') || mobileNumber.includes('x')) {
          if (this.fallbackMobileMap && this.fallbackMobileMap.has(treasuryCode)) {
            mobileNumber = this.fallbackMobileMap.get(treasuryCode);
          }
        }
        const phc = String(r[' PHC'] || r.PHC || '').trim().toUpperCase() || 'NO';
        const phcPercentage = String(r[' PHC%'] || r.PHC_PERCENTAGE || '').trim() || '-';
        const categoryOfSchool = String(r[' CATEGEORY OF THE SCHOOL'] || r.CATEGORY_OF_SCHOOL || '').trim() || '-';
        const management = String(r[' MANAGEMENT'] || r.MANAGEMENT || '').trim() || 'LB';
        const mediumOfSchool = String(r[' Medium of the School'] || r.MEDIUM_OF_SCHOOL || '').trim() || '-';
        const hraPercentage = String(r[' HRA Categeory'] || r.HRA_CATEGORY || '').trim() || '-';

        const dateOfAppointmentSpecialTeacher = fmtDate(r[' DATE OF JOINING IN 398/-'] || r['DATE OF JOINING IN 398/-'] || r.DOJ_398);
        const dateOfFirstAppointment = fmtDate(r[' DATE OF FIRST APPOINTMENT'] || r['DATE OF FIRST APPOINTMENT'] || r.DOA || r.dateOfFirstAppointment);
        const dateOfJoiningFeederCadre = fmtDate(r[' DATE OF JOINING IN THE FEEDER CADRE'] || r['DATE OF JOINING IN THE FEEDER CADRE'] || r.DOJ_FEEDER || r.dateOfJoiningFeederCadre);
        const dateOfJoiningPresentCadre = fmtDate(r[' DATE OF JOINING IN THE PRESENT CADRE'] || r['DATE OF JOINING IN THE PRESENT CADRE'] || r.DOJ_PRESENT_CADRE || r.dateOfJoiningPresentCadre);
        const dateOfJoiningPresentSchool = fmtDate(r[' DATE OF JOINING IN THE PRESENT SCHOOL'] || r['DATE OF JOINING IN THE PRESENT SCHOOL'] || r.DOJ_PRESENT_SCHOOL || r.dateOfJoiningPresentSchool);
        const appointmentManagement = String(r[' APPOINTMENT MANAGEMENT'] || r.APPOINTMENT_MANAGEMENT || '').trim() || management;
        const appointedArea = String(r[' APPOINTED AREA'] || r.APPOINTED_AREA || '').trim() || 'PLAIN';
        const yearOfDsc = String(r[' YEAR OF DSC'] || r.YEAR_OF_DSC || '').trim() || '-';
        const dscListNo = String(r[' DSC LIST NO.'] || r.DSC_LIST_NO || '').trim() || '-';

        const item = {
          sNo: idx + 1,
          treasuryCode,
          employeeId: treasuryCode,
          teacherName,
          designation,
          mandal,
          schoolName,
          schoolDiseCode,
          medium,
          gender,
          dateOfBirth,
          age,
          dateOfRetirement,
          remainingDaysToRetire,
          caste,
          mobileNumber,
          rawMobileNumber: rawMobile,
          phc,
          phcPercentage,
          categoryOfSchool,
          management,
          mediumOfSchool,
          hraPercentage,
          dateOfAppointmentSpecialTeacher,
          dateOfFirstAppointment,
          dateOfJoiningFeederCadre,
          dateOfJoiningPresentCadre,
          dateOfJoiningPresentSchool,
          appointmentManagement,
          appointedArea,
          yearOfDsc,
          dscListNo
        };

        list.push(item);
        if (treasuryCode) {
          map.set(treasuryCode, item);
        }
      });

      // Include reference sample profiles if not already present
      // 1. P. Suresh Babu (Treasury Code: 2126324) from reference form
      if (!map.has('2126324')) {
        const sampleSuresh = {
          sNo: list.length + 1,
          treasuryCode: '2126324',
          employeeId: '2126324',
          teacherName: 'P. SURESH BABU',
          designation: 'SA PHY SCI',
          mandal: 'PARVATHAGIRI',
          schoolName: 'MPUPS ROLLIAKAI',
          schoolDiseCode: '3611400702',
          medium: 'TM',
          gender: 'MALE',
          dateOfBirth: '18-12-1978',
          age: '47 Y 10 M',
          dateOfRetirement: '31-12-2038',
          remainingDaysToRetire: '12 Y 2 M',
          caste: 'BC B',
          mobileNumber: maskMobileNumber('9700391515'),
          rawMobileNumber: '9700391515',
          phc: 'NO',
          phcPercentage: '-',
          categoryOfSchool: 'UPS',
          management: 'LB',
          mediumOfSchool: 'TM',
          hraPercentage: '13',
          dateOfAppointmentSpecialTeacher: '-',
          dateOfFirstAppointment: '20-11-2000',
          dateOfJoiningFeederCadre: '20-11-2000',
          dateOfJoiningPresentCadre: '31-01-2009',
          dateOfJoiningPresentSchool: '28-01-2023',
          appointmentManagement: 'LB',
          appointedArea: 'PLAIN',
          yearOfDsc: '1998',
          dscListNo: '2'
        };
        list.push(sampleSuresh);
        map.set('2126324', sampleSuresh);
      }

      this.teachers = list;
      this.teachersMap = map;
      this.isLoaded = true;
      console.log(`[TEACHER DIRECTORY] Successfully indexed ${list.length} teacher records across ${OFFICIAL_12_MANDALS.length} mandals.`);
    } catch (err) {
      console.error('[TEACHER DIRECTORY] Error parsing teacher Excel data:', err);
    }
  }

  /**
   * Builds the complete, structured Individual Teacher Profile matching the reference form images.
   * Every section is explicitly defined:
   * - Personal Details
   * - Spouse & Family Details
   * - Residential Details
   * - School/Working Details
   * - Academic Qualifications (Table)
   * - Professional Qualifications (Table)
   * - Departmental Tests (Table)
   * - Service Details
   * - Eligible Promotions
   * - Bank Account Details
   * - Declarations & Certificates
   */
  /**
   * Accurately match a teacher record from the Excel empList sheet using Teacher Name and Mobile Number.
   * Falls back to treasuryCode / employeeId if provided.
   */
  findTeacherByNameAndMobile(name, mobile, treasuryCode) {
    const cleanCode = String(treasuryCode || "").trim();
    const cleanMobile = normalizePhone(mobile);
    const cleanName = normalizeName(name);

    // 1. Exact match by both Teacher Name AND 10-digit Mobile Number
    if (cleanName && cleanMobile && cleanMobile.length === 10) {
      const exactBoth = this.teachers.find(t => {
        const tName = normalizeName(t.teacherName);
        const tMob = normalizePhone(t.rawMobileNumber || t.mobileNumber);
        return tName === cleanName && tMob === cleanMobile;
      });
      if (exactBoth) return exactBoth;
    }

    // 2. Match by Treasury Code + Mobile Number (if both provided)
    if (cleanCode && cleanMobile && cleanMobile.length === 10) {
      const byCode = this.teachersMap.get(cleanCode);
      if (byCode) {
        const tMob = normalizePhone(byCode.rawMobileNumber || byCode.mobileNumber);
        if (!tMob || tMob === cleanMobile) return byCode;
      }
    }

    // 3. Match by Treasury Code alone
    if (cleanCode && this.teachersMap.has(cleanCode)) {
      return this.teachersMap.get(cleanCode);
    }

    // 4. Match by 10-digit Mobile Number + partial/token name match
    if (cleanMobile && cleanMobile.length === 10) {
      const mobileMatches = this.teachers.filter(t => normalizePhone(t.rawMobileNumber || t.mobileNumber) === cleanMobile);
      if (mobileMatches.length === 1) return mobileMatches[0];
      if (mobileMatches.length > 1 && cleanName) {
        const tokens = cleanName.split(" ").filter(Boolean);
        const best = mobileMatches.find(t => {
          const tn = normalizeName(t.teacherName);
          return tokens.every(tok => tn.includes(tok));
        });
        if (best) return best;
      }
    }

    // 5. Exact unique Name match as last resort
    if (cleanName) {
      const nameMatches = this.teachers.filter(t => normalizeName(t.teacherName) === cleanName);
      if (nameMatches.length === 1) return nameMatches[0];
    }

    return null;
  }

  findTeacherForUser(user) {
    if (!user) return null;
    return this.findTeacherByNameAndMobile(user.fullName || user.teacherName || user.name, user.mobileNumber, user.employeeId || user.treasuryCode);
  }

  buildCompleteProfile(teacher, options = {}) {
    if (!teacher) return null;

    const code = teacher.treasuryCode;
    const ov = this.overrides[code] || {};
    const ovPersonal = ov.personalDetails || {};
    const ovSpouse = ov.spouseDetails || {};
    const ovResidential = ov.residentialDetails || {};
    const ovWorking = ov.workingDetails || {};
    const ovService = ov.serviceDetails || {};
    const ovBank = ov.bankDetails || {};

    // Specific pre-filled reference sample data for 2126324 (P. Suresh Babu)
    const isReferenceSuresh = (code === '2126324');

    // Section A: Personal Details
    const personalDetails = {
      treasuryCode: teacher.treasuryCode || '-',
      teacherName: ovPersonal.teacherName || teacher.teacherName || '-',
      fatherName: ovPersonal.fatherName || ov.fatherName || (isReferenceSuresh ? 'SOMALAH' : '-'),
      gender: ovPersonal.gender || teacher.gender || '-',
      dateOfBirth: ovPersonal.dateOfBirth || teacher.dateOfBirth || '-',
      age: teacher.age || '-',
      dateOfRetirement: teacher.dateOfRetirement || '-',
      remainingDaysToRetire: teacher.remainingDaysToRetire || '-',
      designation: ovPersonal.designation || teacher.designation || '-',
      caste: ovPersonal.caste || teacher.caste || '-',
      maritalStatus: ovPersonal.maritalStatus || ov.maritalStatus || (isReferenceSuresh ? 'Married' : '-'),
      mobileNumber: ovPersonal.mobileNumber || ov.mobileNumber || teacher.rawMobileNumber || teacher.mobileNumber || '-',
      aadharNo: ovPersonal.aadharNo || ov.aadharNo || (isReferenceSuresh ? '635732401209' : '-'),
      medium: ovPersonal.medium || teacher.medium || '-',
      typeOfPhc: ovPersonal.typeOfPhc || ov.typeOfPhc || (teacher.phc === 'YES' ? 'OH' : 'NO PHC'),
      phcPercentage: ovPersonal.phcPercentage || teacher.phcPercentage || '-'
    };

    // Section B: Spouse & Family Details
    const spouseDetails = {
      isSpouseGovtEmployee: ovSpouse.isSpouseGovtEmployee || ov.isSpouseGovtEmployee || (isReferenceSuresh ? 'YES' : '-'),
      spouseDeptName: ovSpouse.spouseDeptName || ov.spouseDeptName || (isReferenceSuresh ? 'EDUCATION' : '-'),
      spouseTreasuryId: ovSpouse.spouseTreasuryId || ov.spouseTreasuryId || (isReferenceSuresh ? '2126366' : '-'),
      spouseWorkingPlace: ovSpouse.spouseWorkingPlace || ov.spouseWorkingPlace || (isReferenceSuresh ? 'MPPS KALCHEDU(ZSA, MARCHANNAPET, WARANGAL)' : '-'),
      spouseName: ovSpouse.spouseName || ov.spouseName || (isReferenceSuresh ? 'A. SURYASHINI' : '-')
    };

    // Section C: Residential Details
    const residentialDetails = {
      residentialAddress: ovResidential.residentialAddress || ov.residentialAddress || (isReferenceSuresh ? 'HANAMKONDA' : '-'),
      residentialConstituency: ovResidential.residentialConstituency || ov.residentialConstituency || (isReferenceSuresh ? 'WARANGAL WEST' : '-'),
      nativeAddress: ovResidential.nativeAddress || ov.nativeAddress || (isReferenceSuresh ? 'JANGAON' : '-'),
      nativeConstituency: ovResidential.nativeConstituency || ov.nativeConstituency || (isReferenceSuresh ? 'JANGAON' : '-'),
      localDistrict: ovResidential.localDistrict || ov.localDistrict || (isReferenceSuresh ? 'JANGAON' : (teacher.mandal ? 'JANGAON' : '-'))
    };

    // Section D: School / Working Details
    const workingDetails = {
      newDistrict: ov.newDistrict || (isReferenceSuresh ? 'WARANGAL' : 'JANGAON'),
      mandal: ovWorking.mandal || teacher.mandal || '-',
      schoolName: ovWorking.schoolName || teacher.schoolName || '-',
      schoolDiseCode: ovWorking.schoolDiseCode || teacher.schoolDiseCode || '-',
      categoryOfSchool: ovWorking.categoryOfSchool || teacher.categoryOfSchool || '-',
      management: ovWorking.management || teacher.management || '-',
      mediumOfSchool: ovWorking.mediumOfSchool || teacher.mediumOfSchool || '-',
      hraPercentage: teacher.hraPercentage ? (String(teacher.hraPercentage).includes('%') ? teacher.hraPercentage : `${teacher.hraPercentage}%`) : '-',
      workingArea: ovWorking.workingArea || teacher.appointedArea || 'PLAIN'
    };

    // Section E: Academic Qualifications Table
    const academicQualifications = ov.academicQualifications || (isReferenceSuresh ? [
      { qualification: "SSC", branch: "-", degreeOrMedium: "TELUGU", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "GOVT EXAMINATIONS/BD", yearPassed: "1993", percentage: "67" },
      { qualification: "Intermediate", branch: "-", degreeOrMedium: "TELUGU", optional1: "MATHS", optional2: "PHYSICS", optional3: "CHEMISTRY", universityOrBoard: "BIE", yearPassed: "1995", percentage: "60" },
      { qualification: "Degree B.A./B.Sc/B.Com", branch: "B.Sc", degreeOrMedium: "TELUGU", optional1: "MATHS", optional2: "PHYSICS", optional3: "CHEMISTRY", universityOrBoard: "KU", yearPassed: "1998", percentage: "63" },
      { qualification: "Additional Degree", branch: "-", degreeOrMedium: "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "-", yearPassed: "-", percentage: "-" },
      { qualification: "Post Graduation", branch: "M.Sc", degreeOrMedium: "-", optional1: "-", optional2: "MATHEMATICS", optional3: "-", universityOrBoard: "SVU", yearPassed: "2016", percentage: "60" },
      { qualification: "Additional PG", branch: "M.Sc", degreeOrMedium: "-", optional1: "-", optional2: "PSYCHOLOGY", optional3: "-", universityOrBoard: "KU", yearPassed: "2017", percentage: "68" }
    ] : [
      { qualification: "SSC", branch: "-", degreeOrMedium: teacher.medium || "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "GOVT EXAMINATIONS", yearPassed: "-", percentage: "-" },
      { qualification: "Intermediate", branch: "-", degreeOrMedium: teacher.medium || "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "BIE", yearPassed: "-", percentage: "-" },
      { qualification: "Degree B.A./B.Sc/B.Com", branch: "-", degreeOrMedium: teacher.medium || "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "KU", yearPassed: "-", percentage: "-" },
      { qualification: "Additional Degree", branch: "-", degreeOrMedium: "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "-", yearPassed: "-", percentage: "-" },
      { qualification: "Post Graduation", branch: "-", degreeOrMedium: "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "-", yearPassed: "-", percentage: "-" },
      { qualification: "Additional PG", branch: "-", degreeOrMedium: "-", optional1: "-", optional2: "-", optional3: "-", universityOrBoard: "-", yearPassed: "-", percentage: "-" }
    ]);

    // Section F: Professional Qualifications Table
    const professionalQualifications = ov.professionalQualifications || (isReferenceSuresh ? [
      { qualification: "D.ED / TTC / Spl DPED", degree: "-", medium: "-", method1: "-", method2: "-", university: "-", yearPassed: "-", percentage: "-" },
      { qualification: "B.Ed / B.P.Ed", degree: "B.Ed", medium: "TELUGU", method1: "MATHS", method2: "PHY.SCI", university: "KU", yearPassed: "2000", percentage: "71" },
      { qualification: "Additional (B.Ed / Spl B.Ed)", degree: "-", medium: "-", method1: "-", method2: "-", university: "-", yearPassed: "-", percentage: "-" },
      { qualification: "M.Ed / M.P.Ed", degree: "M.Ed", medium: "-", method1: "-", method2: "-", university: "KU", yearPassed: "2021", percentage: "71" }
    ] : [
      { qualification: "D.ED / TTC / Spl DPED", degree: "-", medium: "-", method1: "-", method2: "-", university: "-", yearPassed: "-", percentage: "-" },
      { qualification: "B.Ed / B.P.Ed", degree: "B.Ed", medium: teacher.medium || "-", method1: "-", method2: "-", university: "KU", yearPassed: "-", percentage: "-" },
      { qualification: "Additional (B.Ed / Spl B.Ed)", degree: "-", medium: "-", method1: "-", method2: "-", university: "-", yearPassed: "-", percentage: "-" },
      { qualification: "M.Ed / M.P.Ed", degree: "-", medium: "-", method1: "-", method2: "-", university: "-", yearPassed: "-", percentage: "-" }
    ]);

    // Section G: Departmental Tests Table
    const departmentalTests = ov.departmentalTests || (isReferenceSuresh ? {
      headers: ["Departmental Test", "GOT", "EOT", "Lang Test (Tel)", "Lang Test (Hin)", "Other Tests"],
      testPassed: ["Test passed (Yes/No)", "YES", "YES", "-", "-", "NO"],
      yearOfPassing: ["Year of Passing", "Dec-10", "Dec-11", "Feb-14", "-", "-"],
      gotPassed: "YES",
      gotYear: "Dec-10",
      eotPassed: "YES",
      eotYear: "Dec-11",
      langTestTeluguPassed: "-",
      langTestTeluguYear: "Feb-14",
      langTestHindiPassed: "-",
      langTestHindiYear: "-",
      otherTestsPassed: "NO",
      otherTestsYear: "-"
    } : {
      headers: ["Departmental Test", "GOT", "EOT", "Lang Test (Tel)", "Lang Test (Hin)", "Other Tests"],
      testPassed: ["Test passed (Yes/No)", "YES", "YES", "-", "-", "NO"],
      yearOfPassing: ["Year of Passing", "-", "-", "-", "-", "-"],
      gotPassed: "YES",
      gotYear: "-",
      eotPassed: "YES",
      eotYear: "-",
      langTestTeluguPassed: "-",
      langTestTeluguYear: "-",
      langTestHindiPassed: "-",
      langTestHindiYear: "-",
      otherTestsPassed: "NO",
      otherTestsYear: "-"
    });

    // Section H: Service Details
    const serviceDetails = {
      dateOfAppointmentSpecialTeacher: ovService.dateOfAppointmentSpecialTeacher || teacher.dateOfAppointmentSpecialTeacher || '-',
      dateOfFirstAppointment: ovService.dateOfFirstAppointment || teacher.dateOfFirstAppointment || '-',
      dateOfJoiningFeederCadre: ovService.dateOfJoiningFeederCadre || teacher.dateOfJoiningFeederCadre || '-',
      dateOfJoiningPresentCadre: ovService.dateOfJoiningPresentCadre || teacher.dateOfJoiningPresentCadre || '-',
      dateOfJoiningPresentSchool: ovService.dateOfJoiningPresentSchool || teacher.dateOfJoiningPresentSchool || '-',
      appointmentManagement: ovService.appointmentManagement || teacher.appointmentManagement || '-',
      appointedArea: ovService.appointedArea || teacher.appointedArea || 'PLAIN',
      yearOfDsc: ovService.yearOfDsc || teacher.yearOfDsc || '-',
      dscListNo: ovService.dscListNo || teacher.dscListNo || '-',
      rank: ov.rank || (isReferenceSuresh ? '887' : '-'),
      interDistrictMutualTransferFrom: ov.interDistrictMutualTransferFrom || '-',
      dojInWngl: ov.dojInWngl || '-',
      go610TransferredDistrict: ov.go610TransferredDistrict || '-',
      sscHandlingSubject: ov.sscHandlingSubject || (isReferenceSuresh ? 'PHY.SCI' : (teacher.designation || '-')),
      sinceYear: ov.sinceYear || (isReferenceSuresh ? '6 YEARS' : '-'),
      pendingCases: ov.pendingCases || 'NO'
    };

    // Section I: Eligible Promotions
    const promotions = ov.promotions || (isReferenceSuresh ? [
      { label: "Promotion-1", designation: "PDHM" },
      { label: "Promotion-2", designation: "DIET LECTURER" },
      { label: "Promotion-3", designation: "JL MATHS" },
      { label: "Promotion-4", designation: "-" }
    ] : [
      { label: "Promotion-1", designation: "-" },
      { label: "Promotion-2", designation: "-" },
      { label: "Promotion-3", designation: "-" },
      { label: "Promotion-4", designation: "-" }
    ]);

    // Section J: Bank Account Details
    const rawAccount = ov.accountNumber || (isReferenceSuresh ? '62001140583' : '-');
    const bankDetails = {
      accountNumber: (options.maskSensitive !== false && rawAccount !== '-') ? maskAccountNumber(rawAccount) : rawAccount,
      accountNumberMasked: maskAccountNumber(rawAccount),
      branch: ov.branch || (isReferenceSuresh ? 'JANGAON' : '-'),
      bankName: ov.bankName || (isReferenceSuresh ? 'SBI' : '-'),
      ifscCode: ov.ifscCode || (isReferenceSuresh ? 'SBIN0020161' : '-')
    };

    // Section K: Declarations & Certificates
    const declarations = {
      teacherDeclaration: "I hereby declare that the above information provided by me is true and correct to the best of my knowledge and belief and if any false information found, I will be personally held responsible as per CCA Rules.",
      teacherSignLabel: "Signature of the Teacher",
      certDdoHmDeclaration: "I hereby declare that the above information provided by me is true and correct to the best of my knowledge and belief and if any false information found, I will be personally held responsible as per CCA Rules.",
      ddoHmSignLabel: "Signature of the DDO/HM",
      meoSignLabel: "Signature of the MEO",
      crpCoMiscoDeclaration: "I certify that the above particulars submitted by the candidate are verified with the Original Certificates and the service register of the individual and found correct.",
      crpSignLabel: "Signature of the CRP",
      coSignLabel: "Signature of the CO",
      miscoSignLabel: "Signature of the MISCO"
    };

    return {
      treasuryCode: teacher.treasuryCode,
      employeeId: teacher.employeeId || teacher.treasuryCode,
      teacherName: teacher.teacherName,
      designation: teacher.designation,
      mandal: teacher.mandal,
      schoolName: teacher.schoolName,
      district: workingDetails.newDistrict,
      personalDetails,
      spouseDetails,
      residentialDetails,
      workingDetails,
      academicQualifications,
      professionalQualifications,
      departmentalTests,
      serviceDetails,
      promotions,
      bankDetails,
      declarations,
      hasFutureExtensibility: true
    };
  }

  /**
   * Search / Filter teachers list with RBAC boundaries.
   * Public: Rejected (401)
   * Teacher: Rejected (403)
   * DEO: Entire district
   * APO: Entire district / assigned jurisdiction
   * MEO: Strictly their assigned mandal only!
   */
  getTeachersList(query = {}, user) {
    if (!user) {
      return { success: false, status: 401, message: "Authentication required to access Teachers Information." };
    }

    const role = (user.role || '').toUpperCase();
    const isTeacher = (role === 'TEACHER');
    const isDeo = (role === 'DEO' || role === 'OFFICER');
    const isApo = (role === 'APO');
    const isMeo = (role === 'MEO');

    if (isTeacher) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: Teacher accounts do not have permission to access the Teachers Information directory. Teachers can view only their personal service record from their dashboard."
      };
    }

    if (!isDeo && !isApo && !isMeo) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: Teachers Information is strictly restricted to authenticated DEO, APO, and MEO officers."
      };
    }

    const userMandal = user.mandal ? normalizeMandal(user.mandal) : null;

    // Strict MEO boundary: If MEO requests another mandal explicitly, reject with 403
    if (isMeo) {
      if (!userMandal) {
        return { success: false, status: 403, message: "Access Denied: No assigned mandal configured for this MEO account." };
      }
      if (query.mandal && query.mandal.trim().toUpperCase() !== 'ALL') {
        const reqMandal = normalizeMandal(query.mandal);
        if (reqMandal !== userMandal) {
          return {
            success: false,
            status: 403,
            message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from viewing teacher records for ${reqMandal}.`
          };
        }
      }
    }

    let records = this.teachers;

    // Enforce MEO filtering
    if (isMeo) {
      records = records.filter(t => normalizeMandal(t.mandal) === userMandal);
    } else if (query.mandal && query.mandal.trim().toUpperCase() !== 'ALL') {
      const targetMandal = normalizeMandal(query.mandal);
      records = records.filter(t => normalizeMandal(t.mandal) === targetMandal);
    }

    // Capture scope records for dynamic filter dropdown options
    const scopedRecords = records;

    // Filter by designation if specified
    if (query.designation && query.designation.trim().toUpperCase() !== 'ALL') {
      const targetDesig = query.designation.trim().toUpperCase();
      records = records.filter(t => t.designation.toUpperCase().includes(targetDesig));
    }

    // Fast multi-criteria filters for DEO/APO/MEO
    if (query.gender && query.gender.trim().toUpperCase() !== 'ALL') {
      const target = query.gender.trim().toUpperCase();
      records = records.filter(t => (t.gender || '').toUpperCase() === target);
    }
    if (query.caste && query.caste.trim().toUpperCase() !== 'ALL') {
      const target = query.caste.trim().toUpperCase();
      records = records.filter(t => (t.caste || '').toUpperCase() === target);
    }
    if (query.medium && query.medium.trim().toUpperCase() !== 'ALL') {
      const target = query.medium.trim().toUpperCase();
      records = records.filter(t => (t.medium || '').toUpperCase() === target);
    }
    if (query.management && query.management.trim().toUpperCase() !== 'ALL') {
      const target = query.management.trim().toUpperCase();
      records = records.filter(t => (t.management || '').toUpperCase() === target);
    }
    if (query.categoryOfSchool && query.categoryOfSchool.trim().toUpperCase() !== 'ALL') {
      const target = query.categoryOfSchool.trim().toUpperCase();
      records = records.filter(t => (t.categoryOfSchool || '').toUpperCase() === target);
    }
    if (query.phc && query.phc.trim().toUpperCase() !== 'ALL') {
      const target = query.phc.trim().toUpperCase();
      records = records.filter(t => (t.phc || 'NO').toUpperCase() === target);
    }
    if (query.yearOfDsc && query.yearOfDsc.trim().toUpperCase() !== 'ALL') {
      const target = query.yearOfDsc.trim().toUpperCase();
      records = records.filter(t => String(t.yearOfDsc || '').trim().toUpperCase() === target);
    }
    if (query.appointedArea && query.appointedArea.trim().toUpperCase() !== 'ALL') {
      const target = query.appointedArea.trim().toUpperCase();
      records = records.filter(t => (t.appointedArea || '').toUpperCase() === target);
    }

    // Filter by search term (treasuryCode, name, school, phone)
    if (query.search && query.search.trim()) {
      const term = query.search.trim().toLowerCase();
      records = records.filter(t =>
        t.treasuryCode.toLowerCase().includes(term) ||
        t.teacherName.toLowerCase().includes(term) ||
        t.schoolName.toLowerCase().includes(term) ||
        t.designation.toLowerCase().includes(term) ||
        t.mobileNumber.toLowerCase().includes(term) ||
        (t.rawMobileNumber && t.rawMobileNumber.toLowerCase().includes(term))
      );
    }

    const totalCount = records.length;

    // Dynamic Cadre Breakdown across all matching records
    let saCount = 0;
    let sgtCount = 0;
    let othersCount = 0;

    records.forEach(t => {
      const d = (t.designation || '').toUpperCase();
      if (d.startsWith('SA ') || d === 'SA' || d.includes('SCHOOL ASSISTANT')) {
        saCount++;
      } else if (d.startsWith('SGT') || d === 'SGT' || d.includes('SECONDARY GRADE TEACHER')) {
        sgtCount++;
      } else {
        othersCount++;
      }
    });

    // Pagination or complete export/print
    const isAll = (query.all === 'true' || query.all === '1' || String(query.limit).toLowerCase() === 'all' || query.print === 'true');
    const limit = isAll ? Math.max(1, totalCount) : Math.max(1, parseInt(query.limit, 10) || 25);
    const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalCount / limit));
    const page = isAll ? 1 : Math.min(Math.max(1, parseInt(query.page, 10) || 1), totalPages);
    const startIndex = (page - 1) * limit;
    const paginatedTeachers = isAll ? records : records.slice(startIndex, startIndex + limit);

    // Filter dropdown options (scoped to officer jurisdiction)
    const availableMandals = isMeo ? [userMandal] : OFFICIAL_12_MANDALS;
    const availableDesignations = [...new Set(scopedRecords.map(t => t.designation).filter(Boolean))].sort();
    const availableGenders = [...new Set(scopedRecords.map(t => t.gender).filter(v => v && v !== '-'))].sort();
    const availableCastes = [...new Set(scopedRecords.map(t => t.caste).filter(v => v && v !== '-'))].sort();
    const availableMediums = [...new Set(scopedRecords.map(t => t.medium).filter(v => v && v !== '-'))].sort();
    const availableManagements = [...new Set(scopedRecords.map(t => t.management).filter(v => v && v !== '-'))].sort();
    const availableSchoolCategories = [...new Set(scopedRecords.map(t => t.categoryOfSchool).filter(v => v && v !== '-'))].sort();
    const availableDscYears = [...new Set(scopedRecords.map(t => t.yearOfDsc).filter(v => v && v !== '-'))].sort();
    const availableAppointedAreas = [...new Set(scopedRecords.map(t => t.appointedArea).filter(v => v && v !== '-'))].sort();

    return {
      success: true,
      userRole: role,
      userMandal,
      isRestrictedToMandal: isMeo,
      total: totalCount,
      page,
      limit: isAll ? 'all' : limit,
      totalPages,
      teachers: paginatedTeachers,
      stats: {
        totalTeachers: totalCount,
        saCount,
        sgtCount,
        othersCount
      },
      filterOptions: {
        mandals: availableMandals,
        designations: availableDesignations,
        genders: availableGenders,
        castes: availableCastes,
        mediums: availableMediums,
        managements: availableManagements,
        schoolCategories: availableSchoolCategories,
        dscYears: availableDscYears,
        appointedAreas: availableAppointedAreas
      }
    };
  }

  /**
   * Retrieves an Individual Teacher Profile with strict RBAC boundary checks.
   */
  async getTeacherProfile(treasuryCode, user, options = {}) {
    if (!user) {
      return { success: false, status: 401, message: "Authentication required to view Teacher Profile." };
    }

    const role = (user.role || '').toUpperCase();
    const isTeacher = (role === 'TEACHER');
    const isDeo = (role === 'DEO' || role === 'OFFICER');
    const isApo = (role === 'APO');
    const isMeo = (role === 'MEO');

    if (isTeacher) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: Teacher accounts do not have permission to view other teacher profiles."
      };
    }

    if (!isDeo && !isApo && !isMeo) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: Teachers Information is strictly restricted to authenticated DEO, APO, and MEO officers."
      };
    }

    const code = String(treasuryCode || '').trim();
    const teacher = this.teachersMap.get(code);

    if (!teacher) {
      return {
        success: false,
        status: 404,
        message: `Teacher with Treasury Code / Employee ID ${code} was not found.`
      };
    }

    const userMandal = user.mandal ? normalizeMandal(user.mandal) : null;
    const teacherMandal = normalizeMandal(teacher.mandal);

    // MEO boundary enforcement: MEO cannot view a teacher belonging to another mandal
    if (isMeo) {
      if (teacherMandal !== userMandal) {
        return {
          success: false,
          status: 403,
          message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from viewing teacher records for ${teacherMandal}.`
        };
      }
    }

    const profile = this.buildCompleteProfile(teacher, options);

    // Identify if the teacher's mobile number is currently masked
    const currentMobile = profile.personalDetails.mobileNumber;
    const isMasked = !currentMobile || currentMobile === '-' || currentMobile === '—' || currentMobile.includes('*') || currentMobile.includes('X') || currentMobile.includes('x');

    if (isMasked) {
      let importedMobile = null;
      try {
        // Query MongoDB education.mobile_import collection using existing Atlas backend connection
        importedMobile = await mongo.getMobileFromImport(code);
      } catch (err) {
        console.warn(`[TEACHER DIRECTORY] Mongo mobile lookup note for ${code}:`, err.message);
      }

      // Resilient fallback if MongoDB Atlas is offline or collection is pending
      if (!importedMobile && this.fallbackMobileMap && this.fallbackMobileMap.has(code)) {
        importedMobile = this.fallbackMobileMap.get(code);
      }

      // Replace ONLY the currently masked mobile number in the Individual Teacher Profile
      if (importedMobile) {
        profile.personalDetails.mobileNumber = importedMobile;
      }
    }

    return {
      success: true,
      userRole: role,
      userMandal,
      profile
    };
  }

  /**
   * Update / populate teacher fields (Future extensibility mechanism).
   */
  updateTeacherProfile(treasuryCode, updateData, user) {
    if (!user) {
      return { success: false, status: 401, message: "Authentication required." };
    }

    const role = (user.role || '').toUpperCase();
    const isDeo = (role === 'DEO' || role === 'OFFICER');
    const isApo = (role === 'APO');
    const isMeo = (role === 'MEO');

    if (!isDeo && !isApo && !isMeo) {
      return { success: false, status: 403, message: "Access Denied: Unauthorized to update teacher profiles." };
    }

    const code = String(treasuryCode || '').trim();
    const teacher = this.teachersMap.get(code);
    if (!teacher) {
      return { success: false, status: 404, message: "Teacher not found." };
    }

    const userMandal = user.mandal ? normalizeMandal(user.mandal) : null;
    const teacherMandal = normalizeMandal(teacher.mandal);

    if (isMeo && teacherMandal !== userMandal) {
      return {
        success: false,
        status: 403,
        message: `Access Denied: As MEO of ${userMandal}, you cannot edit records for ${teacherMandal}.`
      };
    }

    // Merge into overrides
    const existing = this.overrides[code] || {};
    const merged = { ...existing };
    for (const [k, v] of Object.entries(updateData || {})) {
      if (v && typeof v === 'object' && !Array.isArray(v) && merged[k] && typeof merged[k] === 'object' && !Array.isArray(merged[k])) {
        merged[k] = { ...merged[k], ...v };
      } else {
        merged[k] = v;
      }
    }
    merged.updatedAt = new Date().toISOString();
    merged.updatedBy = `${role} (${user.mobileNumber || user.name || user.id})`;

    this.overrides[code] = merged;

    this.saveOverrides();

    const updatedProfile = this.buildCompleteProfile(teacher);
    return {
      success: true,
      message: `✓ Teacher profile for ${code} successfully updated.`,
      profile: updatedProfile
    };
  }

  /**
   * Automatically calculates employee retirements dynamically based on stored retirement date.
   * Does NOT store or manually update remaining days; calculated dynamically from current date.
   *
   * Supported views:
   * - THIS_MONTH: retiring in the current calendar month
   * - EVERY_MONTH: retiring in any selected month (1-12) & year
   * - THIS_YEAR: all retirements in the current year, grouped month-wise
   * - EVERY_YEAR: all retirements in any selected year, grouped month-wise
   * - UPCOMING: all upcoming retirements sorted by closest remaining days
   * - RETIRED: employees whose retirement date has passed
   */
  getRetirements(query = {}, user) {
    if (!user) {
      return { success: false, status: 401, message: "Authentication required to access Retirements." };
    }

    const role = (user.role || '').toUpperCase();
    const isTeacher = (role === 'TEACHER');
    const isDeo = (role === 'DEO' || role === 'OFFICER');
    const isApo = (role === 'APO');
    const isMeo = (role === 'MEO');

    if (isTeacher) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: Teacher accounts do not have permission to access the Retirements dashboard."
      };
    }

    if (!isDeo && !isApo && !isMeo) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: Retirements is strictly restricted to authenticated DEO, APO, and MEO officers."
      };
    }

    const userMandal = user.mandal ? normalizeMandal(user.mandal) : null;
    if (isMeo) {
      if (!userMandal) {
        return { success: false, status: 403, message: "Access Denied: No assigned mandal configured for this MEO account." };
      }
      if (query.mandal && query.mandal.trim().toUpperCase() !== 'ALL') {
        const reqMandal = normalizeMandal(query.mandal);
        if (reqMandal !== userMandal) {
          return {
            success: false,
            status: 403,
            message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from viewing retirements for ${reqMandal}.`
          };
        }
      }
    }

    // Dynamic current date (updates daily automatically)
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1-12

    let records = this.teachers;

    // Apply MEO boundary
    if (isMeo) {
      records = records.filter(t => normalizeMandal(t.mandal) === userMandal);
    } else if (query.mandal && query.mandal.trim().toUpperCase() !== 'ALL') {
      const targetMandal = normalizeMandal(query.mandal);
      records = records.filter(t => normalizeMandal(t.mandal) === targetMandal);
    }

    // Filter by search query (treasuryCode, name, school, designation)
    if (query.search && query.search.trim()) {
      const term = query.search.trim().toLowerCase();
      records = records.filter(t =>
        (t.treasuryCode && t.treasuryCode.toLowerCase().includes(term)) ||
        (t.teacherName && t.teacherName.toLowerCase().includes(term)) ||
        (t.schoolName && t.schoolName.toLowerCase().includes(term)) ||
        (t.designation && t.designation.toLowerCase().includes(term)) ||
        (t.mobileNumber && t.mobileNumber.toLowerCase().includes(term))
      );
    }

    const allYearsSet = new Set();
    const monthCountsByYear = {};

    let thisMonthCount = 0;
    let thisYearCount = 0;
    let upcomingCount = 0;
    let retiredCount = 0;

    const enriched = [];

    for (const t of records) {
      const dStr = t.dateOfRetirement;
      const parsed = parseRetirementDate(dStr);
      if (!parsed) continue;

      const retStart = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
      const diffMs = retStart.getTime() - todayStart.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      const year = parsed.getFullYear();
      const month = parsed.getMonth() + 1;
      const isRetired = diffDays < 0;

      allYearsSet.add(year);

      if (!monthCountsByYear[year]) {
        monthCountsByYear[year] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, total: 0 };
      }
      monthCountsByYear[year][month] = (monthCountsByYear[year][month] || 0) + 1;
      monthCountsByYear[year].total = (monthCountsByYear[year].total || 0) + 1;

      if (isRetired) {
        retiredCount++;
      } else {
        upcomingCount++;
      }

      if (year === currentYear) {
        thisYearCount++;
        if (month === currentMonth) {
          thisMonthCount++;
        }
      }

      // Dynamic remaining time calculation
      let remainingHuman = '';
      if (isRetired) {
        const daysAgo = Math.abs(diffDays);
        remainingHuman = `Retired ${daysAgo} day${daysAgo === 1 ? '' : 's'} ago`;
      } else if (diffDays === 0) {
        remainingHuman = 'Retiring Today';
      } else {
        let ry = year - now.getFullYear();
        let rm = month - (now.getMonth() + 1);
        let rd = parsed.getDate() - now.getDate();
        if (rd < 0) {
          rm -= 1;
          const prevMLast = new Date(year, month - 1, 0).getDate();
          rd += prevMLast;
        }
        if (rm < 0) {
          ry -= 1;
          rm += 12;
        }
        const parts = [];
        if (ry > 0) parts.push(`${ry}y`);
        if (rm > 0 || ry > 0) parts.push(`${rm}m`);
        parts.push(`${rd}d`);
        remainingHuman = parts.join(' ');
      }

      enriched.push({
        treasuryCode: t.treasuryCode,
        employeeId: t.employeeId || t.treasuryCode,
        teacherName: t.teacherName,
        designation: t.designation,
        mandal: t.mandal,
        schoolName: t.schoolName,
        schoolDiseCode: t.schoolDiseCode,
        gender: t.gender,
        caste: t.caste,
        dateOfBirth: t.dateOfBirth,
        dateOfRetirement: t.dateOfRetirement,
        mobileNumber: t.mobileNumber,
        status: isRetired ? 'RETIRED' : 'UPCOMING',
        daysRemaining: isRetired ? 0 : diffDays,
        daysAgo: isRetired ? Math.abs(diffDays) : 0,
        detailedRemaining: remainingHuman,
        formattedTimeRemaining: isRetired ? remainingHuman : `${diffDays} days (${remainingHuman})`,
        year,
        month,
        retDateTimestamp: parsed.getTime()
      });
    }

    const availableYears = [...allYearsSet].sort((a, b) => a - b);
    const mode = (query.mode || 'UPCOMING').toUpperCase();
    const selectedYear = parseInt(query.year, 10) || currentYear;
    const selectedMonth = parseInt(query.month, 10) || currentMonth;

    let filtered = enriched;

    if (mode === 'THIS_MONTH') {
      filtered = filtered.filter(item => item.year === currentYear && item.month === currentMonth);
      filtered.sort((a, b) => a.retDateTimestamp - b.retDateTimestamp);
    } else if (mode === 'EVERY_MONTH') {
      filtered = filtered.filter(item => item.year === selectedYear && item.month === selectedMonth);
      filtered.sort((a, b) => a.retDateTimestamp - b.retDateTimestamp);
    } else if (mode === 'THIS_YEAR') {
      filtered = filtered.filter(item => item.year === currentYear);
      filtered.sort((a, b) => a.retDateTimestamp - b.retDateTimestamp);
    } else if (mode === 'EVERY_YEAR') {
      filtered = filtered.filter(item => item.year === selectedYear);
      filtered.sort((a, b) => a.retDateTimestamp - b.retDateTimestamp);
    } else if (mode === 'RETIRED') {
      filtered = filtered.filter(item => item.status === 'RETIRED');
      filtered.sort((a, b) => b.retDateTimestamp - a.retDateTimestamp);
    } else if (mode === 'ALL_RECORDS' || mode === 'ALL') {
      // Complete dataset of all district retirements sorted chronologically
      filtered.sort((a, b) => a.retDateTimestamp - b.retDateTimestamp);
    } else {
      // UPCOMING (default)
      filtered = filtered.filter(item => item.status === 'UPCOMING');
      filtered.sort((a, b) => a.daysRemaining - b.daysRemaining);
    }

    const totalFiltered = filtered.length;
    const isAll = (query.all === 'true' || query.all === '1' || String(query.limit).toLowerCase() === 'all' || query.print === 'true');
    const limit = isAll ? Math.max(1, totalFiltered) : Math.max(1, parseInt(query.limit, 10) || 25);
    const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalFiltered / limit));
    const page = isAll ? 1 : Math.min(Math.max(1, parseInt(query.page, 10) || 1), totalPages);
    const startIndex = (page - 1) * limit;
    const paginated = isAll ? filtered : filtered.slice(startIndex, startIndex + limit);

    return {
      success: true,
      userRole: role,
      userMandal,
      isRestrictedToMandal: isMeo,
      currentDate: todayStart.toISOString().split('T')[0],
      currentYear,
      currentMonth,
      selectedYear,
      selectedMonth,
      mode,
      summary: {
        thisMonthCount,
        thisYearCount,
        upcomingCount,
        retiredCount,
        totalInJurisdiction: enriched.length,
        availableYears,
        monthCountsForSelectedYear: monthCountsByYear[selectedYear] || {},
        allMonthCountsByYear: monthCountsByYear
      },
      total: totalFiltered,
      page,
      limit: isAll ? 'all' : limit,
      totalPages,
      teachers: paginated,
      filterOptions: {
        mandals: isMeo ? [userMandal] : OFFICIAL_12_MANDALS,
        availableYears
      }
    };
  }
}

module.exports = new TeacherDirectoryService();
