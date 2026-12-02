'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  JobAnnouncement,
  JobShift,
  ScholarshipPolicy,
  DIT_MAJORS,
  normalizeMajorName,
  sanitizeAllowedMajors,
  getMajorShortCode,
  getJobScholarshipPolicy,
  groupJobShifts,
  getJobAnnouncedHours,
  getTodayStr,
  isKysScholarship,
} from '@/types';
import { ToastProvider, useToast } from '@/components/Toast';
import RechartsLineChart, {
  ChartDataPoint,
  MetricBreakdownNoteItem,
  MetricConfig,
} from '@/components/RechartsLineChart';
import PinManagementModal from '@/components/PinManagementModal';
import TeacherFilterBackupModal, {
  TeacherFilterItem,
} from '@/components/TeacherFilterBackupModal';
import LocationsModal, { LocationStatItem } from '@/components/LocationsModal';
import DashboardCalendar from '@/components/DashboardCalendar';
import DayDetailModal, { formatThaiDate } from '@/components/DayDetailModal';
import styles from './dashboard.module.css';

const THAI_MONTH_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const THAI_MONTH_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

type ViewMode = 'day' | 'month' | 'year';
type MetricType = 'announcedHours' | 'registrations' | 'jobs';
type ScopeFilter = 'all' | 'internal' | 'external';

