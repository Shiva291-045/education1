const fs = require('fs');
const path = require('path');
let xlsx;
try {
  xlsx = require('xlsx');
} catch (e) {
  xlsx = null;
}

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

function normalizeMandalKey(m) {
  if (!m) return '';
  const clean = String(m).trim().toUpperCase();
  return MANDAL_MAPPINGS[clean] || clean;
}

const OFFICIAL_12_MANDALS = [
  "BACHANNAPETA", "CHILPUR", "DEVARUPPULA", "GANPUR (STN)",
  "JANGAON", "KODAKANDLA", "LINGALAGHANPUR", "NARMETTA",
  "PALAKURTHI", "RAGHUNATHPALLE", "THARIGOPPULA", "ZAFFERGADH"
];

const MANDAL_DISPLAY_NAMES = {
  "BACHANNAPETA": "Bachannapeta",
  "BACHANNAPET": "Bachannapeta",
  "CHILPUR": "Chilpur",
  "DEVARUPPALA": "Devaruppala",
  "DEVARUPPULA": "Devaruppala",
  "GANPUR (STN)": "Station Ghanpur",
  "GHANPUR STN": "Station Ghanpur",
  "JANGAON": "Jangaon",
  "KODAKANDLA": "Kodakandla",
  "LINGALAGHANPUR": "Lingalaghanpur",
  "NARMETTA": "Narmetta",
  "PALAKURTHI": "Palakurthi",
  "RAGHUNATHPALLE": "Raghunathpalle",
  "THARIGOPPULA": "Tharigoppula",
  "ZAFFERGADH": "Zaffergadh"
};

const DB_FILE = path.join(__dirname, '..', 'education_db.json');

