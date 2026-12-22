/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Eye, ArrowLeft, FlaskConical, AlertTriangle, Clock, ShieldAlert, LogOut } from 'lucide-react';
import { auth } from './firebase';
import {
  AuthUser,
  DEFAULT_HOSPITAL_UNITS,
  DEFAULT_SYNC_CONFIG,
  DatabaseSyncConfig,
  HospitalUnit,
  NavigationPage,
  PreviewLogRecord,
  PreviewTarget,
  RiskActiveSemesters,
  RiskItem,
  RiskOriginSemester,
  RiskYear,
  SemesterEvaluation,
  UserAccountRecord,
  calculateScore,
  formatTrialDateId,
  getAccountTrialStatus,
  getAvailableRiskYears,
  getRiskGrading,
  getTrialDaysRemaining,
  isAccountTrialExpired,
  isEvaluated,
  isNewSemester2Risk,
  isSameUnitName,
} from './types/risk';
import {
  createRiskAtomic,
  deleteRiskRecord,
  ensureDefaultUnitsInitialized,
  logoutFirebase,
  recordPreviewLog,
  resolveAuthenticatedProfile,
  seedInitialRisksExplicit,
  subscribeAccounts,
  subscribeAllMasterUnits,
  subscribePreviewLogs,
  subscribeRisks,
  subscribeSyncConfig,
  subscribeUnits,
  toggleRiskPriority,
  updateRiskActiveSemesters,
  updateRiskDetails,
  updateRiskSemesterEvaluation,
} from './services/firestoreService';
import { formatFriendlyError } from './utils/firestoreErrors';
import { exportRisksToXlsx } from './utils/exportExcel';
import { exportRisksToPdf } from './utils/exportPdf';
import { LoginView } from './components/auth/LoginView';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { DashboardView } from './components/dashboard/DashboardView';
import { ConsolidatedView } from './components/consolidated/ConsolidatedView';
import { RiskTableView } from './components/assessment/RiskTableView';
import { EvaluationView } from './components/evaluation/EvaluationView';
import { AccountManagementView } from './components/admin/AccountManagementView';
import { UnitManagementView } from './components/admin/UnitManagementView';
import { DatabaseSyncView } from './components/admin/DatabaseSyncView';
import { GuideView } from './components/guide/GuideView';
import { RiskDictionaryView } from './components/dictionary/RiskDictionaryView';
import { RiskFormModal, RiskFormPayload } from './components/modals/RiskFormModal';
import { RiskDetailModal } from './components/modals/RiskDetailModal';
import { SmartSearchModal } from './components/modals/SmartSearchModal';
import { AdminDatabaseModal } from './components/modals/AdminDatabaseModal';
import { ChangePasswordModal } from './components/auth/ChangePasswordModal';

const SIDEBAR_STORAGE_KEY = 'mhkn_sidebar_collapsed';
const EXTRA_YEARS_STORAGE_KEY = 'mhkn_extra_years';