function parseYearMonth(ym: string): { year: number; month: number } {
  const [yStr, mStr] = (ym || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  return { year: y, month: m };
}

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function shiftYearMonth(ym: string, deltaMonths: number): string {
  const { year, month } = parseYearMonth(ym);
  const d = new Date(year, month - 1 + deltaMonths, 1);
  return formatYearMonth(d.getFullYear(), d.getMonth() + 1);
}

function filterJobByMajor(
  job: JobAnnouncement,
  selectedMajor: string
): JobAnnouncement | null {
  if (!selectedMajor) return job;

  const matchingShifts: JobShift[] = [];
  for (const s of job.shifts) {
    const allowed = sanitizeAllowedMajors(s.allowed_majors);
    const matchingRegs = s.registrations.filter(
      (r) => normalizeMajorName(r.faculty) === selectedMajor
    );
    const isExplicitlyTargeted = allowed.includes(selectedMajor);

    if (matchingRegs.length > 0 || isExplicitlyTargeted) {
      matchingShifts.push({
        ...s,
        registrations: matchingRegs,
      });
    }
  }

  if (matchingShifts.length === 0) return null;
  return {
    ...job,
    shifts: matchingShifts,
  };
}

function buildChartPointData(
  label: string,
  fullDate: string,
  periodJobs: JobAnnouncement[],
  periodRegs: Array<{ jobPolicy: ScholarshipPolicy }>
): ChartDataPoint {
  const hoursBd = { all: 0, non_kys: 0, kys_only: 0 };
  const jobsBd = { all: 0, non_kys: 0, kys_only: 0 };
  const regsBd = { all: 0, non_kys: 0, kys_only: 0 };

  let totalHours = 0;
  for (const j of periodJobs) {
    const h = getJobAnnouncedHours(j);
    const p = getJobScholarshipPolicy(j);
    totalHours += h;
    hoursBd[p] += h;
    jobsBd[p] += 1;
  }

  for (const r of periodRegs) {
    regsBd[r.jobPolicy] += 1;
  }

  return {
    label,
    fullDate,
    announcedHours: totalHours,
    registrations: periodRegs.length,
    jobs: periodJobs.length,
    value: totalHours,
    breakdown: {
      announcedHours: hoursBd,
      registrations: regsBd,
      jobs: jobsBd,
    },
  };
}

const DASHBOARD_METRICS: MetricConfig[] = [
  {
    key: 'announcedHours',
    label: 'จำนวนชั่วโมงทุนทั้งหมด',
    unit: 'ชม.',
    color: '#c81e24', // Crimson Red
  },
  {
    key: 'registrations',
    label: 'จำนวนนักศึกษาเข้าร่วมทั้งหมด',
    unit: 'คน',
    color: '#2563eb', // Royal Blue
  },
  {
    key: 'jobs',
    label: 'จำนวนกิจกรรมทั้งหมด',
    unit: 'กิจกรรม',
    color: '#059669', // Emerald Green
  },
];

export default function DashboardPage() {
  return (
    <ToastProvider>
      <DashboardInner />
    </ToastProvider>
  );
}

function DashboardInner() {
  const { showToast } = useToast();
  const [jobs, setJobs] = useState<JobAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);

  // Authentication
  const [teacherPin, setTeacherPin] = useState<string>('');
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinLoading, setPinLoading] = useState<boolean>(false);
  const [isAuthChecked, setIsAuthChecked] = useState<boolean>(false);
  const [showPinManageModal, setShowPinManageModal] = useState<boolean>(false);

  // Filter States
  const [viewMode, setViewMode] = useState<ViewMode>('day');
  const [selectedMetrics, setSelectedMetrics] = useState<MetricType[]>([
    'announcedHours',
    'registrations',
    'jobs',
  ]);
  const [selectedScope, setSelectedScope] = useState<ScopeFilter>('all');
  const [selectedMajor, setSelectedMajor] = useState<string>('');
  const [selectedTeachers, setSelectedTeachers] = useState<string[]>([]);
  const [teacherDropdownOpen, setTeacherDropdownOpen] = useState<boolean>(false);
  const [teacherSearch, setTeacherSearch] = useState<string>('');
  const teacherDropdownRef = useRef<HTMLDivElement | null>(null);
  const [hiddenTeachers, setHiddenTeachers] = useState<string[]>([]);
  const [teacherFilterSaving, setTeacherFilterSaving] = useState<boolean>(false);
  const [showTeacherBackupModal, setShowTeacherBackupModal] = useState<boolean>(false);
  const [showAllLocationsModal, setShowAllLocationsModal] = useState<boolean>(false);
  const [activeDetailTab, setActiveDetailTab] = useState<'jobs' | 'students'>('jobs');
  const [expandedFolderIds, setExpandedFolderIds] = useState<number[]>([]);
  const [collapsedSearchFolderIds, setCollapsedSearchFolderIds] = useState<number[]>([]);
  const [mobileLimitState, setMobileLimitState] = useState<{ sig: string; limit: number }>({
    sig: '',
    limit: 10,
  });

  const todayStr = getTodayStr();
  const nowDate = new Date();
  const currentYear = nowDate.getFullYear();
  const currentYm = formatYearMonth(currentYear, nowDate.getMonth() + 1);

  // Day range states (default +/- 14 days around today)
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [endDate, setEndDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  // Month range for month mode (YYYY-MM)
  const [startMonth, setStartMonth] = useState<string>(() => `${currentYear}-01`);
  const [endMonth, setEndMonth] = useState<string>(() => `${currentYear}-12`);

  // Year range for year mode
  const [startYear, setStartYear] = useState<number>(() => currentYear - 2);
  const [endYear, setEndYear] = useState<number>(() => currentYear + 1);

  // Search & Calendar Date Filter in table
  const [tableSearch, setTableSearch] = useState<string>('');
  const [calendarSelectedDate, setCalendarSelectedDate] = useState<string | null>(null);
  const [modalDetailDate, setModalDetailDate] = useState<string | null>(null);

  // 1. Check Session Storage for PIN on Mount and verify Admin role
  useEffect(() => {
    const savedPin = sessionStorage.getItem('dit_teacher_pin');
    if (savedPin) {
      fetch('/api/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: savedPin }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.valid && d.role === 'admin') {
            setTeacherPin(savedPin);
            sessionStorage.setItem('dit_teacher_role', 'admin');
          } else {
            setTeacherPin('');
            sessionStorage.removeItem('dit_teacher_role');
          }
        })
        .catch(() => setTeacherPin(''))
        .finally(() => setIsAuthChecked(true));
    } else {
      setIsAuthChecked(true);
    }
  }, []);

  // 2. Fetch Jobs Data + Hidden Teacher Filters
  const fetchHiddenTeachers = useCallback(async (pinToUse: string) => {
    if (!pinToUse) return;
    try {
      const res = await fetch('/api/teacher-filters', {
        cache: 'no-store',
        headers: { 'x-teacher-pin': pinToUse },
      });
      if (res.ok) {
        const data = (await res.json()) as { hiddenTeachers?: string[] };
        if (Array.isArray(data.hiddenTeachers)) {
          setHiddenTeachers(data.hiddenTeachers);
        }
      }
    } catch (err) {
      console.error('Error fetching hidden teacher filters:', err);
    }
  }, []);

  const fetchJobs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/jobs?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      setJobs(data);
    } catch (err) {
      console.error('Error fetching jobs for dashboard:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (teacherPin) {
      fetchJobs();
      fetchHiddenTeachers(teacherPin);
    }
  }, [teacherPin, fetchJobs, fetchHiddenTeachers]);

  // Handle PIN Login (Strictly verify that role is admin)
  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setPinLoading(true);
    setPinError(null);

    try {
      const res = await fetch('/api/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setPinError(data.error || 'รหัสผ่านอาจารย์ไม่ถูกต้อง');
        setPinLoading(false);
        return;
      }

      if (data.role !== 'admin') {
        setPinError(
          'สิทธิ์ไม่เพียงพอ — หน้านี้สงวนไว้สำหรับอาจารย์ผู้ดูแลระบบที่มี Master Password เท่านั้น รหัสผ่านอาจารย์ทั่วไปสามารถใช้สร้างประกาศงานและถอนชื่อนักศึกษาได้ที่หน้าปฏิทินหลัก'
        );
        setPinLoading(false);
        return;
      }

      const verifiedPin = pinInput.trim();
      setTeacherPin(verifiedPin);
      sessionStorage.setItem('dit_teacher_pin', verifiedPin);
      sessionStorage.setItem('dit_teacher_role', 'admin');
      setPinLoading(false);
      showToast('ยินดีต้อนรับอาจารย์ผู้ดูแลระบบ เข้าสู่แดชบอร์ดสถิติ', 'success');
    } catch {
      setPinError('ไม่สามารถตรวจสอบรหัส PIN ได้');
      setPinLoading(false);
    }
  };

  const handleLogout = () => {
    setTeacherPin('');
    setSelectedTeachers([]);
    setTeacherDropdownOpen(false);
    setHiddenTeachers([]);
    sessionStorage.removeItem('dit_teacher_pin');
    sessionStorage.removeItem('dit_teacher_role');
    showToast('ออกจากโหมดอาจารย์แล้ว', 'info');
  };

  // Quick Range Presets
  const handlePresetRange = (type: '7days' | '14days' | '30days' | 'thisMonth') => {
    const now = new Date();
    const end = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let start = end;

    if (type === '7days') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } else if (type === '14days') {
      const d = new Date();
      d.setDate(d.getDate() - 13);
      start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } else if (type === '30days') {
      const d = new Date();
      d.setDate(d.getDate() - 29);
      start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } else if (type === 'thisMonth') {
      start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      setEndDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
      setStartDate(start);
      return;
    }

    setStartDate(start);
    setEndDate(end);
  };

  // Extract available years dynamically from jobs + surrounding years
  const availableYears = useMemo(() => {
    const set = new Set<number>([currentYear - 2, currentYear - 1, currentYear, currentYear + 1]);
    for (const j of jobs) {
      const jy = Number((j.date || '').slice(0, 4));
      if (Number.isFinite(jy) && jy > 1900 && jy < 3000) {
        set.add(jy);
      }
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [jobs, currentYear]);

  const handleStartMonthChange = (nextYm: string) => {
    setStartMonth(nextYm);
    if (nextYm > endMonth) {
      setEndMonth(nextYm);
    }
  };

  const handleEndMonthChange = (nextYm: string) => {
    setEndMonth(nextYm);
    if (nextYm < startMonth) {
      setStartMonth(nextYm);
    }
  };

  const handleMonthPreset = (preset: 'thisMonth' | '3months' | '6months' | 'thisYear') => {
    if (preset === 'thisMonth') {
      setStartMonth(currentYm);
      setEndMonth(currentYm);
    } else if (preset === '3months') {
      setStartMonth(shiftYearMonth(currentYm, -2));
      setEndMonth(currentYm);
    } else if (preset === '6months') {
      setStartMonth(shiftYearMonth(currentYm, -5));
      setEndMonth(currentYm);
    } else {
      setStartMonth(`${currentYear}-01`);
      setEndMonth(`${currentYear}-12`);
    }
  };

  const handleStartYearChange = (nextY: number) => {
    setStartYear(nextY);
    if (nextY > endYear) {
      setEndYear(nextY);
    }
  };

  const handleEndYearChange = (nextY: number) => {
    setEndYear(nextY);
    if (nextY < startYear) {
      setStartYear(nextY);
    }
  };

  const handleYearPreset = (preset: 'thisYear' | '3years' | 'all') => {
    if (preset === 'thisYear') {
      setStartYear(currentYear);
      setEndYear(currentYear);
    } else if (preset === '3years') {
      setStartYear(currentYear - 2);
      setEndYear(currentYear);
    } else {
      setStartYear(availableYears[0] ?? currentYear - 2);
      setEndYear(availableYears[availableYears.length - 1] ?? currentYear + 1);
    }
  };

  // Extract unique teacher names & job counts across all jobs
  const teacherJobCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const j of jobs) {
      const name = j.teacher_name?.trim();
      if (name) {
        map.set(name, (map.get(name) || 0) + 1);
      }
    }
    return map;
  }, [jobs]);

  const allTeacherNames = useMemo(() => {
    return Array.from(teacherJobCountMap.keys()).sort();
  }, [teacherJobCountMap]);

  const hiddenTeacherSet = useMemo(() => new Set(hiddenTeachers), [hiddenTeachers]);

  const visibleTeacherNames = useMemo(() => {
    return allTeacherNames.filter((t) => !hiddenTeacherSet.has(t));
  }, [allTeacherNames, hiddenTeacherSet]);

  const filteredVisibleTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return visibleTeacherNames;
    return visibleTeacherNames.filter((t) => t.toLowerCase().includes(q));
  }, [visibleTeacherNames, teacherSearch]);

  const selectedTeacherSet = useMemo(() => new Set(selectedTeachers), [selectedTeachers]);

  useEffect(() => {
    if (!teacherDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        teacherDropdownRef.current &&
        !teacherDropdownRef.current.contains(e.target as Node)
      ) {
        setTeacherDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTeacherDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [teacherDropdownOpen]);

  const handleToggleSelectedTeacher = (teacherName: string) => {
    setSelectedTeachers((prev) =>
      prev.includes(teacherName)
        ? prev.filter((t) => t !== teacherName)
        : [...prev, teacherName]
    );
  };

  const teacherBackupItems: TeacherFilterItem[] = useMemo(() => {
    const combined = Array.from(new Set([...allTeacherNames, ...hiddenTeachers])).sort();
    return combined.map((name) => ({
      name,
      jobCount: teacherJobCountMap.get(name) || 0,
      isHidden: hiddenTeacherSet.has(name),
    }));
  }, [allTeacherNames, hiddenTeachers, teacherJobCountMap, hiddenTeacherSet]);

  const handleTeacherFilterAction = async (
    action: 'hide' | 'restore' | 'restore_all',
    teacherName?: string
  ) => {
    if (!teacherPin) return;
    setTeacherFilterSaving(true);
    try {
      const res = await fetch('/api/teacher-filters', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherPin,
          action,
          teacherName,
        }),
      });
      const data = (await res.json()) as { hiddenTeachers?: string[]; error?: string };
      if (!res.ok) {
        showToast(data.error || 'ไม่สามารถอัปเดตรายชื่อตัวกรองอาจารย์ได้', 'error');
        return;
      }
      const nextHidden = Array.isArray(data.hiddenTeachers) ? data.hiddenTeachers : [];
      setHiddenTeachers(nextHidden);

      if (action === 'hide' && teacherName) {
        setSelectedTeachers((prev) => prev.filter((t) => t !== teacherName));
        showToast(`ซ่อน "${teacherName}" จากตัวกรองแล้ว (เก็บไว้ใน Backup)`, 'info');
      } else if (action === 'restore' && teacherName) {
        showToast(`ดึงชื่อ "${teacherName}" กลับมาแสดงในตัวกรองแล้ว`, 'success');
      } else if (action === 'restore_all') {
        showToast('ดึงรายชื่ออาจารย์ทั้งหมดกลับมาแสดงในตัวกรองแล้ว', 'success');
      }
    } catch {
      showToast('ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้', 'error');
    } finally {
      setTeacherFilterSaving(false);
    }
  };

  // Extract non-DIT faculties from registrations
  const nonDitFaculties = useMemo(() => {
    const set = new Set<string>();
    for (const j of jobs) {
      for (const s of j.shifts) {
        for (const r of s.registrations) {
          const norm = normalizeMajorName(r.faculty);
          if (!DIT_MAJORS.includes(norm as any) && norm) {
            set.add(norm);
          }
        }
      }
    }
    return Array.from(set).sort();
  }, [jobs]);

  // Filtered registrations and jobs in the active time frame & filters
  const filteredData = useMemo(() => {
    const filteredJobs: JobAnnouncement[] = [];
    for (const j of jobs) {
      if (viewMode === 'day') {
        if (j.date < startDate || j.date > endDate) continue;
      } else if (viewMode === 'month') {
        const ym = j.date.slice(0, 7);
        if (ym < startMonth || ym > endMonth) continue;
      } else if (viewMode === 'year') {
        const jy = Number(j.date.slice(0, 4));
        if (!Number.isFinite(jy) || jy < startYear || jy > endYear) continue;
      }

      // Filter by Scope (Internal vs External)
      const jScope = j.job_type === 'external' ? 'external' : 'internal';
      if (selectedScope !== 'all' && jScope !== selectedScope) continue;

      // Filter by Teacher (supports multi-select)
      if (selectedTeacherSet.size > 0 && !selectedTeacherSet.has(j.teacher_name.trim())) continue;

      // Filter by Major (keeps only jobs & shift periods where major participated or was targeted)
      const scopedJob = filterJobByMajor(j, selectedMajor);
      if (!scopedJob) continue;

      filteredJobs.push(scopedJob);
    }

    const registrationsList: {
      regId: number;
      jobId: number;
      jobTitle: string;
      jobDate: string;
      jobScope: 'internal' | 'external';
      teacherName: string;
      location: string;
      shiftMode: 'shifts' | 'roles';
      shiftLabel: string;
      dutyName: string;
      allowedMajors: string[];
      timeRange: string;
      hours: number;
      studentId: string;
      studentName: string;
      faculty: string;
      scholarshipName: string;
      transferNote: string;
      phone: string;
      attended: boolean;
      allowKys: boolean;
      jobPolicy: ScholarshipPolicy;
    }[] = [];

    for (const job of filteredJobs) {
      const jScope = job.job_type === 'external' ? 'external' : 'internal';
      const jPolicy = getJobScholarshipPolicy(job);
      for (const shift of job.shifts) {
        const shiftAllowedMajors = sanitizeAllowedMajors(shift.allowed_majors);
        const shiftDutyName = shift.duty_name ? shift.duty_name.trim() : '';
        for (const reg of shift.registrations) {
          const normFaculty = normalizeMajorName(reg.faculty);
          if (!selectedMajor || normFaculty === selectedMajor) {
            registrationsList.push({
              regId: reg.id,
              jobId: job.id,
              jobTitle: job.title,
              jobDate: job.date,
              jobScope: jScope,
              teacherName: job.teacher_name,
              location: job.location,
              shiftMode: job.shift_mode === 'roles' ? 'roles' : 'shifts',
              shiftLabel: shift.label,
              dutyName: shiftDutyName,
              allowedMajors: shiftAllowedMajors,
              timeRange: shift.time_range,
              hours: shift.hours,
              studentId: reg.student_id,
              studentName: reg.student_name,
              faculty: normFaculty || reg.faculty,
              scholarshipName: reg.scholarship_name,
              transferNote: reg.transfer_note || '',
              phone: reg.phone || '',
              attended: Boolean(reg.attended),
              allowKys: job.allow_kys,
              jobPolicy: jPolicy,
            });
          }
        }
      }
    }

    return {
      jobs: filteredJobs,
      registrations: registrationsList,
    };
  }, [jobs, viewMode, startDate, endDate, startMonth, endMonth, startYear, endYear, selectedScope, selectedTeacherSet, selectedMajor]);

  // Overall KPI metrics
  const kpis = useMemo(() => {
    let totalAnnouncedHours = 0;
    let internalAnnouncedHours = 0;
    let externalAnnouncedHours = 0;

    let totalCapacity = 0;
    let totalFilled = 0;

    let internalJobsCount = 0;
    let externalJobsCount = 0;

    for (const j of filteredData.jobs) {
      const isExt = j.job_type === 'external';
      if (isExt) externalJobsCount++;
      else internalJobsCount++;

      const jobHours = getJobAnnouncedHours(j);
      totalAnnouncedHours += jobHours;
      if (isExt) externalAnnouncedHours += jobHours;
      else internalAnnouncedHours += jobHours;

      for (const s of j.shifts) {
        totalCapacity += s.capacity;
        totalFilled += s.registrations.length;
      }
    }

    const totalRegs = filteredData.registrations.length;
    const uniqueStudents = new Set(filteredData.registrations.map((r) => r.studentId)).size;
    const totalStudentHours = filteredData.registrations.reduce((sum, r) => sum + r.hours, 0);
    const totalJobs = filteredData.jobs.length;
    const occupancyRate =
      totalCapacity > 0 ? Math.round((totalFilled / totalCapacity) * 100) : 0;

    return {
      totalAnnouncedHours,
      internalAnnouncedHours,
      externalAnnouncedHours,
      totalJobs,
      internalJobsCount,
      externalJobsCount,
      totalRegs,
      uniqueStudents,
      totalStudentHours,
      totalCapacity,
      totalFilled,
      occupancyRate,
    };
  }, [filteredData]);

  // Compact 3-category Scholarship Policy Notes for all 3 graph summary cards
  const metricNotes: Record<string, MetricBreakdownNoteItem[]> = useMemo(() => {
    const hours = { all: 0, non_kys: 0, kys_only: 0 };
    const jobsCount = { all: 0, non_kys: 0, kys_only: 0 };
    const regsCount = { all: 0, non_kys: 0, kys_only: 0 };

    for (const j of filteredData.jobs) {
      const p = getJobScholarshipPolicy(j);
      hours[p] += getJobAnnouncedHours(j);
      jobsCount[p] += 1;
    }

    for (const r of filteredData.registrations) {
      regsCount[r.jobPolicy] += 1;
    }

    return {
      announcedHours: [
        { label: 'รับทั้งหมด', value: hours.all, unit: 'ชม.', color: '#16a34a' },
        { label: 'เฉพาะทุน', value: hours.non_kys, unit: 'ชม.', color: '#dc2626' },
        { label: 'เฉพาะ กยศ.', value: hours.kys_only, unit: 'ชม.', color: '#2563eb' },
      ],
      registrations: [
        { label: 'รับทั้งหมด', value: regsCount.all, unit: 'คน', color: '#16a34a' },
        { label: 'เฉพาะทุน', value: regsCount.non_kys, unit: 'คน', color: '#dc2626' },
        { label: 'เฉพาะ กยศ.', value: regsCount.kys_only, unit: 'คน', color: '#2563eb' },
      ],
      jobs: [
        { label: 'รับทั้งหมด', value: jobsCount.all, unit: 'กิจกรรม', color: '#16a34a' },
        { label: 'เฉพาะทุน', value: jobsCount.non_kys, unit: 'กิจกรรม', color: '#dc2626' },
        { label: 'เฉพาะ กยศ.', value: jobsCount.kys_only, unit: 'กิจกรรม', color: '#2563eb' },
      ],
    };
  }, [filteredData]);

  // Generate Line Chart Data Points based on View Mode (Includes all 3 metrics)
  const chartDataPoints: ChartDataPoint[] = useMemo(() => {
    if (viewMode === 'day') {
      if (!startDate || !endDate || startDate > endDate) return [];

      const start = new Date(startDate + 'T00:00:00');
      const end = new Date(endDate + 'T00:00:00');
      const points: ChartDataPoint[] = [];

      const cur = new Date(start);
      while (cur <= end) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${d}`;

        const dayJobs = filteredData.jobs.filter((j) => j.date === dateStr);
        const dayRegs = filteredData.registrations.filter((r) => r.jobDate === dateStr);
        const dayNum = cur.getDate();
        const monthShort = THAI_MONTH_SHORT[cur.getMonth()];

        points.push(
          buildChartPointData(
            `${dayNum} ${monthShort}`,
            `วันที่ ${dayNum} ${THAI_MONTH_FULL[cur.getMonth()]} ${y + 543}`,
            dayJobs,
            dayRegs
          )
        );

        cur.setDate(cur.getDate() + 1);
      }
      return points;
    }

    if (viewMode === 'month') {
      if (!startMonth || !endMonth || startMonth > endMonth) return [];
      const startParsed = parseYearMonth(startMonth);
      const endParsed = parseYearMonth(endMonth);
      const spansMultipleYears = startParsed.year !== endParsed.year;

      const points: ChartDataPoint[] = [];
      let curY = startParsed.year;
      let curM = startParsed.month;
      let guard = 0;

      while ((curY < endParsed.year || (curY === endParsed.year && curM <= endParsed.month)) && guard < 120) {
        guard++;
        const monthStr = formatYearMonth(curY, curM);
        const monthJobs = filteredData.jobs.filter((j) => j.date.startsWith(monthStr));
        const monthRegs = filteredData.registrations.filter((r) => r.jobDate.startsWith(monthStr));
        const shortYearBE = String((curY + 543) % 100);

        points.push(
          buildChartPointData(
            spansMultipleYears
              ? `${THAI_MONTH_SHORT[curM - 1]} ${shortYearBE}`
              : THAI_MONTH_SHORT[curM - 1],
            `เดือน${THAI_MONTH_FULL[curM - 1]} ${curY + 543}`,
            monthJobs,
            monthRegs
          )
        );

        curM++;
        if (curM > 12) {
          curM = 1;
          curY++;
        }
      }
      return points;
    }

    if (viewMode === 'year') {
      if (startYear > endYear) return [];
      const points: ChartDataPoint[] = [];
      for (let y = startYear; y <= endYear; y++) {
        const yPrefix = String(y);
        const yearJobs = filteredData.jobs.filter((j) => j.date.startsWith(yPrefix));
        const yearRegs = filteredData.registrations.filter((r) => r.jobDate.startsWith(yPrefix));

        points.push(
          buildChartPointData(
            `ปี ${y + 543}`,
            `ปี พ.ศ. ${y + 543} (${y})`,
            yearJobs,
            yearRegs
          )
        );
      }
      return points;
    }

    return [];
  }, [viewMode, startDate, endDate, startMonth, endMonth, startYear, endYear, filteredData]);

  // Scope breakdown (งานภายในคณะ vs งานภายนอกคณะ)
  const scopeBreakdown = useMemo(() => {
    let internalRegs = 0;
    let externalRegs = 0;
    let internalCap = 0;
    let externalCap = 0;

    for (const j of filteredData.jobs) {
      const isExt = j.job_type === 'external';
      for (const s of j.shifts) {
        if (isExt) {
          externalCap += s.capacity;
          externalRegs += s.registrations.length;
        } else {
          internalCap += s.capacity;
          internalRegs += s.registrations.length;
        }
      }
    }

    return {
      internalJobs: kpis.internalJobsCount,
      externalJobs: kpis.externalJobsCount,
      internalHours: kpis.internalAnnouncedHours,
      externalHours: kpis.externalAnnouncedHours,
      internalRegs,
      externalRegs,
      internalCap,
      externalCap,
    };
  }, [filteredData, kpis]);

  // Major distribution breakdown
  const majorBreakdown = useMemo(() => {
    const counts: Record<string, { regs: number; hours: number }> = {};
    for (const m of DIT_MAJORS) {
      counts[m] = { regs: 0, hours: 0 };
    }

    for (const r of filteredData.registrations) {
      const major = normalizeMajorName(r.faculty);
      if (!counts[major]) {
        counts[major] = { regs: 0, hours: 0 };
      }
      counts[major].regs++;
      counts[major].hours += r.hours;
    }

    const total = filteredData.registrations.length || 1;
    return Object.keys(counts)
      .map((m) => {
        const stat = counts[m] || { regs: 0, hours: 0 };
        const pct = Math.round((stat.regs / total) * 100);
        return {
          name: m,
          regs: stat.regs,
          hours: stat.hours,
          percentage: pct,
        };
      })
      .sort((a, b) => b.regs - a.regs);
  }, [filteredData]);

  // All Location Breakdown (sorted from highest job count) + Top 5 preview
  const allLocationBreakdown: LocationStatItem[] = useMemo(() => {
    const map = new Map<string, { jobs: number; hours: number; regs: number }>();
    for (const j of filteredData.jobs) {
      const loc = j.location?.trim() || 'ไม่ระบุสถานที่';
      const item = map.get(loc) || { jobs: 0, hours: 0, regs: 0 };
      item.jobs++;
      item.hours += getJobAnnouncedHours(j);
      for (const s of j.shifts) {
        item.regs += s.registrations.length;
      }
      map.set(loc, item);
    }
    return Array.from(map.entries())
      .map(([location, stat]) => ({ location, ...stat }))
      .sort((a, b) => b.jobs - a.jobs || b.hours - a.hours || b.regs - a.regs);
  }, [filteredData]);

  const locationBreakdown = useMemo(
    () => allLocationBreakdown.slice(0, 5),
    [allLocationBreakdown]
  );

  // Filtered Jobs rows for Detailed Table/Cards
  const jobRows = useMemo(() => {
    let list = filteredData.jobs;
    if (calendarSelectedDate) {
      list = list.filter((j) => j.date === calendarSelectedDate);
    }
    const q = tableSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (j) =>
        j.title.toLowerCase().includes(q) ||
        j.teacher_name.toLowerCase().includes(q) ||
        j.location.toLowerCase().includes(q) ||
        (j.job_type === 'external' ? 'ภายนอก' : 'ภายใน').includes(q) ||
        j.shifts.some(
          (s) =>
            (s.duty_name || '').toLowerCase().includes(q) ||
            sanitizeAllowedMajors(s.allowed_majors).some((m) => m.toLowerCase().includes(q))
        )
    );
  }, [filteredData.jobs, tableSearch, calendarSelectedDate]);

  // Filtered Student Registrations rows
  const tableRows = useMemo(() => {
    let rows = filteredData.registrations;
    if (calendarSelectedDate) {
      rows = rows.filter((r) => r.jobDate === calendarSelectedDate);
    }
    const q = tableSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.studentId.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q) ||
        r.faculty.toLowerCase().includes(q) ||
        r.jobTitle.toLowerCase().includes(q) ||
        r.teacherName.toLowerCase().includes(q) ||
        (r.shiftMode === 'roles' ? 'ทั้งงาน ไม่แบ่งกะ' : r.shiftLabel)
          .toLowerCase()
          .includes(q) ||
        r.dutyName.toLowerCase().includes(q) ||
        r.scholarshipName.toLowerCase().includes(q) ||
        r.transferNote.toLowerCase().includes(q)
    );
  }, [filteredData.registrations, tableSearch, calendarSelectedDate]);

  const groupedRegistrationFolders = useMemo(() => {
    const map = new Map<
      number,
      {
        jobId: number;
        jobTitle: string;
        jobDate: string;
        jobScope: 'internal' | 'external';
        teacherName: string;
        location: string;
        rows: typeof tableRows;
      }
    >();
    for (const r of tableRows) {
      const existing = map.get(r.jobId);
      if (existing) {
        existing.rows.push(r);
      } else {
        map.set(r.jobId, {
          jobId: r.jobId,
          jobTitle: r.jobTitle,
          jobDate: r.jobDate,
          jobScope: r.jobScope,
          teacherName: r.teacherName,
          location: r.location,
          rows: [r],
        });
      }
    }
    return Array.from(map.values());
  }, [tableRows]);

  const formatStudentCopyLines = (rows: typeof tableRows, heading: string) => {
    const lines: string[] = [heading, '----------------------------------------'];
    rows.forEach((r, idx) => {
      const shiftText =
        r.shiftMode === 'roles' || r.shiftLabel === 'ตลอดงาน'
          ? `ทั้งกิจกรรม (${r.timeRange})`
          : `${r.shiftLabel} (${r.timeRange})`;
      const dutyPart = r.dutyName ? ` [หน้าที่ ${r.dutyName}]` : '';
      const phonePart = r.phone ? ` • โทร ${r.phone}` : '';
      const scholPart = r.scholarshipName ? ` [ทุน ${r.scholarshipName}]` : '';
      const transferPart = r.transferNote ? ` [โอนชั่วโมง ${r.transferNote}]` : '';
      const attendedPart = r.attended ? ' [เช็กชื่อช่วยงานแล้ว]' : '';
      lines.push(
        `${idx + 1}. ${r.jobDate} | ${r.jobTitle} — ${shiftText}${dutyPart} | ${r.studentId} ${r.studentName} (${r.faculty})${phonePart}${scholPart}${transferPart}${attendedPart} | ${r.hours} ชม.`
      );
    });
    return lines.join('\n');
  };

  const handleCopyFilteredStudents = () => {
    if (tableRows.length === 0) return;
    const text = formatStudentCopyLines(
      tableRows,
      `รายชื่อนักศึกษาที่ลงทะเบียนตามตัวกรอง (${tableRows.length} รายการ)`
    );
    navigator.clipboard.writeText(text);
    showToast(`คัดลอกรายชื่อ ${tableRows.length} รายการลงคลิปบอร์ดแล้ว`, 'success');
  };

  const handleCopyFolderStudents = (folder: (typeof groupedRegistrationFolders)[number]) => {
    if (folder.rows.length === 0) return;
    const text = formatStudentCopyLines(
      folder.rows,
      `รายชื่อผู้ลงทะเบียนกิจกรรม ${folder.jobTitle} (${formatThaiDate(folder.jobDate)}) (${folder.rows.length} คน)`
    );
    navigator.clipboard.writeText(text);
    showToast(`คัดลอกรายชื่อจากโฟลเดอร์ "${folder.jobTitle}" (${folder.rows.length} คน) แล้ว`, 'success');
  };

  const hasStudentSearchQuery = tableSearch.trim().length > 0;

  const isFolderExpanded = (jobId: number) =>
    hasStudentSearchQuery
      ? !collapsedSearchFolderIds.includes(jobId)
      : expandedFolderIds.includes(jobId);

  const handleToggleFolder = (jobId: number) => {
    if (hasStudentSearchQuery) {
      setCollapsedSearchFolderIds((prev) =>
        prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
      );
    } else {
      setExpandedFolderIds((prev) =>
        prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
      );
    }
  };

  const handleExpandAllFolders = () => {
    if (hasStudentSearchQuery) {
      setCollapsedSearchFolderIds([]);
    } else {
      setExpandedFolderIds(groupedRegistrationFolders.map((f) => f.jobId));
    }
  };

  const handleCollapseAllFolders = () => {
    if (hasStudentSearchQuery) {
      setCollapsedSearchFolderIds(groupedRegistrationFolders.map((f) => f.jobId));
    } else {
      setExpandedFolderIds([]);
    }
  };

  const activeTablePeriodLabel = useMemo(() => {
    if (calendarSelectedDate) {
      return `เฉพาะวันที่ ${formatThaiDate(calendarSelectedDate)}`;
    }
    if (viewMode === 'day') {
      const formatShort = (ds: string) => {
        const [y, m, d] = ds.split('-').map(Number);
        if (!y || !m || !d) return ds;
        return `${d} ${THAI_MONTH_SHORT[m - 1] || ''} ${y + 543}`;
      };
      return `ช่วงวันที่ ${formatShort(startDate)} - ${formatShort(endDate)}`;
    }
    if (viewMode === 'month') {
      const s = parseYearMonth(startMonth);
      const e = parseYearMonth(endMonth);
      return `ช่วงเดือน ${THAI_MONTH_SHORT[s.month - 1]} ${s.year + 543} - ${THAI_MONTH_SHORT[e.month - 1]} ${e.year + 543}`;
    }
    return `ช่วงปี พ.ศ. ${startYear + 543} - พ.ศ. ${endYear + 543}`;
  }, [calendarSelectedDate, viewMode, startDate, endDate, startMonth, endMonth, startYear, endYear]);

  const mobileFilterSignature = `${activeDetailTab}|${viewMode}|${startDate}|${endDate}|${startMonth}|${endMonth}|${startYear}|${endYear}|${selectedScope}|${selectedTeachers.join(',')}|${selectedMajor}|${calendarSelectedDate || ''}|${tableSearch}`;
  const mobileLimit = mobileLimitState.sig === mobileFilterSignature ? mobileLimitState.limit : 10;
  const visibleMobileJobs = jobRows.slice(0, mobileLimit);

  const renderMobilePaginationFooter = (shownCount: number, totalCount: number) => {
    if (totalCount <= 10 && shownCount <= 10) return null;
    const remaining = Math.max(0, totalCount - shownCount);
    return (
      <div className={styles.mobileListFooter}>
        <span className={styles.mobileListCountNote}>
          กำลังแสดง {shownCount} จาก {totalCount} รายการ
        </span>
        <div className={styles.mobileListBtnRow}>
          {remaining > 0 && (
            <>
              <button
                type="button"
                className={styles.mobileShowMoreBtn}
                onClick={() =>
                  setMobileLimitState({
                    sig: mobileFilterSignature,
                    limit: mobileLimit + 10,
                  })
                }
              >
                ดูเพิ่มอีก {Math.min(10, remaining)} รายการ
              </button>
              <button
                type="button"
                className={styles.mobileShowAllBtn}
                onClick={() =>
                  setMobileLimitState({
                    sig: mobileFilterSignature,
                    limit: totalCount,
                  })
                }
              >
                แสดงทั้งหมด ({totalCount})
              </button>
            </>
          )}
          {mobileLimit > 10 && (
            <button
              type="button"
              className={styles.mobileShowAllBtn}
              onClick={() =>
                setMobileLimitState({
                  sig: mobileFilterSignature,
                  limit: 10,
                })
              }
            >
              ย่อเหลือ 10 รายการ
            </button>
          )}
        </div>
      </div>
    );
  };

  const activeMetricConfigs = useMemo(() => {
    return DASHBOARD_METRICS.filter((m) => selectedMetrics.includes(m.key as MetricType));
  }, [selectedMetrics]);

  const viewModeText = viewMode === 'day' ? 'รายวัน' : viewMode === 'month' ? 'รายเดือน' : 'รายปี';

  const chartTitle = useMemo(() => {
    if (selectedMetrics.length === 3) {
      return `แนวโน้มข้อมูลภาพรวม 3 ด้านพร้อมกัน (${viewModeText})`;
    }
    if (selectedMetrics.length === 2) {
      const names = activeMetricConfigs.map((m) => m.label).join(' และ ');
      return `เปรียบเทียบ ${names} (${viewModeText})`;
    }
    if (selectedMetrics.length === 1) {
      return `แนวโน้ม ${activeMetricConfigs[0]?.label || ''} (${viewModeText})`;
    }
    return `แนวโน้มข้อมูล (${viewModeText})`;
  }, [selectedMetrics, activeMetricConfigs, viewModeText]);

  const handleSelectAllMetrics = () => {
    setSelectedMetrics(['announcedHours', 'registrations', 'jobs']);
  };

  const handleToggleMetric = (key: string) => {
    const metricKey = key as MetricType;
    if (selectedMetrics.includes(metricKey)) {
      if (selectedMetrics.length > 1) {
        setSelectedMetrics(selectedMetrics.filter((k) => k !== metricKey));
      }
    } else {
      setSelectedMetrics([...selectedMetrics, metricKey]);
    }
  };

  if (!isAuthChecked) {
    return null;
  }

  // Not authenticated as Teacher: Show PIN Prompt
  if (!teacherPin) {
    return (
      <div className={styles.dashboardWrapper}>
        <div className={styles.pinAuthCard}>
          <div className={styles.pinIcon}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>

          <div>
            <h2 className={styles.pinTitle}>แดชบอร์ดสถิติสำหรับอาจารย์</h2>
            <p className={styles.pinSub}>
              กรุณากรอกรหัสผ่าน Master Password สำหรับอาจารย์ (ความยาว 16 ตัวอักษร) เพื่อเข้าสู่ระบบรายงานสถิติและกราฟวิเคราะห์ข้อมูล
            </p>
          </div>

          <form onSubmit={handlePinSubmit} className={styles.pinForm}>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="กรอกรหัสผ่าน Master Password 16 ตัวอักษร"
              autoFocus
              required
              className={styles.pinInput}
            />

            {pinError && <div className={styles.errorBox}>{pinError}</div>}

            <button type="submit" className={styles.pinSubmitBtn} disabled={pinLoading}>
              {pinLoading ? 'กำลังตรวจสอบ...' : 'เข้าสู่หน้าแดชบอร์ด'}
            </button>
          </form>

          <Link href="/" className={styles.backBtn} style={{ justifyContent: 'center' }}>
            ← กลับสู่หน้าปฏิทินกิจกรรม
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.dashboardWrapper}>
      <div className={styles.container}>
        {/* Top Header */}
        <header className={styles.topHeader}>
          <div className={styles.brandGroup}>
            <img src="/dit-logo.png" alt="DIT RSU Logo" className={styles.ditLogo} />
            <div className={styles.brandTitles}>
              <span className={styles.brandBadge}>DIT RSU • ระบบชั่วโมงทุน</span>
              <h1>แดชบอร์ดสถิติและรายงานสรุปสำหรับอาจารย์</h1>
            </div>
          </div>

          <div className={styles.headerActions}>
            <button
              className={styles.pinManageBtn}
              onClick={() => setShowPinManageModal(true)}
              title="จัดการรหัสผ่านของอาจารย์ท่านอื่น และกำหนด Master Password"
            >
              จัดการรหัสผ่านอาจารย์
            </button>
            <button className={styles.refreshBtn} onClick={fetchJobs} title="รีเฟรชข้อมูล">
              ซิงค์ข้อมูลล่าสุด
            </button>
            <Link href="/" className={styles.backBtn}>
              ← กลับสู่หน้าปฏิทินกิจกรรม
            </Link>
            <button className={styles.logoutBtn} onClick={handleLogout} title="ออกจากโหมดอาจารย์">
              ออกจากโหมดอาจารย์
            </button>
          </div>
        </header>

        {/* Filter Controls Box */}
        <section className={styles.filterBox}>
          <div className={styles.filterTopRow}>
            {/* View Mode Tabs */}
            <div className={styles.modeTabs}>
              <button
                className={`${styles.modeTab} ${viewMode === 'day' ? styles.modeTabActive : ''}`}
                onClick={() => setViewMode('day')}
              >
                ดูกราฟตามช่วงวัน
              </button>
              <button
                className={`${styles.modeTab} ${viewMode === 'month' ? styles.modeTabActive : ''}`}
                onClick={() => setViewMode('month')}
              >
                ดูกราฟรายเดือน
              </button>
              <button
                className={`${styles.modeTab} ${viewMode === 'year' ? styles.modeTabActive : ''}`}
                onClick={() => setViewMode('year')}
              >
                ดูกราฟรายปี
              </button>
            </div>
          </div>

          {/* Sub Filters Row */}
          <div className={styles.filterSubRow}>
            {viewMode === 'day' && (
              <>
                <div className={styles.dateInputsRow}>
                  <div className={styles.dateInputsFlex}>
                    <div className={styles.dateInputItem}>
                      <label htmlFor="start-date">ตั้งแต่วันที่</label>
                      <input
                        id="start-date"
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                      />
                    </div>
                    <div className={styles.dateInputItem}>
                      <label htmlFor="end-date">ถึงวันที่</label>
                      <input
                        id="end-date"
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className={styles.presetPills}>
                  <button className={styles.presetBtn} onClick={() => handlePresetRange('7days')}>
                    7 วันล่าสุด
                  </button>
                  <button className={styles.presetBtn} onClick={() => handlePresetRange('14days')}>
                    14 วันล่าสุด
                  </button>
                  <button className={styles.presetBtn} onClick={() => handlePresetRange('30days')}>
                    30 วันล่าสุด
                  </button>
                  <button className={styles.presetBtn} onClick={() => handlePresetRange('thisMonth')}>
                    เดือนนี้
                  </button>
                </div>
              </>
            )}

            {viewMode === 'month' && (() => {
              const sParsed = parseYearMonth(startMonth);
              const eParsed = parseYearMonth(endMonth);
              return (
                <>
                  <div className={styles.dateInputsRow}>
                    <div className={styles.dateInputsFlex}>
                      <div className={styles.dateInputItem}>
                        <label htmlFor="start-month-m">ตั้งแต่เดือน</label>
                        <select
                          id="start-month-m"
                          value={sParsed.month}
                          onChange={(e) =>
                            handleStartMonthChange(formatYearMonth(sParsed.year, Number(e.target.value)))
                          }
                          className={styles.filterSelect}
                        >
                          {THAI_MONTH_FULL.map((name, idx) => (
                            <option key={name} value={idx + 1}>
                              {name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="ปีเริ่มต้น"
                          value={sParsed.year}
                          onChange={(e) =>
                            handleStartMonthChange(formatYearMonth(Number(e.target.value), sParsed.month))
                          }
                          className={styles.filterSelect}
                        >
                          {availableYears.map((y) => (
                            <option key={y} value={y}>
                              พ.ศ. {y + 543}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className={styles.dateInputItem}>
                        <label htmlFor="end-month-m">ถึงเดือน</label>
                        <select
                          id="end-month-m"
                          value={eParsed.month}
                          onChange={(e) =>
                            handleEndMonthChange(formatYearMonth(eParsed.year, Number(e.target.value)))
                          }
                          className={styles.filterSelect}
                        >
                          {THAI_MONTH_FULL.map((name, idx) => (
                            <option key={name} value={idx + 1}>
                              {name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="ปีสิ้นสุด"
                          value={eParsed.year}
                          onChange={(e) =>
                            handleEndMonthChange(formatYearMonth(Number(e.target.value), eParsed.month))
                          }
                          className={styles.filterSelect}
                        >
                          {availableYears.map((y) => (
                            <option key={y} value={y}>
                              พ.ศ. {y + 543}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className={styles.presetPills}>
                    <button type="button" className={styles.presetBtn} onClick={() => handleMonthPreset('thisMonth')}>
                      เดือนนี้
                    </button>
                    <button type="button" className={styles.presetBtn} onClick={() => handleMonthPreset('3months')}>
                      3 เดือนล่าสุด
                    </button>
                    <button type="button" className={styles.presetBtn} onClick={() => handleMonthPreset('6months')}>
                      6 เดือนล่าสุด
                    </button>
                    <button type="button" className={styles.presetBtn} onClick={() => handleMonthPreset('thisYear')}>
                      ทั้งปี {currentYear + 543}
                    </button>
                  </div>
                </>
              );
            })()}

            {viewMode === 'year' && (
              <>
                <div className={styles.dateInputsRow}>
                  <div className={styles.dateInputsFlex}>
                    <div className={styles.dateInputItem}>
                      <label htmlFor="start-year">ตั้งแต่ปี พ.ศ.</label>
                      <select
                        id="start-year"
                        value={startYear}
                        onChange={(e) => handleStartYearChange(Number(e.target.value))}
                        className={styles.filterSelect}
                      >
                        {availableYears.map((y) => (
                          <option key={y} value={y}>
                            {y + 543} ({y})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className={styles.dateInputItem}>
                      <label htmlFor="end-year">ถึงปี พ.ศ.</label>
                      <select
                        id="end-year"
                        value={endYear}
                        onChange={(e) => handleEndYearChange(Number(e.target.value))}
                        className={styles.filterSelect}
                      >
                        {availableYears.map((y) => (
                          <option key={y} value={y}>
                            {y + 543} ({y})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className={styles.presetPills}>
                  <button type="button" className={styles.presetBtn} onClick={() => handleYearPreset('thisYear')}>
                    ปี {currentYear + 543}
                  </button>
                  <button type="button" className={styles.presetBtn} onClick={() => handleYearPreset('3years')}>
                    3 ปีล่าสุด
                  </button>
                  <button type="button" className={styles.presetBtn} onClick={() => handleYearPreset('all')}>
                    ทุกปีที่มีข้อมูล
                  </button>
                </div>
              </>
            )}

            {/* Filter by Scope (Internal vs External) */}
            <div className={styles.majorFilterGroup}>
              <label htmlFor="scope-filter">ประเภทกิจกรรม</label>
              <select
                id="scope-filter"
                value={selectedScope}
                onChange={(e) => setSelectedScope(e.target.value as ScopeFilter)}
                className={styles.filterSelect}
              >
                <option value="all">ทุกประเภทกิจกรรม (ทั้งหมด)</option>
                <option value="internal">เฉพาะกิจกรรมภายในคณะ (DIT)</option>
                <option value="external">เฉพาะกิจกรรมภายนอกคณะ</option>
              </select>
            </div>

            {/* Filter by Major */}
            <div className={styles.majorFilterGroup}>
              <label htmlFor="major-filter">กรองคณะ/สาขาวิชา</label>
              <select
                id="major-filter"
                value={selectedMajor}
                onChange={(e) => setSelectedMajor(e.target.value)}
                className={styles.filterSelect}
              >
                <option value="">ทุกสาขาวิชา/คณะ</option>
                <optgroup label="สาขาวิชาในวิทยาลัยนวัตกรรมดิจิทัล (DIT)">
                  {DIT_MAJORS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </optgroup>
                {nonDitFaculties.length > 0 && (
                  <optgroup label="คณะอื่นๆ ที่นักศึกษาเข้าร่วม">
                    {nonDitFaculties.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {/* Filter by Teacher (Multi-select) + Remove & Backup Management */}
            {(allTeacherNames.length > 0 || hiddenTeachers.length > 0) && (
              <div className={styles.majorFilterGroup}>
                <label htmlFor="teacher-filter-trigger">อาจารย์ผู้ประกาศ</label>
                <div className={styles.teacherFilterControls} ref={teacherDropdownRef}>
                  <div className={styles.teacherDropdownWrap}>
                    <button
                      id="teacher-filter-trigger"
                      type="button"
                      className={`${styles.teacherMultiTrigger} ${
                        selectedTeachers.length > 0 ? styles.teacherMultiTriggerActive : ''
                      }`}
                      onClick={() => setTeacherDropdownOpen((prev) => !prev)}
                      aria-expanded={teacherDropdownOpen}
                    >
                      <span className={styles.teacherTriggerText}>
                        {selectedTeachers.length === 0
                          ? 'อาจารย์ทุกคน'
                          : selectedTeachers.length === 1
                          ? selectedTeachers[0]
                          : `เลือกแล้ว ${selectedTeachers.length} คน`}
                      </span>
                      <span
                        className={`${styles.teacherTriggerCaret} ${
                          teacherDropdownOpen ? styles.teacherTriggerCaretOpen : ''
                        }`}
                        aria-hidden="true"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    </button>

                    {teacherDropdownOpen && (
                      <div className={styles.teacherDropdownMenu}>
                        <input
                          type="text"
                          value={teacherSearch}
                          onChange={(e) => setTeacherSearch(e.target.value)}
                          placeholder="ค้นหาชื่ออาจารย์..."
                          className={styles.teacherSearchInput}
                          autoFocus
                        />

                        {filteredVisibleTeachers.length > 0 && (() => {
                          const allVisibleSelected = filteredVisibleTeachers.every((t) =>
                            selectedTeacherSet.has(t)
                          );
                          return (
                            <div className={styles.teacherMenuActions}>
                              <button
                                type="button"
                                className={styles.teacherMenuActionBtn}
                                onClick={() => {
                                  if (allVisibleSelected) {
                                    const visibleSet = new Set(filteredVisibleTeachers);
                                    setSelectedTeachers((prev) =>
                                      prev.filter((t) => !visibleSet.has(t))
                                    );
                                  } else {
                                    setSelectedTeachers((prev) =>
                                      Array.from(new Set([...prev, ...filteredVisibleTeachers]))
                                    );
                                  }
                                }}
                              >
                                {allVisibleSelected
                                  ? 'ล้างที่เลือกทั้งหมด'
                                  : 'เลือกทั้งหมดที่เห็น'}
                              </button>
                            </div>
                          );
                        })()}

                        <div className={styles.teacherMenuList}>
                          {filteredVisibleTeachers.length === 0 ? (
                            <div className={styles.teacherMenuEmpty}>
                              {visibleTeacherNames.length === 0
                                ? 'ไม่มีรายชื่ออาจารย์ที่เปิดใช้งาน'
                                : 'ไม่พบชื่ออาจารย์ที่ค้นหา'}
                            </div>
                          ) : (
                            filteredVisibleTeachers.map((t) => {
                              const checked = selectedTeacherSet.has(t);
                              return (
                                <div key={t} className={styles.teacherMenuItemRow}>
                                  <label className={styles.teacherMenuCheckLabel}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => handleToggleSelectedTeacher(t)}
                                    />
                                    <span className={styles.teacherMenuName}>{t}</span>
                                  </label>
                                  <div className={styles.teacherMenuMetaRight}>
                                    <span className={styles.teacherMenuCount}>
                                      {teacherJobCountMap.get(t) || 0}
                                    </span>
                                    <button
                                      type="button"
                                      className={styles.teacherMenuHideBtn}
                                      onClick={() => handleTeacherFilterAction('hide', t)}
                                      disabled={teacherFilterSaving}
                                      title={`ซ่อน "${t}" ออกจากตัวกรอง (เก็บไว้ใน Backup)`}
                                    >
                                      ลบ
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        <div className={styles.teacherMenuFooter}>
                          <span>
                            {selectedTeachers.length === 0
                              ? 'แสดงอาจารย์ทุกคน'
                              : `เลือกอยู่ ${selectedTeachers.length} คน`}
                          </span>
                          <button
                            type="button"
                            className={styles.teacherMenuDoneBtn}
                            onClick={() => setTeacherDropdownOpen(false)}
                          >
                            ตกลง
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={styles.teacherBackupBtn}
                    onClick={() => setShowTeacherBackupModal(true)}
                    title="ดูรายชื่ออาจารย์ทั้งหมดและรายชื่อที่ลบไว้ (Backup)"
                  >
                    <span>Backup รายชื่อ</span>
                    {hiddenTeachers.length > 0 && (
                      <span className={styles.teacherBackupBadge}>{hiddenTeachers.length}</span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* KPI Cards */}
        <section className={styles.kpiGrid}>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>ชั่วโมงทุนที่อาจารย์ประกาศเปิดรับ</span>
            <strong className={`${styles.kpiValue} ${styles.kpiSuccess}`}>
              {kpis.totalAnnouncedHours.toLocaleString()} <span style={{ fontSize: '1rem' }}>ชม.</span>
            </strong>
            <span className={styles.kpiSub}>
              ภายในคณะ {kpis.internalAnnouncedHours} ชม. • ภายนอก {kpis.externalAnnouncedHours} ชม.
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>จำนวนกิจกรรมที่ประกาศทั้งหมด</span>
            <strong className={`${styles.kpiValue} ${styles.kpiPrimary}`}>
              {kpis.totalJobs.toLocaleString()} <span style={{ fontSize: '1rem' }}>กิจกรรม</span>
            </strong>
            <span className={styles.kpiSub}>
              ภายในคณะ {kpis.internalJobsCount} กิจกรรม • ภายนอก {kpis.externalJobsCount} กิจกรรม
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>จำนวนนักศึกษาที่เข้าร่วม</span>
            <strong className={styles.kpiValue}>
              {kpis.totalRegs.toLocaleString()} <span style={{ fontSize: '1rem' }}>คน</span>
            </strong>
            <span className={styles.kpiSub}>
              ไม่ซ้ำคน {kpis.uniqueStudents} คน (รวมทำไป {kpis.totalStudentHours} ชม.)
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>จำนวนที่นั่งรับและอัตราการเต็ม</span>
            <strong className={styles.kpiValue}>
              {kpis.occupancyRate}%
            </strong>
            <span className={styles.kpiSub}>
              รับได้ {kpis.totalCapacity} ที่ (ลงแล้ว {kpis.totalFilled}, ว่าง {Math.max(0, kpis.totalCapacity - kpis.totalFilled)} ที่)
            </span>
          </div>
        </section>

        {/* Recharts Modern Line/Area Chart Section */}
        <section>
          <RechartsLineChart
            data={chartDataPoints}
            activeMetrics={activeMetricConfigs}
            allMetrics={DASHBOARD_METRICS}
            onToggleMetric={handleToggleMetric}
            onSelectAllMetrics={handleSelectAllMetrics}
            metricNotes={metricNotes}
            title={chartTitle}
            subtitle={
              selectedMajor
                ? `แสดงเฉพาะคณะ/สาขาวิชา ${selectedMajor}`
                : selectedScope === 'internal'
                ? 'แสดงเฉพาะกิจกรรมภายในคณะ (DIT)'
                : selectedScope === 'external'
                ? 'แสดงเฉพาะกิจกรรมภายนอกคณะ'
                : 'แสดงข้อมูลกิจกรรมและนักศึกษาทุกประเภทในระบบ'
            }
          />
        </section>

        {/* Breakdown Section: Scope (Internal vs External) & Top Places & Major breakdown */}
        <section className={styles.breakdownGrid}>
          {/* Internal vs External Jobs Breakdown */}
          <div className={styles.cardSection}>
            <div className={styles.sectionHeader}>
              <h3>สถิติประเภทกิจกรรม — กิจกรรมภายในคณะ vs กิจกรรมภายนอกคณะ</h3>
              <span>{filteredData.jobs.length} กิจกรรมรวม</span>
            </div>

            <div className={styles.scopeCardGrid}>
              <div className={styles.scopeCard}>
                <div className={styles.scopeCardTop}>
                  <div className={styles.scopeCardTitle}>
                    <span>กิจกรรมภายในคณะ (DIT)</span>
                    <span className={styles.badgeScopeInternal}>ภายในวิทยาลัย</span>
                  </div>
                </div>
                <div className={styles.scopeMetricsRow}>
                  <div className={styles.scopeMetricCol}>
                    <span className={styles.scopeMetricColLabel}>กิจกรรมที่ประกาศ</span>
                    <strong className={styles.scopeMetricColVal}>{scopeBreakdown.internalJobs} กิจกรรม</strong>
                  </div>
                  <div className={styles.scopeMetricCol}>
                    <span className={styles.scopeMetricColLabel}>ชม.ทุนประกาศ</span>
                    <strong className={`${styles.scopeMetricColVal} ${styles.kpiSuccess}`}>
                      {scopeBreakdown.internalHours} ชม.
                    </strong>
                  </div>
                  <div className={styles.scopeMetricCol}>
                    <span className={styles.scopeMetricColLabel}>นักศึกษาเข้าร่วม</span>
                    <strong className={`${styles.scopeMetricColVal} ${styles.kpiPrimary}`}>
                      {scopeBreakdown.internalRegs} คน
                    </strong>
                  </div>
                </div>
              </div>

              <div className={styles.scopeCard}>
                <div className={styles.scopeCardTop}>
                  <div className={styles.scopeCardTitle}>
                    <span>กิจกรรมภายนอกคณะ</span>
                    <span className={styles.badgeScopeExternal}>ภายนอกวิทยาลัย</span>
                  </div>
                </div>
                <div className={styles.scopeMetricsRow}>
                  <div className={styles.scopeMetricCol}>
                    <span className={styles.scopeMetricColLabel}>กิจกรรมที่ประกาศ</span>
                    <strong className={styles.scopeMetricColVal}>{scopeBreakdown.externalJobs} กิจกรรม</strong>
                  </div>
                  <div className={styles.scopeMetricCol}>
                    <span className={styles.scopeMetricColLabel}>ชม.ทุนประกาศ</span>
                    <strong className={`${styles.scopeMetricColVal} ${styles.kpiSuccess}`}>
                      {scopeBreakdown.externalHours} ชม.
                    </strong>
                  </div>
                  <div className={styles.scopeMetricCol}>
                    <span className={styles.scopeMetricColLabel}>นักศึกษาเข้าร่วม</span>
                    <strong className={`${styles.scopeMetricColVal} ${styles.kpiPrimary}`}>
                      {scopeBreakdown.externalRegs} คน
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Top Places / Locations */}
          <div className={styles.cardSection}>
            <div className={styles.sectionHeader}>
              <h3>สถานที่ของกิจกรรม</h3>
              <div className={styles.locationHeaderRight}>
                <span>5 อันดับสถานที่จัดกิจกรรม</span>
                {allLocationBreakdown.length > 0 && (
                  <button
                    type="button"
                    className={styles.viewAllLocationsBtn}
                    onClick={() => setShowAllLocationsModal(true)}
                  >
                    ดูทั้งหมด ({allLocationBreakdown.length})
                  </button>
                )}
              </div>
            </div>

            <div className={styles.locationList}>
              {locationBreakdown.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                  ยังไม่มีข้อมูลสถานที่จัดกิจกรรม
                </div>
              ) : (
                locationBreakdown.map((loc) => (
                  <div key={loc.location} className={styles.locationItem}>
                    <span className={styles.locationName}>{loc.location}</span>
                    <span className={styles.locationStat}>
                      <strong>{loc.jobs} กิจกรรม</strong> ({loc.hours} ชม. • {loc.regs} คน)
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Major & Faculty Breakdown Section */}
        <section className={styles.cardSection}>
          <div className={styles.sectionHeader}>
            <h3>สถิตินักศึกษาที่เข้าร่วมแยกตาม คณะ / สาขาวิชา</h3>
            <span>{filteredData.registrations.length} คน-ครั้ง</span>
          </div>

          <div className={styles.majorBarList}>
            {majorBreakdown.map((m) => (
              <div key={m.name} className={styles.majorBarItem}>
                <div className={styles.majorBarTop}>
                  <span className={styles.majorName}>{m.name}</span>
                  <span className={styles.majorCounts}>
                    <strong>{m.regs} คน</strong> • {m.percentage}%
                  </span>
                </div>
                <div className={styles.barTrack}>
                  <div className={styles.barFill} style={{ width: `${m.percentage}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive Month Calendar Section synced with Table */}
        <DashboardCalendar
          jobs={filteredData.jobs}
          selectedDate={calendarSelectedDate}
          onSelectDate={(d) => setCalendarSelectedDate(d)}
          onOpenDayDetail={(d) => setModalDetailDate(d)}
          selectedMajor={selectedMajor}
        />

        {/* Detailed Section: Toggle between Jobs List and Registrations List */}
        <section className={styles.tableCard}>
          <div className={styles.tableHeaderRow}>
            <div className={styles.viewSwitchBar}>
              <button
                type="button"
                className={`${styles.viewSwitchBtn} ${activeDetailTab === 'jobs' ? styles.viewSwitchBtnActive : ''}`}
                onClick={() => setActiveDetailTab('jobs')}
              >
                รายการกิจกรรมที่ประกาศ ({jobRows.length} กิจกรรม)
              </button>
              <button
                type="button"
                className={`${styles.viewSwitchBtn} ${activeDetailTab === 'students' ? styles.viewSwitchBtnActive : ''}`}
                onClick={() => setActiveDetailTab('students')}
              >
                รายชื่อนักศึกษาที่ลงทะเบียน ({tableRows.length} คน)
              </button>
            </div>

            <div className={styles.tableHeaderActions}>
              {activeDetailTab === 'students' && tableRows.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyFilteredStudents}
                  className={styles.copyFilteredBtn}
                  title="คัดลอกรายชื่อที่แสดงอยู่ลงคลิปบอร์ด"
                >
                  คัดลอกรายชื่อ ({tableRows.length})
                </button>
              )}
              {calendarSelectedDate && (
                <button
                  type="button"
                  onClick={() => setCalendarSelectedDate(null)}
                  className={styles.resetDateFilterBtn}
                  title="แสดงข้อมูลทุกวัน"
                >
                  ✕ แสดงทุกวัน
                </button>
              )}
              <input
                type="text"
                placeholder={
                  activeDetailTab === 'jobs'
                    ? 'ค้นหาชื่อกิจกรรม, หน้าที่, อาจารย์, สถานที่...'
                    : 'ค้นหาชื่อ, รหัส, หน้าที่, สาขา, ชื่อกิจกรรม...'
                }
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                className={`${styles.filterSelect} ${styles.tableSearchInput}`}
              />
            </div>
          </div>

          <div className={styles.tableScopeNotice}>
            <span>
              ข้อมูลแสดงผลตามช่วงเวลาและตัวกรองที่เลือก (<strong>{activeTablePeriodLabel}</strong>)
            </span>
          </div>

          {/* TAB 1: JOBS TABLE & MOBILE CARDS */}
          {activeDetailTab === 'jobs' && (
            <>
              {/* Desktop/Tablet Table View for Jobs */}
              <div className={styles.tableWrapper}>
                {jobRows.length === 0 ? (
                  <div className={styles.emptyTable}>ไม่พบประกาศกิจกรรมในช่วงเวลาหรือตัวกรองนี้</div>
                ) : (
                  <table className={styles.dataTable}>
                    <thead>
                      <tr>
                        <th>วันที่จัดกิจกรรม</th>
                        <th>ชื่อกิจกรรม</th>
                        <th>ประเภทกิจกรรม</th>
                        <th>ผู้ประกาศ / หน่วยงาน</th>
                        <th>สถานที่นัดหมาย</th>
                        <th>กะ / หน้าที่ / ชั่วโมงทุน</th>
                        <th>ที่นั่งรับ (ลงแล้ว / รับได้)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobRows.map((job) => {
                        const totalCap = job.shifts.reduce((s, sh) => s + sh.capacity, 0);
                        const totalReg = job.shifts.reduce((s, sh) => s + sh.registrations.length, 0);
                        const totalJobHours = getJobAnnouncedHours(job);
                        const shiftGroups = groupJobShifts(job.shifts);
                        const isRolesMode = job.shift_mode === 'roles';
                        const isExt = job.job_type === 'external';
                        const jobDuties = Array.from(
                          new Set(job.shifts.map((s) => (s.duty_name || '').trim()).filter(Boolean))
                        );
                        const jobRestrictedMajors = Array.from(
                          new Set(job.shifts.flatMap((s) => sanitizeAllowedMajors(s.allowed_majors)))
                        );

                        return (
                          <tr key={job.id}>
                            <td>{job.date}</td>
                            <td>
                              <strong>{job.title}</strong>
                            </td>
                            <td>
                              <span className={isExt ? styles.badgeScopeExternal : styles.badgeScopeInternal}>
                                {isExt ? 'กิจกรรมภายนอกคณะ' : 'กิจกรรมภายในคณะ'}
                              </span>
                            </td>
                            <td>
                              <div>{job.teacher_name}</div>
                              {job.teacher_contact && (
                                <div style={{ fontSize: '0.76rem', color: '#1d4ed8', marginTop: '2px' }}>
                                  ติดต่อ {job.teacher_contact}
                                </div>
                              )}
                            </td>
                            <td>{job.location || 'ไม่ระบุ'}</td>
                            <td style={{ whiteSpace: 'normal', minWidth: '185px' }}>
                              <div>
                                {isRolesMode ? (
                                  <>
                                    <strong>ไม่แบ่งกะ (ทั้งกิจกรรม)</strong> • รวม {totalJobHours} ชม.
                                    {job.shifts.length > 0 && (
                                      <span style={{ color: '#64748b', fontSize: '0.8rem' }}>
                                        {' '}({job.shifts.length} หน้าที่)
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <strong>{shiftGroups.length} กะ</strong>
                                    {job.shifts.length > shiftGroups.length && (
                                      <span style={{ color: '#64748b', fontSize: '0.8rem' }}>
                                        {' '}({job.shifts.length} หน้าที่)
                                      </span>
                                    )}{' '}
                                    (รวม {totalJobHours} ชม.)
                                  </>
                                )}
                              </div>
                              {(jobDuties.length > 0 || jobRestrictedMajors.length > 0) && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                                  {jobDuties.map((d) => (
                                    <span key={d} className={styles.dutyTag}>
                                      {d}
                                    </span>
                                  ))}
                                  {jobRestrictedMajors.length > 0 && (
                                    <span
                                      className={styles.majorConstraintTag}
                                      title={`จำกัดสาขา ${jobRestrictedMajors.join(', ')}`}
                                    >
                                      เฉพาะ {jobRestrictedMajors.map((m) => getMajorShortCode(m)).join(', ')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td>
                              <strong>{totalReg}/{totalCap} ที่</strong>{' '}
                              <span style={{ fontSize: '0.78rem', color: totalReg >= totalCap ? '#dc2626' : '#16a34a' }}>
                                ({totalReg >= totalCap ? 'เต็ม' : `ว่าง ${totalCap - totalReg}`})
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Mobile Card List View for Jobs */}
              <div className={styles.mobileCardList}>
                {jobRows.length === 0 ? (
                  <div className={styles.emptyTable}>ไม่พบประกาศกิจกรรมในช่วงเวลาหรือตัวกรองนี้</div>
                ) : (
                  <>
                    {visibleMobileJobs.map((job) => {
                    const totalCap = job.shifts.reduce((s, sh) => s + sh.capacity, 0);
                    const totalReg = job.shifts.reduce((s, sh) => s + sh.registrations.length, 0);
                    const totalJobHours = getJobAnnouncedHours(job);
                    const shiftGroups = groupJobShifts(job.shifts);
                    const isRolesMode = job.shift_mode === 'roles';
                    const isExt = job.job_type === 'external';
                    const jobDuties = Array.from(
                      new Set(job.shifts.map((s) => (s.duty_name || '').trim()).filter(Boolean))
                    );
                    const jobRestrictedMajors = Array.from(
                      new Set(job.shifts.flatMap((s) => sanitizeAllowedMajors(s.allowed_majors)))
                    );

                    return (
                      <div key={`mj-${job.id}`} className={styles.mobileRegCard}>
                        <div className={styles.mobileCardTopRow}>
                          <span className={styles.mobileCardDateBadge}>{formatThaiDate(job.date)}</span>
                          <div className={styles.mobileCardBadges}>
                            <span className={isExt ? styles.badgeScopeExternal : styles.badgeScopeInternal}>
                              {isExt ? 'กิจกรรมภายนอกคณะ' : 'กิจกรรมภายในคณะ'}
                            </span>
                            <span className={styles.mobileHoursBadge}>{totalJobHours} ชม.</span>
                          </div>
                        </div>

                        <div className={styles.mobileCardJob}>
                          <strong className={styles.mobileCardJobTitle}>{job.title}</strong>
                          <span className={styles.mobileCardJobShift}>
                            ผู้ประกาศ {job.teacher_name}
                            {job.teacher_contact ? ` (ติดต่อ ${job.teacher_contact})` : ''} • สถานที่{' '}
                            {job.location || 'ไม่ระบุ'}
                          </span>
                        </div>

                        <div className={styles.mobileCardStudent}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                            <span>
                              {isRolesMode ? (
                                <>
                                  รูปแบบ <strong>ไม่แบ่งกะ ({job.shifts.length} หน้าที่)</strong>
                                </>
                              ) : (
                                <>
                                  จำนวนกะ{' '}
                                  <strong>
                                    {shiftGroups.length} ช่วงเวลา
                                    {job.shifts.length > shiftGroups.length
                                      ? ` (${job.shifts.length} หน้าที่)`
                                      : ''}
                                  </strong>
                                </>
                              )}
                            </span>
                            <span>
                              ผู้ลงทะเบียน{' '}
                              <strong style={{ color: totalReg >= totalCap ? '#dc2626' : '#16a34a' }}>
                                {totalReg}/{totalCap} คน
                              </strong>
                            </span>
                          </div>
                          {(jobDuties.length > 0 || jobRestrictedMajors.length > 0) && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                              {jobDuties.map((d) => (
                                <span key={d} className={styles.dutyTag}>
                                  หน้าที่ {d}
                                </span>
                              ))}
                              {jobRestrictedMajors.length > 0 && (
                                <span className={styles.majorConstraintTag}>
                                  เฉพาะ {jobRestrictedMajors.map((m) => getMajorShortCode(m)).join(', ')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                    {renderMobilePaginationFooter(visibleMobileJobs.length, jobRows.length)}
                  </>
                )}
              </div>
            </>
          )}

          {/* TAB 2: STUDENTS REGISTRATIONS FOLDER ACCORDION BY JOB */}
          {activeDetailTab === 'students' && (
            groupedRegistrationFolders.length === 0 ? (
              <div className={styles.emptyTable}>ไม่พบรายการลงทะเบียนในช่วงเวลานี้</div>
            ) : (
              <div className={styles.folderSectionWrap}>
                <div className={styles.folderToolbarRow}>
                  <span className={styles.folderSummaryCount}>
                    โฟลเดอร์รายชื่อกิจกรรมทั้งหมด {groupedRegistrationFolders.length} กิจกรรม ({tableRows.length} คน) — กดที่ชื่อกิจกรรมเพื่อเปิดดูรายชื่อ
                  </span>
                  <div className={styles.folderToolbarActions}>
                    <button
                      type="button"
                      className={styles.folderActionBtn}
                      onClick={handleExpandAllFolders}
                    >
                      เปิดทุกโฟลเดอร์
                    </button>
                    <button
                      type="button"
                      className={styles.folderActionBtn}
                      onClick={handleCollapseAllFolders}
                    >
                      พับเก็บทั้งหมด
                    </button>
                  </div>
                </div>

                <div className={styles.folderList}>
                  {groupedRegistrationFolders.map((folder) => {
                    const isOpen = isFolderExpanded(folder.jobId);
                    return (
                      <div
                        key={folder.jobId}
                        className={`${styles.folderCard} ${isOpen ? styles.folderCardOpen : ''}`}
                      >
                        <button
                          type="button"
                          className={styles.folderHeaderBtn}
                          onClick={() => handleToggleFolder(folder.jobId)}
                          aria-expanded={isOpen}
                        >
                          <div className={styles.folderHeaderLeft}>
                            <span className={styles.folderIconBox} aria-hidden="true">
                              {isOpen ? (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M5 19a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4l2 3h9a2 2 0 0 1 2 2v1" />
                                  <path d="M2 10h20l-2 9H4l-2-9z" />
                                </svg>
                              ) : (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                                </svg>
                              )}
                            </span>

                            <div className={styles.folderTitleBlock}>
                              <div className={styles.folderTitleTop}>
                                <strong className={styles.folderJobTitle}>{folder.jobTitle}</strong>
                                <span className={styles.folderDateBadge}>{formatThaiDate(folder.jobDate)}</span>
                                <span
                                  className={
                                    folder.jobScope === 'external'
                                      ? styles.badgeScopeExternal
                                      : styles.badgeScopeInternal
                                  }
                                >
                                  {folder.jobScope === 'external' ? 'กิจกรรมภายนอกคณะ' : 'กิจกรรมภายในคณะ'}
                                </span>
                              </div>
                              <div className={styles.folderSubMeta}>
                                ผู้ประกาศ {folder.teacherName} • สถานที่ {folder.location || 'ไม่ระบุ'}
                              </div>
                            </div>
                          </div>

                          <div className={styles.folderHeaderRight}>
                            <span className={styles.folderCountBadge}>
                              {folder.rows.length} คนลงทะเบียน
                            </span>
                            <span className={styles.folderChevron} aria-hidden="true">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="6 9 12 15 18 9" />
                              </svg>
                            </span>
                          </div>
                        </button>

                        {isOpen && (
                          <div className={styles.folderBody}>
                            <div className={styles.folderBodyTop}>
                              <span className={styles.folderBodyLabel}>
                                รายชื่อผู้ลงทะเบียน ({folder.rows.length} คน)
                              </span>
                              <button
                                type="button"
                                className={styles.folderCopyBtn}
                                onClick={() => handleCopyFolderStudents(folder)}
                              >
                                คัดลอกรายชื่อ ({folder.rows.length})
                              </button>
                            </div>

                            {/* Desktop/Tablet Table View inside Folder */}
                            <div className={styles.tableWrapper}>
                              <table className={styles.dataTable}>
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>กะ / ช่วงเวลา</th>
                                    <th>หน้าที่ / ตำแหน่ง</th>
                                    <th>รหัสนักศึกษา</th>
                                    <th>ชื่อ - นามสกุล</th>
                                    <th>คณะ / สาขาวิชา</th>
                                    <th>ทุนการศึกษา</th>
                                    <th>ชม.ทุน</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {folder.rows.map((r, i) => (
                                    <tr key={`${r.regId}-${i}`}>
                                      <td>{i + 1}</td>
                                      <td>
                                        <div>
                                          {r.shiftMode === 'roles' || r.shiftLabel === 'ตลอดงาน'
                                            ? `ทั้งกิจกรรม (${r.timeRange})`
                                            : `${r.shiftLabel} (${r.timeRange})`}
                                        </div>
                                        {r.allowedMajors.length > 0 && (
                                          <div style={{ fontSize: '0.72rem', color: '#1d4ed8', marginTop: '2px' }}>
                                            เฉพาะ {r.allowedMajors.map((m) => getMajorShortCode(m)).join(', ')}
                                          </div>
                                        )}
                                      </td>
                                      <td>
                                        {r.dutyName ? (
                                          <span className={styles.dutyTag}>{r.dutyName}</span>
                                        ) : (
                                          <span style={{ color: '#94a3b8' }}>-</span>
                                        )}
                                      </td>
                                      <td>
                                        <code>{r.studentId}</code>
                                      </td>
                                      <td>
                                        <strong>{r.studentName}</strong>
                                        {r.attended && (
                                          <span
                                            style={{
                                              display: 'inline-block',
                                              marginLeft: '6px',
                                              padding: '1px 6px',
                                              borderRadius: '999px',
                                              fontSize: '0.7rem',
                                              fontWeight: 600,
                                              background: '#dcfce7',
                                              color: '#15803d',
                                              border: '1px solid #86efac',
                                            }}
                                          >
                                            เช็กชื่อช่วยงานแล้ว
                                          </span>
                                        )}
                                        {r.phone && (
                                          <div style={{ fontSize: '0.78rem', color: '#0369a1', marginTop: '2px' }}>
                                            โทร{' '}
                                            <a href={`tel:${r.phone}`} style={{ color: '#0284c7', textDecoration: 'none' }}>
                                              {r.phone}
                                            </a>
                                          </div>
                                        )}
                                      </td>
                                      <td>{r.faculty}</td>
                                      <td>
                                        <span
                                          className={`${styles.tableTag} ${
                                            isKysScholarship(r.scholarshipName) ? styles.tagKys : styles.tagOther
                                          }`}
                                        >
                                          {r.scholarshipName || 'ไม่ระบุ'}
                                        </span>
                                        {r.transferNote && (
                                          <div style={{ fontSize: '0.74rem', color: '#6d28d9', marginTop: '3px', whiteSpace: 'normal', maxWidth: '220px' }}>
                                            โอนชั่วโมง {r.transferNote}
                                          </div>
                                        )}
                                      </td>
                                      <td>
                                        <strong>{r.hours}</strong>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            {/* Mobile Student Cards inside Folder */}
                            <div className={styles.mobileCardList}>
                              {folder.rows.map((r, i) => (
                                <div key={`fm-${r.regId}-${i}`} className={styles.folderMobileStudentCard}>
                                  <div className={styles.folderMobileTopRow}>
                                    <span className={styles.folderMobileIdx}>#{i + 1}</span>
                                    <div className={styles.mobileCardBadges}>
                                      <span className={styles.mobileHoursBadge}>{r.hours} ชม.</span>
                                      {r.attended && (
                                        <span
                                          style={{
                                            padding: '2px 7px',
                                            borderRadius: '999px',
                                            fontSize: '0.7rem',
                                            fontWeight: 600,
                                            background: '#dcfce7',
                                            color: '#15803d',
                                            border: '1px solid #86efac',
                                          }}
                                        >
                                          เช็กชื่อช่วยงานแล้ว
                                        </span>
                                      )}
                                      <span
                                        className={`${styles.tableTag} ${
                                          isKysScholarship(r.scholarshipName) ? styles.tagKys : styles.tagOther
                                        }`}
                                      >
                                        {r.scholarshipName || 'ไม่ระบุ'}
                                      </span>
                                    </div>
                                  </div>

                                  <div className={styles.mobileCardStudent}>
                                    <div className={styles.mobileStudentName}>{r.studentName}</div>
                                    <div className={styles.mobileStudentMeta}>
                                      <span className={styles.mobileStudentId}>รหัส {r.studentId}</span>
                                      <span className={styles.mobileStudentMajor}>• {r.faculty}</span>
                                    </div>
                                  </div>

                                  <div className={styles.mobileCardJob}>
                                    <span className={styles.mobileCardJobShift}>
                                      {r.shiftMode === 'roles' || r.shiftLabel === 'ตลอดงาน'
                                        ? `เวลา ${r.timeRange} (ทั้งกิจกรรม)`
                                        : `${r.shiftLabel} (${r.timeRange})`}
                                    </span>
                                    {r.dutyName && (
                                      <div style={{ marginTop: '4px' }}>
                                        <span className={styles.dutyTag}>หน้าที่ {r.dutyName}</span>
                                      </div>
                                    )}
                                    {r.transferNote && (
                                      <div style={{ fontSize: '0.76rem', color: '#6d28d9', marginTop: '4px' }}>
                                        โอนชั่วโมง {r.transferNote}
                                      </div>
                                    )}
                                  </div>

                                  {r.phone && (
                                    <div className={styles.mobileCardActionRow}>
                                      <a href={`tel:${r.phone}`} className={styles.mobileCallBtn}>
                                        <svg
                                          width="14"
                                          height="14"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                        >
                                          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                        </svg>
                                        โทร {r.phone}
                                      </a>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          )}
        </section>
      </div>

      {/* All Locations Table Modal */}
      <LocationsModal
        isOpen={showAllLocationsModal}
        locations={allLocationBreakdown}
        onClose={() => setShowAllLocationsModal(false)}
      />

      {/* Teacher Filter Backup & Restore Modal */}
      <TeacherFilterBackupModal
        isOpen={showTeacherBackupModal}
        teachers={teacherBackupItems}
        saving={teacherFilterSaving}
        onHideTeacher={(name) => handleTeacherFilterAction('hide', name)}
        onRestoreTeacher={(name) => handleTeacherFilterAction('restore', name)}
        onRestoreAll={() => handleTeacherFilterAction('restore_all')}
        onClose={() => setShowTeacherBackupModal(false)}
      />

      {/* Teacher PIN Management Modal for Master Admin */}
      <PinManagementModal
        isOpen={showPinManageModal}
        masterPin={teacherPin}
        onMasterPinChanged={(newPin) => {
          setTeacherPin(newPin);
          sessionStorage.setItem('dit_teacher_pin', newPin);
          sessionStorage.setItem('dit_teacher_role', 'admin');
        }}
        onClose={() => setShowPinManageModal(false)}
        showToast={showToast}
      />

      {/* Day Detail Modal for full drill-down directly in Dashboard */}
      {modalDetailDate && (
        <DayDetailModal
          dateStr={modalDetailDate}
          jobs={jobs.filter((j) => j.date === modalDetailDate)}
          isTeacherMode={true}
          teacherPin={teacherPin}
          onClose={() => setModalDetailDate(null)}
          onCreateJobForDate={() => {}}
          onEditJob={() => {}}
          onDeleteJob={() => {}}
          onRefresh={fetchJobs}
        />
      )}
    </div>
  );
}
