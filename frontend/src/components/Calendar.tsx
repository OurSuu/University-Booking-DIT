'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  JobAnnouncement,
  normalizeMajorName,
  sanitizeAllowedMajors,
  getMajorShortCode,
  getJobScholarshipPolicy,
  groupJobShifts,
  getTodayStr,
  getDaysUntilJob,
} from '@/types';
import { useToast } from './Toast';
import BookingModal from './BookingModal';
import ConfirmModal from './ConfirmModal';
import DayDetailModal, { formatThaiDate } from './DayDetailModal';
import styles from './Calendar.module.css';

function summarizeJobRolesAndMajors(job: JobAnnouncement) {
  const duties = Array.from(
    new Set(job.shifts.map((s) => (s.duty_name || '').trim()).filter(Boolean))
  );
  const restrictedMajors = Array.from(
    new Set(job.shifts.flatMap((s) => sanitizeAllowedMajors(s.allowed_majors)))
  );
  const hasUnrestrictedShift = job.shifts.some(
    (s) => sanitizeAllowedMajors(s.allowed_majors).length === 0
  );
  const majorRestrictionText =
    restrictedMajors.length > 0
      ? `${hasUnrestrictedShift ? 'มีตำแหน่งเฉพาะ' : 'เฉพาะ'} ${restrictedMajors
          .map((m) => getMajorShortCode(m))
          .join(', ')}`
      : '';
  return { duties, restrictedMajors, majorRestrictionText };
}