// Exact District Schools Strength from Sheet 1: "Schools Strength Particulars- Dist : Jangaon"
const INITIAL_DISTRICT_STRENGTH = [
  {
    code: 10,
    managementName: "GOVT HS & JR",
    category: "Government",
    schoolsCount: 8,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 347,
      "11- INTER": 1704
    },
    totalStudents: 2051
  },
  {
    code: 11,
    managementName: "GOVT PS DNTPS",
    category: "Government",
    schoolsCount: 2,
    stages: {
      "1-PS (1st-5th)": 8,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 8
  },
  {
    code: 12,
    managementName: "TGREIE",
    category: "Residential/Welfare",
    schoolsCount: 1,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 616,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 616
  },
  {
    code: 14,
    managementName: "KGBV",
    category: "Residential/Welfare",
    schoolsCount: 12,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 3554,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 3554
  },
  {
    code: 24,
    managementName: "TGWREIS",
    category: "Residential/Welfare",
    schoolsCount: 5,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 2455,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 2455
  },
  {
    code: 27,
    managementName: "TGREIS (G)",
    category: "Residential/Welfare",
    schoolsCount: 1,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 595,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 595
  },
  {
    code: 29,
    managementName: "TW ASHRAM HS",
    category: "Residential/Welfare",
    schoolsCount: 4,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 73,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 538,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 611
  },
  {
    code: 31,
    managementName: "TWPS",
    category: "Residential/Welfare",
    schoolsCount: 1,
    stages: {
      "1-PS (1st-5th)": 6,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 6
  },
  {
    code: 33,
    managementName: "MPP/ZPP",
    category: "Government",
    schoolsCount: 434,
    stages: {
      "1-PS (1st-5th)": 9610,
      "2-UPS (6th-8th)": 2874,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 143,
      "7- HS (8th-10th)": 9225,
      "11- INTER": 0
    },
    totalStudents: 21852
  },
  {
    code: 35,
    managementName: "AIDED",
    category: "Government/Aided",
    schoolsCount: 6,
    stages: {
      "1-PS (1st-5th)": 114,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 50,
      "11- INTER": 0
    },
    totalStudents: 164
  },
  {
    code: 38,
    managementName: "PVT",
    category: "Private",
    schoolsCount: 101,
    stages: {
      "1-PS (1st-5th)": 435,
      "2-UPS (6th-8th)": 3481,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 26121,
      "7- HS (8th-10th)": 155,
      "11- INTER": 2050
    },
    totalStudents: 32242
  },
  {
    code: 39,
    managementName: "PVT CBSE",
    category: "Private",
    schoolsCount: 4,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 1513,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 1245,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 2758
  },
  {
    code: 62,
    managementName: "TGMS",
    category: "Residential/Welfare",
    schoolsCount: 8,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 3774,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 3774
  },
  {
    code: 63,
    managementName: "URS JN",
    category: "Residential/Welfare",
    schoolsCount: 1,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 95,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 95
  },
  {
    code: 64,
    managementName: "MJPTBC WREIS",
    category: "Residential/Welfare",
    schoolsCount: 3,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 3115,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 3115
  },
  {
    code: 65,
    managementName: "TGMRS",
    category: "Residential/Welfare",
    schoolsCount: 2,
    stages: {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 761,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    },
    totalStudents: 761
  }
];

// Exact Mandal-wise Schools Strength from Sheet 2: "Mandal wise Schools Strength Particulars- Dist : jangaon"
const INITIAL_MANDAL_STRENGTH = [
  {
    mandal: "BACHANNAPETA",
    managements: {
      "KGBV": 315,
      "MPP/ZPP": 2257,
      "PVT": 1828,
      "TGMS": 501
    },
    totalStudents: 4901
  },
  {
    mandal: "CHILPUR",
    managements: {
      "KGBV": 340,
      "TWPS": 6,
      "MPP/ZPP": 1664,
      "PVT": 1036
    },
    totalStudents: 3046
  },
  {
    mandal: "DEVARUPPALA",
    managements: {
      "GOVT HS & JR": 145,
      "KGBV": 247,
      "MPP/ZPP": 1894,
      "PVT": 2011
    },
    totalStudents: 4297
  },
  {
    mandal: "GANPUR (STN)",
    managements: {
      "GOVT HS & JR": 549,
      "KGBV": 363,
      "TGWREIS": 434,
      "TW ASHRAM HS": 276,
      "MPP/ZPP": 1967,
      "PVT": 4941,
      "TGMS": 625,
      "MJPTBC WREIS": 1148,
      "TGMRS": 410
    },
    totalStudents: 10713
  },
  {
    mandal: "JANGAON",
    managements: {
      "GOVT HS & JR": 974,
      "KGBV": 367,
      "TGWREIS": 889,
      "TW ASHRAM HS": 154,
      "MPP/ZPP": 3439,
      "AIDED": 164,
      "PVT": 13027,
      "PVT CBSE": 2758,
      "TGMS": 361,
      "URS JN": 95,
      "MJPTBC WREIS": 1468,
      "TGMRS": 351
    },
    totalStudents: 24047
  },
  {
    mandal: "KODAKANDLA",
    managements: {
      "GOVT HS & JR": 107,
      "TGREIE": 616,
      "KGBV": 247,
      "MPP/ZPP": 1023,
      "PVT": 396,
      "TGMS": 527,
      "MJPTBC WREIS": 499
    },
    totalStudents: 3415
  },
  {
    mandal: "LINGALAGHANPUR",
    managements: {
      "KGBV": 268,
      "MPP/ZPP": 1488,
      "PVT": 1038,
      "TGMS": 546
    },
    totalStudents: 3340
  },
  {
    mandal: "NARMETTA",
    managements: {
      "GOVT HS & JR": 149,
      "KGBV": 263,
      "TW ASHRAM HS": 181,
      "MPP/ZPP": 940,
      "PVT": 1646,
      "TGMS": 476
    },
    totalStudents: 3655
  },
  {
    mandal: "PALAKURTHI",
    managements: {
      "GOVT PS DNTPS": 4,
      "KGBV": 350,
      "TGWREIS": 604,
      "TGREIS (G)": 595,
      "MPP/ZPP": 2155,
      "PVT": 3957
    },
    totalStudents: 7665
  },
  {
    mandal: "RAGHUNATHPALLE",
    managements: {
      "KGBV": 233,
      "MPP/ZPP": 2447,
      "PVT": 1649,
      "TGMS": 301
    },
    totalStudents: 4630
  },
  {
    mandal: "THARIGOPPULA",
    managements: {
      "GOVT PS DNTPS": 4,
      "KGBV": 233,
      "MPP/ZPP": 807,
      "PVT": 294
    },
    totalStudents: 1338
  },
  {
    mandal: "ZAFFERGADH",
    managements: {
      "GOVT HS & JR": 127,
      "KGBV": 328,
      "TGWREIS": 528,
      "MPP/ZPP": 1771,
      "PVT": 419,
      "TGMS": 437
    },
    totalStudents: 3610
  }
];

class SchoolStrengthService {
  constructor() {
    this.ensureInitialized();
    this.schoolsList = [];
    this.initSchoolsIndex();
  }

  initSchoolsIndex() {
    try {
      const candidates = [
        path.join(__dirname, '..', '..', 'TEST MANDAL WISE T DATA (1).xlsx'),
        path.join(__dirname, '..', '..', 'Teacher_Data_Masked.xlsx')
      ];
      let excelPath = null;
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          excelPath = p;
          break;
        }
      }

      const schoolMap = new Map();
      if (excelPath && xlsx) {
        const wb = xlsx.readFile(excelPath);
        const sheet = wb.Sheets['empList'] || wb.Sheets[wb.SheetNames[0]];
        const teachersData = xlsx.utils.sheet_to_json(sheet);

        teachersData.forEach(r => {
          const sName = (r[' SCHOOL NAME'] || '').trim();
          let mandal = (r[' MANDAL'] || '').trim().toUpperCase();
          mandal = MANDAL_MAPPINGS[mandal] || mandal;
          if (!OFFICIAL_12_MANDALS.includes(mandal)) return;
          const dise = (r[' DISE CODE'] || '').toString().trim();
          const cat = (r[' CATEGEORY OF THE SCHOOL'] || '').trim();
          const mgmt = (r[' MANAGEMENT'] || '').trim();

          if (sName) {
            const rawMed = (r[' Medium of the School'] || r[' MEDIUM'] || '').trim().toUpperCase();
            let med = 'Telugu Medium';
            if (rawMed === 'UM' || rawMed.includes('URDU')) {
              med = 'Urdu Medium';
            } else if (rawMed === 'EM' || rawMed.includes('ENGLISH')) {
              med = 'English Medium';
            } else if (cat === 'HS' || sName.startsWith('ZPHS') || sName.startsWith('GHS')) {
              med = 'Telugu & English';
            } else {
              med = 'Telugu Medium';
            }

            let displayType = 'MPP/ZPP';
            if (mgmt === 'GOVT' || sName.startsWith('GOVT') || sName.startsWith('GHS')) {
              displayType = cat === 'PS' ? 'Government Primary' : 'Government High School';
            } else if (sName.startsWith('ZPHS')) {
              displayType = 'ZPHS (High School)';
            } else if (sName.startsWith('MPPS')) {
              displayType = 'MPPS (Primary)';
            } else if (sName.startsWith('MPUPS')) {
              displayType = 'MPUPS (Upper Primary)';
            }

            const key = mandal + '___' + sName;
            if (!schoolMap.has(key)) {
              schoolMap.set(key, {
                name: sName,
                mandal: mandal,
                diseCode: dise,
                category: cat || 'HS',
                management: mgmt === 'LB' ? 'MPP/ZPP' : (mgmt === 'GOVT' ? 'GOVT HS & JR' : mgmt),
                managementCode: mgmt === 'LB' ? 33 : (mgmt === 'GOVT' ? 10 : 33),
                stage: cat === 'PS' ? '1-PS (1st-5th)' : (cat === 'UPS' ? '2-UPS (6th-8th)' : '7- HS (8th-10th)'),
                medium: med,
                displayType: displayType,
                teachersCount: 0,
                studentsCount: 0
              });
            }
            schoolMap.get(key).teachersCount++;
          }
        });
      }

      // Add special institutions from Sheet 2 for each mandal
      INITIAL_MANDAL_STRENGTH.forEach(m => {
        const mName = m.mandal;
        const specials = [
          { key: 'KGBV', name: `KGBV ${mName}`, code: 14, stage: '5- 6th to Inter', medium: 'English Medium', displayType: 'KGBV Residential' },
          { key: 'TGMS', name: `TS MODEL SCHOOL (TGMS) ${mName}`, code: 62, stage: '5- 6th to Inter', medium: 'English Medium', displayType: 'TS Model School' },
          { key: 'TGREIE', name: `TGREIE ${mName}`, code: 12, stage: '3- 5th to Inter', medium: 'English Medium', displayType: 'Residential Welfare' },
          { key: 'TGWREIS', name: `TGWREIS ${mName}`, code: 24, stage: '3- 5th to Inter', medium: 'English Medium', displayType: 'Social Welfare Residential' },
          { key: 'TGREIS (G)', name: `TGREIS (G) ${mName}`, code: 27, stage: '3- 5th to Inter', medium: 'English Medium', displayType: 'Residential Welfare' },
          { key: 'TW ASHRAM HS', name: `TW ASHRAM HS ${mName}`, code: 29, stage: '6- PP3 to 10th', medium: 'Telugu Medium', displayType: 'Tribal Welfare Ashram' },
          { key: 'TWPS', name: `TWPS ${mName}`, code: 31, stage: '1-PS (1st-5th)', medium: 'Telugu Medium', displayType: 'Tribal Welfare Primary' },
          { key: 'AIDED', name: `AIDED HIGH SCHOOL ${mName}`, code: 35, stage: '7- HS (8th-10th)', medium: 'Telugu & English', displayType: 'Aided High School' },
          { key: 'PVT CBSE', name: `PVT CBSE SCHOOL ${mName}`, code: 39, stage: '6- PP3 to 10th', medium: 'English Medium', displayType: 'Private CBSE' },
          { key: 'URS JN', name: `URS JN SCHOOL ${mName}`, code: 63, stage: '6- PP3 to 10th', medium: 'English Medium', displayType: 'Residential' },
          { key: 'MJPTBC WREIS', name: `MJPTBC WREIS ${mName}`, code: 64, stage: '3- 5th to Inter', medium: 'English Medium', displayType: 'BC Welfare Residential' },
          { key: 'TGMRS', name: `TGMRS (MINORITY RESIDENTIAL) ${mName}`, code: 65, stage: '3- 5th to Inter', medium: 'English Medium', displayType: 'Minority Residential' }
        ];

        specials.forEach(sp => {
          if (m.managements && m.managements[sp.key] && m.managements[sp.key] > 0) {
            const skey = mName + '___' + sp.name;
            if (!schoolMap.has(skey)) {
              schoolMap.set(skey, {
                name: sp.name,
                mandal: mName,
                diseCode: '3619' + String(mName.charCodeAt(0)) + String(sp.code) + '01',
                category: sp.key,
                management: sp.key,
                managementCode: sp.code,
                stage: sp.stage,
                medium: sp.medium,
                displayType: sp.displayType,
                teachersCount: 10,
                studentsCount: m.managements[sp.key]
              });
            }
          }
        });
      });

      const schoolList = Array.from(schoolMap.values());

      // Distribute students among MPP/ZPP schools in each mandal
      INITIAL_MANDAL_STRENGTH.forEach(m => {
        const mName = m.mandal;
        const mppStudents = m.managements['MPP/ZPP'] || 0;
        if (mppStudents > 0) {
          const mppSchoolsInMandal = schoolList.filter(s => s.mandal === mName && s.managementCode === 33);
          const totalTeachersInMandal = mppSchoolsInMandal.reduce((sum, s) => sum + s.teachersCount, 0) || 1;
          let distributed = 0;
          mppSchoolsInMandal.forEach((s, idx) => {
            if (idx === mppSchoolsInMandal.length - 1) {
              s.studentsCount = mppStudents - distributed;
            } else {
              const share = Math.round((s.teachersCount / totalTeachersInMandal) * mppStudents);
              s.studentsCount = share;
              distributed += share;
            }
          });
        }
      });

      this.schoolsList = schoolList.sort((a, b) => a.name.localeCompare(b.name));
      console.log(`[SchoolStrengthService] Indexed ${this.schoolsList.length} schools across 12 mandals.`);
    } catch (err) {
      console.error('[SchoolStrengthService] Failed to index schools:', err);
      this.schoolsList = [];
    }
  }

  ensureInitialized() {
    try {
      let data = {};
      if (fs.existsSync(DB_FILE)) {
        data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      }
      let changed = false;
      if (!data.school_strength_district || !Array.isArray(data.school_strength_district) || data.school_strength_district.length === 0) {
        data.school_strength_district = JSON.parse(JSON.stringify(INITIAL_DISTRICT_STRENGTH));
        changed = true;
      }
      if (!data.school_strength_mandal || !Array.isArray(data.school_strength_mandal) || data.school_strength_mandal.length === 0) {
        data.school_strength_mandal = JSON.parse(JSON.stringify(INITIAL_MANDAL_STRENGTH));
        changed = true;
      }
      if (!data.school_strength_mandal_breakdown || typeof data.school_strength_mandal_breakdown !== 'object') {
        data.school_strength_mandal_breakdown = this.generateInitialMandalBreakdown(
          data.school_strength_district || INITIAL_DISTRICT_STRENGTH,
          data.school_strength_mandal || INITIAL_MANDAL_STRENGTH
        );
        changed = true;
      }
      if (changed) {
        fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
      }
    } catch (err) {
      console.error('[SchoolStrengthService] Initialization error:', err);
    }
  }

  generateInitialMandalBreakdown(districtRecords, mandalRecords) {
    const breakdown = {};
    const stageKeys = [
      '1-PS (1st-5th)',
      '2-UPS (6th-8th)',
      '3- 5th to Inter',
      '5- 6th to Inter',
      '6- PP3 to 10th',
      '7- HS (8th-10th)',
      '11- INTER'
    ];

    (mandalRecords || []).forEach(m => {
      const mName = m.mandal;
      const mSchools = (this.schoolsList || []).filter(sch => sch.mandal === mName);
      breakdown[mName] = (districtRecords || []).map(d => {
        const mgmtKey = d.managementName;
        const mgmtStudents = (m.managements && m.managements[mgmtKey]) || 0;
        const schCount = mSchools.filter(sch => sch.management === mgmtKey || sch.managementCode === d.code).length;

        const stages = {};
        stageKeys.forEach(st => stages[st] = 0);

        const dStages = d.stages || {};
        const activeStages = stageKeys.filter(st => (dStages[st] || 0) > 0);
        const dTotal = d.totalStudents || 1;

        if (mgmtStudents > 0 && activeStages.length > 0) {
          let distributed = 0;
          activeStages.forEach((st, idx) => {
            if (idx === activeStages.length - 1) {
              stages[st] = Math.max(0, mgmtStudents - distributed);
            } else {
              const ratio = (dStages[st] || 0) / dTotal;
              const count = Math.min(mgmtStudents - distributed, Math.round(ratio * mgmtStudents));
              stages[st] = count;
              distributed += count;
            }
          });
        }

        return {
          code: d.code,
          managementName: d.managementName,
          category: d.category,
          schoolsCount: schCount > 0 ? schCount : (mgmtStudents > 0 ? 1 : 0),
          stages,
          totalStudents: mgmtStudents
        };
      });
    });
    return breakdown;
  }

  readData() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const stat = fs.statSync(DB_FILE);
        if (this._dataCache && this._lastMtimeMs === stat.mtimeMs) {
          return this._dataCache;
        }
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const data = JSON.parse(raw);
        if (!data.school_strength_mandal_breakdown) {
          data.school_strength_mandal_breakdown = this.generateInitialMandalBreakdown(
            data.school_strength_district || INITIAL_DISTRICT_STRENGTH,
            data.school_strength_mandal || INITIAL_MANDAL_STRENGTH
          );
        }
        this._dataCache = data;
        this._lastMtimeMs = stat.mtimeMs;
        return data;
      }
    } catch (e) {
      console.error('[SchoolStrengthService] Read error:', e);
    }
    return {
      school_strength_district: INITIAL_DISTRICT_STRENGTH,
      school_strength_mandal: INITIAL_MANDAL_STRENGTH,
      school_strength_mandal_breakdown: this.generateInitialMandalBreakdown(INITIAL_DISTRICT_STRENGTH, INITIAL_MANDAL_STRENGTH)
    };
  }

  saveData(partial) {
    try {
      const data = this.readData();
      Object.assign(data, partial);
      const tempPath = `${DB_FILE}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tempPath, DB_FILE);
      this._dataCache = data;
      try { this._lastMtimeMs = fs.statSync(DB_FILE).mtimeMs; } catch (_) {}
      return true;
    } catch (err) {
      console.error('[SchoolStrengthService] Save error:', err);
      try {
        const data = this.readData();
        Object.assign(data, partial);
        fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
        this._dataCache = data;
        try { this._lastMtimeMs = fs.statSync(DB_FILE).mtimeMs; } catch (_) {}
        return true;
      } catch (e2) {
        return false;
      }
    }
  }

  async syncFromMongo() {
    try {
      const mongo = require('../mongo');
      if (!mongo.isMongoConnected()) return;
      const remote = await mongo.loadSchoolStrengthFromMongo();
      if (!remote) return;

      const local = this.readData();
      let localChanged = false;

      if (Array.isArray(remote.school_strength_district) && remote.school_strength_district.length >= 16) {
        const localMap = new Map((local.school_strength_district || []).map(d => [Number(d.code), d]));
        remote.school_strength_district.forEach(rd => {
          const ld = localMap.get(Number(rd.code));
          if (!ld || (rd.updatedAt && (!ld.updatedAt || rd.updatedAt > ld.updatedAt))) {
            localMap.set(Number(rd.code), rd);
            localChanged = true;
          }
        });
        if (localChanged) {
          local.school_strength_district = Array.from(localMap.values()).sort((a, b) => Number(a.code) - Number(b.code));
        }
      }

      if (Array.isArray(remote.school_strength_mandal) && remote.school_strength_mandal.length >= 12) {
        const localMap = new Map((local.school_strength_mandal || []).map(m => [m.mandal, m]));
        let mandalChanged = false;
        remote.school_strength_mandal.forEach(rm => {
          const lm = localMap.get(rm.mandal);
          if (!lm || (rm.updatedAt && (!lm.updatedAt || rm.updatedAt > lm.updatedAt))) {
            localMap.set(rm.mandal, rm);
            mandalChanged = true;
          }
        });
        if (mandalChanged) {
          local.school_strength_mandal = Array.from(localMap.values());
          localChanged = true;
        }
      }

      if (remote.school_strength_mandal_breakdown && Object.keys(remote.school_strength_mandal_breakdown).length >= 12) {
        if (!local.school_strength_mandal_breakdown) local.school_strength_mandal_breakdown = {};
        Object.entries(remote.school_strength_mandal_breakdown).forEach(([mandalKey, records]) => {
          if (Array.isArray(records) && records.length > 0) {
            const localRecs = local.school_strength_mandal_breakdown[mandalKey];
            const remoteHasUpdated = records.some(r => r && r.updatedAt);
            const localLatest = Array.isArray(localRecs) ? localRecs.reduce((max, r) => (r && r.updatedAt && r.updatedAt > max ? r.updatedAt : max), '') : '';
            const remoteLatest = records.reduce((max, r) => (r && r.updatedAt && r.updatedAt > max ? r.updatedAt : max), '');
            if (!localRecs || (remoteHasUpdated && (!localLatest || remoteLatest > localLatest))) {
              local.school_strength_mandal_breakdown[mandalKey] = records;
              localChanged = true;
            }
          }
        });
      }

      if (localChanged) {
        this.saveData({
          school_strength_district: local.school_strength_district,
          school_strength_mandal: local.school_strength_mandal,
          school_strength_mandal_breakdown: local.school_strength_mandal_breakdown
        });
        console.log('[MongoDB] Synchronized school strength records from MongoDB Atlas.');
      }
    } catch (err) {
      console.warn('[MongoDB] School strength sync error:', err.message);
    }
  }

  /**
   * Main query engine with strict RBAC enforcement
   * @param {Object} query - { mandal, management, stage }
   * @param {Object} user - Authenticated user object { id, role, mandal, ... }
   */
  getDashboardData(query = {}, user) {
    if (!user) {
      return {
        success: false,
        status: 401,
        message: "Authentication required. Active login session required to access school strength records."
      };
    }

    const role = (user.role || '').toUpperCase();
    const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
    const isMeo = (role === 'MEO');

    if (!isDeoOrApo && !isMeo) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: School strength records are strictly restricted to authenticated DEO, APO, and authorized MEO officers."
      };
    }

    const rawData = this.readData();
    const districtRecords = rawData.school_strength_district || INITIAL_DISTRICT_STRENGTH;
    let mandalRecords = rawData.school_strength_mandal || INITIAL_MANDAL_STRENGTH;

    // Strict Backend RBAC: MEO can ONLY view data belonging to their assigned mandal through their login
    const userMandal = normalizeMandalKey(user.mandal);
    const reqMandal = (query.mandal && query.mandal.trim().toUpperCase() !== 'ALL') ? normalizeMandalKey(query.mandal) : null;
    if (isMeo) {
      if (!userMandal) {
        return {
          success: false,
          status: 403,
          message: "Access Denied: MEO user has no assigned mandal. Please contact District Educational Officer."
        };
      }
      if (reqMandal && reqMandal !== userMandal) {
        return {
          success: false,
          status: 403,
          message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from viewing or accessing records for ${query.mandal}.`
        };
      }
      mandalRecords = mandalRecords.filter(m => normalizeMandalKey(m.mandal) === userMandal);
    }

    // Filter by requested mandal if provided and allowed
    let activeMandal = isMeo ? userMandal : reqMandal;

    // Filter schools for this mandal
    const allSchools = this.schoolsList || [];
    let availableSchools = activeMandal
      ? allSchools.filter(s => s.mandal.toUpperCase() === activeMandal.toUpperCase())
      : allSchools;

    // Filter by requested school if provided and compatible
    let activeSchool = null;
    let selectedSchoolObj = null;
    if (query.school && query.school.trim().toUpperCase() !== 'ALL') {
      const targetSchoolName = query.school.trim().toUpperCase();
      const match = availableSchools.find(s => s.name.toUpperCase() === targetSchoolName);
      if (match) {
        activeSchool = match.name;
        selectedSchoolObj = match;
        // If no mandal was explicitly chosen, auto-focus school's mandal
        if (!activeMandal) {
          activeMandal = match.mandal;
          availableSchools = allSchools.filter(s => s.mandal.toUpperCase() === match.mandal.toUpperCase());
        }
      }
    }

    // Determine Sheet 1 base records:
    // If MEO or active mandal is selected, Sheet 1 displays that mandal's authorized school-strength data!
    const mandalBreakdownMap = rawData.school_strength_mandal_breakdown || this.generateInitialMandalBreakdown(districtRecords, mandalRecords);
    let baseSheet1Records = (isMeo || (activeMandal && activeMandal !== 'ALL'))
      ? (mandalBreakdownMap[activeMandal] || districtRecords)
      : districtRecords;

    // Filter Sheet 1 records by management if requested
    let filteredDistrict = baseSheet1Records;
    if (query.management && query.management.trim().toUpperCase() !== 'ALL') {
      const targetMgmt = query.management.trim().toUpperCase();
      filteredDistrict = filteredDistrict.filter(d => d.managementName.trim().toUpperCase() === targetMgmt || String(d.code) === targetMgmt);
    }

    // Filter Sheet 1 records by stage if requested
    if (query.stage && query.stage.trim().toUpperCase() !== 'ALL') {
      const targetStage = query.stage.trim();
      filteredDistrict = filteredDistrict.filter(d => (d.stages && (d.stages[targetStage] || 0) > 0));
    }

    // Filter mandal records by active mandal
    let displayMandalRecords = mandalRecords;
    if (activeMandal) {
      displayMandalRecords = mandalRecords.filter(m => m.mandal.trim().toUpperCase() === activeMandal);
    }

    // If management filter is applied, adjust mandal records view
    if (query.management && query.management.trim().toUpperCase() !== 'ALL') {
      const targetMgmt = query.management.trim().toUpperCase();
      displayMandalRecords = displayMandalRecords.map(m => {
        const mgmtStrength = m.managements[targetMgmt] || 0;
        return {
          mandal: m.mandal,
          managements: mgmtStrength > 0 ? { [targetMgmt]: mgmtStrength } : {},
          totalStudents: mgmtStrength
        };
      }).filter(m => m.totalStudents > 0);
    }

    // Base Totals (Mandal-specific when viewing mandal, District-wide otherwise)
    const districtTotalSchools = baseSheet1Records.reduce((sum, d) => sum + (Number(d.schoolsCount) || 0), 0);
    const districtTotalStudents = baseSheet1Records.reduce((sum, d) => sum + (Number(d.totalStudents) || 0), 0);

    // Dynamic Filtered Totals for summary cards
    const filteredSchools = filteredDistrict.reduce((sum, d) => sum + (Number(d.schoolsCount) || 0), 0);
    const filteredStudents = filteredDistrict.reduce((sum, d) => sum + (Number(d.totalStudents) || 0), 0);
    let mandalTotalStudents = displayMandalRecords.reduce((sum, m) => sum + (Number(m.totalStudents) || 0), 0);

    // Category Breakdowns (Government vs Private vs Residential/Welfare) for Summary Cards
    const categorySummary = {
      governmentStudents: 0,
      governmentSchools: 0,
      privateStudents: 0,
      privateSchools: 0,
      residentialWelfareStudents: 0,
      residentialWelfareSchools: 0
    };

    filteredDistrict.forEach(d => {
      const cat = (d.category || '').toLowerCase();
      const stdCount = Number(d.totalStudents) || 0;
      const schCount = Number(d.schoolsCount) || 0;
      if (cat.includes('private')) {
        categorySummary.privateStudents += stdCount;
        categorySummary.privateSchools += schCount;
      } else if (cat.includes('residential') || cat.includes('welfare')) {
        categorySummary.residentialWelfareStudents += stdCount;
        categorySummary.residentialWelfareSchools += schCount;
      } else {
        categorySummary.governmentStudents += stdCount;
        categorySummary.governmentSchools += schCount;
      }
    });

    // 16 Management Category definitions
    const MGMT_DEFINITIONS = [
      { key: "GOVT HS & JR", code: 10, defaultSchools: 8, group: "Govt" },
      { key: "GOVT PS DNTPS", code: 11, defaultSchools: 2, group: "Govt" },
      { key: "TGREIE", code: 12, defaultSchools: 1, group: "Welfare" },
      { key: "KGBV", code: 14, defaultSchools: 12, group: "Welfare" },
      { key: "TGWREIS", code: 24, defaultSchools: 5, group: "Welfare" },
      { key: "TGREIS (G)", code: 27, defaultSchools: 1, group: "Welfare" },
      { key: "TW ASHRAM HS", code: 29, defaultSchools: 4, group: "Welfare" },
      { key: "TWPS", code: 31, defaultSchools: 1, group: "Welfare" },
      { key: "MPP/ZPP", code: 33, defaultSchools: 434, group: "Govt" },
      { key: "AIDED", code: 35, defaultSchools: 6, group: "Govt" },
      { key: "PVT", code: 38, defaultSchools: 101, group: "Pvt" },
      { key: "PVT CBSE", code: 39, defaultSchools: 4, group: "Pvt" },
      { key: "TGMS", code: 62, defaultSchools: 8, group: "Welfare" },
      { key: "URS JN", code: 63, defaultSchools: 1, group: "Welfare" },
      { key: "MJPTBC WREIS", code: 64, defaultSchools: 3, group: "Welfare" },
      { key: "TGMRS", code: 65, defaultSchools: 2, group: "Welfare" }
    ];

    // DYNAMIC CATEGORY CARDS & STAGE ENROLLMENT CARDS
    let dynamicCategoryCards = [];
    let dynamicStageSummary = {
      "1-PS (1st-5th)": 0,
      "2-UPS (6th-8th)": 0,
      "3- 5th to Inter": 0,
      "5- 6th to Inter": 0,
      "6- PP3 to 10th": 0,
      "7- HS (8th-10th)": 0,
      "11- INTER": 0
    };
    let activeDenominator = districtTotalStudents; // 74,657
    let activeScope = 'District';

    if (selectedSchoolObj) {
      // SCENARIO C / B: Specific School is selected
      activeScope = selectedSchoolObj.name;
      activeDenominator = selectedSchoolObj.studentsCount || 0;
      const sTotal = selectedSchoolObj.studentsCount || 0;

      dynamicCategoryCards = MGMT_DEFINITIONS.map(mDef => {
        const isMatch = mDef.code === selectedSchoolObj.managementCode;
        const count = isMatch ? sTotal : 0;
        const schoolsCount = isMatch ? 1 : 0;
        const pct = (activeDenominator > 0 && isMatch) ? '100.0' : '0.0';
        return {
          code: mDef.code,
          name: mDef.key,
          group: mDef.group,
          count: count,
          schools: schoolsCount,
          percentage: pct,
          districtPercentage: count > 0 ? ((count / districtTotalStudents) * 100).toFixed(1) : '0.0'
        };
      });

      if (selectedSchoolObj.stage && dynamicStageSummary[selectedSchoolObj.stage] !== undefined) {
        dynamicStageSummary[selectedSchoolObj.stage] = sTotal;
      } else {
        dynamicStageSummary['7- HS (8th-10th)'] = sTotal;
      }

    } else if (activeMandal) {
      // SCENARIO A: Specific Mandal is selected (School === 'ALL')
      activeScope = activeMandal;
      const mandalRow = mandalRecords.find(m => m.mandal.toUpperCase() === activeMandal.toUpperCase());
      const mTotal = mandalRow ? mandalRow.totalStudents : 0;
      activeDenominator = mTotal;

      const schoolsInThisMandal = availableSchools;
      dynamicCategoryCards = MGMT_DEFINITIONS.map(mDef => {
        const count = mandalRow && mandalRow.managements ? (mandalRow.managements[mDef.key] || 0) : 0;
        const schCount = schoolsInThisMandal.filter(s => s.managementCode === mDef.code).length || (count > 0 ? 1 : 0);
        const pct = mTotal > 0 ? ((count / mTotal) * 100).toFixed(1) : '0.0';
        return {
          code: mDef.code,
          name: mDef.key,
          group: mDef.group,
          count: count,
          schools: schCount,
          percentage: pct,
          districtPercentage: count > 0 ? ((count / districtTotalStudents) * 100).toFixed(1) : '0.0'
        };
      });

      // Calculate stage breakdown dynamically for this mandal
      MGMT_DEFINITIONS.forEach(mDef => {
        const count = mandalRow && mandalRow.managements ? (mandalRow.managements[mDef.key] || 0) : 0;
        if (count > 0) {
          const dRec = districtRecords.find(d => d.code === mDef.code);
          if (dRec && dRec.totalStudents > 0) {
            Object.keys(dynamicStageSummary).forEach(stg => {
              const ratio = (dRec.stages[stg] || 0) / dRec.totalStudents;
              dynamicStageSummary[stg] += Math.round(count * ratio);
            });
          }
        }
      });

      // Ensure stage sum matches exact mandal total
      const stageSum = Object.values(dynamicStageSummary).reduce((a, b) => a + b, 0);
      const diff = mTotal - stageSum;
      if (diff !== 0 && mTotal > 0) {
        let maxKey = Object.keys(dynamicStageSummary)[0];
        Object.keys(dynamicStageSummary).forEach(k => {
          if (dynamicStageSummary[k] > dynamicStageSummary[maxKey]) maxKey = k;
        });
        dynamicStageSummary[maxKey] += diff;
      }

    } else {
      // SCENARIO D: District-Wide View (ALL / Reset)
      activeScope = 'District';
      activeDenominator = districtTotalStudents; // 74,657

      dynamicCategoryCards = MGMT_DEFINITIONS.map(mDef => {
        const dRec = districtRecords.find(d => d.code === mDef.code);
        const count = dRec ? dRec.totalStudents : 0;
        const schCount = dRec ? dRec.schoolsCount : mDef.defaultSchools;
        const pct = districtTotalStudents > 0 ? ((count / districtTotalStudents) * 100).toFixed(1) : '0.0';
        return {
          code: mDef.code,
          name: mDef.key,
          group: mDef.group,
          count: count,
          schools: schCount,
          percentage: pct,
          districtPercentage: pct
        };
      });

      dynamicStageSummary = {
        "1-PS (1st-5th)": 10173,
        "2-UPS (6th-8th)": 6428,
        "3- 5th to Inter": 9055,
        "5- 6th to Inter": 7328,
        "6- PP3 to 10th": 28142,
        "7- HS (8th-10th)": 9777,
        "11- INTER": 3754
      };
    }

    // Available Filter Options
    const allMandalsList = (rawData.school_strength_mandal || INITIAL_MANDAL_STRENGTH).map(m => m.mandal);
    const availableMandals = isMeo ? [userMandal] : allMandalsList;
    const availableManagements = districtRecords.map(d => ({
      code: d.code,
      name: d.managementName,
      category: d.category
    }));
    const availableStages = Object.keys(dynamicStageSummary);

    return {
      success: true,
      userRole: role,
      userMandal: user.mandal || null,
      isRestrictedToMandal: isMeo,
      permissions: {
        canViewAllMandals: isDeoOrApo,
        canEditAllMandals: isDeoOrApo,
        canEditAssignedMandal: isDeoOrApo || isMeo,
        canEditDistrictParticulars: isDeoOrApo || isMeo
      },
      summary: {
        districtTotalSchools,
        districtTotalStudents,
        filteredSchools,
        filteredStudents,
        mandalTotalStudents,
        categorySummary,
        stageSummary: dynamicStageSummary,
        categoryCards: dynamicCategoryCards,
        activeDenominator,
        scope: activeScope
      },
      filterOptions: {
        mandals: availableMandals,
        schools: (isMeo ? availableSchools : ((query.mandal && query.mandal.trim().toUpperCase() !== 'ALL') ? availableSchools : allSchools)).map(s => ({
          name: s.name,
          mandal: s.mandal,
          diseCode: s.diseCode,
          category: s.category,
          management: s.management,
          managementCode: s.managementCode,
          stage: s.stage,
          medium: s.medium || 'Telugu Medium',
          displayType: s.displayType || s.management,
          teachersCount: s.teachersCount || 0,
          studentsCount: s.studentsCount || 0
        })),
        managements: availableManagements,
        stages: availableStages
      },
      appliedFilters: {
        mandal: activeMandal || 'ALL',
        school: activeSchool || 'ALL',
        management: query.management || 'ALL',
        stage: query.stage || 'ALL'
      },
      tables: {
        districtStrength: filteredDistrict,
        mandalStrength: displayMandalRecords
      },
      dataNote: "District sheet provides exact Management × Class/Stage distribution. Mandal-wise sheet provides exact Mandal × Management strength. Stage breakdown and school cards update dynamically with Mandal and School selections."
    };
  }

  /**
   * Update Mandal data with strict RBAC enforcement
   * DEO & APO: Can update any mandal
   * MEO: Can ONLY update their assigned mandal
   */
  updateMandalData(targetMandal, managementsUpdates, user) {
    if (!user) {
      return { success: false, status: 401, message: "Authentication required. Active login session required." };
    }

    const role = (user.role || '').toUpperCase();
    const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
    const isMeo = (role === 'MEO');

    if (!isDeoOrApo && !isMeo) {
      return { success: false, status: 403, message: "Access Denied: You do not have permission to edit school strength data." };
    }

    const target = (targetMandal || '').trim().toUpperCase();
    const userMandal = (user.mandal || '').trim().toUpperCase();

    // Strict backend enforcement: MEO can NEVER edit another mandal
    if (isMeo) {
      if (!userMandal) {
        return { success: false, status: 403, message: "Access Denied: MEO user has no assigned mandal." };
      }
      if (target !== userMandal) {
        return {
          success: false,
          status: 403,
          message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from modifying records for ${target}.`
        };
      }
    }

    const data = this.readData();
    const mandalList = data.school_strength_mandal || JSON.parse(JSON.stringify(INITIAL_MANDAL_STRENGTH));
    const mandalIndex = mandalList.findIndex(m => m.mandal.trim().toUpperCase() === target);

    if (mandalIndex === -1) {
      return { success: false, status: 404, message: `Mandal '${target}' not found in official records.` };
    }

    // Apply updates
    const currentMandal = mandalList[mandalIndex];
    if (!currentMandal.managements) currentMandal.managements = {};

    Object.keys(managementsUpdates).forEach(mgmtKey => {
      const val = Number(managementsUpdates[mgmtKey]);
      if (!isNaN(val) && val >= 0) {
        currentMandal.managements[mgmtKey] = val;
      }
    });

    // Recalculate total students for this mandal
    currentMandal.totalStudents = Object.values(currentMandal.managements).reduce((s, v) => s + (Number(v) || 0), 0);
    currentMandal.updatedAt = new Date().toISOString();
    mandalList[mandalIndex] = currentMandal;

    this.saveData({ school_strength_mandal: mandalList });

    // Sync to MongoDB Atlas if connected
    try {
      const mongo = require('../mongo');
      if (mongo.isMongoConnected()) {
        mongo.syncSchoolStrengthToMongo({ mandalRecord: currentMandal });
      }
    } catch (e) {}

    return {
      success: true,
      status: 200,
      message: `✓ Successfully updated strength particulars for Mandal ${target}.`,
      updatedMandal: currentMandal
    };
  }

  /**
   * Update Sheet 1 Management Particulars
   * MEO: Can view and edit ONLY their assigned mandal's data (saved permanently to database)
   * DEO & APO: Can edit any mandal or district-wide particulars
   */
  updateDistrictData(managementCode, updates, user, targetMandal = null) {
    if (!user) {
      return { success: false, status: 401, message: "Authentication required. Active login session required." };
    }

    const role = (user.role || '').toUpperCase();
    const isDeoOrApo = (role === 'DEO' || role === 'APO' || role === 'OFFICER');
    const isMeo = (role === 'MEO');

    if (!isDeoOrApo && !isMeo) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: You do not have permission to edit school strength data."
      };
    }

    const userMandal = (user.mandal || '').trim().toUpperCase();
    const resolvedMandal = (targetMandal || (isMeo ? userMandal : '')).trim().toUpperCase();

    // Strict backend enforcement: MEO can ONLY update their assigned mandal
    if (isMeo) {
      if (!userMandal) {
        return { success: false, status: 403, message: "Access Denied: MEO user has no assigned mandal." };
      }
      if (resolvedMandal && resolvedMandal !== userMandal) {
        return {
          success: false,
          status: 403,
          message: `Access Denied: As MEO of ${userMandal}, you are strictly prohibited from modifying records for ${resolvedMandal}.`
        };
      }
    }

    const codeNum = Number(managementCode);
    const data = this.readData();
    if (!data.school_strength_mandal_breakdown) {
      data.school_strength_mandal_breakdown = this.generateInitialMandalBreakdown(
        data.school_strength_district || INITIAL_DISTRICT_STRENGTH,
        data.school_strength_mandal || INITIAL_MANDAL_STRENGTH
      );
    }

    // CASE 1: Updating mandal-specific Sheet 1 particulars (for MEO or when DEO specifies targetMandal)
    if (isMeo || (resolvedMandal && resolvedMandal !== 'ALL')) {
      const mandalKey = isMeo ? userMandal : resolvedMandal;
      const mandalBreakdown = data.school_strength_mandal_breakdown[mandalKey];
      if (!mandalBreakdown) {
        return { success: false, status: 404, message: `Mandal '${mandalKey}' breakdown not found in database.` };
      }

      const index = mandalBreakdown.findIndex(d => Number(d.code) === codeNum);
      if (index === -1) {
        return { success: false, status: 404, message: `Management Code ${managementCode} not found in Mandal ${mandalKey}.` };
      }

      const currentItem = mandalBreakdown[index];
      if (updates.schoolsCount !== undefined) {
        const sc = Number(updates.schoolsCount);
        if (!isNaN(sc) && sc >= 0) currentItem.schoolsCount = sc;
      }

      if (updates.stages && typeof updates.stages === 'object') {
        if (!currentItem.stages) currentItem.stages = {};
        Object.keys(updates.stages).forEach(stageKey => {
          const sv = Number(updates.stages[stageKey]);
          if (!isNaN(sv) && sv >= 0) {
            currentItem.stages[stageKey] = sv;
          }
        });
        currentItem.totalStudents = Object.values(currentItem.stages).reduce((s, v) => s + (Number(v) || 0), 0);
      }

      currentItem.updatedAt = new Date().toISOString();
      mandalBreakdown[index] = currentItem;
      data.school_strength_mandal_breakdown[mandalKey] = mandalBreakdown;

      // Sync Sheet 2 (school_strength_mandal) for this mandal:
      const mandalList = data.school_strength_mandal || JSON.parse(JSON.stringify(INITIAL_MANDAL_STRENGTH));
      const mIdx = mandalList.findIndex(m => m.mandal.trim().toUpperCase() === mandalKey);
      if (mIdx !== -1) {
        if (!mandalList[mIdx].managements) mandalList[mIdx].managements = {};
        mandalList[mIdx].managements[currentItem.managementName] = currentItem.totalStudents;
        mandalList[mIdx].totalStudents = Object.values(mandalList[mIdx].managements).reduce((s, v) => s + (Number(v) || 0), 0);
        mandalList[mIdx].updatedAt = currentItem.updatedAt;
        data.school_strength_mandal = mandalList;
      }

      // Sync district consolidation (sum of all mandals for this management):
      const districtList = data.school_strength_district || JSON.parse(JSON.stringify(INITIAL_DISTRICT_STRENGTH));
      const dIdx = districtList.findIndex(d => Number(d.code) === codeNum);
      if (dIdx !== -1) {
        let sumSchools = 0;
        let sumStudents = 0;
        const sumStages = {};
        Object.keys(districtList[dIdx].stages || {}).forEach(k => sumStages[k] = 0);

        Object.keys(data.school_strength_mandal_breakdown).forEach(mName => {
          const mRec = (data.school_strength_mandal_breakdown[mName] || []).find(r => Number(r.code) === codeNum);
          if (mRec) {
            sumSchools += (Number(mRec.schoolsCount) || 0);
            sumStudents += (Number(mRec.totalStudents) || 0);
            Object.keys(mRec.stages || {}).forEach(k => {
              sumStages[k] = (sumStages[k] || 0) + (Number(mRec.stages[k]) || 0);
            });
          }
        });

        districtList[dIdx].schoolsCount = sumSchools;
        districtList[dIdx].stages = sumStages;
        districtList[dIdx].totalStudents = sumStudents;
        districtList[dIdx].updatedAt = currentItem.updatedAt;
        data.school_strength_district = districtList;
      }

      this.saveData(data);

      try {
        const mongo = require('../mongo');
        if (mongo.isMongoConnected()) {
          mongo.syncSchoolStrengthToMongo({
            districtRecord: dIdx !== -1 ? data.school_strength_district[dIdx] : null,
            mandalRecord: mIdx !== -1 ? data.school_strength_mandal[mIdx] : null,
            breakdownMandal: mandalKey,
            breakdownRecords: mandalBreakdown
          });
        }
      } catch (e) {}

      return {
        success: true,
        status: 200,
        message: `✓ Successfully updated particulars for Management Code ${managementCode} (${currentItem.managementName}) in Mandal ${mandalKey}.`,
        updatedItem: currentItem
      };
    }

    // CASE 2: DEO updating district-level particulars directly without specifying a mandal
    if (!isDeoOrApo) {
      return {
        success: false,
        status: 403,
        message: "Access Denied: District-wide benchmark editing is strictly restricted to authenticated DEO and APO officers."
      };
    }

    const districtList = data.school_strength_district || JSON.parse(JSON.stringify(INITIAL_DISTRICT_STRENGTH));
    const index = districtList.findIndex(d => Number(d.code) === codeNum);
    if (index === -1) {
      return { success: false, status: 404, message: `Management Code ${managementCode} not found in district particulars.` };
    }

    const currentItem = districtList[index];
    if (updates.schoolsCount !== undefined) {
      const sc = Number(updates.schoolsCount);
      if (!isNaN(sc) && sc >= 0) currentItem.schoolsCount = sc;
    }
    if (updates.stages && typeof updates.stages === 'object') {
      if (!currentItem.stages) currentItem.stages = {};
      Object.keys(updates.stages).forEach(stageKey => {
        const sv = Number(updates.stages[stageKey]);
        if (!isNaN(sv) && sv >= 0) {
          currentItem.stages[stageKey] = sv;
        }
      });
      currentItem.totalStudents = Object.values(currentItem.stages).reduce((s, v) => s + (Number(v) || 0), 0);
    }
    currentItem.updatedAt = new Date().toISOString();
    districtList[index] = currentItem;
    data.school_strength_district = districtList;
    this.saveData(data);

    try {
      const mongo = require('../mongo');
      if (mongo.isMongoConnected()) {
        mongo.syncSchoolStrengthToMongo({ districtRecord: currentItem });
      }
    } catch (e) {}

    return {
      success: true,
      status: 200,
      message: `✓ Successfully updated district particulars for Management Code ${managementCode} (${currentItem.managementName}).`,
      updatedItem: currentItem
    };
  }

    /**
     * Search schools for "Find a School" public portal feature
     * Dynamically filters by mandal and school type
     * Returns only: name, location, mandal, medium, category/type (never student count or totals)
     */
    searchSchools(mandalQuery, typeQuery) {
      this.ensureInitialized();
      const schools = this.schoolsList || [];
      let filtered = schools;

      const normMandal = (m) => {
        if (!m) return '';
        const str = m.toUpperCase().replace(/[^A-Z]/g, '');
        if (str.includes('DEVARUPP')) return 'DEVARUPPALA';
        if (str.includes('LINGALA')) return 'LINGALAGHANPUR';
        if (str.includes('GANPUR') || str.includes('GHANPUR')) return 'GHANPUR';
        if (str.includes('BACHANNAPET')) return 'BACHANNAPETA';
        if (str.includes('RAGHUNATHPALL')) return 'RAGHUNATHPALLE';
        if (str.includes('THARIGOPP') || str.includes('TARIGOPP')) return 'THARIGOPPULA';
        if (str.includes('ZAFFER') || str.includes('ZAFFAR')) return 'ZAFFERGADH';
        if (str.includes('PALAKURTH')) return 'PALAKURTHI';
        if (str.includes('KODAKANDL')) return 'KODAKANDLA';
        if (str.includes('NARMET')) return 'NARMETTA';
        if (str.includes('CHILPUR')) return 'CHILPUR';
        if (str.includes('JANGAON')) return 'JANGAON';
        return str;
      };

      // Filter by mandal if specified and not 'all'
      if (mandalQuery && mandalQuery.toLowerCase() !== 'all' && mandalQuery.trim() !== '') {
        const qNorm = normMandal(mandalQuery);
        filtered = filtered.filter(s => {
          const sNorm = normMandal(s.mandal);
          return sNorm === qNorm;
        });
      }

      // Filter by type if specified and not 'all'
      if (typeQuery && typeQuery.toLowerCase() !== 'all' && typeQuery.trim() !== '') {
        const q = typeQuery.trim().toLowerCase();
        filtered = filtered.filter(s => {
          const cat = (s.category || '').toLowerCase();
          const mgmt = (s.management || '').toLowerCase();
          const name = (s.name || '').toLowerCase();
          const code = String(s.managementCode || '');
          const dispType = (s.displayType || '').toLowerCase();

          // MPP / ZPP / Local Body / ZPHS / MPPS / MPUPS
          if (q.includes('mpp') || q.includes('zpp') || q === 'zphs' || q === 'lb' || q.includes('local body') || q === 'mpps' || q === 'mpups') {
            return code === '33' || mgmt.includes('mpp') || mgmt.includes('zpp') || name.startsWith('zphs') || name.startsWith('mpps') || name.startsWith('mpups') || dispType.includes('mpp') || dispType.includes('zpp') || dispType.includes('zphs');
          }

          // Government / Govt High School / Govt PS
          if (q === 'government' || q === 'govt' || q.includes('government') || q === 'govt hs & jr' || q === 'govt ps' || q === '10' || q === '11') {
            return code === '10' || code === '11' || mgmt.includes('govt') || name.startsWith('govt') || name.startsWith('ghs') || dispType.includes('govt');
          }

          // KGBV Residential
          if (q.includes('kgbv') || q === '14') {
            return code === '14' || name.includes('kgbv') || cat.includes('kgbv') || mgmt.includes('kgbv') || dispType.includes('kgbv');
          }

          // TS Model School / TGMS
          if (q.includes('model') || q === 'tgms' || q === '62') {
            return code === '62' || name.includes('model school') || name.includes('tgms') || dispType.includes('model');
          }

          // Social Welfare / TGWREIS
          if (q.includes('social welfare') || q.includes('tgwreis')) {
            return ['24'].includes(code) || name.includes('tgwreis') || dispType.includes('social welfare');
          }

          // Residential (General / All Residential)
          if (q === 'residential' || q.includes('residential welfare') || q.includes('tgreis')) {
            return ['24', '27', '12', '14', '63', '64', '65'].includes(code) || name.includes('residential') || name.includes('tgwreis') || name.includes('tgreis') || name.includes('tgreie');
          }

          // Tribal Welfare / Ashram / TW
          if (q.includes('tribal') || q.includes('ashram') || q === 'tw' || q.includes('twps') || q === '29' || q === '31') {
            return ['29', '31'].includes(code) || name.includes('ashram') || name.includes('twps') || dispType.includes('tribal');
          }

          // BC Welfare / MJPTBC
          if (q.includes('bc welfare') || q.includes('mjptbc') || q === '64') {
            return code === '64' || name.includes('mjptbc') || dispType.includes('bc welfare');
          }

          // Minority Residential / TGMRS
          if (q.includes('minority') || q.includes('tgmrs') || q === '65') {
            return code === '65' || name.includes('tgmrs') || name.includes('minority') || dispType.includes('minority');
          }

          // Aided
          if (q.includes('aided') || q === '35') {
            return code === '35' || name.includes('aided') || mgmt.includes('aided') || dispType.includes('aided');
          }

          // Private / CBSE
          if (q.includes('private') || q.includes('pvt') || q.includes('cbse') || q === '38' || q === '39') {
            return code === '38' || code === '39' || name.includes('pvt') || name.includes('cbse') || dispType.includes('private');
          }

          // Generic fallback
          return cat.includes(q) || mgmt.includes(q) || name.includes(q) || dispType.includes(q);
        });
      }

      // Map to clean format: name, location, medium, category/type (NO student counts or totals)
      return filtered.map(s => {
        const loc = MANDAL_DISPLAY_NAMES[s.mandal] || MANDAL_DISPLAY_NAMES[normMandal(s.mandal)] || s.mandal;
        return {
          name: s.name,
          location: loc,
          mandal: loc,
          medium: s.medium || 'Telugu & English',
          category: s.displayType || (s.managementCode === 33 ? 'MPP/ZPP' : (s.managementCode === 10 ? 'Government' : s.management)),
          type: s.displayType || (s.managementCode === 33 ? 'MPP/ZPP' : (s.managementCode === 10 ? 'Government' : s.management))
        };
      });
    }
}

module.exports = new SchoolStrengthService();
