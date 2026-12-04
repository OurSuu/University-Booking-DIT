export interface Registration {
  id: number;
  job_id: number;
  shift_id: number;
  student_id: string;
  student_name: string;
  faculty: string;
  scholarship_name: string;
  transfer_note?: string;
  phone?: string;
  attended?: boolean;
  registered_date: string; // YYYY-MM-DD (วันที่กดลงทะเบียน สำหรับเช็คถอนชื่อภายในวันเดียวกัน)
  created_at: string;
}

export interface JobShift {
  id: number;
  job_id: number;
  label: string;             // เช่น "กะเช้า", "กะบ่าย", "ช่วงที่ 1"
  duty_name?: string;        // ชื่อหน้าที่ / ตำแหน่ง (ถ้ามี เช่น "ช่างภาพ", "ต้อนรับ")
  allowed_majors?: string[]; // รายชื่อสาขาที่เปิดรับเฉพาะ (ว่าง [] = เปิดรับทุกสาขาใน DIT)
  time_range: string;        // เช่น "09:00 - 12:00"
  hours: number;             // จำนวนชั่วโมงทุนที่ได้ เช่น 3
  capacity: number;          // จำนวนรับสูงสุด เช่น 5
  registrations: Registration[];
}

export type ScholarshipPolicy = 'all' | 'non_kys' | 'kys_only';

export interface JobAnnouncement {
  id: number;
  date: string;                     // YYYY-MM-DD
  title: string;                    // ชื่องาน
  description: string;              // รายละเอียดงาน
  teacher_name: string;             // ชื่ออาจารย์ผู้ประกาศ
  teacher_contact?: string;         // ช่องทางติดต่ออาจารย์ผู้ประกาศ (เช่น เบอร์โทร / Line / อีเมล)
  location: string;                 // สถานที่นัดหมาย/ทำงาน
  require_scholarship_name: boolean;// บังคับระบุชื่อทุนหรือไม่
  allow_kys: boolean;               // อนุญาตทุน กยศ. หรือไม่ (false = กยศ. ทำไม่ได้)
  scholarship_policy?: ScholarshipPolicy; // 'all' = รับทุกทุน, 'non_kys' = ไม่รับ กยศ., 'kys_only' = รับเฉพาะ กยศ.
  job_type?: 'internal' | 'external'; // 'internal' = ภายในคณะ, 'external' = ภายนอกคณะ
  shift_mode?: 'shifts' | 'roles';  // 'shifts' = แบ่งตามกะ/ช่วงเวลา, 'roles' = ไม่แบ่งกะ (เวลาเดียวทั้งงาน เลือกตามหน้าที่)
  allow_other_faculty?: boolean;    // อนุญาตให้นักศึกษาคณะอื่นลงทะเบียนได้หรือไม่
  require_nst_form?: boolean;       // แจ้งนักศึกษาให้นำใบ ศนท. มาให้อาจารย์เซ็น
  require_kys_form?: boolean;       // แจ้งนักศึกษาทุน กยศ. ให้นำเอกสารทุนมาส่งเซ็น
  auto_credit_hours?: boolean;      // แจ้งนักศึกษาว่าอาจารย์จะขึ้นชั่วโมงให้เลย
  created_at: string;
  shifts: JobShift[];
}

export function normalizeScholarshipPolicy(
  policy: unknown,
  allowKys: unknown
): ScholarshipPolicy {
  if (policy === 'all' || policy === 'non_kys' || policy === 'kys_only') {
    return policy;
  }
  return allowKys === false ? 'non_kys' : 'all';
}

export function getJobScholarshipPolicy(
  job: Pick<JobAnnouncement, 'allow_kys' | 'scholarship_policy'>
): ScholarshipPolicy {
  return normalizeScholarshipPolicy(job.scholarship_policy, job.allow_kys);
}

export interface GroupedJobShift {
  key: string;
  label: string;
  time_range: string;
  hours: number;
  totalCapacity: number;
  totalRegistrations: number;
  roles: JobShift[];
}

