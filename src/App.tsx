/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Eye, ArrowLeft, FlaskConical, AlertTriangle, Clock, ShieldAlert, LogOut } from 'lucide-react';
import { auth } from './firebase';
import {
  AuthUser,
  DEFAULT_HOSPITAL_UNITS,
  DEFAULT_SYNC_CONFIG,
  DatabaseSyncConfig,
  HospitalUnit,
  MAX_RISK_YEAR,
  MIN_RISK_YEAR,
  NavigationPage,
  PreviewLogRecord,
  PreviewTarget,
  RiskActiveSemesters,
  RiskAuditLogRecord,
  RiskItem,
  RiskOriginSemester,
  RiskYear,
  SemesterEvaluation,
  UserAccountRecord,
  formatTrialDateId,
  getAccountTrialStatus,
  getAvailableRiskYears,
  getDefaultSelectedRiskYear,
  getInherentScore,
  getResidualScore,
  getRiskActiveSemesters,
  getRiskGrading,
  getRiskOriginSemester,
  getTrialDaysRemaining,
  hasSemester2Evaluation,
  isAccountTrialExpired,
  isEvaluated,
  isNewSemester2Risk,
  isSameUnitName,
  resolveEffectiveRiskGrading,
  EvaluationStatus,
  RiskGrading,
} from './types/risk';
import {
  createRiskAtomic,
  deleteRiskRecord,
  ensureDefaultUnitsInitialized,
  ensureRiskCountersInitializedForYears,
  fetchRiskTombstones,
  isValidGasWebAppUrl,
  logoutFirebase,
  recordPreviewLog,
  recordRiskAuditLog,
  recordRiskTombstone,
  resolveAuthenticatedProfile,
  saveSyncConfig,
  seedInitialRisksExplicit,
  subscribeAccounts,
  subscribeAllMasterUnits,
  subscribePreviewLogs,
  subscribeRiskAuditLogs,
  subscribeRisks,
  subscribeSyncConfig,
  subscribeUnits,
  toggleRiskPriority,
  updateRiskActiveSemesters,
  updateRiskDetails,
  updateRiskSemesterEvaluation,
} from './services/firestoreService';
import { buildSyncPayload } from './utils/gasTemplates';
import {
  addLocalTombstoneIds,
  createSyncTxId,
  flushSyncRetryQueue,
  getLocalTombstoneIds,
  nowWibString,
  pullAndReconcileFromGoogleSheets,
  pushTransactionToGas,
  removeLocalTombstoneId,
} from './services/googleSheetsSyncService';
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
import { LoginNotificationModal } from './components/notifications/LoginNotificationModal';
import {
  NotificationCategoryKey,
  computeRiskNotifications,
} from './utils/riskNotifications';
import {
  cancelPendingLoginSound,
  consumeAndPlayLoginSound,
} from './utils/loginSound';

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
  const [auditLogs, setAuditLogs] = useState<RiskAuditLogRecord[]>([]);
  const [syncConfig, setSyncConfig] = useState<DatabaseSyncConfig>(DEFAULT_SYNC_CONFIG);
  const [loadingRisks, setLoadingRisks] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);

  // Administrator Preview Mode (does NOT alter Firebase Auth session)
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [previewSimulationMode, setPreviewSimulationMode] = useState(false);

  // Navigation & Filter state
  const [selectedYear, setSelectedYear] = useState<RiskYear>(() => getDefaultSelectedRiskYear());
  const [extraYears, setExtraYears] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem(EXTRA_YEARS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter(
            (y): y is number =>
              typeof y === 'number' &&
              Number.isInteger(y) &&
              y >= MIN_RISK_YEAR &&
              y <= MAX_RISK_YEAR
          )
        : [];
    } catch {
      return [];
    }
  });
  const [selectedUnit, setSelectedUnit] = useState<string>('ALL');
  const [selectedSemester, setSelectedSemester] = useState<'ALL' | 'S1' | 'S2'>('ALL');
  const [activePage, setActivePage] = useState<NavigationPage>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Notification pop-up & filter preset state
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [notifInitialCategory, setNotifInitialCategory] =
    useState<NotificationCategoryKey | null>(null);
  const autoShownNotifUidRef = useRef<string | null>(null);
  const [tablePreset, setTablePreset] = useState<{
    nonce: number;
    period?: 'ALL' | 'S1' | 'S2';
    level?: 'ALL' | RiskGrading;
    status?: 'ALL' | EvaluationStatus;
  } | null>(null);
  const [evalPreset, setEvalPreset] = useState<{
    nonce: number;
    semester?: 'semester1' | 'semester2';
    status?: 'ALL' | EvaluationStatus;
    grading?: 'ALL' | RiskGrading;
  } | null>(null);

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
        setNotifModalOpen(false);
        setNotifInitialCategory(null);
        autoShownNotifUidRef.current = null;
        setRisks([]);
        setAccounts([]);
        setPreviewLogs([]);
        setAuditLogs([]);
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
        consumeAndPlayLoginSound();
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
        cancelPendingLoginSound();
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
        } else if (authUser.role === 'unit') {
          const assignedNames = Array.from(
            new Set([
              ...(authUser.allowedUnitNames ?? []),
              ...(authUser.unitName ? [authUser.unitName] : []),
            ])
          );
          const fallback = DEFAULT_HOSPITAL_UNITS.filter((u) =>
            assignedNames.some((n) => isSameUnitName(u.name, n))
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

    const unsubAuditLogs = subscribeRiskAuditLogs(
      authUser,
      (liveAudit) => setAuditLogs(liveAudit),
      () => {
        // Audit log subscription failures remain silent so core Risk Register UX is uninterrupted
      }
    );

    let unsubAccounts: (() => void) | null = null;
    let unsubPreviewLogs: (() => void) | null = null;
    // Subscribe sync_config for BOTH Admin QR and Unit users so every CRUD change auto-syncs to Google Sheets
    const unsubSyncConfig = subscribeSyncConfig(
      (liveCfg) => setSyncConfig(liveCfg),
      (err) => {
        if (authUser.role === 'admin_qr') {
          showToast(formatFriendlyError(err));
        } else {
          setSyncConfig(DEFAULT_SYNC_CONFIG);
        }
      }
    );

    if (authUser.role === 'admin_qr') {
      unsubAccounts = subscribeAccounts(
        (liveAccounts) => setAccounts(liveAccounts),
        (err) => showToast(formatFriendlyError(err))
      );
      unsubPreviewLogs = subscribePreviewLogs((liveLogs) => setPreviewLogs(liveLogs));
    } else {
      setAccounts([]);
      setPreviewLogs([]);
    }

    return () => {
      unsubUnits();
      unsubMasterUnits();
      unsubRisks();
      unsubAuditLogs();
      unsubSyncConfig();
      if (unsubAccounts) unsubAccounts();
      if (unsubPreviewLogs) unsubPreviewLogs();
    };
  }, [authReady, authUser, showToast]);

  // One-time Admin initialization for reusable global MHG & per-unit sequence registries
  const countersCheckedRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!authReady || !authUser || authUser.role !== 'admin_qr' || loadingRisks) return;
    const yearsToCheck = Array.from(new Set([selectedYear, ...risks.map((r) => r.year)])).filter(
      (y) => !countersCheckedRef.current.has(y)
    );
    if (yearsToCheck.length === 0) return;
    yearsToCheck.forEach((y) => countersCheckedRef.current.add(y));
    void ensureRiskCountersInitializedForYears(yearsToCheck, risks, units);
  }, [authReady, authUser, loadingRisks, selectedYear, risks, units]);

  // Live refs so background two-way Google Sheets sync callbacks never read stale closures
  const risksRef = useRef<RiskItem[]>(risks);
  const unitsRef = useRef<HospitalUnit[]>(units);
  const accountsRef = useRef<UserAccountRecord[]>(accounts);
  const auditLogsRef = useRef<RiskAuditLogRecord[]>(auditLogs);
  const syncConfigRef = useRef<DatabaseSyncConfig>(syncConfig);
  const authUserRef = useRef<AuthUser | null>(authUser);

  risksRef.current = risks;
  unitsRef.current = units;
  accountsRef.current = accounts;
  auditLogsRef.current = auditLogs;
  syncConfigRef.current = syncConfig;
  authUserRef.current = authUser;

  const triggerAutoGasUpsert = useCallback(
    async (
      targetRisk: RiskItem,
      txPrefix: 'create' | 'update' | 'eval' | 'prio',
      label: string
    ) => {
      const user = authUserRef.current;
      const cfg = syncConfigRef.current;
      if (!user || !cfg.syncEnabled || !cfg.gasWebAppUrl || !isValidGasWebAppUrl(cfg.gasWebAppUrl)) {
        return;
      }
      removeLocalTombstoneId(targetRisk.id);
      const txId = createSyncTxId(txPrefix);
      const currentRisks = risksRef.current;
      const patchedRisks = [
        ...currentRisks.filter((r) => r.id !== targetRisk.id),
        targetRisk,
      ];
      const payload = buildSyncPayload(
        patchedRisks,
        unitsRef.current,
        accountsRef.current,
        cfg,
        user.name,
        auditLogsRef.current,
        {
          action: 'upsert_risk',
          txId,
          actorScope: user.role,
          targetRiskId: targetRisk.id,
          targetRisk,
          deletedRiskIds: getLocalTombstoneIds(),
        }
      );

      const res = await pushTransactionToGas(cfg, payload, {
        txId,
        action: 'upsert_risk',
        riskId: targetRisk.id,
        actorScope: user.role,
        label,
        enqueueOnFailure: true,
      });

      if (user.role === 'admin_qr') {
        try {
          await saveSyncConfig(user.uid, {
            ...cfg,
            spreadsheetId: res.spreadsheetId || cfg.spreadsheetId,
            driveFolderId: res.driveFolderId || cfg.driveFolderId,
            lastSyncedAt: res.ok ? nowWibString() : cfg.lastSyncedAt,
            lastSyncStatus: res.ok ? 'Tersinkron' : 'Gagal Sinkron',
            syncHistoryCount: res.ok ? (cfg.syncHistoryCount || 0) + 1 : cfg.syncHistoryCount,
          });
        } catch {
          // Non-fatal metadata update
        }
      }
    },
    []
  );

  const triggerAutoGasDelete = useCallback(async (deletedRisk: RiskItem, txId: string) => {
    const user = authUserRef.current;
    const cfg = syncConfigRef.current;
    const allTombstones = addLocalTombstoneIds([deletedRisk.id]);
    if (!user || !cfg.syncEnabled || !cfg.gasWebAppUrl || !isValidGasWebAppUrl(cfg.gasWebAppUrl)) {
      return;
    }

    let remoteTombstones: string[] = [];
    try {
      const records = await fetchRiskTombstones(user);
      remoteTombstones = records.map((r) => r.riskId);
    } catch {
      // Fallback to local tombstones
    }
    const mergedDeletedIds = Array.from(new Set([...allTombstones, ...remoteTombstones, deletedRisk.id]));
    const remainingRisks = risksRef.current.filter((r) => r.id !== deletedRisk.id);

    const payload = buildSyncPayload(
      remainingRisks,
      unitsRef.current,
      accountsRef.current,
      cfg,
      user.name,
      auditLogsRef.current,
      {
        action: 'delete_risk',
        txId,
        actorScope: user.role,
        targetRiskId: deletedRisk.id,
        deletedRiskIds: mergedDeletedIds,
      }
    );

    const res = await pushTransactionToGas(cfg, payload, {
      txId,
      action: 'delete_risk',
      riskId: deletedRisk.id,
      actorScope: user.role,
      label: 'AUTO_DELETE_SHEETS',
      enqueueOnFailure: true,
    });

    if (user.role === 'admin_qr') {
      try {
        await saveSyncConfig(user.uid, {
          ...cfg,
          spreadsheetId: res.spreadsheetId || cfg.spreadsheetId,
          driveFolderId: res.driveFolderId || cfg.driveFolderId,
          lastSyncedAt: res.ok ? nowWibString() : cfg.lastSyncedAt,
          lastSyncStatus: res.ok ? 'Tersinkron' : 'Gagal Sinkron',
          syncHistoryCount: res.ok ? (cfg.syncHistoryCount || 0) + 1 : cfg.syncHistoryCount,
        });
      } catch {
        // Non-fatal metadata update
      }
    }
  }, []);

  // Automatic startup reconciliation (flush failed queue + pull existing/edited rows from Google Sheets)
  const autoReconciledKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authReady || !authUser || loadingRisks) return;
    if (!syncConfig.syncEnabled || !syncConfig.gasWebAppUrl || !isValidGasWebAppUrl(syncConfig.gasWebAppUrl)) {
      return;
    }
    const sessionKey = `${authUser.uid}|${syncConfig.gasWebAppUrl.trim()}`;
    if (autoReconciledKeyRef.current === sessionKey) return;
    autoReconciledKeyRef.current = sessionKey;

    void (async () => {
      await flushSyncRetryQueue(syncConfigRef.current);
      if (authUser.role === 'admin_qr') {
        const result = await pullAndReconcileFromGoogleSheets({
          user: authUser,
          config: syncConfigRef.current,
          localRisks: risksRef.current,
          units: unitsRef.current,
          accounts: accountsRef.current,
          auditLogs: auditLogsRef.current,
        });
        if (result.ok && (result.createdCount > 0 || result.updatedCount > 0 || result.purgedFromSheetsCount > 0)) {
          showToast(
            `Sinkronisasi Google Sheets otomatis: ${result.createdCount} risiko dimuat, ${result.updatedCount} diperbarui` +
              (result.purgedFromSheetsCount > 0 ? `, ${result.purgedFromSheetsCount} data terhapus dibersihkan.` : '.')
          );
        }
      }
    })();
  }, [authReady, authUser, loadingRisks, syncConfig.syncEnabled, syncConfig.gasWebAppUrl, showToast]);

  // Automatically flush queued failed sync transactions whenever browser connectivity returns
  useEffect(() => {
    const handleOnline = () => {
      const cfg = syncConfigRef.current;
      if (cfg.syncEnabled && cfg.gasWebAppUrl && isValidGasWebAppUrl(cfg.gasWebAppUrl)) {
        void flushSyncRetryQueue(cfg);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const handleLogout = async () => {
    try {
      await logoutFirebase();
      setDetailRiskId(null);
      setFormOpen(false);
      setSmartSearchOpen(false);
      setNotifModalOpen(false);
      setNotifInitialCategory(null);
      autoShownNotifUidRef.current = null;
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
    if (!Number.isInteger(year) || year < MIN_RISK_YEAR || year > MAX_RISK_YEAR) return;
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

  const combinedUnits = useMemo(() => {
    const byId = new Map<string, HospitalUnit>();
    for (const u of [...DEFAULT_HOSPITAL_UNITS, ...masterUnits, ...units]) {
      byId.set(u.id, u);
    }
    return Array.from(byId.values()).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  }, [units, masterUnits]);

  const visibleUnitsForUser = useMemo(() => {
    if (isInPreview && previewTarget) {
      return combinedUnits.filter((u) => isSameUnitName(u.name, previewTarget.unitName));
    }
    if (authUser?.role === 'unit' && userAssignedUnitNames.length > 0) {
      return combinedUnits.filter((u) =>
        userAssignedUnitNames.some((n) => isSameUnitName(n, u.name))
      );
    }
    return units;
  }, [units, combinedUnits, isInPreview, previewTarget, authUser?.role, userAssignedUnitNames]);

  const notifications = useMemo(
    () => computeRiskNotifications(filteredRisks, selectedSemester),
    [filteredRisks, selectedSemester]
  );

  // Auto-open login notification pop-up once per login session after dashboard finishes loading
  useEffect(() => {
    if (!authReady || !authUser || loadingRisks || isInPreview || formOpen) return;
    if (activePage !== 'dashboard') return;
    if (unitTrialExpired) return;
    if (autoShownNotifUidRef.current === authUser.uid) return;
    autoShownNotifUidRef.current = authUser.uid;
    setNotifInitialCategory(null);
    setNotifModalOpen(true);
  }, [authReady, authUser, loadingRisks, isInPreview, formOpen, activePage, unitTrialExpired]);

  const handleOpenNotificationSummary = useCallback(() => {
    setNotifInitialCategory(null);
    setNotifModalOpen(true);
  }, []);

  const handleOpenNotificationCategory = useCallback(
    (category: NotificationCategoryKey) => {
      const nonce = Date.now();
      if (category === 'high') {
        setTablePreset({ nonce, period: selectedSemester, level: 'HIGH', status: 'ALL' });
        setActivePage('assessment-all');
        return;
      }
      if (category === 'unevaluated') {
        setEvalPreset({
          nonce,
          semester: selectedSemester === 'S2' ? 'semester2' : 'semester1',
          status: 'Belum Dievaluasi',
          grading: 'ALL',
        });
        setActivePage('evaluation');
        return;
      }
      if (category === 'priority') {
        setTablePreset({ nonce, period: selectedSemester, level: 'ALL', status: 'ALL' });
        setActivePage('assessment-priority');
        return;
      }
      // overdue, dueSoon, escalated -> open detail list inside Notification Modal
      setNotifInitialCategory(category);
      setNotifModalOpen(true);
    },
    [selectedSemester]
  );

  const headerMetrics = useMemo(() => {
    let highCount = 0;
    let priorityCount = 0;
    let unevaluatedSem1 = 0;

    for (const r of filteredRisks) {
      const eff = resolveEffectiveRiskGrading(r, selectedSemester);
      if (!eff.isNa && eff.grading === 'HIGH') {
        highCount++;
      }
      if (r.isPriority) priorityCount++;
      if (!isNewSemester2Risk(r) && !isEvaluated(r.semester1)) unevaluatedSem1++;
    }

    return { highCount, priorityCount, unevaluatedSem1 };
  }, [filteredRisks, selectedSemester]);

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
        if (authUser.role === 'unit') {
          const targetRisk = risks.find((r) => r.id === editingId);
          if (
            !targetRisk ||
            !userAssignedUnitNames.some((n) => isSameUnitName(n, targetRisk.ownerPrimary))
          ) {
            throw new Error(
              `Akses ditolak: Anda tidak berwenang mengubah risiko di luar unit wewenang Anda (${userAssignedUnitNames.join(', ') || '-'}).`
            );
          }
        }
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
        const existingRisk = risks.find((r) => r.id === editingId);
        // Keep Semester 1 residual evaluation synced independently (S1-origin risks)
        if (payload.originSemester !== 'S2' && payload.initialSemester1) {
          const prev1 = existingRisk?.semester1;
          const next1 = payload.initialSemester1;
          const changed1 =
            !prev1 ||
            prev1.severity !== next1.severity ||
            prev1.likelihood !== next1.likelihood ||
            prev1.status !== next1.status ||
            (prev1.notes ?? '') !== (next1.notes ?? '');
          if (changed1) {
            await updateRiskSemesterEvaluation(editingId, 'semester1', next1);
          }
        }
        // Keep Semester 2 residual evaluation synced for both S2-origin and S1-origin edits
        if (payload.initialSemester2) {
          const prev2 = existingRisk?.semester2;
          const next2 = payload.initialSemester2;
          const changed2 =
            !prev2 ||
            prev2.severity !== next2.severity ||
            prev2.likelihood !== next2.likelihood ||
            prev2.status !== next2.status ||
            (prev2.notes ?? '') !== (next2.notes ?? '');
          if (changed2) {
            await updateRiskSemesterEvaluation(editingId, 'semester2', next2);
          }
          if (
            payload.originSemester !== 'S2' &&
            existingRisk &&
            getRiskActiveSemesters(existingRisk) === 'S1_ONLY' &&
            hasSemester2Evaluation({ semester2: next2 })
          ) {
            await updateRiskActiveSemesters(editingId, 'BOTH');
          }
        }
        if (existingRisk) {
          const prevInherent = getInherentScore(existingRisk);
          const nextInherent =
            payload.severity !== null && payload.likelihood !== null
              ? payload.severity * payload.likelihood
              : null;
          void recordRiskAuditLog(authUser, {
            riskId: editingId,
            year: existingRisk.year,
            riskCodeMhg: existingRisk.riskCodeMhg,
            riskCodeUnit: existingRisk.riskCodeUnit,
            category: existingRisk.category,
            ownerPrimary: existingRisk.ownerPrimary,
            action: 'update',
            semester: payload.originSemester === 'S2' ? 'S2' : 'ALL',
            summary: `Memperbarui detail risiko (${existingRisk.riskCodeUnit} / ${existingRisk.riskCodeMhg}).`,
            beforeGrading: prevInherent !== null ? getRiskGrading(prevInherent) : undefined,
            afterGrading: nextInherent !== null ? getRiskGrading(nextInherent) : undefined,
          });
          const nextSem1 =
            payload.originSemester !== 'S2' && payload.initialSemester1
              ? payload.initialSemester1
              : existingRisk.semester1;
          const nextSem2 = payload.initialSemester2 ?? existingRisk.semester2;
          const nextActiveSemesters: RiskActiveSemesters =
            payload.originSemester !== 'S2' &&
            getRiskActiveSemesters(existingRisk) === 'S1_ONLY' &&
            payload.initialSemester2 &&
            hasSemester2Evaluation({ semester2: payload.initialSemester2 })
              ? 'BOTH'
              : payload.activeSemesters ?? existingRisk.activeSemesters ?? 'BOTH';
          const syncedEditedRisk: RiskItem = {
            ...existingRisk,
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
            activeSemesters: nextActiveSemesters,
            semester1: nextSem1,
            semester2: nextSem2,
            updatedAt: new Date().toISOString(),
          };
          void triggerAutoGasUpsert(syncedEditedRisk, 'update', 'AUTO_UPDATE_SHEETS');
        }
        showToast('Perubahan data risiko berhasil disimpan.');
      } else {
        const created = await createRiskAtomic(authUser, payload, combinedUnits);
        const createdInherent =
          payload.severity !== null && payload.likelihood !== null
            ? payload.severity * payload.likelihood
            : null;
        const createdSem2Score = payload.initialSemester2
          ? getResidualScore(payload.initialSemester2)
          : null;
        const isS2Origin = payload.originSemester === 'S2';
        const afterGrading = isS2Origin
          ? createdSem2Score !== null
            ? getRiskGrading(createdSem2Score)
            : undefined
          : createdInherent !== null
          ? getRiskGrading(createdInherent)
          : undefined;
        void recordRiskAuditLog(authUser, {
          riskId: created.id,
          year: payload.year,
          riskCodeMhg: created.riskCodeMhg,
          riskCodeUnit: created.riskCodeUnit,
          category: payload.category,
          ownerPrimary: payload.ownerPrimary,
          action: 'create',
          semester: isS2Origin ? 'S2' : 'S1',
          summary: isS2Origin
            ? `Menambahkan risiko baru Semester 2 (${created.riskCodeUnit} / ${created.riskCodeMhg}).`
            : `Menambahkan risiko baru (${created.riskCodeUnit} / ${created.riskCodeMhg}).`,
          afterGrading,
          afterStatus: isS2Origin
            ? payload.initialSemester2?.status ?? 'Belum Dievaluasi'
            : payload.initialSemester1?.status ?? 'Belum Dievaluasi',
        });
        const nowIso = new Date().toISOString();
        const syncedNewRisk: RiskItem = {
          id: created.id,
          year: payload.year,
          riskCodeMhg: created.riskCodeMhg,
          riskCodeUnit: created.riskCodeUnit,
          category: payload.category,
          description: payload.description,
          impactDescription: payload.impactDescription,
          reporter: payload.reporter,
          ownerPrimary: payload.ownerPrimary,
          ownerUnitId:
            combinedUnits.find((u) => isSameUnitName(u.name, payload.ownerPrimary))?.id ?? '',
          ownerAdditional: payload.ownerAdditional,
          severity: isS2Origin ? null : payload.severity,
          likelihood: isS2Origin ? null : payload.likelihood,
          mitigationPlan: payload.mitigationPlan,
          dueDate: payload.dueDate,
          dueDateMonth: payload.dueDateMonth,
          isPriority: payload.isPriority,
          originSemester: isS2Origin ? 'S2' : 'S1',
          activeSemesters: isS2Origin ? 'S2_ONLY' : (payload.activeSemesters ?? 'BOTH'),
          semester1: isS2Origin
            ? { severity: null, likelihood: null, status: 'Belum Dievaluasi', notes: '' }
            : payload.initialSemester1 ?? {
                severity: null,
                likelihood: null,
                status: 'Belum Dievaluasi',
                notes: '',
              },
          semester2: payload.initialSemester2 ?? {
            severity: null,
            likelihood: null,
            status: 'Belum Dievaluasi',
            notes: '',
          },
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        void triggerAutoGasUpsert(syncedNewRisk, 'create', 'AUTO_CREATE_SHEETS');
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
      if (authUser) {
        void recordRiskAuditLog(authUser, {
          riskId: current.id,
          year: current.year,
          riskCodeMhg: current.riskCodeMhg,
          riskCodeUnit: current.riskCodeUnit,
          category: current.category,
          ownerPrimary: current.ownerPrimary,
          action: 'priority_toggle',
          semester: 'ALL',
          summary: nextPriority
            ? `Menandai ${current.riskCodeUnit} sebagai Priority Risk.`
            : `Menghapus ${current.riskCodeUnit} dari daftar Priority Risk.`,
        });
      }
      void triggerAutoGasUpsert(
        { ...current, isPriority: nextPriority, updatedAt: new Date().toISOString() },
        'prio',
        'AUTO_PRIORITY_SHEETS'
      );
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
    const deleteTxId = createSyncTxId('delete');
    try {
      // Record immutable deletion tombstone before/with deletion so Pull can never resurrect this ID
      if (authUser && target) {
        addLocalTombstoneIds([target.id]);
        await recordRiskTombstone(authUser, target, deleteTxId);
      }
      await deleteRiskRecord(riskId, combinedUnits);
      if (detailRiskId === riskId) setDetailRiskId(null);
      if (target) {
        if (authUser) {
          void recordRiskAuditLog(authUser, {
            riskId: target.id,
            year: target.year,
            riskCodeMhg: target.riskCodeMhg,
            riskCodeUnit: target.riskCodeUnit,
            category: target.category,
            ownerPrimary: target.ownerPrimary,
            action: 'delete',
            semester: 'ALL',
            summary: `Menghapus risiko ${target.riskCodeUnit} (${target.riskCodeMhg}); nomor kode dikembalikan ke antrean pakai ulang.`,
          });
        }
        void triggerAutoGasDelete(target, deleteTxId);
        showToast(
          `Risiko ${target.riskCodeUnit} berhasil dihapus dari website & disinkronkan ke Google Sheets.`
        );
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
    const target = risks.find((r) => r.id === riskId);
    try {
      await updateRiskSemesterEvaluation(riskId, semester, nextEval);
      let promotedToBoth = false;
      if (semester === 'semester2') {
        if (
          target &&
          getRiskOriginSemester(target) === 'S1' &&
          getRiskActiveSemesters(target) === 'S1_ONLY' &&
          hasSemester2Evaluation({ semester2: nextEval })
        ) {
          await updateRiskActiveSemesters(riskId, 'BOTH');
          promotedToBoth = true;
        }
      }
      if (authUser && target) {
        const prevEval = semester === 'semester1' ? target.semester1 : target.semester2;
        const prevScore = getResidualScore(prevEval);
        const nextScore = getResidualScore(nextEval);
        const fallbackInherent = getInherentScore(target);
        const beforeGrading =
          prevScore !== null
            ? getRiskGrading(prevScore)
            : fallbackInherent !== null
            ? getRiskGrading(fallbackInherent)
            : undefined;
        const afterGrading = nextScore !== null ? getRiskGrading(nextScore) : 'Belum Dievaluasi';
        void recordRiskAuditLog(authUser, {
          riskId: target.id,
          year: target.year,
          riskCodeMhg: target.riskCodeMhg,
          riskCodeUnit: target.riskCodeUnit,
          category: target.category,
          ownerPrimary: target.ownerPrimary,
          action: 'evaluation_update',
          semester: semester === 'semester1' ? 'S1' : 'S2',
          summary: `Evaluasi ${semester === 'semester1' ? 'Semester 1' : 'Semester 2'} (${target.riskCodeUnit}): status ${nextEval.status}${
            nextScore !== null ? `, skor residual ${nextScore} (${afterGrading})` : ''
          }.`,
          beforeGrading,
          afterGrading,
          beforeStatus: prevEval.status,
          afterStatus: nextEval.status,
        });
        const updatedEvalRisk: RiskItem = {
          ...target,
          activeSemesters: promotedToBoth ? 'BOTH' : target.activeSemesters,
          semester1: semester === 'semester1' ? nextEval : target.semester1,
          semester2: semester === 'semester2' ? nextEval : target.semester2,
          updatedAt: new Date().toISOString(),
        };
        void triggerAutoGasUpsert(updatedEvalRisk, 'eval', 'AUTO_EVAL_SHEETS');
      }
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
    const target = risks.find((r) => r.id === riskId);
    try {
      await updateRiskActiveSemesters(riskId, active);
      if (authUser && target) {
        void recordRiskAuditLog(authUser, {
          riskId: target.id,
          year: target.year,
          riskCodeMhg: target.riskCodeMhg,
          riskCodeUnit: target.riskCodeUnit,
          category: target.category,
          ownerPrimary: target.ownerPrimary,
          action: 'semester_continuity',
          semester: 'ALL',
          summary: `Memperbarui kontinuitas semester ${target.riskCodeUnit} menjadi ${active}.`,
        });
        void triggerAutoGasUpsert(
          { ...target, activeSemesters: active, updatedAt: new Date().toISOString() },
          'update',
          'AUTO_CONTINUITY_SHEETS'
        );
      }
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
        showToast(`${inserted} data contoh Risk Register 2027–2028 berhasil dimuat ke Firestore.`);
      } else {
        showToast('Seluruh data contoh Risk Register 2027–2028 sudah tersedia di Firestore.');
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
        onAddYear={!isInPreview ? handleAddYear : undefined}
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
        className={`flex min-h-screen min-w-0 overflow-x-clip flex-col transition-all duration-300 ease-out ${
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
          notifications={notifications}
          user={effectiveAuthUser ?? authUser}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSmartSearch={() => setSmartSearchOpen(true)}
          onOpenAdminSettings={() => {
            if (!isInPreview) setAdminDbModalOpen(true);
          }}
          onOpenNotificationCategory={handleOpenNotificationCategory}
          onOpenNotificationSummary={handleOpenNotificationSummary}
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
                  selectedSemester={selectedSemester}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  notifications={notifications}
                  seedingSample={seedingSample}
                  onSelectYear={setSelectedYear}
                  onSelectSemester={setSelectedSemester}
                  onSelectUnit={(unit) => {
                    if (authUser.role === 'admin_qr' && !isInPreview) {
                      setSelectedUnit(unit);
                    } else if (userHasMultipleUnits) {
                      setSelectedUnit(unit);
                    }
                  }}
                  onNavigate={handleSelectPage}
                  onOpenNotificationCategory={handleOpenNotificationCategory}
                  onOpenNotificationSummary={handleOpenNotificationSummary}
                  onViewDetail={(r) => setDetailRiskId(r.id)}
                  onAddRisk={() => openAddModal(false)}
                  onExportExcel={handleExportExcel}
                  onExportPdf={() => void handleExportPdf()}
                  onSeedInitialData={() => void handleSeedInitialData()}
                  isReadOnly={isReadOnlyMode}
                />
              )}

              {activePage === 'consolidated' && (
                <ConsolidatedView
                  yearRisks={yearRisks}
                  units={visibleUnitsForUser}
                  selectedYear={selectedYear}
                  selectedSemester={selectedSemester}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  onSelectSemester={setSelectedSemester}
                  onSelectUnit={(unit) => {
                    if ((authUser.role === 'admin_qr' && !isInPreview) || userHasMultipleUnits) {
                      setSelectedUnit(unit);
                    }
                  }}
                  onSelectUnitAndOpenTable={(unitName) => {
                    if ((authUser.role === 'admin_qr' && !isInPreview) || userHasMultipleUnits) {
                      setSelectedUnit(unitName);
                    }
                    setActivePage('assessment-all');
                  }}
                  onViewDetail={(r) => setDetailRiskId(r.id)}
                />
              )}

              {activePage === 'assessment-all' && (
                <RiskTableView
                  mode="all"
                  yearRisks={yearRisks}
                  allRisks={scopedAllRisks}
                  units={visibleUnitsForUser}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  isReadOnly={isReadOnlyMode}
                  filterPreset={tablePreset}
                  onSelectYear={setSelectedYear}
                  onSelectUnit={(unit) => {
                    if ((authUser.role === 'admin_qr' && !isInPreview) || userHasMultipleUnits) {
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
                  allRisks={scopedAllRisks}
                  units={visibleUnitsForUser}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  isReadOnly={isReadOnlyMode}
                  filterPreset={tablePreset}
                  onSelectYear={setSelectedYear}
                  onSelectUnit={(unit) => {
                    if ((authUser.role === 'admin_qr' && !isInPreview) || userHasMultipleUnits) {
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
                  units={visibleUnitsForUser}
                  selectedYear={selectedYear}
                  selectedUnit={effectiveUnit}
                  user={effectiveAuthUser ?? authUser}
                  isReadOnly={isReadOnlyMode}
                  evalPreset={evalPreset}
                  onSelectUnit={(unit) => {
                    if ((authUser.role === 'admin_qr' && !isInPreview) || userHasMultipleUnits) {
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
                  auditLogs={auditLogs}
                  syncConfig={syncConfig}
                  onSelectYear={setSelectedYear}
                  onOpenAdminModal={() => setAdminDbModalOpen(true)}
                  onToast={showToast}
                />
              )}

              {activePage === 'guide' && (
                <GuideView
                  allRisks={scopedAllRisks}
                  units={visibleUnitsForUser}
                  selectedYear={selectedYear}
                  user={effectiveAuthUser ?? authUser}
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
        accounts={accounts}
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
          auditLogs={auditLogs}
          syncConfig={syncConfig}
          onClose={() => setAdminDbModalOpen(false)}
          onNavigate={handleSelectPage}
          onToast={showToast}
        />
      )}

      <LoginNotificationModal
        open={notifModalOpen}
        summary={notifications}
        selectedYear={selectedYear}
        selectedUnitLabel={
          effectiveUnit === 'ALL' ? 'Semua Unit Wewenang' : `Unit ${effectiveUnit}`
        }
        initialCategory={notifInitialCategory}
        onClose={() => {
          setNotifModalOpen(false);
          setNotifInitialCategory(null);
        }}
        onNavigateCategory={handleOpenNotificationCategory}
        onViewRiskDetail={(risk) => setDetailRiskId(risk.id)}
      />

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