export default function App() {
  // Firebase Authentication & Profile state
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Live Firestore Collections
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [units, setUnits] = useState<HospitalUnit[]>(DEFAULT_HOSPITAL_UNITS);
  const [masterUnits, setMasterUnits] = useState<HospitalUnit[]>(DEFAULT_HOSPITAL_UNITS);
  const [accounts, setAccounts] = useState<UserAccountRecord[]>([]);
  const [previewLogs, setPreviewLogs] = useState<PreviewLogRecord[]>([]);
  const [syncConfig, setSyncConfig] = useState<DatabaseSyncConfig>(DEFAULT_SYNC_CONFIG);
  const [loadingRisks, setLoadingRisks] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);

  // Administrator Preview Mode (does NOT alter Firebase Auth session)
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [previewSimulationMode, setPreviewSimulationMode] = useState(false);

  // Navigation & Filter state
  const [selectedYear, setSelectedYear] = useState<RiskYear>(2026);
  const [extraYears, setExtraYears] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem(EXTRA_YEARS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((y): y is number => typeof y === 'number' && Number.isInteger(y) && y >= 2026)
        : [];
    } catch {
      return [];
    }
  });
  const [selectedUnit, setSelectedUnit] = useState<string>('ALL');
  const [activePage, setActivePage] = useState<NavigationPage>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals state
  const [formOpen, setFormOpen] = useState(false);
  const [editingRisk, setEditingRisk] = useState<RiskItem | null>(null);
  const [defaultPriorityFlag, setDefaultPriorityFlag] = useState(false);
  const [defaultOriginSemester, setDefaultOriginSemester] = useState<RiskOriginSemester>('S1');
  const [detailRiskId, setDetailRiskId] = useState<string | null>(null);
  const [smartSearchOpen, setSmartSearchOpen] = useState(false);
  const [adminDbModalOpen, setAdminDbModalOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  // Detect QR Code Admin entry route (?access=admin-qr or #/admin-qr)
  const qrAdminAccess = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('access')?.toLowerCase() === 'admin-qr' ||
      window.location.hash.toLowerCase().includes('admin-qr')
    );
  }, []);

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => setToastMessage(msg), []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // 1. Firebase Auth Observer
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;

      if (!fbUser) {
        setAuthUser(null);
        setPreviewTarget(null);
        setPreviewSimulationMode(false);
        setRisks([]);
        setAccounts([]);
        setPreviewLogs([]);
        setUnits(DEFAULT_HOSPITAL_UNITS);
        setMasterUnits(DEFAULT_HOSPITAL_UNITS);
        setAuthReady(true);
        return;
      }

      try {
        const profile = await resolveAuthenticatedProfile(fbUser);
        if (!active) return;

        setAuthError(null);
        setAuthUser(profile);
        const unitAssigned =
          profile.role === 'unit'
            ? Array.from(
                new Set([
                  ...(profile.allowedUnitNames ?? []),
                  ...(profile.unitName ? [profile.unitName] : []),
                ])
              )
            : [];
        setSelectedUnit(
          profile.role === 'unit'
            ? unitAssigned.length > 1
              ? 'ALL'
              : profile.unitName ?? 'ALL'
            : 'ALL'
        );
        setActivePage('dashboard');
      } catch (err) {
        if (!active) return;
        const msg = formatFriendlyError(err);
        setAuthError(msg);
        setAuthUser(null);
        await logoutFirebase().catch(() => {});
      } finally {
        if (active) setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // 2. Live Firestore Subscriptions (Strictly gated on authReady && authUser)
  useEffect(() => {
    if (!authReady || !authUser) return;

    setLoadingRisks(true);

    // Ensure the 32 preserved MHKN units are present in Firestore once (Admin QR)
    if (authUser.role === 'admin_qr') {
      void ensureDefaultUnitsInitialized(authUser.uid).catch((err) => {
        showToast(formatFriendlyError(err));
      });
    }

    const unsubUnits = subscribeUnits(
      authUser,
      (liveUnits) => {
        if (liveUnits.length > 0) {
          setUnits(liveUnits);
        } else if (authUser.role === 'unit' && authUser.unitName) {
          const fallback = DEFAULT_HOSPITAL_UNITS.filter((u) =>
            isSameUnitName(u.name, authUser.unitName)
          );
          setUnits(fallback.length > 0 ? fallback : DEFAULT_HOSPITAL_UNITS);
        } else {
          setUnits(DEFAULT_HOSPITAL_UNITS);
        }
      },
      (err) => {
        showToast(formatFriendlyError(err));
      }
    );

    const unsubMasterUnits = subscribeAllMasterUnits(
      (allUnits) => {
        setMasterUnits(allUnits.length > 0 ? allUnits : DEFAULT_HOSPITAL_UNITS);
      },
      () => {
        // Fallback keeps DEFAULT_HOSPITAL_UNITS without noisy error toast
      }
    );

    const unsubRisks = subscribeRisks(
      authUser,
      (liveRisks) => {
        setRisks(liveRisks);
        setLoadingRisks(false);
      },
      (err) => {
        setLoadingRisks(false);
        showToast(formatFriendlyError(err));
      }
    );

    let unsubAccounts: (() => void) | null = null;
    let unsubSyncConfig: (() => void) | null = null;
    let unsubPreviewLogs: (() => void) | null = null;
    if (authUser.role === 'admin_qr') {
      unsubAccounts = subscribeAccounts(
        (liveAccounts) => setAccounts(liveAccounts),
        (err) => showToast(formatFriendlyError(err))
      );
      unsubSyncConfig = subscribeSyncConfig(
        (liveCfg) => setSyncConfig(liveCfg),
        (err) => showToast(formatFriendlyError(err))
      );
      unsubPreviewLogs = subscribePreviewLogs((liveLogs) => setPreviewLogs(liveLogs));
    } else {
      setAccounts([]);
      setPreviewLogs([]);
      setSyncConfig(DEFAULT_SYNC_CONFIG);
    }

    return () => {
      unsubUnits();
      unsubMasterUnits();
      unsubRisks();
      if (unsubAccounts) unsubAccounts();
      if (unsubSyncConfig) unsubSyncConfig();
      if (unsubPreviewLogs) unsubPreviewLogs();
    };
  }, [authReady, authUser, showToast]);

  const handleLogout = async () => {
    try {
      await logoutFirebase();
      setDetailRiskId(null);
      setFormOpen(false);
      setSmartSearchOpen(false);
      showToast('Berhasil keluar. Sesi Anda telah diakhiri dengan aman.');
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  const isInPreview = Boolean(authUser?.role === 'admin_qr' && previewTarget);

  // Effective identity passed to UI views (Preview Mode mirrors exact Unit role & data)
  const effectiveAuthUser = useMemo<AuthUser | null>(() => {
    if (!authUser) return null;
    if (authUser.role === 'admin_qr' && previewTarget) {
      return {
        uid: previewTarget.uid || authUser.uid,
        role: 'unit',
        name: previewTarget.name,
        username: previewTarget.username,
        email: authUser.email,
        unitId: previewTarget.unitId,
        unitName: previewTarget.unitName,
        unitCode: previewTarget.unitCode,
        active: true,
        allowedUnitIds: previewTarget.unitId ? [previewTarget.unitId] : [],
        allowedUnitNames: previewTarget.unitName ? [previewTarget.unitName] : [],
        isTrial: previewTarget.isTrial,
        trialEndDate: previewTarget.trialEndDate,
      };
    }
    return authUser;
  }, [authUser, previewTarget]);

  const unitTrialExpired = authUser ? isAccountTrialExpired(authUser) : false;
  const unitTrialStatus = authUser ? getAccountTrialStatus(authUser) : 'active';
  const unitDaysRemaining = authUser ? getTrialDaysRemaining(authUser.trialEndDate) : null;

  const isReadOnlyMode = (isInPreview && !previewSimulationMode) || unitTrialExpired;
  const readOnlyReason = isInPreview
    ? 'Mode Preview bersifat hanya-lihat. Aktifkan "Uji Input (Simulasi)" atau klik "Kembali ke Admin" untuk mengubah data.'
    : 'Masa trial akun unit Anda telah berakhir. Data Risk Register tetap tersimpan aman dan tidak dapat diubah sampai diperpanjang oleh Admin QR.';

  const availableYears = useMemo(
    () => getAvailableRiskYears(risks, extraYears),
    [risks, extraYears]
  );

  const handleAddYear = (year: number) => {
    if (!Number.isInteger(year) || year < 2026 || year > 2100) return;
    setExtraYears((prev) => {
      if (prev.includes(year)) return prev;
      const next = [...prev, year].sort((a, b) => a - b);
      try {
        window.localStorage.setItem(EXTRA_YEARS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setSelectedYear(year);
    showToast(`Periode tahun ${year} ditambahkan dan siap digunakan.`);
  };

  // Enforce unit scope on client in addition to Firestore Rules
  const userAssignedUnitNames = useMemo(() => {
    if (!authUser || authUser.role !== 'unit') return [];
    return Array.from(
      new Set([
        ...(authUser.allowedUnitNames ?? []),
        ...(authUser.unitName ? [authUser.unitName] : []),
      ])
    );
  }, [authUser]);

  const userHasMultipleUnits = !isInPreview && userAssignedUnitNames.length > 1;

  const effectiveUnit =
    isInPreview && previewTarget
      ? previewTarget.unitName
      : authUser?.role === 'unit'
      ? userHasMultipleUnits
        ? selectedUnit === 'ALL' ||
          userAssignedUnitNames.some((n) => isSameUnitName(n, selectedUnit))
          ? selectedUnit
          : 'ALL'
        : authUser.unitName ?? 'ALL'
      : selectedUnit;

  const scopedAllRisks = useMemo(
    () =>
      isInPreview && previewTarget
        ? risks.filter((r) => isSameUnitName(r.ownerPrimary, previewTarget.unitName))
        : authUser?.role === 'unit' && userAssignedUnitNames.length > 0
        ? risks.filter((r) =>
            userAssignedUnitNames.some((n) => isSameUnitName(n, r.ownerPrimary))
          )
        : risks,
    [risks, isInPreview, previewTarget, authUser?.role, userAssignedUnitNames]
  );

  const yearRisks = useMemo(
    () => scopedAllRisks.filter((r) => r.year === selectedYear),
    [scopedAllRisks, selectedYear]
  );

  const filteredRisks = useMemo(
    () =>
      effectiveUnit === 'ALL'
        ? yearRisks
        : yearRisks.filter((r) => isSameUnitName(r.ownerPrimary, effectiveUnit)),
    [yearRisks, effectiveUnit]
  );

  const visibleUnitsForUser = useMemo(() => {
    if (isInPreview && previewTarget) {
      return units.filter((u) => isSameUnitName(u.name, previewTarget.unitName));
    }
    if (authUser?.role === 'unit' && userAssignedUnitNames.length > 0) {
      return units.filter((u) =>
        userAssignedUnitNames.some((n) => isSameUnitName(n, u.name))
      );
    }
    return units;
  }, [units, isInPreview, previewTarget, authUser?.role, userAssignedUnitNames]);

  const headerMetrics = useMemo(() => {
    let highCount = 0;
    let priorityCount = 0;
    let unevaluatedSem1 = 0;

    for (const r of filteredRisks) {
      if (getRiskGrading(calculateScore(r.severity, r.likelihood)) === 'HIGH') {
        highCount++;
      }
      if (r.isPriority) priorityCount++;
      if (!isNewSemester2Risk(r) && !isEvaluated(r.semester1)) unevaluatedSem1++;
    }

    return { highCount, priorityCount, unevaluatedSem1 };
  }, [filteredRisks]);

  const sidebarCounts = useMemo(
    () => ({
      all: filteredRisks.length,
      priority: headerMetrics.priorityCount,
      unevaluatedSem1: headerMetrics.unevaluatedSem1,
      accounts: accounts.length,
      units: units.length,
    }),
    [filteredRisks.length, headerMetrics, accounts.length, units.length]
  );

  const detailRisk = useMemo(
    () => (detailRiskId ? risks.find((r) => r.id === detailRiskId) ?? null : null),
    [risks, detailRiskId]
  );

  const handleStartPreview = (account: UserAccountRecord) => {
    if (!authUser || authUser.role !== 'admin_qr' || account.role !== 'unit') return;
    const target: PreviewTarget = {
      uid: account.uid,
      name: account.name,
      username: account.username,
      unitId: account.unitId,
      unitName: account.unitName,
      unitCode: account.unitCode,
      isTrial: Boolean(account.isTrial),
      trialEndDate: account.trialEndDate,
      status: getAccountTrialStatus(account),
      startedAt: new Date().toISOString(),
    };
    setPreviewTarget(target);
    setPreviewSimulationMode(false);
    setDetailRiskId(null);
    setFormOpen(false);
    setActivePage('dashboard');
    void recordPreviewLog(authUser, target, 'start');
    showToast(`Preview Mode aktif — menampilkan data unit ${account.unitName} (Hanya Lihat).`);
  };

  const handleExitPreview = () => {
    if (authUser && previewTarget) {
      void recordPreviewLog(authUser, previewTarget, 'end');
    }
    setPreviewTarget(null);
    setPreviewSimulationMode(false);
    setDetailRiskId(null);
    setFormOpen(false);
    setSelectedUnit('ALL');
    setActivePage('accounts');
    showToast('Kembali ke sesi Admin QR.');
  };

  // Guard admin-only routes if non-admin or in Preview Mode
  const handleSelectPage = (page: NavigationPage) => {
    if (
      (page === 'dictionary' ||
        page === 'accounts' ||
        page === 'units' ||
        page === 'database-sync') &&
      (authUser?.role !== 'admin_qr' || isInPreview)
    ) {
      showToast('Hanya Admin QR yang dapat mengakses menu ini.');
      return;
    }
    setActivePage(page);
  };

  // Risk CRUD Handlers (double-guarded for Preview Mode & Expired Trial)
  const openAddModal = (priority = false, originSemester: RiskOriginSemester = 'S1') => {
    if (isReadOnlyMode) {
      showToast(readOnlyReason);
      return;
    }
    setEditingRisk(null);
    setDefaultPriorityFlag(priority);
    setDefaultOriginSemester(originSemester);
    setFormOpen(true);
  };

  const openEditModal = (risk: RiskItem) => {
    if (isReadOnlyMode) {
      showToast(readOnlyReason);
      return;
    }
    setEditingRisk(risk);
    setDefaultPriorityFlag(risk.isPriority);
    setFormOpen(true);
  };

  const handleSaveRisk = async (payload: RiskFormPayload, editingId: string | null) => {
    if (!authUser) return;

    if (isInPreview && previewTarget && previewSimulationMode) {
      void recordPreviewLog(authUser, previewTarget, 'simulation_input');
      showToast(
        `[SIMULASI] Pengujian input risiko untuk ${previewTarget.unitName} valid — data TIDAK disimpan ke database produksi.`
      );
      setFormOpen(false);
      setEditingRisk(null);
      return;
    }

    if (isReadOnlyMode) {
      throw new Error(readOnlyReason);
    }

    try {
      if (editingId) {
        await updateRiskDetails(editingId, {
          description: payload.description,
          impactDescription: payload.impactDescription,
          reporter: payload.reporter,
          ownerAdditional: payload.ownerAdditional,
          severity: payload.severity,
          likelihood: payload.likelihood,
          mitigationPlan: payload.mitigationPlan,
          dueDate: payload.dueDate,
          dueDateMonth: payload.dueDateMonth,
          isPriority: payload.isPriority,
          activeSemesters: payload.activeSemesters,
        });
        showToast('Perubahan data risiko berhasil disimpan.');
      } else {
        const created = await createRiskAtomic(authUser, payload, units);
        if (payload.year !== selectedYear) {
          setSelectedYear(payload.year);
        }
        showToast(`Risiko baru disimpan (${created.riskCodeMhg} / ${created.riskCodeUnit}).`);
      }
      setFormOpen(false);
      setEditingRisk(null);
    } catch (err) {
      throw new Error(formatFriendlyError(err));
    }
  };

  const handleTogglePriority = async (riskId: string) => {
    if (isInPreview && previewTarget && previewSimulationMode) {
      void recordPreviewLog(authUser!, previewTarget, 'simulation_input');
      showToast('[SIMULASI] Toggle Priority hanya disimulasikan dan tidak mengubah database.');
      return;
    }
    if (isReadOnlyMode) {
      showToast(readOnlyReason);
      return;
    }
    const current = risks.find((r) => r.id === riskId);
    if (!current) return;
    const nextPriority = !current.isPriority;

    try {
      await toggleRiskPriority(riskId, nextPriority);
      showToast(
        nextPriority
          ? `${current.riskCodeUnit} ditandai sebagai Priority Risk.`
          : `${current.riskCodeUnit} dihapus dari Priority Risk.`
      );
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  const handleDeleteRisk = async (riskId: string) => {
    if (isInPreview && previewTarget && previewSimulationMode) {
      void recordPreviewLog(authUser!, previewTarget, 'simulation_input');
      showToast('[SIMULASI] Hapus risiko dibatalkan otomatis pada mode simulasi.');
      return;
    }
    if (isReadOnlyMode) {
      showToast(readOnlyReason);
      return;
    }
    const target = risks.find((r) => r.id === riskId);
    try {
      await deleteRiskRecord(riskId);
      if (detailRiskId === riskId) setDetailRiskId(null);
      if (target) {
        showToast(`Risiko ${target.riskCodeUnit} berhasil dihapus.`);
      }
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  const handleUpdateEvaluation = async (
    riskId: string,
    semester: 'semester1' | 'semester2',
    nextEval: SemesterEvaluation
  ) => {
    if (isInPreview && previewTarget && previewSimulationMode) {
      void recordPreviewLog(authUser!, previewTarget, 'simulation_input');
      showToast('[SIMULASI] Perubahan evaluasi tidak disimpan ke database produksi.');
      return;
    }
    if (isReadOnlyMode) {
      showToast(readOnlyReason);
      return;
    }
    try {
      await updateRiskSemesterEvaluation(riskId, semester, nextEval);
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  const handleUpdateActiveSemesters = async (
    riskId: string,
    active: RiskActiveSemesters
  ) => {
    if (isInPreview && previewTarget && previewSimulationMode) {
      void recordPreviewLog(authUser!, previewTarget, 'simulation_input');
      showToast('[SIMULASI] Perubahan kontinuitas semester tidak disimpan ke database produksi.');
      return;
    }
    if (isReadOnlyMode) {
      showToast(readOnlyReason);
      return;
    }
    try {
      await updateRiskActiveSemesters(riskId, active);
      showToast(
        active === 'BOTH'
          ? 'Risiko dilanjutkan ke Semester 2.'
          : active === 'S1_ONLY'
          ? 'Risiko ditandai Hanya Semester 1.'
          : 'Periode risiko diperbarui ke Semester 2.'
      );
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  const handleSeedInitialData = async () => {
    if (!authUser || authUser.role !== 'admin_qr') return;
    setSeedingSample(true);
    try {
      const inserted = await seedInitialRisksExplicit(authUser.uid, units);
      if (inserted > 0) {
        showToast(`${inserted} data contoh Risk Register 2026–2027 berhasil dimuat ke Firestore.`);
      } else {
        showToast('Seluruh data contoh Risk Register 2026–2027 sudah tersedia di Firestore.');
      }
    } catch (err) {
      showToast(formatFriendlyError(err));
    } finally {
      setSeedingSample(false);
    }
  };

  // Real File Exports (Excel .xlsx & PDF .pdf)
  const handleExportExcel = () => {
    if (filteredRisks.length === 0) {
      showToast('Tidak ada data risiko untuk diekspor pada filter saat ini.');
      return;
    }
    try {
      exportRisksToXlsx(filteredRisks, {
        year: selectedYear,
        unitLabel: effectiveUnit === 'ALL' ? 'Grand Master (Semua Unit)' : effectiveUnit,
      });
      showToast(`File Excel (.xlsx) berhasil diunduh (${filteredRisks.length} risiko).`);
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  const handleExportPdf = async () => {
    if (filteredRisks.length === 0) {
      showToast('Tidak ada data risiko untuk diekspor ke PDF pada filter saat ini.');
      return;
    }
    try {
      await exportRisksToPdf(filteredRisks, {
        title: `Laporan Risk Register MHKN ${selectedYear}`,
        year: selectedYear,
        unitLabel: effectiveUnit === 'ALL' ? 'Grand Master (Semua Unit)' : effectiveUnit,
      });
      showToast(`Laporan PDF berhasil diunduh (${filteredRisks.length} risiko).`);
    } catch (err) {
      showToast(formatFriendlyError(err));
    }
  };

  // Initial Firebase Auth Loading Screen
  if (!authReady) {
    return (
      <div className="min-h-screen bg-mhkn-ambient flex items-center justify-center p-6">
        <div className="rounded-2xl bg-white/95 px-8 py-6 shadow-md border border-slate-200/80 text-center space-y-2">
          <div className="text-sm font-bold text-[#00529B]">Risk Register MHKN</div>
          <div className="text-xs text-slate-500">Memverifikasi sesi Firebase...</div>
        </div>
      </div>
    );
  }

  // Unauthenticated View -> SiKENDI-inspired Login Screen
  if (!authUser) {
    return (
      <>
        <LoginView
          externalError={authError}
          qrAdminAccess={qrAdminAccess}
          onClearExternalError={() => setAuthError(null)}
        />
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 max-w-md rounded-xl bg-mayapada-gradient px-4 py-3 text-xs font-medium text-white shadow-lg border border-white/15"
          >
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  // Enforce trial expiration access policy for direct UNIT logins (data stays preserved)
  if (authUser.role === 'unit' && unitTrialExpired) {
    return (
      <div className="min-h-screen bg-mhkn-ambient flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl border border-red-200 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 border border-red-200 text-red-600">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-extrabold text-slate-900">Masa Trial Unit Berakhir</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Akses trial untuk <strong>{authUser.name}</strong> ({authUser.unitName}) telah
              berakhir pada <strong>{formatTrialDateId(authUser.trialEndDate)}</strong>.
            </p>
          </div>
          <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-[11px] text-slate-700 leading-relaxed">
            Seluruh data Risk Register unit Anda tetap <strong>tersimpan aman</strong> di Firebase
            dan tidak dihapus otomatis. Hubungi Administrator QR untuk memperpanjang masa aktif
            akun.
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-mayapada-btn px-5 py-2.5 text-xs font-semibold text-white"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar dari Sistem</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-mhkn-ambient text-slate-900">
      {/* Collapsible Mayapada Sidebar */}
      <Sidebar
        activePage={activePage}
        onSelectPage={handleSelectPage}
        selectedYear={selectedYear}
        onSelectYear={setSelectedYear}
        availableYears={availableYears}
        onAddYear={authUser.role === 'admin_qr' && !isInPreview ? handleAddYear : undefined}
        selectedUnit={effectiveUnit}
        onSelectUnit={(unit) => {
          if (authUser.role === 'admin_qr' && !isInPreview) {
            setSelectedUnit(unit);
          } else if (userHasMultipleUnits) {
            setSelectedUnit(unit);
          }
        }}
        units={visibleUnitsForUser}
        counts={sidebarCounts}
        user={effectiveAuthUser ?? authUser}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        onOpenChangePassword={() => setChangePasswordOpen(true)}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <div
        className={`flex min-h-screen flex-col transition-all duration-300 ease-out ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[272px]'
        }`}
      >
        {/* Prominent Administrator Preview Mode Banner */}
        {isInPreview && previewTarget && (
          <div className="sticky top-0 z-40 bg-gradient-to-r from-[#0B2C5C] via-[#00529B] to-[#0E7490] text-white shadow-md border-b border-white/15 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 text-slate-900 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                <Eye className="h-3 w-3" />
                <span>
                  PREVIEW MODE -{' '}
                  {previewTarget.name.includes('—')
                    ? previewTarget.name.split('—')[0].trim().toUpperCase()
                    : previewTarget.unitName.toUpperCase()}
                </span>
              </span>
              <span className="font-bold">
                {previewTarget.unitName} ({previewTarget.unitCode})
              </span>
              <span className="hidden md:inline text-white/80">
                {previewSimulationMode
                  ? '· Simulasi Uji Input Aktif (Data tidak disimpan ke database produksi)'
                  : '· Read-Only (Sesi ADMIN tetap aman)'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPreviewSimulationMode((prev) => {
                    const next = !prev;
                    showToast(
                      next
                        ? 'Mode Uji Input (Simulasi) aktif — form dapat diuji tanpa mengubah data asli.'
                        : 'Kembali ke mode Preview Hanya Lihat.'
                    );
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all border ${
                  previewSimulationMode
                    ? 'bg-emerald-400 text-slate-900 border-emerald-200'
                    : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                <span>{previewSimulationMode ? 'Matikan Simulasi' : 'Uji Input (Simulasi)'}</span>
              </button>

              <button
                type="button"
                onClick={handleExitPreview}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1 text-[11px] font-bold text-[#00529B] hover:bg-sky-50 shadow-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Admin</span>
              </button>
            </div>
          </div>
        )}

        <TopHeader
          activePage={activePage}
          selectedYear={selectedYear}
          selectedUnit={effectiveUnit}
          activeRiskCount={filteredRisks.length}
          highRiskCount={headerMetrics.highCount}
          priorityRiskCount={headerMetrics.priorityCount}
          unevaluatedCount={headerMetrics.unevaluatedSem1}
          user={effectiveAuthUser ?? authUser}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSmartSearch={() => setSmartSearchOpen(true)}
          onOpenAdminSettings={() => {
            if (!isInPreview) setAdminDbModalOpen(true);
          }}
          onNavigate={handleSelectPage}
          onExportExcel={handleExportExcel}
          onExportPdf={() => void handleExportPdf()}
          onLogout={() => void handleLogout()}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 pt-4 pb-8 max-w-[1600px] w-full mx-auto space-y-4">
          {/* Unit Trial Expiring Soon / Expired Banner (Direct Unit Login) */}
          {!isInPreview && authUser.role === 'unit' && unitTrialStatus === 'expired' && (
            <div className="rounded-2xl bg-red-50 border border-red-300 px-4 py-3 flex items-start gap-2.5 text-xs text-red-800 shadow-xs">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>Masa Trial Berakhir ({formatTrialDateId(authUser.trialEndDate)}).</strong>{' '}
                Akun unit Anda berada dalam mode <strong>hanya baca</strong>. Seluruh data Risk
                Register tetap tersimpan aman di Firebase. Hubungi Admin QR untuk memperpanjang masa
                trial.
              </div>
            </div>
          )}

          {!isInPreview && authUser.role === 'unit' && unitTrialStatus === 'expiring_soon' && (
            <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 shadow-xs">
              <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>Perhatian Masa Trial:</strong> Akses trial unit Anda berakhir dalam{' '}
                <strong>{unitDaysRemaining} hari</strong> ({formatTrialDateId(authUser.trialEndDate)}
                ). Hubungi Admin QR agar tidak terjadi penghentian akses input.
              </div>
            </div>
          )}

          {loadingRisks && risks.length === 0 ? (
            <div className="rounded-2xl bg-white p-12 text-center shadow-sm border border-slate-200 text-xs text-slate-500">
              Menyinkronkan data Risk Register dari Firestore...
            </div>
          ) : (
            <>
              {activePage === 'dashboard' && (
                <DashboardView
                  allRisks={scopedAllRisks}
                  filteredRisks={filteredRisks}
                  units={visibleUnitsForUser}
                  availableYears={availableYears}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  seedingSample={seedingSample}
                  onSelectYear={setSelectedYear}
                  onSelectUnit={(unit) => {
                    if (authUser.role === 'admin_qr' && !isInPreview) {
                      setSelectedUnit(unit);
                    } else if (userHasMultipleUnits) {
                      setSelectedUnit(unit);
                    }
                  }}
                  onNavigate={handleSelectPage}
                  onViewDetail={(r) => setDetailRiskId(r.id)}
                  onAddRisk={() => openAddModal(false)}
                  onExportExcel={handleExportExcel}
                  onExportPdf={() => void handleExportPdf()}
                  onSeedInitialData={() => void handleSeedInitialData()}
                />
              )}

              {activePage === 'consolidated' && (
                <ConsolidatedView
                  yearRisks={yearRisks}
                  units={isInPreview && previewTarget ? units.filter((u) => u.name === previewTarget.unitName) : units}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  onSelectUnitAndOpenTable={(unitName) => {
                    if (authUser.role === 'admin_qr' && !isInPreview) {
                      setSelectedUnit(unitName);
                    }
                    setActivePage('assessment-all');
                  }}
                />
              )}

              {activePage === 'assessment-all' && (
                <RiskTableView
                  mode="all"
                  yearRisks={yearRisks}
                  units={isInPreview && previewTarget ? units.filter((u) => u.name === previewTarget.unitName) : units}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  isReadOnly={isReadOnlyMode}
                  onSelectUnit={(unit) => {
                    if (authUser.role === 'admin_qr' && !isInPreview) {
                      setSelectedUnit(unit);
                    }
                  }}
                  onAddRisk={(prio) => openAddModal(prio)}
                  onViewDetail={(r) => setDetailRiskId(r.id)}
                  onEditRisk={openEditModal}
                  onTogglePriority={(id) => void handleTogglePriority(id)}
                  onDeleteRisk={(id) => void handleDeleteRisk(id)}
                  onToast={showToast}
                />
              )}

              {activePage === 'assessment-priority' && (
                <RiskTableView
                  mode="priority"
                  yearRisks={yearRisks}
                  units={isInPreview && previewTarget ? units.filter((u) => u.name === previewTarget.unitName) : units}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  isReadOnly={isReadOnlyMode}
                  onSelectUnit={(unit) => {
                    if (authUser.role === 'admin_qr' && !isInPreview) {
                      setSelectedUnit(unit);
                    }
                  }}
                  onAddRisk={() => openAddModal(true)}
                  onViewDetail={(r) => setDetailRiskId(r.id)}
                  onEditRisk={openEditModal}
                  onTogglePriority={(id) => void handleTogglePriority(id)}
                  onDeleteRisk={(id) => void handleDeleteRisk(id)}
                  onToast={showToast}
                />
              )}

              {activePage === 'evaluation' && (
                <EvaluationView
                  yearRisks={yearRisks}
                  units={isInPreview && previewTarget ? units.filter((u) => u.name === previewTarget.unitName) : units}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  isReadOnly={isReadOnlyMode}
                  onSelectUnit={(unit) => {
                    if (authUser.role === 'admin_qr' && !isInPreview) {
                      setSelectedUnit(unit);
                    }
                  }}
                  onUpdateEvaluation={(id, sem, nextEval) =>
                    void handleUpdateEvaluation(id, sem, nextEval)
                  }
                  onUpdateActiveSemesters={(id, active) =>
                    void handleUpdateActiveSemesters(id, active)
                  }
                  onAddNewRiskSem2={() => openAddModal(false, 'S2')}
                  onToast={showToast}
                />
              )}

              {activePage === 'dictionary' && authUser.role === 'admin_qr' && !isInPreview && (
                <RiskDictionaryView
                  allRisks={risks}
                  selectedYear={selectedYear}
                  onSelectYear={setSelectedYear}
                  onViewSourceRisk={(r) => setDetailRiskId(r.id)}
                  onToast={showToast}
                />
              )}

              {activePage === 'accounts' && authUser.role === 'admin_qr' && !isInPreview && (
                <AccountManagementView
                  currentUser={authUser}
                  accounts={accounts}
                  units={units}
                  allRisks={risks}
                  previewLogs={previewLogs}
                  onPreviewUnit={handleStartPreview}
                  onToast={showToast}
                />
              )}

              {activePage === 'units' && authUser.role === 'admin_qr' && !isInPreview && (
                <UnitManagementView
                  units={units}
                  accounts={accounts}
                  allRisks={risks}
                  onToast={showToast}
                />
              )}

              {activePage === 'database-sync' && authUser.role === 'admin_qr' && !isInPreview && (
                <DatabaseSyncView
                  user={authUser}
                  risks={risks}
                  units={units}
                  accounts={accounts}
                  syncConfig={syncConfig}
                  onOpenAdminModal={() => setAdminDbModalOpen(true)}
                  onToast={showToast}
                />
              )}

              {activePage === 'guide' && (
                <GuideView
                  allRisks={scopedAllRisks}
                  units={isInPreview && previewTarget ? units.filter((u) => u.name === previewTarget.unitName) : units}
                  selectedYear={selectedYear}
                  user={effectiveAuthUser ?? authUser}
                  seedingSample={seedingSample}
                  onSeedInitialData={() => void handleSeedInitialData()}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      <RiskFormModal
        open={formOpen}
        editingRisk={editingRisk}
        allRisks={scopedAllRisks}
        units={units}
        allMasterUnits={masterUnits}
        availableYears={availableYears}
        defaultYear={selectedYear}
        defaultUnit={effectiveUnit}
        defaultPriority={defaultPriorityFlag}
        defaultOriginSemester={defaultOriginSemester}
        user={effectiveAuthUser ?? authUser}
        onClose={() => {
          setFormOpen(false);
          setEditingRisk(null);
        }}
        onSave={handleSaveRisk}
      />

      <RiskDetailModal
        risk={detailRisk}
        isReadOnly={isReadOnlyMode}
        onClose={() => setDetailRiskId(null)}
        onEdit={openEditModal}
        onTogglePriority={(id) => void handleTogglePriority(id)}
      />

      <SmartSearchModal
        open={smartSearchOpen}
        allRisks={scopedAllRisks}
        selectedYear={selectedYear}
        onClose={() => setSmartSearchOpen(false)}
        onSelectRisk={(risk) => {
          setSelectedYear(risk.year);
          setDetailRiskId(risk.id);
        }}
      />

      {authUser.role === 'admin_qr' && !isInPreview && (
        <AdminDatabaseModal
          open={adminDbModalOpen}
          user={authUser}
          risks={risks}
          units={units}
          accounts={accounts}
          syncConfig={syncConfig}
          onClose={() => setAdminDbModalOpen(false)}
          onNavigate={handleSelectPage}
          onToast={showToast}
        />
      )}

      {!isInPreview && (
        <ChangePasswordModal
          open={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-md rounded-xl bg-mayapada-gradient px-4 py-3 text-xs font-medium text-white shadow-lg border border-white/15 no-print"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