export function groupJobShifts(shifts: JobShift[]): GroupedJobShift[] {
  const groups: GroupedJobShift[] = [];
  const indexByKey = new Map<string, number>();

  for (const shift of shifts) {
    const key = `${shift.label.trim().toLowerCase()}||${shift.time_range.trim().toLowerCase()}||${Number(shift.hours)}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      const g = groups[existingIdx];
      g.totalCapacity += shift.capacity;
      g.totalRegistrations += shift.registrations.length;
      g.roles.push(shift);
    } else {
      indexByKey.set(key, groups.length);
      groups.push({
        key,
        label: shift.label.trim(),
        time_range: shift.time_range.trim(),
        hours: Number(shift.hours),
        totalCapacity: shift.capacity,
        totalRegistrations: shift.registrations.length,
        roles: [shift],
      });
    }
  }
  return groups;
}

export function getJobAnnouncedHours(job: Pick<JobAnnouncement, 'shifts'>): number {
  return groupJobShifts(job.shifts).reduce((sum, g) => sum + g.hours, 0);
}

export interface ShiftInput {
  id?: number;
  label: string;
  duty_name?: string;
  allowed_majors?: string[];
  time_range: string;
  hours: number;
  capacity: number;
}

export const PRESET_SHIFTS: Omit<ShiftInput, 'id'>[] = [
  { label: 'กะเช้า', duty_name: '', allowed_majors: [], time_range: '09:00 - 12:00', hours: 3, capacity: 5 },
  { label: 'กะบ่าย', duty_name: '', allowed_majors: [], time_range: '13:00 - 16:00', hours: 3, capacity: 5 },
  { label: 'กะเย็น', duty_name: '', allowed_majors: [], time_range: '16:30 - 19:30', hours: 3, capacity: 5 },
  { label: 'เต็มวัน', duty_name: '', allowed_majors: [], time_range: '09:00 - 17:00', hours: 8, capacity: 5 },
];

export const DIT_MAJORS = [
  'วิทยาการคอมพิวเตอร์',
  'นวัตกรรมดิจิทัลและปัญญาประดิษฐ์',
  'คอมพิวเตอร์เกมและอีสปอร์ต',
  'เทคโนโลยีสร้างสรรค์และสื่อสังคมออนไลน์',
  'การวางแผนการเงินด้วยเทคโนโลยีปัญญาประดิษฐ์',
] as const;

export type DitMajor = (typeof DIT_MAJORS)[number];

export const MAJOR_ALIAS_MAP: Record<string, string> = {
  cs: 'วิทยาการคอมพิวเตอร์',
  cge: 'คอมพิวเตอร์เกมและอีสปอร์ต',
  dai: 'นวัตกรรมดิจิทัลและปัญญาประดิษฐ์',
  smg: 'เทคโนโลยีสร้างสรรค์และสื่อสังคมออนไลน์',
  fin: 'การวางแผนการเงินด้วยเทคโนโลยีปัญญาประดิษฐ์',
};

export const MAJOR_SHORT_CODE_MAP: Record<string, string> = {
  'วิทยาการคอมพิวเตอร์': 'CS',
  'นวัตกรรมดิจิทัลและปัญญาประดิษฐ์': 'DAI',
  'คอมพิวเตอร์เกมและอีสปอร์ต': 'CGE',
  'เทคโนโลยีสร้างสรรค์และสื่อสังคมออนไลน์': 'SMG',
  'การวางแผนการเงินด้วยเทคโนโลยีปัญญาประดิษฐ์': 'FIN',
};

export function getMajorShortCode(major: string): string {
  const norm = normalizeMajorName(major);
  return MAJOR_SHORT_CODE_MAP[norm] || norm;
}

export function sanitizeAllowedMajors(majors?: unknown): string[] {
  if (!Array.isArray(majors)) return [];
  const validSet = new Set<string>(DIT_MAJORS as readonly string[]);
  const unique = new Set<string>();
  for (const item of majors) {
    const norm = normalizeMajorName(String(item || ''));
    if (validSet.has(norm)) {
      unique.add(norm);
    }
  }
  // If all DIT majors are selected, normalize to empty array (open to all)
  if (unique.size >= DIT_MAJORS.length) return [];
  return Array.from(unique);
}

export function parseTimeRangeMinutes(range: string): [number, number] | null {
  const clean = (range || '').trim();
  const match = clean.match(/(\d{1,2})[:.](\d{2})\s*[-–ถึง]\s*(\d{1,2})[:.](\d{2})/);
  if (!match) return null;
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = Number(match[3]) * 60 + Number(match[4]);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  return [start, end];
}

export function areTimeRangesOverlappingOrSame(rangeA: string, rangeB: string): boolean {
  const parsedA = parseTimeRangeMinutes(rangeA);
  const parsedB = parseTimeRangeMinutes(rangeB);
  if (parsedA && parsedB) {
    return parsedA[0] < parsedB[1] && parsedB[0] < parsedA[1];
  }
  const normA = (rangeA || '').replace(/\s+/g, '').toLowerCase();
  const normB = (rangeB || '').replace(/\s+/g, '').toLowerCase();
  return Boolean(normA) && normA === normB;
}

export function normalizeMajorName(majorOrAlias: string): string {
  const clean = (majorOrAlias || '').trim();
  const lower = clean.toLowerCase();
  if (MAJOR_ALIAS_MAP[lower]) {
    return MAJOR_ALIAS_MAP[lower];
  }
  return clean;
}

export const POPULAR_SCHOLARSHIPS = [
  'กยศ.',
  'ทุน 50%',
] as const;

export const POPULAR_FACULTIES = DIT_MAJORS;

export const DIT_FACULTY_LABEL = 'วิทยาลัยนวัตกรรมดิจิทัลเทคโนโลยี (DIT)';

export function isDitMajor(majorOrFaculty: string): boolean {
  const norm = normalizeMajorName(majorOrFaculty);
  return (DIT_MAJORS as readonly string[]).includes(norm);
}

export function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function parseDateUTC(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/**
 * คำนวณจำนวนวันก่อนถึงวันงานจริง
 * เช่น วันนี้ 2026-11-07, งานวันที่ 2026-11-09 -> คืนค่า 2 (ล่วงหน้า 2 วัน)
 */
export function getDaysUntilJob(jobDateStr: string, todayStr: string = getTodayStr()): number {
  const jobUtc = parseDateUTC(jobDateStr);
  const todayUtc = parseDateUTC(todayStr);
  return Math.round((jobUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

/**
 * ตรวจสอบว่าชื่อทุนที่กรอกเป็นทุน กยศ. หรือไม่
 */
export function isKysScholarship(scholarshipName: string): boolean {
  const normalized = scholarshipName.trim().toLowerCase().replace(/\s+/g, '');
  return (
    normalized.includes('กยศ') ||
    normalized.includes('กองทุนเงินให้กู้ยืม') ||
    normalized === 'kys'
  );
}

/**
 * ตรวจสอบสิทธิ์การยกเลิกงานของนักศึกษา:
 * - ยกเลิกได้ก่อนวันงานจริงอย่างน้อย 2 วัน (daysUntil >= 2)
 * - หากเหลือน้อยกว่า 2 วัน (เช่น เหลือ 1 วัน หรือวันงาน) จะยกเลิกไม่ได้
 *   ยกเว้นเพิ่งมากรอกชื่อในวันนั้น (registered_date === todayStr) สามารถถอนชื่อได้ภายในวันนั้นเลย
 */
export function checkCancelEligibility(
  jobDateStr: string,
  registeredDateStr: string,
  todayStr: string = getTodayStr()
): { canCancel: boolean; reason: string; isSameDayGrace: boolean } {
  const daysUntil = getDaysUntilJob(jobDateStr, todayStr);

  if (daysUntil < 0) {
    return {
      canCancel: false,
      reason: 'งานนี้ผ่านวันจัดกิจกรรมไปแล้ว ไม่สามารถยกเลิกได้',
      isSameDayGrace: false,
    };
  }

  if (daysUntil >= 2) {
    return {
      canCancel: true,
      reason: `สามารถยกเลิกได้ (เหลือเวลาอีก ${daysUntil} วันก่อนวันงาน)`,
      isSameDayGrace: false,
    };
  }

  // กรณีเหลือน้อยกว่า 2 วัน (เหลือ 1 วัน หรือวันงานจริง)
  const regDate = (registeredDateStr || '').slice(0, 10);
  if (regDate === todayStr) {
    return {
      canCancel: true,
      reason: 'คุณเพิ่งลงทะเบียนในวันนี้ สามารถถอนชื่อได้ภายในวันนี้เท่านั้น (ก่อนเที่ยงคืน)',
      isSameDayGrace: true,
    };
  }

  return {
    canCancel: false,
    reason: 'ไม่สามารถยกเลิกได้ (ต้องยกเลิกล่วงหน้าอย่างน้อย 2 วันก่อนวันงาน ยกเว้นเพิ่งลงทะเบียนในวันนี้)',
    isSameDayGrace: false,
  };
}

/**
 * Master Admin Key / รหัสผ่าน Master เริ่มต้น
 */
export const MASTER_ADMIN_PASSWORD_DEFAULT = 'xLD44eWe58&X2vPe';

/**
 * ตรวจสอบความถูกต้องของรหัสผ่านตามนโยบายความมั่นคงปลอดภัย:
 * - ความยาวอย่างน้อย 16 ตัวอักษร
 * - ประกอบด้วย:
 *   1. ตัวอักษรพิมพ์ใหญ่ (A-Z) อย่างน้อย 1 ตัว
 *   2. ตัวอักษรพิมพ์เล็ก (a-z) อย่างน้อย 1 ตัว
 *   3. ตัวเลข (0-9) อย่างน้อย 1 ตัว
 *   4. ตัวอักษรพิเศษ (เช่น @, !, _, >, &, %, #) อย่างน้อย 1 ตัว
 */
export function validatePasswordPolicy(password: string): { valid: boolean; error?: string } {
  const clean = (password || '').trim();
  if (clean.length < 16) {
    return { valid: false, error: 'รหัสผ่านต้องมีความยาวอย่างน้อย 16 ตัวอักษร' };
  }
  if (!/[A-Z]/.test(clean)) {
    return { valid: false, error: 'รหัสผ่านต้องประกอบด้วยตัวอักษรพิมพ์ใหญ่ (A-Z) อย่างน้อย 1 ตัว' };
  }
  if (!/[a-z]/.test(clean)) {
    return { valid: false, error: 'รหัสผ่านต้องประกอบด้วยตัวอักษรพิมพ์เล็ก (a-z) อย่างน้อย 1 ตัว' };
  }
  if (!/[0-9]/.test(clean)) {
    return { valid: false, error: 'รหัสผ่านต้องประกอบด้วยตัวเลข (0-9) อย่างน้อย 1 ตัว' };
  }
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(clean)) {
    return { valid: false, error: 'รหัสผ่านต้องประกอบด้วยตัวอักษรพิเศษอย่างน้อย 1 ตัว เช่น @, !, _, >, &' };
  }
  return { valid: true };
}

/**
 * สุ่มสร้างรหัสผ่านที่มีความปลอดภัยสูง 16 ตัวอักษรตามนโยบาย
 */
export function generateSecurePassword(length = 16): string {
  const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lowers = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const specials = '@!_>&%#=';
  const all = uppers + lowers + digits + specials;

  const passArr = [
    uppers[Math.floor(Math.random() * uppers.length)],
    uppers[Math.floor(Math.random() * uppers.length)],
    lowers[Math.floor(Math.random() * lowers.length)],
    lowers[Math.floor(Math.random() * lowers.length)],
    digits[Math.floor(Math.random() * digits.length)],
    digits[Math.floor(Math.random() * digits.length)],
    specials[Math.floor(Math.random() * specials.length)],
    specials[Math.floor(Math.random() * specials.length)],
  ];
  while (passArr.length < length) {
    passArr.push(all[Math.floor(Math.random() * all.length)]);
  }
  for (let i = passArr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [passArr[i], passArr[j]] = [passArr[j], passArr[i]];
  }
  return passArr.join('');
}