const DAYS_OF_WEEK = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const THAI_MONTH_NAMES = [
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

export default function Calendar() {
  const today = new Date();
  const { showToast } = useToast();

  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [jobs, setJobs] = useState<JobAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Student lookup
  const [filterAvailableOnly, setFilterAvailableOnly] = useState(false);
  const [filterKysOnly, setFilterKysOnly] = useState(false);
  const [filterKysStrictOnly, setFilterKysStrictOnly] = useState(false);
  const [filterNonKysOnly, setFilterNonKysOnly] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');

  // Teacher mode state
  const [teacherPin, setTeacherPin] = useState('');
  const [teacherRole, setTeacherRole] = useState<'admin' | 'teacher'>('teacher');
  const [teacherName, setTeacherName] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinVerifying, setPinVerifying] = useState(false);
  const [pendingActionAfterPin, setPendingActionAfterPin] = useState<
    (() => void) | null
  >(null);

  // Restore teacher PIN and role from session storage if available
  useEffect(() => {
    const savedPin = sessionStorage.getItem('dit_teacher_pin');
    const savedRole = sessionStorage.getItem('dit_teacher_role') as
      | 'admin'
      | 'teacher'
      | null;
    const savedName = sessionStorage.getItem('dit_teacher_name');
    if (savedPin) {
      setTeacherPin(savedPin);
      if (savedRole) setTeacherRole(savedRole);
      if (savedName) setTeacherName(savedName);
    }
  }, []);

  // Modals
  const [dayDetailDate, setDayDetailDate] = useState<string | null>(null);
  const [showJobFormModal, setShowJobFormModal] = useState(false);
  const [editingJob, setEditingJob] = useState<JobAnnouncement | null>(null);
  const [selectedDateForCreate, setSelectedDateForCreate] = useState<
    string | null
  >(null);
  const [deletingJob, setDeletingJob] = useState<JobAnnouncement | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const isTeacherMode = Boolean(teacherPin);
  const todayStr = getTodayStr();

  const fetchJobs = useCallback(async (silent = false) => {
    try {
      const res = await fetch(`/api/jobs?t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      setJobs(data);
      setError(null);
    } catch {
      if (!silent) {
        setError('ไม่สามารถดึงข้อมูลปฏิทินงานจากเซิร์ฟเวอร์ได้');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchJobs(false);

    let lastFetchTime = Date.now();
    const triggerBackgroundSync = () => {
      if (document.visibilityState !== 'hidden') {
        lastFetchTime = Date.now();
        fetchJobs(true);
      }
    };

    const intervalId = setInterval(() => {
      triggerBackgroundSync();
    }, 2000);

    const handleTouchOrPointer = () => {
      if (Date.now() - lastFetchTime > 1500) {
        triggerBackgroundSync();
      }
    };

    window.addEventListener('focus', triggerBackgroundSync);
    window.addEventListener('pageshow', triggerBackgroundSync);
    window.addEventListener('online', triggerBackgroundSync);
    document.addEventListener('visibilitychange', triggerBackgroundSync);
    window.addEventListener('touchstart', handleTouchOrPointer, { passive: true });

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', triggerBackgroundSync);
      window.removeEventListener('pageshow', triggerBackgroundSync);
      window.removeEventListener('online', triggerBackgroundSync);
      document.removeEventListener('visibilitychange', triggerBackgroundSync);
      window.removeEventListener('touchstart', handleTouchOrPointer);
    };
  }, [fetchJobs]);

  const requireTeacherAuth = (action: () => void) => {
    if (isTeacherMode) {
      action();
    } else {
      setPendingActionAfterPin(() => action);
      setPinError(null);
      setShowPinModal(true);
    }
  };

  const handleVerifyPin = async (inputPin?: string) => {
    if (!inputPin) return;
    setPinVerifying(true);
    setPinError(null);
    try {
      const res = await fetch('/api/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: inputPin }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setPinError(data.error || 'รหัส PIN อาจารย์ไม่ถูกต้อง');
        setPinVerifying(false);
        return;
      }

      setTeacherPin(inputPin);
      const role = data.role || 'teacher';
      const name = data.teacher_name || '';
      setTeacherRole(role);
      setTeacherName(name);

      sessionStorage.setItem('dit_teacher_pin', inputPin);
      sessionStorage.setItem('dit_teacher_role', role);
      sessionStorage.setItem('dit_teacher_name', name);

      setShowPinModal(false);
      setPinVerifying(false);
      showToast(
        `เปิดโหมดอาจารย์เรียบร้อย - ${name} (${
          role === 'admin' ? 'ผู้ดูแลระบบ' : 'อาจารย์'
        })`,
        'success'
      );

      if (pendingActionAfterPin) {
        const fn = pendingActionAfterPin;
        setPendingActionAfterPin(null);
        fn();
      }
    } catch {
      setPinError('ไม่สามารถตรวจสอบรหัส PIN ได้');
      setPinVerifying(false);
    }
  };

  const goToPrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const goToNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const goToCurrentMonth = () => {
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
  };

  // Filtered jobs
  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      const totalCap = job.shifts.reduce((sum, s) => sum + s.capacity, 0);
      const totalReg = job.shifts.reduce(
        (sum, s) => sum + s.registrations.length,
        0
      );
      const hasAvailable = totalReg < totalCap;

      const policy = getJobScholarshipPolicy(job);
      if (filterAvailableOnly && !hasAvailable) return false;
      if (filterKysOnly && policy === 'non_kys') return false;
      if (filterKysStrictOnly && policy !== 'kys_only') return false;
      if (filterNonKysOnly && policy === 'kys_only') return false;
      return true;
    });
  }, [jobs, filterAvailableOnly, filterKysOnly, filterKysStrictOnly, filterNonKysOnly]);

  // Student search matches (strictly student ID only for PDPA privacy)
  const myRegistrations = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return [];
    const results: {
      job: JobAnnouncement;
      shiftLabel: string;
      dutyName: string;
      timeRange: string;
      hours: number;
      studentName: string;
      studentId: string;
      faculty: string;
      scholarshipName: string;
    }[] = [];

    for (const job of jobs) {
      for (const shift of job.shifts) {
        for (const reg of shift.registrations) {
          if (reg.student_id.toLowerCase().includes(q)) {
            results.push({
              job,
              shiftLabel: shift.label,
              dutyName: shift.duty_name || '',
              timeRange: shift.time_range,
              hours: shift.hours,
              studentName: reg.student_name,
              studentId: reg.student_id,
              faculty: normalizeMajorName(reg.faculty),
              scholarshipName: reg.scholarship_name,
            });
          }
        }
      }
    }
    return results;
  }, [jobs, studentSearch]);

  // Monthly statistics
  const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
  const monthStats = useMemo(() => {
    const monthJobs = jobs.filter((j) => j.date.startsWith(monthPrefix));
    let totalSeats = 0;
    let totalRegistered = 0;
    let kysEligibleCount = 0;
    let meritEligibleCount = 0;

    for (const j of monthJobs) {
      const policy = getJobScholarshipPolicy(j);
      if (policy !== 'non_kys') {
        kysEligibleCount++;
      }
      if (policy !== 'kys_only') {
        meritEligibleCount++;
      }
      for (const s of j.shifts) {
        totalSeats += s.capacity;
        totalRegistered += s.registrations.length;
      }
    }

    return {
      totalJobs: monthJobs.length,
      availableSeats: Math.max(0, totalSeats - totalRegistered),
      totalRegistered,
      kysEligibleCount,
      meritEligibleCount,
    };
  }, [jobs, monthPrefix]);

  // Build calendar cells (42 cells)
  const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(currentYear, currentMonth, 0).getDate();

  const calendarCells: { day: number; inMonth: boolean; dateStr: string }[] = [];

  for (let i = firstDayOfMonth - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    const pm = currentMonth === 0 ? 11 : currentMonth - 1;
    const py = currentMonth === 0 ? currentYear - 1 : currentYear;
    calendarCells.push({
      day: d,
      inMonth: false,
      dateStr: `${py}-${String(pm + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    calendarCells.push({
      day: d,
      inMonth: true,
      dateStr: `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    });
  }

  const remaining = 42 - calendarCells.length;
  for (let d = 1; d <= remaining; d++) {
    const nm = currentMonth === 11 ? 0 : currentMonth + 1;
    const ny = currentMonth === 11 ? currentYear + 1 : currentYear;
    calendarCells.push({
      day: d,
      inMonth: false,
      dateStr: `${ny}-${String(nm + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    });
  }

  const getJobsForDate = (dateStr: string): JobAnnouncement[] =>
    filteredJobs.filter((j) => j.date === dateStr);

  const getAllJobsForDate = (dateStr: string): JobAnnouncement[] =>
    jobs.filter((j) => j.date === dateStr);

  const handleOpenCreateJob = (dateStr?: string) => {
    const targetDate =
      dateStr && getDaysUntilJob(dateStr, todayStr) >= 0 ? dateStr : todayStr;
    requireTeacherAuth(() => {
      setDayDetailDate(null);
      setEditingJob(null);
      setSelectedDateForCreate(targetDate);
      setShowJobFormModal(true);
    });
  };

  const handleEditJob = (job: JobAnnouncement) => {
    requireTeacherAuth(() => {
      setDayDetailDate(null);
      setEditingJob(job);
      setSelectedDateForCreate(job.date);
      setShowJobFormModal(true);
    });
  };

  const handleDeleteJobRequest = (job: JobAnnouncement) => {
    requireTeacherAuth(() => {
      setDayDetailDate(null);
      setDeletingJob(job);
    });
  };

  const handleDeleteJobConfirm = async () => {
    if (!deletingJob) return;
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/jobs/${deletingJob.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherPin }),
      });
      if (res.status === 404) {
        setJobs((prev) => prev.filter((j) => j.id !== deletingJob.id));
        showToast('ลบประกาศกิจกรรมเรียบร้อยแล้ว', 'success');
        fetchJobs();
      } else if (!res.ok) {
        const data = await res.json();
        showToast(data.error || 'ไม่สามารถลบประกาศกิจกรรมได้', 'error');
      } else {
        setJobs((prev) => prev.filter((j) => j.id !== deletingJob.id));
        showToast('ลบประกาศกิจกรรมเรียบร้อยแล้ว', 'success');
        fetchJobs();
      }
    } catch {
      showToast('ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้', 'error');
    }
    setDeleteLoading(false);
    setDeletingJob(null);
  };

  const handleJobFormSuccess = (
    action: 'created' | 'updated',
    savedJob?: JobAnnouncement
  ) => {
    setShowJobFormModal(false);
    setEditingJob(null);
    setSelectedDateForCreate(null);
    if (savedJob) {
      setJobs((prev) => {
        const exists = prev.some((j) => j.id === savedJob.id);
        const next = exists
          ? prev.map((j) => (j.id === savedJob.id ? savedJob : j))
          : [...prev, savedJob];
        return next.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      });
    }
    fetchJobs();
    showToast(
      action === 'created'
        ? 'สร้างประกาศกิจกรรมใหม่ขึ้นปฏิทินเรียบร้อยแล้ว!'
        : 'อัปเดตข้อมูลประกาศกิจกรรมเรียบร้อยแล้ว!',
      'success'
    );
  };

  return (
    <div className={styles.pageWrapper}>
      <div className={styles.container}>
        {/* Top Navbar / Hero Banner */}
        <header className={styles.topBar}>
          <div className={styles.brandSection}>
            <div className={styles.brandHeaderRow}>
              <img
                src="/dit-logo.png"
                alt="DIT RSU Logo"
                className={styles.ditLogo}
              />
              <div>
                <div className={styles.brandBadge}>
                  วิทยาลัยนวัตกรรมดิจิทัลเทคโนโลยี • มหาวิทยาลัยรังสิต (DIT RSU)
                </div>
                <h1 className={styles.mainTitle}>
                  ระบบปฏิทินประกาศกิจกรรมและลงทะเบียนชั่วโมงทุน
                </h1>
              </div>
            </div>
            <p className={styles.subTitle}>
              นักศึกษาสามารถเลือกดูกิจกรรม ชั่วโมงทุน และลงทะเบียนได้ทันที • เมื่อลงทะเบียนแล้วจะไม่สามารถถอนชื่อได้ด้วยตนเอง หากมีเหตุจำเป็นโปรดติดต่ออาจารย์ผู้รับผิดชอบกิจกรรมเพื่อถอนชื่อ
            </p>
          </div>

          <div className={styles.teacherToolbar}>
            <Link
              href="/dashboard"
              className={styles.dashboardLinkBtn}
              title={
                teacherRole === 'admin'
                  ? 'แดชบอร์ดสถิติและจัดการรหัสผ่านอาจารย์ (สำหรับผู้ดูแลระบบ)'
                  : 'แดชบอร์ดสถิติสำหรับอาจารย์ผู้ดูแลระบบ'
              }
            >
              {teacherRole === 'admin' ? 'แดชบอร์ด & จัดการรหัสผ่าน' : 'แดชบอร์ดสถิติ'}
            </Link>
            {isTeacherMode ? (
              <div className={styles.teacherActiveGroup}>
                <span className={styles.teacherActivePill}>
                  {teacherRole === 'admin'
                    ? 'โหมดผู้ดูแล (Admin)'
                    : `อาจารย์ ${teacherName || 'ผู้สอน'}`}
                </span>
                <button
                  className={styles.primaryActionBtn}
                  onClick={() => handleOpenCreateJob(todayStr)}
                >
                  + ประกาศกิจกรรมใหม่
                </button>
                <button
                  className={styles.lockBtn}
                  onClick={() => {
                    setTeacherPin('');
                    setTeacherRole('teacher');
                    setTeacherName('');
                    sessionStorage.removeItem('dit_teacher_pin');
                    sessionStorage.removeItem('dit_teacher_role');
                    sessionStorage.removeItem('dit_teacher_name');
                    showToast('ออกจากโหมดอาจารย์แล้ว', 'info');
                  }}
                >
                  สลับเป็นโหมดนักศึกษา
                </button>
              </div>
            ) : (
              <div className={styles.teacherActiveGroup}>
                <button
                  className={styles.teacherModeBtn}
                  onClick={() => {
                    setPendingActionAfterPin(null);
                    setPinError(null);
                    setShowPinModal(true);
                  }}
                >
                  สำหรับอาจารย์ (รหัสผ่าน)
                </button>
                <button
                  className={styles.primaryActionBtn}
                  onClick={() => handleOpenCreateJob(todayStr)}
                >
                  + สร้างประกาศกิจกรรม
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Monthly Stats Cards */}
        <section className={styles.statsGrid}>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>กิจกรรมที่ประกาศในเดือนนี้</span>
            <strong className={styles.statValue}>{monthStats.totalJobs} กิจกรรม</strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>จำนวนที่ว่างคงเหลือ</span>
            <strong className={`${styles.statValue} ${styles.statSuccess}`}>
              {monthStats.availableSeats} ที่นั่ง
            </strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>นักศึกษาลงทะเบียนแล้ว</span>
            <strong className={styles.statValue}>{monthStats.totalRegistered} คน</strong>
          </div>
          <div
            className={`${styles.statCard} ${styles.statCardClickable}`}
            onClick={() => {
              setFilterKysOnly((prev) => !prev);
              setFilterKysStrictOnly(false);
              setFilterNonKysOnly(false);
              setFilterAvailableOnly(false);
            }}
            title="คลิกเพื่อกรองกิจกรรมที่รองรับทุน กยศ."
          >
            <span className={styles.statLabel}>กิจกรรมที่รองรับทุน กยศ.</span>
            <strong className={`${styles.statValue} ${styles.statPrimary}`}>
              {monthStats.kysEligibleCount} กิจกรรม
            </strong>
          </div>
          <div
            className={`${styles.statCard} ${styles.statCardClickable}`}
            onClick={() => {
              setFilterNonKysOnly((prev) => !prev);
              setFilterKysOnly(false);
              setFilterKysStrictOnly(false);
              setFilterAvailableOnly(false);
            }}
            title="คลิกเพื่อกรองกิจกรรมที่รองรับทุนเรียนดี"
          >
            <span className={styles.statLabel}>กิจกรรมที่รองรับทุนเรียนดี</span>
            <strong className={`${styles.statValue} ${styles.statDanger}`}>
              {monthStats.meritEligibleCount} กิจกรรม
            </strong>
          </div>
        </section>

        {/* Controls: Month Navigation + Filters + Student Search */}
        <section className={styles.controlBar}>
          <div className={styles.monthNavGroup}>
            <button
              className={styles.navIconBtn}
              onClick={goToPrevMonth}
              aria-label="เดือนก่อนหน้า"
            >
              ◀
            </button>
            <h2 className={styles.monthTitle}>
              {THAI_MONTH_NAMES[currentMonth]} {currentYear + 543}{' '}
              <span className={styles.christianYear}>({currentYear})</span>
            </h2>
            <button
              className={styles.navIconBtn}
              onClick={goToNextMonth}
              aria-label="เดือนถัดไป"
            >
              ▶
            </button>
            <button className={styles.todayBtn} onClick={goToCurrentMonth}>
              วันนี้
            </button>
          </div>

          <div className={styles.filterAndSearchGroup}>
            <div className={styles.filterTabs}>
              <button
                className={`${styles.filterTab} ${
                  !filterAvailableOnly &&
                  !filterKysOnly &&
                  !filterKysStrictOnly &&
                  !filterNonKysOnly
                    ? styles.filterTabActive
                    : ''
                }`}
                onClick={() => {
                  setFilterAvailableOnly(false);
                  setFilterKysOnly(false);
                  setFilterKysStrictOnly(false);
                  setFilterNonKysOnly(false);
                }}
              >
                ทั้งหมด
              </button>
              <button
                className={`${styles.filterTab} ${
                  filterAvailableOnly ? styles.filterTabActive : ''
                }`}
                onClick={() => {
                  setFilterAvailableOnly((prev) => !prev);
                }}
              >
                เฉพาะที่ยังว่าง
              </button>
              <button
                className={`${styles.filterTab} ${
                  filterKysOnly ? styles.filterTabActive : ''
                }`}
                onClick={() => {
                  setFilterKysOnly((prev) => !prev);
                  setFilterKysStrictOnly(false);
                  setFilterNonKysOnly(false);
                }}
              >
                กยศ. ทำได้
              </button>
              <button
                className={`${styles.filterTab} ${
                  filterKysStrictOnly ? styles.filterTabActive : ''
                }`}
                onClick={() => {
                  setFilterKysStrictOnly((prev) => !prev);
                  setFilterKysOnly(false);
                  setFilterNonKysOnly(false);
                }}
              >
                เฉพาะ กยศ.
              </button>
              <button
                className={`${styles.filterTab} ${
                  filterNonKysOnly ? styles.filterTabActive : ''
                }`}
                onClick={() => {
                  setFilterNonKysOnly((prev) => !prev);
                  setFilterKysOnly(false);
                  setFilterKysStrictOnly(false);
                }}
              >
                ทุนเรียนดี
              </button>
            </div>

            <div className={styles.searchBox}>
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="ค้นหากิจกรรมที่ฉันลงไว้ (รหัส เช่น 6901234)"
                className={styles.searchInput}
              />
              {studentSearch && (
                <button
                  className={styles.clearSearchBtn}
                  onClick={() => setStudentSearch('')}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Student Search Results Drawer */}
        {studentSearch.trim() && (
          <section className={styles.searchResultBox}>
            <div className={styles.searchResultHeader}>
              <strong>
                ผลการค้นหาการลงทะเบียนสำหรับรหัสนักศึกษา &ldquo;{studentSearch.trim()}&rdquo; (
                {myRegistrations.length} รายการ)
              </strong>
            </div>
            {myRegistrations.length === 0 ? (
              <p className={styles.noSearchMatch}>
                ไม่พบประวัติการลงทะเบียนที่ตรงกับรหัสนักศึกษานี้
              </p>
            ) : (
              <div className={styles.searchResultList}>
                {myRegistrations.map((item, idx) => (
                  <div key={idx} className={styles.searchResultItem}>
                    <div>
                      <span className={styles.searchDateBadge}>
                        {formatThaiDate(item.job.date)}
                      </span>
                      <strong>{item.job.title}</strong> —{' '}
                      {item.job.shift_mode === 'roles' || item.shiftLabel === 'ตลอดงาน'
                        ? `${item.dutyName ? `หน้าที่ ${item.dutyName}` : 'ร่วมกิจกรรม'} (${item.timeRange})`
                        : `${item.shiftLabel}${item.dutyName ? ` [หน้าที่ ${item.dutyName}]` : ''} (${item.timeRange})`}{' '}
                      • {item.hours} ชม. •{' '}
                      {isTeacherMode ? (
                        <>
                          ผู้ลง <strong>{item.studentName}</strong> (รหัส {item.studentId}) — {item.faculty}
                        </>
                      ) : (
                        <>
                          รหัสนักศึกษา <strong>{item.studentId}</strong>
                        </>
                      )}
                    </div>
                    <button
                      className={styles.openDayBtn}
                      onClick={() => setDayDetailDate(item.job.date)}
                    >
                      ดูในปฏิทิน
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {error && (
          <div className={styles.errorBanner}>
            <span>{error}</span>
            <button onClick={() => fetchJobs(false)}>ลองใหม่</button>
          </div>
        )}

        {/* Calendar Grid */}
        {loading ? (
          <div className={styles.loadingBox}>กำลังโหลดข้อมูลปฏิทินกิจกรรมชั่วโมงทุน...</div>
        ) : (
          <div className={styles.calendarCard}>
            <div className={styles.weekHeader}>
              {DAYS_OF_WEEK.map((day) => (
                <div key={day} className={styles.weekDay}>
                  {day}
                </div>
              ))}
            </div>

            <div className={styles.grid}>
              {calendarCells.map((cell, idx) => {
                const dayJobs = getJobsForDate(cell.dateStr);
                const isToday = cell.dateStr === todayStr;
                const daysUntil = getDaysUntilJob(cell.dateStr, todayStr);
                const isPast = daysUntil < 0;

                let cellTotalCap = 0;
                let cellTotalReg = 0;
                for (const j of dayJobs) {
                  for (const s of j.shifts) {
                    cellTotalCap += s.capacity;
                    cellTotalReg += s.registrations.length;
                  }
                }
                const cellRemaining = Math.max(0, cellTotalCap - cellTotalReg);
                const cellFull = dayJobs.length > 0 && cellRemaining === 0;

                // Highlight if student search matches any registration on this date
                const hasMyReg =
                  studentSearch.trim().length > 0 &&
                  myRegistrations.some((r) => r.job.date === cell.dateStr);

                let cellClass = styles.dayCell;
                if (!cell.inMonth) cellClass += ` ${styles.otherMonth}`;
                if (isToday) cellClass += ` ${styles.todayCell}`;
                if (isPast) cellClass += ` ${styles.pastDay}`;
                if (hasMyReg) cellClass += ` ${styles.highlightMyReg}`;

                return (
                  <div
                    key={idx}
                    className={cellClass}
                    onClick={() => {
                      if (isPast && dayJobs.length === 0) return;
                      setDayDetailDate(cell.dateStr);
                      fetchJobs(true);
                    }}
                  >
                    <div className={styles.dayHeader}>
                      <span
                        className={`${styles.dayNumber} ${
                          isToday ? styles.todayBadge : ''
                        }`}
                      >
                        {cell.day}
                      </span>

                      {dayJobs.length > 0 && (
                        <span
                          className={
                            cellFull ? styles.cellBadgeFull : styles.cellBadgeAvail
                          }
                        >
                          {cellFull ? 'เต็มแล้ว' : `ว่าง ${cellRemaining} ที่`}
                        </span>
                      )}
                    </div>

                    {/* Mobile Compact Indicator (แสดงเฉพาะบนจอมือถือ แทนข้อความยาวๆ ที่โดนบีบ) */}
                    {dayJobs.length > 0 && (
                      <div className={styles.mobileCellSummary}>
                        <span
                          className={
                            cellFull
                              ? styles.mobileCountPillFull
                              : styles.mobileCountPillAvail
                          }
                        >
                          {dayJobs.length} กิจกรรม
                        </span>
                        <span
                          className={
                            cellFull
                              ? styles.mobileSeatTextFull
                              : styles.mobileSeatText
                          }
                        >
                          {cellFull ? 'เต็ม' : `ว่าง ${cellRemaining}`}
                        </span>
                      </div>
                    )}

                    {/* Desktop Job Chips */}
                    <div className={styles.jobsInCell}>
                      {dayJobs.map((job) => {
                        const jobCap = job.shifts.reduce(
                          (sum, s) => sum + s.capacity,
                          0
                        );
                        const jobReg = job.shifts.reduce(
                          (sum, s) => sum + s.registrations.length,
                          0
                        );
                        const jobFull = jobReg >= jobCap;

                        const hoursArr = job.shifts.map((s) => s.hours);
                        const minH = Math.min(...hoursArr);
                        const maxH = Math.max(...hoursArr);
                        const hoursLabel =
                          minH === maxH ? `${minH} ชม.` : `${minH}-${maxH} ชม.`;

                        const { duties, restrictedMajors, majorRestrictionText } =
                          summarizeJobRolesAndMajors(job);

                        return (
                          <div
                            key={job.id}
                            className={`${styles.jobChip} ${
                              jobFull ? styles.jobChipFull : ''
                            }`}
                          >
                            <div className={styles.jobChipTitle}>{job.title}</div>
                            <div className={styles.jobChipMeta}>
                              <span className={styles.chipHours}>{hoursLabel}</span>
                              <span
                                className={
                                  jobFull ? styles.chipCapFull : styles.chipCapOk
                                }
                              >
                                {jobFull
                                  ? `เต็มแล้ว (${jobReg}/${jobCap})`
                                  : `ลงแล้ว ${jobReg}/${jobCap} (ว่าง ${jobCap - jobReg})`}
                              </span>
                            </div>
                            {duties.length > 0 && (
                              <div
                                className={styles.chipDutyBadge}
                                title={`หน้าที่ ${duties.join(', ')}`}
                              >
                                หน้าที่ {duties.slice(0, 2).join(', ')}
                                {duties.length > 2 ? ` +${duties.length - 2}` : ''}
                              </div>
                            )}
                            {majorRestrictionText && (
                              <div
                                className={styles.chipMajorBadge}
                                title={`เจาะจงสาขา ${restrictedMajors.join(', ')}`}
                              >
                                {majorRestrictionText}
                              </div>
                            )}
                            {getJobScholarshipPolicy(job) === 'non_kys' && (
                              <div className={styles.chipNoKys}>ไม่รับ กยศ.</div>
                            )}
                            {getJobScholarshipPolicy(job) === 'kys_only' && (
                              <div className={styles.chipKysOnly}>เฉพาะ กยศ.</div>
                            )}
                            {job.require_nst_form && (
                              <div className={styles.chipNstForm}>นำใบ ศนท. มาส่งเซ็น</div>
                            )}
                            {job.auto_credit_hours && (
                              <div
                                className={styles.chipAutoCredit}
                                title="ผู้จัดรวบรวมขึ้นชั่วโมงให้"
                              >
                                ผู้จัดรวบรวมขึ้น ชม. ให้
                              </div>
                            )}
                            {job.require_kys_form && (
                              <div
                                className={styles.chipKysForm}
                                title="นักศึกษาทุน กยศ. ต้องนำเอกสารทุนมาส่งเซ็นด้วย"
                              >
                                กยศ. นำเอกสารมาส่งเซ็น
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Mobile Agenda List (แสดงการ์ดรายการงานอ่านง่ายใต้ปฏิทินบนมือถือ) */}
        {!loading && (
          <section className={styles.mobileAgendaSection}>
            <div className={styles.mobileAgendaHeader}>
              <h3>รายการกิจกรรมในเดือน{THAI_MONTH_NAMES[currentMonth]}</h3>
              <span>แตะที่กิจกรรมเพื่อดูรายละเอียดและลงทะเบียน</span>
            </div>

            {(() => {
              const monthJobsList = filteredJobs.filter((j) =>
                j.date.startsWith(monthPrefix)
              );
              if (monthJobsList.length === 0) {
                return (
                  <div className={styles.mobileAgendaEmpty}>
                    ยังไม่มีประกาศกิจกรรมในเดือนนี้
                  </div>
                );
              }
              return (
                <div className={styles.mobileAgendaList}>
                  {monthJobsList.map((job) => {
                    const jobCap = job.shifts.reduce((sum, s) => sum + s.capacity, 0);
                    const jobReg = job.shifts.reduce(
                      (sum, s) => sum + s.registrations.length,
                      0
                    );
                    const jobFull = jobReg >= jobCap;
                    const hoursArr = job.shifts.map((s) => s.hours);
                    const minH = Math.min(...hoursArr);
                    const maxH = Math.max(...hoursArr);
                    const hoursLabel =
                      minH === maxH ? `${minH} ชม.` : `${minH}-${maxH} ชม.`;
                    const dayNum = Number(job.date.split('-')[2]);

                    const { majorRestrictionText } = summarizeJobRolesAndMajors(job);

                    return (
                      <div
                        key={job.id}
                        className={styles.mobileAgendaCard}
                        onClick={() => setDayDetailDate(job.date)}
                      >
                        <div
                          className={`${styles.mobileDateBox} ${
                            jobFull ? styles.mobileDateBoxFull : ''
                          }`}
                        >
                          <span className={styles.mobileDateDay}>{dayNum}</span>
                          <span className={styles.mobileDateMonth}>
                            {THAI_MONTH_SHORT[currentMonth]}
                          </span>
                        </div>

                        <div className={styles.mobileAgendaBody}>
                          <div className={styles.mobileAgendaTopRow}>
                            <span className={styles.mobileHoursBadge}>
                              {hoursLabel}
                            </span>
                            {majorRestrictionText && (
                              <span className={styles.mobileMajorBadge}>
                                {majorRestrictionText}
                              </span>
                            )}
                            {getJobScholarshipPolicy(job) === 'non_kys' && (
                              <span className={styles.mobileNoKysBadge}>
                                ไม่รับ กยศ.
                              </span>
                            )}
                            {getJobScholarshipPolicy(job) === 'kys_only' && (
                              <span className={styles.mobileKysOnlyBadge}>
                                เฉพาะ กยศ.
                              </span>
                            )}
                            {job.require_nst_form && (
                              <span className={styles.mobileNstFormBadge}>
                                นำใบ ศนท. มาส่งเซ็น
                              </span>
                            )}
                            {job.auto_credit_hours && (
                              <span className={styles.mobileAutoCreditBadge}>
                                ผู้จัดรวบรวมขึ้น ชม. ให้
                              </span>
                            )}
                            {job.require_kys_form && (
                              <span className={styles.mobileKysFormBadge}>
                                กยศ. นำเอกสารมาส่งเซ็น
                              </span>
                            )}
                            <span
                              className={
                                jobFull
                                  ? styles.mobileCapBadgeFull
                                  : styles.mobileCapBadgeOk
                              }
                            >
                              {jobFull
                                ? `เต็มแล้ว (${jobReg}/${jobCap} คน)`
                                : `ลงแล้ว ${jobReg}/${jobCap} คน (ว่าง ${jobCap - jobReg} ที่)`}
                            </span>
                          </div>
                          <div className={styles.mobileAgendaTitle}>{job.title}</div>
                          <div className={styles.mobileAgendaSub}>
                            {groupJobShifts(job.shifts)
                              .map((group) => {
                                const duties = group.roles
                                  .map((r) => (r.duty_name || '').trim())
                                  .filter(Boolean);
                                const isRolesOnly =
                                  job.shift_mode === 'roles' || group.label === 'ตลอดงาน';
                                if (isRolesOnly) {
                                  if (duties.length > 0) {
                                    const shown = duties.slice(0, 3).join(', ');
                                    const extra =
                                      duties.length > 3
                                        ? ` +อีก ${duties.length - 3} หน้าที่`
                                        : '';
                                    return `เวลา ${group.time_range} • หน้าที่ ${shown}${extra}`;
                                  }
                                  return `เวลา ${group.time_range} (${group.roles.length} ตำแหน่ง)`;
                                }
                                if (group.roles.length > 1) {
                                  if (duties.length > 0) {
                                    const shown = duties.slice(0, 2).join(', ');
                                    const extra =
                                      duties.length > 2 ? ` +อีก ${duties.length - 2}` : '';
                                    return `${group.label} (${group.time_range}) [${group.roles.length} หน้าที่ - ${shown}${extra}]`;
                                  }
                                  return `${group.label} (${group.time_range}) [${group.roles.length} ตำแหน่ง]`;
                                }
                                if (duties.length === 1) {
                                  return `${group.label} [${duties[0]}] (${group.time_range})`;
                                }
                                return `${group.label} (${group.time_range})`;
                              })
                              .join(' • ')}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        )}

        {/* Legend / Quick Help */}
        <footer className={styles.footerLegend}>
          <div className={styles.legendItem}>
            <span className={styles.dotAvail} /> กิจกรรมที่ยังมีที่นั่งว่าง (คลิกที่วันเพื่อดูรายละเอียดและลงทะเบียน)
          </div>
          <div className={styles.legendItem}>
            <span className={styles.dotFull} /> กิจกรรมที่ลงทะเบียนครบจำนวนแล้ว
          </div>
          <div className={styles.legendItem}>
            <span className={styles.dotNoKys} /> กิจกรรมที่ระบุว่าไม่รับนักศึกษาทุน กยศ.
          </div>
        </footer>
      </div>

      {/* Day Detail Modal */}
      {dayDetailDate && (
        <DayDetailModal
          dateStr={dayDetailDate}
          jobs={getAllJobsForDate(dayDetailDate)}
          isTeacherMode={isTeacherMode}
          teacherPin={teacherPin}
          onClose={() => setDayDetailDate(null)}
          onCreateJobForDate={(d) => handleOpenCreateJob(d)}
          onEditJob={handleEditJob}
          onDeleteJob={handleDeleteJobRequest}
          onRefresh={fetchJobs}
        />
      )}

      {/* Teacher Job Form Modal */}
      {showJobFormModal && (
        <BookingModal
          editingJob={editingJob}
          selectedDate={selectedDateForCreate}
          teacherPin={teacherPin}
          onPinVerified={(pin) => setTeacherPin(pin)}
          onClose={() => {
            setShowJobFormModal(false);
            setEditingJob(null);
            setSelectedDateForCreate(null);
          }}
          onSuccess={handleJobFormSuccess}
        />
      )}

      {/* Teacher Password Modal */}
      {showPinModal && (
        <ConfirmModal
          mode="pin"
          title="เข้าสู่โหมดอาจารย์ผู้สร้างกิจกรรม"
          message="กรุณากรอกรหัสผ่านสำหรับอาจารย์ (ความยาว 16 ตัวอักษร) เพื่อสร้าง แก้ไข หรือลบประกาศกิจกรรมชั่วโมงทุน"
          confirmText="ยืนยันรหัสผ่าน"
          onConfirm={handleVerifyPin}
          onCancel={() => {
            setShowPinModal(false);
            setPendingActionAfterPin(null);
            setPinError(null);
          }}
          loading={pinVerifying}
          errorText={pinError}
        />
      )}

      {/* Delete Job Confirmation Modal */}
      {deletingJob && (
        <ConfirmModal
          mode="confirm"
          title="ยืนยันการลบประกาศกิจกรรม"
          message={`คุณต้องการลบประกาศกิจกรรม "${deletingJob.title}" (${formatThaiDate(
            deletingJob.date
          )}) ใช่หรือไม่?\nข้อมูลรายชื่อนักศึกษาที่ลงทะเบียนในกิจกรรมนี้จะถูกลบทั้งหมด`}
          confirmText="ลบประกาศกิจกรรม"
          onConfirm={handleDeleteJobConfirm}
          onCancel={() => setDeletingJob(null)}
          loading={deleteLoading}
        />
      )}
    </div>
  );
}
