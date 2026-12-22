import React, { useMemo, useState } from 'react';
import {
  UserPlus,
  Search,
  Pencil,
  Trash2,
  KeyRound,
  ShieldCheck,
  Building2,
  X,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Info,
  Sparkles,
  CalendarClock,
  CalendarPlus,
  Power,
  History,
  Clock,
  QrCode,
} from 'lucide-react';
import {
  AccountEffectiveStatus,
  AuthUser,
  HospitalUnit,
  JOB_ROLE_OPTIONS,
  MHKN_UNITS,
  PreviewLogRecord,
  RiskItem,
  UserAccountRecord,
  UserRole,
  addDaysToIsoDate,
  buildDefaultJobTitle,
  formatDateTimeWibId,
  formatTrialDateId,
  getAccountTrialStatus,
  getRoleDisplayLabel,
  getTodayWibIsoDate,
  getTrialDaysRemaining,
  normalizeUnitNameKey,
} from '../../types/risk';
import {
  createManagedAccount,
  deleteManagedAccount,
  extendManagedAccountTrial,
  normalizeUsername,
  requestPasswordReset,
  toggleManagedAccountActive,
  updateManagedAccount,
} from '../../services/firestoreService';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../firebase';
import { formatFriendlyError } from '../../utils/firestoreErrors';
import { TrialProvisionModal } from './TrialProvisionModal';
import { AdminQrAccessModal } from './AdminQrAccessModal';
import { UnitHierarchyPicker } from './UnitHierarchyPicker';

interface AccountManagementViewProps {
  currentUser: AuthUser;
  accounts: UserAccountRecord[];
  units: HospitalUnit[];
  allRisks: RiskItem[];
  previewLogs: PreviewLogRecord[];
  onPreviewUnit: (account: UserAccountRecord) => void;
  onToast: (msg: string) => void;
}

type StatusAccountFilter = 'ALL' | 'active' | 'inactive';
type StatusTrialFilter = 'ALL' | 'active_trial' | 'expiring_soon' | 'expired' | 'non_trial';

export const AccountManagementView: React.FC<AccountManagementViewProps> = ({
  currentUser,
  accounts,
  units,
  allRisks,
  previewLogs,
  onPreviewUnit,
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [accountStatusFilter, setAccountStatusFilter] = useState<StatusAccountFilter>('ALL');
  const [trialStatusFilter, setTrialStatusFilter] = useState<StatusTrialFilter>('ALL');

  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [resettingUid, setResettingUid] = useState<string | null>(null);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);

  // Secondary Modals
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [logsModalOpen, setLogsModalOpen] = useState(false);
  const [detailAccount, setDetailAccount] = useState<UserAccountRecord | null>(null);
  const [extendTarget, setExtendTarget] = useState<UserAccountRecord | null>(null);
  const [extendStart, setExtendStart] = useState('');
  const [extendEnd, setExtendEnd] = useState('');
  const [extending, setExtending] = useState(false);

  // Add / Edit Modal State
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingAccount, setEditingAccount] = useState<UserAccountRecord | null>(null);

  const todayIso = useMemo(() => getTodayWibIsoDate(), []);
  const [role, setRole] = useState<UserRole>('unit');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [allowedUnitIds, setAllowedUnitIds] = useState<string[]>([]);
  const [jobRole, setJobRole] = useState<string>(JOB_ROLE_OPTIONS[0].value);
  const [fullJobTitle, setFullJobTitle] = useState<string>('');
  const [jobTitleEdited, setJobTitleEdited] = useState<boolean>(false);
  const [active, setActive] = useState(true);
  const [isTrial, setIsTrial] = useState(true);
  const [trialStartDate, setTrialStartDate] = useState(todayIso);
  const [trialEndDate, setTrialEndDate] = useState(() => addDaysToIsoDate(todayIso, 30));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const unitById = useMemo(() => {
    const map = new Map<string, HospitalUnit>();
    for (const def of MHKN_UNITS) {
      map.set(def.docId, {
        id: def.docId,
        code: def.code,
        name: def.name,
        order: def.id,
        isDefault: true,
        active: true,
      });
    }
    for (const u of units) {
      const def = MHKN_UNITS.find((d) => d.docId === u.id);
      map.set(u.id, def ? { ...u, name: def.name, order: def.id } : u);
    }
    return map;
  }, [units]);

  const occupiedUnitIds = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      if (acc.role === 'unit' && acc.unitId) {
        map.set(acc.unitId, acc.uid);
      }
    }
    return map;
  }, [accounts]);

  const riskCountByUnit = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of allRisks) {
      const k = normalizeUnitNameKey(r.ownerPrimary);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [allRisks]);

  const sortedAccounts = useMemo(() => {
    return [...accounts].sort((a, b) => {
      if (a.role !== b.role) return a.role === 'admin_qr' ? -1 : 1;
      return a.username.localeCompare(b.username, undefined, { numeric: true });
    });
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedAccounts.filter((acc) => {
      if (roleFilter !== 'ALL' && acc.role !== roleFilter) return false;
      if (accountStatusFilter === 'active' && !acc.active) return false;
      if (accountStatusFilter === 'inactive' && acc.active) return false;

      const effStatus = getAccountTrialStatus(acc);
      if (trialStatusFilter === 'active_trial' && effStatus !== 'active_trial') return false;
      if (trialStatusFilter === 'expiring_soon' && effStatus !== 'expiring_soon') return false;
      if (trialStatusFilter === 'expired' && effStatus !== 'expired') return false;
      if (trialStatusFilter === 'non_trial' && acc.isTrial) return false;

      if (!q) return true;
      return `${acc.name} ${acc.username} ${acc.email} ${acc.unitName} ${acc.unitCode} ${acc.unitId} ${acc.fullJobTitle ?? ''} ${acc.jobRole ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [sortedAccounts, searchQuery, roleFilter, accountStatusFilter, trialStatusFilter]);

  const stats = useMemo(() => {
    const adminCount = accounts.filter((a) => a.role === 'admin_qr').length;
    const unitAccCount = accounts.filter((a) => a.role === 'unit').length;
    let activeTrial = 0;
    let expiringSoon = 0;
    let expired = 0;
    let inactive = 0;

    for (const a of accounts) {
      const s = getAccountTrialStatus(a);
      if (s === 'inactive') inactive++;
      else if (s === 'expired') expired++;
      else if (s === 'expiring_soon') expiringSoon++;
      else if (s === 'active_trial') activeTrial++;
    }

    let loggedInUnits = 0;
    const distinctUids = new Set<string>();
    for (const a of accounts) {
      if (a.uid) distinctUids.add(a.uid);
      if (a.role === 'unit' && a.lastLoginAt) loggedInUnits++;
    }

    const unassignedUnits = Math.max(0, units.length - occupiedUnitIds.size);
    return {
      total: accounts.length,
      adminCount,
      unitAccCount,
      activeTrial,
      expiringSoon,
      expired,
      inactive,
      unassignedUnits,
      loggedInUnits,
      uniqueUidCount: distinctUids.size,
    };
  }, [accounts, units.length, occupiedUnitIds.size]);

  const openCreateModal = () => {
    setEditingAccount(null);
    setRole('unit');
    setName('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setAllowedUnitIds([]);
    const defaultRole = JOB_ROLE_OPTIONS[2]; // Kepala Unit
    setJobRole(defaultRole.value);
    setFullJobTitle(buildDefaultJobTitle(defaultRole.value, ''));
    setJobTitleEdited(false);
    setActive(true);
    setIsTrial(true);
    setTrialStartDate(todayIso);
    setTrialEndDate(addDaysToIsoDate(todayIso, 30));
    setFormError(null);
    setModalMode('create');
  };

  const openEditModal = (acc: UserAccountRecord) => {
    setEditingAccount(acc);
    setRole(acc.role);
    setName(acc.name);
    setEmail(acc.email);
    setPassword('');
    const initialAllowed = Array.from(
      new Set([
        ...(acc.allowedUnitIds ?? []),
        ...(acc.unitId ? [acc.unitId] : []),
      ])
    ).filter(Boolean);
    setAllowedUnitIds(initialAllowed);
    const validRoleMatch = JOB_ROLE_OPTIONS.find((o) => o.value === acc.jobRole);
    const matchedRole = validRoleMatch ? validRoleMatch.value : JOB_ROLE_OPTIONS[2].value;
    setJobRole(matchedRole);
    const firstUnit = initialAllowed.length > 0 ? unitById.get(initialAllowed[0]) : undefined;
    const existingTitle =
      acc.fullJobTitle || buildDefaultJobTitle(matchedRole, firstUnit?.name ?? acc.unitName);
    setFullJobTitle(existingTitle);
    setJobTitleEdited(Boolean(acc.fullJobTitle));
    setActive(acc.active);
    setIsTrial(Boolean(acc.isTrial));
    setTrialStartDate(acc.trialStartDate || todayIso);
    setTrialEndDate(acc.trialEndDate || addDaysToIsoDate(todayIso, 30));
    setFormError(null);
    setModalMode('edit');
  };

  const openExtendModal = (acc: UserAccountRecord) => {
    setExtendTarget(acc);
    const baseStart = acc.trialStartDate || todayIso;
    const baseEnd =
      acc.trialEndDate && acc.trialEndDate >= todayIso ? acc.trialEndDate : todayIso;
    setExtendStart(baseStart);
    setExtendEnd(addDaysToIsoDate(baseEnd, 30));
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingAccount(null);
    setFormError(null);
  };

  const handleRoleSwitch = (nextRole: UserRole) => {
    setRole(nextRole);
    setFormError(null);
    if (nextRole === 'admin_qr') {
      setIsTrial(false);
      if (!jobTitleEdited && allowedUnitIds.length === 0) {
        setJobRole(JOB_ROLE_OPTIONS[1].value); // Kepala Departemen
        setFullJobTitle(buildDefaultJobTitle(JOB_ROLE_OPTIONS[1].value, 'QR'));
      }
    } else if (!jobTitleEdited) {
      const firstUnit = allowedUnitIds.length > 0 ? unitById.get(allowedUnitIds[0]) : undefined;
      setFullJobTitle(buildDefaultJobTitle(jobRole, firstUnit?.name ?? ''));
    }
  };

  const handleJobRoleChange = (nextJobRole: string) => {
    setJobRole(nextJobRole);
    if (!jobTitleEdited) {
      const firstUnit =
        role === 'admin_qr'
          ? { name: 'QR' }
          : allowedUnitIds.length > 0
          ? unitById.get(allowedUnitIds[0])
          : undefined;
      setFullJobTitle(buildDefaultJobTitle(nextJobRole, firstUnit?.name ?? ''));
    }
  };

  const handleAllowedUnitsChange = (nextIds: string[]) => {
    setAllowedUnitIds(nextIds);
    if (!jobTitleEdited && role === 'unit') {
      const firstUnit = nextIds.length > 0 ? unitById.get(nextIds[0]) : undefined;
      setFullJobTitle(buildDefaultJobTitle(jobRole, firstUnit?.name ?? ''));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Masukkan alamat email karyawan yang valid.');
      return;
    }

    const orderedSelectedIds = MHKN_UNITS.filter((def) =>
      allowedUnitIds.includes(def.docId)
    ).map((def) => def.docId);
    // Include any extra custom unit IDs if present
    for (const id of allowedUnitIds) {
      if (!orderedSelectedIds.includes(id)) orderedSelectedIds.push(id);
    }

    if (role === 'unit' && orderedSelectedIds.length === 0) {
      setFormError('Centang minimal 1 unit kerja pada daftar 32 unit MHKN.');
      return;
    }

    const primaryUnit =
      orderedSelectedIds.length > 0 ? unitById.get(orderedSelectedIds[0]) ?? null : null;

    if (!fullJobTitle.trim()) {
      setFormError('Nama Jabatan Lengkap wajib diisi.');
      return;
    }
    if (modalMode === 'create' && password.length < 6) {
      setFormError('Kata sandi awal minimal 6 karakter.');
      return;
    }

    const effectiveAllowedNames = orderedSelectedIds
      .map((id) => unitById.get(id)?.name ?? '')
      .filter(Boolean);

    setSubmitting(true);
    try {
      const normalizedEmailAsUsername = normalizeUsername(cleanEmail);
      if (modalMode === 'create') {
        const created = await createManagedAccount({
          name,
          username: normalizedEmailAsUsername,
          email: cleanEmail,
          password,
          role,
          unit: primaryUnit,
          jobRole,
          fullJobTitle: fullJobTitle.trim(),
          allowedUnitIds: orderedSelectedIds,
          allowedUnitNames: effectiveAllowedNames,
          isTrial: role === 'unit' ? isTrial : false,
          trialStartDate: role === 'unit' && isTrial ? trialStartDate : '',
          trialEndDate: role === 'unit' && isTrial ? trialEndDate : '',
        });
        onToast(
          created.recoveredFromAuth
            ? `Akun "${name.trim()}" berhasil disambungkan kembali dari Firebase Authentication ke daftar akun.`
            : role === 'admin_qr'
            ? `Akun Admin "${name.trim()}" berhasil dibuat dengan hak akses penuh (All Access).`
            : `Akun "${name.trim()}" berhasil dibuat dengan akses ${orderedSelectedIds.length} unit (${effectiveAllowedNames.join(', ')}).`
        );
      } else if (modalMode === 'edit' && editingAccount) {
        const result = await updateManagedAccount(editingAccount, {
          name,
          email: cleanEmail,
          username: normalizedEmailAsUsername,
          role,
          currentAdminUid: currentUser.uid,
          unit: primaryUnit,
          active,
          jobRole,
          fullJobTitle: fullJobTitle.trim(),
          allowedUnitIds: orderedSelectedIds,
          allowedUnitNames: effectiveAllowedNames,
          isTrial: role === 'unit' ? isTrial : false,
          trialStartDate: role === 'unit' && isTrial ? trialStartDate : '',
          trialEndDate: role === 'unit' && isTrial ? trialEndDate : '',
        });
        if (result.emailChanged) {
          onToast(
            `Akun "${name.trim()}" diperbarui. Email di database sudah berubah ke ${cleanEmail}; sesuaikan juga email login di Firebase Console → Authentication.`
          );
        } else if (result.roleChanged) {
          onToast(
            role === 'admin_qr'
              ? `Akun "${name.trim()}" kini ditetapkan sebagai Admin (All Access).`
              : `Hak akses Admin pada "${name.trim()}" dinonaktifkan. Akun kembali menjadi akun unit (${effectiveAllowedNames.join(', ')}).`
          );
        } else {
          onToast(`Data akun "${name.trim()}" berhasil diperbarui.`);
        }
      }
      closeModal();
    } catch (err) {
      setFormError(formatFriendlyError(err, 'Gagal menyimpan data akun.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget) return;
    setExtending(true);
    try {
      await extendManagedAccountTrial(extendTarget, extendEnd, extendStart);
      onToast(
        `Masa trial ${extendTarget.unitName || extendTarget.name} diperpanjang hingga ${formatTrialDateId(extendEnd)}.`
      );
      setExtendTarget(null);
    } catch (err) {
      onToast(formatFriendlyError(err, 'Gagal memperpanjang masa trial.'));
    } finally {
      setExtending(false);
    }
  };

  const handleToggleActive = async (acc: UserAccountRecord) => {
    setTogglingUid(acc.uid);
    try {
      await toggleManagedAccountActive(acc, !acc.active, currentUser.uid);
      onToast(
        !acc.active
          ? `Akun "${acc.name}" diaktifkan kembali.`
          : `Akun "${acc.name}" dinonaktifkan.`
      );
    } catch (err) {
      onToast(formatFriendlyError(err, 'Gagal mengubah status akun.'));
    } finally {
      setTogglingUid(null);
    }
  };

  const handleDelete = async (acc: UserAccountRecord) => {
    setDeletingUid(acc.uid);
    try {
      await deleteManagedAccount(acc, currentUser.uid);
      onToast(
        `Akun "${acc.name}" dihapus dari aplikasi & akses dicabut. Untuk memakai ulang email yang sama dengan password baru, hapus juga di Firebase Console → Authentication → Users.`
      );
      setConfirmDeleteUid(null);
    } catch (err) {
      onToast(formatFriendlyError(err, 'Gagal menghapus akun.'));
    } finally {
      setDeletingUid(null);
    }
  };

  const handleSendReset = async (acc: UserAccountRecord) => {
    setResettingUid(acc.uid);
    try {
      await requestPasswordReset(acc.email);
      onToast(`Tautan reset kata sandi dikirim ke ${acc.email}.`);
    } catch (err) {
      onToast(formatFriendlyError(err, 'Gagal mengirim email reset kata sandi.'));
    } finally {
      setResettingUid(null);
    }
  };

  const renderTrialBadge = (acc: UserAccountRecord, status: AccountEffectiveStatus) => {
    if (!acc.isTrial) {
      return (
        <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 whitespace-nowrap">
          Permanen
        </span>
      );
    }
    const daysLeft = getTrialDaysRemaining(acc.trialEndDate);
    if (status === 'expired') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700 whitespace-nowrap">
          <AlertCircle className="h-3 w-3" />
          <span>Expired</span>
        </span>
      );
    }
    if (status === 'expiring_soon') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800 whitespace-nowrap">
          <Clock className="h-3 w-3" />
          <span>Expiring Soon{daysLeft !== null ? ` (${daysLeft}h)` : ''}</span>
        </span>
      );
    }
    if (status === 'inactive') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500 whitespace-nowrap">
          Trial Dijeda
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-[#00529B] whitespace-nowrap">
        <CalendarClock className="h-3 w-3" />
        <span>Active Trial{daysLeft !== null ? ` (${daysLeft}h)` : ''}</span>
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Manajemen Akun &amp; Akun Trial (32 Unit)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola akun Admin QR serta 32 akun trial unit MHKN, atur masa aktif trial, reset
            password, dan tinjau tampilan tiap unit melalui Preview Mode yang aman.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#00529B]/35 bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-[#00529B] hover:bg-sky-100 whitespace-nowrap"
          >
            <QrCode className="h-4 w-4" />
            <span>QR Akses ADMIN</span>
          </button>

          <button
            type="button"
            onClick={() => setLogsModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B] whitespace-nowrap"
          >
            <History className="h-4 w-4" />
            <span>Riwayat Preview ({previewLogs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setBatchModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#009E60]/40 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#007A4B] hover:bg-emerald-100/80 whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4" />
            <span>Buat 32 Akun Trial</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2.5 text-xs font-semibold text-white shadow-sm whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            <span>Tambah Akun</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
          <div className="text-[11px] font-medium text-slate-500">Total Akun Unit</div>
          <div className="mt-1 text-2xl font-bold text-[#00529B] font-mono tabular-nums">
            {stats.unitAccCount}
            <span className="text-xs font-normal text-slate-400"> / {units.length}</span>
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
          <div className="text-[11px] font-medium text-slate-500">Active Trial</div>
          <div className="mt-1 text-2xl font-bold text-[#009E60] font-mono tabular-nums">
            {stats.activeTrial}
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-amber-200/80">
          <div className="text-[11px] font-medium text-amber-800">Expiring Soon (≤7h)</div>
          <div className="mt-1 text-2xl font-bold text-amber-600 font-mono tabular-nums">
            {stats.expiringSoon}
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-red-200/80">
          <div className="text-[11px] font-medium text-red-700">Expired / Nonaktif</div>
          <div className="mt-1 text-2xl font-bold text-red-600 font-mono tabular-nums">
            {stats.expired + stats.inactive}
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80 col-span-2 lg:col-span-1">
          <div className="text-[11px] font-medium text-slate-500">Unit Belum Ada Akun</div>
          <div className="mt-1 text-2xl font-bold text-slate-800 font-mono tabular-nums">
            {stats.unassignedUnits}
          </div>
        </div>
      </div>

      {/* Security & Expiring Soon Alert */}
      {stats.expiringSoon > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
          <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Terdapat <strong>{stats.expiringSoon} akun trial</strong> yang akan berakhir dalam 7 hari
            ke depan. Gunakan tombol <strong>Perpanjang Trial</strong> pada kolom aksi agar unit
            tetap dapat melakukan input dan evaluasi risiko.
          </p>
        </div>
      )}

      <div className="rounded-2xl bg-sky-50/80 border border-sky-200/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-700">
        <div className="flex items-start gap-2.5">
          <Info className="h-4 w-4 text-[#00529B] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Data tabel dibaca langsung dari <strong>Firebase Firestore</strong> (tanpa akun dummy).
            Tercatat <strong>{stats.unitAccCount}/{units.length} akun UNIT</strong>,{' '}
            <strong>{stats.uniqueUidCount} UID unik</strong>, dan{' '}
            <strong>{stats.loggedInUnits} unit</strong> sudah pernah login. Klik{' '}
            <strong>Lihat Tampilan Unit</strong> untuk preview read-only tanpa mengubah sesi ADMIN.
          </p>
        </div>
        {stats.unassignedUnits > 0 && (
          <button
            type="button"
            onClick={() => setBatchModalOpen(true)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-[#00529B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#003F7A] whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Buat {stats.unassignedUnits} Akun Tersisa</span>
          </button>
        )}
      </div>

      {/* Table Card with Search & Filters */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama unit, kode, username, atau email..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
            >
              <option value="ALL">Semua Role ({accounts.length})</option>
              <option value="admin_qr">Admin ({stats.adminCount})</option>
              <option value="unit">Unit ({stats.unitAccCount})</option>
            </select>

            <select
              value={accountStatusFilter}
              onChange={(e) => setAccountStatusFilter(e.target.value as StatusAccountFilter)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
            >
              <option value="ALL">Status Akun: Semua</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>

            <select
              value={trialStatusFilter}
              onChange={(e) => setTrialStatusFilter(e.target.value as StatusTrialFilter)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#00529B] focus:outline-none"
            >
              <option value="ALL">Status Trial: Semua</option>
              <option value="active_trial">Active Trial</option>
              <option value="expiring_soon">Expiring Soon</option>
              <option value="expired">Expired</option>
              <option value="non_trial">Permanen (Non-Trial)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[1220px]">
            <thead>
              <tr className="bg-mayapada-gradient-soft text-white">
                <th className="px-3 py-3 font-semibold w-12 text-center">No.</th>
                <th className="px-3.5 py-3 font-semibold">Nama Unit</th>
                <th className="px-3.5 py-3 font-semibold">Username</th>
                <th className="px-3 py-3 font-semibold text-center">Role</th>
                <th className="px-3 py-3 font-semibold text-center">Status Akun</th>
                <th className="px-3 py-3 font-semibold text-center">Status Trial</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Mulai Trial</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Berakhir Trial</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Terakhir Login</th>
                <th className="px-3 py-3 font-semibold text-center w-72">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAccounts.map((acc, index) => {
                const isSelf = acc.uid === currentUser.uid;
                const effStatus = getAccountTrialStatus(acc);

                return (
                  <tr key={acc.uid} className="hover:bg-sky-50/40 transition-colors">
                    <td className="px-3 py-3 text-center font-mono text-slate-500 tabular-nums">
                      {index + 1}
                    </td>

                    <td className="px-3.5 py-3">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>{acc.name}</span>
                        {isSelf && (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#00529B]">
                            Anda
                          </span>
                        )}
                      </div>
                      {acc.fullJobTitle && (
                        <div className="mt-0.5 text-[11px] font-medium text-slate-600">
                          {acc.fullJobTitle}
                        </div>
                      )}
                      {acc.role === 'unit' ? (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <Building2 className="h-3 w-3 text-[#00529B]" />
                          <span className="font-semibold text-[#00529B]">{acc.unitName}</span>
                          <span className="font-mono text-slate-400">({acc.unitCode})</span>
                          {(acc.allowedUnitIds?.length ?? 0) > 1 && (
                            <span className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-bold text-[#00529B]">
                              +{(acc.allowedUnitIds?.length ?? 1) - 1} unit lainnya
                            </span>
                          )}
                          <span className="text-slate-300">·</span>
                          <span>{riskCountByUnit.get(normalizeUnitNameKey(acc.unitName)) ?? 0} risiko</span>
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-emerald-700 font-medium">
                          Seluruh Unit MHKN (All Access)
                          {acc.unitName ? ` · Unit asal: ${acc.unitName}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3">
                      <div className="font-mono font-semibold text-slate-800 break-all max-w-[230px]">
                        {acc.email || acc.username}
                      </div>
                      {acc.username && acc.username !== acc.email && (
                        <div className="text-[10px] text-slate-400">
                          Alias lama: {acc.username}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3 text-center">
                      {acc.role === 'admin_qr' ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-[#00864C] whitespace-nowrap">
                          <ShieldCheck className="h-3 w-3" />
                          <span>{getRoleDisplayLabel(acc.role)}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-[#00529B] whitespace-nowrap">
                          <Building2 className="h-3 w-3" />
                          <span>{getRoleDisplayLabel(acc.role)}</span>
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3 text-center">
                      {acc.active ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-green-50 border border-green-200 px-2 py-0.5 text-[10px] font-bold text-green-700 whitespace-nowrap">
                          <CheckCircle2 className="h-3 w-3" /> Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-600 whitespace-nowrap">
                          Nonaktif
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3 text-center">{renderTrialBadge(acc, effStatus)}</td>

                    <td className="px-3 py-3 whitespace-nowrap text-[11px] text-slate-600 tabular-nums">
                      {acc.isTrial ? formatTrialDateId(acc.trialStartDate) : '—'}
                    </td>

                    <td
                      className={`px-3 py-3 whitespace-nowrap text-[11px] font-medium tabular-nums ${
                        effStatus === 'expired'
                          ? 'text-red-600 font-bold'
                          : effStatus === 'expiring_soon'
                          ? 'text-amber-700 font-bold'
                          : 'text-slate-600'
                      }`}
                    >
                      {acc.isTrial ? formatTrialDateId(acc.trialEndDate) : '—'}
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap text-[11px] text-slate-600 tabular-nums">
                      {formatDateTimeWibId(acc.lastLoginAt)}
                    </td>

                    <td className="px-3 py-3">
                      {confirmDeleteUid === acc.uid ? (
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingUid === acc.uid}
                            onClick={() => void handleDelete(acc)}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            {deletingUid === acc.uid ? '...' : 'Hapus'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUid(null)}
                            className="rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-300"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-1">
                          {acc.role === 'unit' && (
                            <button
                              type="button"
                              onClick={() => onPreviewUnit(acc)}
                              title="Lihat Tampilan Unit (Preview Mode Read-Only)"
                              className="inline-flex items-center gap-1 rounded-lg bg-[#00529B]/10 border border-[#00529B]/25 px-2 py-1 text-[10px] font-bold text-[#00529B] hover:bg-[#00529B] hover:text-white transition-colors whitespace-nowrap"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Lihat Tampilan Unit</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setDetailAccount(acc)}
                            title="Detail Akun"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#00529B] transition-colors"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            title="Edit Akun"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#00529B] transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>

                          {acc.role === 'unit' && (
                            <button
                              type="button"
                              onClick={() => openExtendModal(acc)}
                              title="Perpanjang Masa Trial"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-[#009E60] transition-colors"
                            >
                              <CalendarPlus className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {!isSelf && (
                            <button
                              type="button"
                              disabled={togglingUid === acc.uid}
                              onClick={() => void handleToggleActive(acc)}
                              title={acc.active ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                              className={`rounded-lg p-1.5 transition-colors disabled:opacity-50 ${
                                acc.active
                                  ? 'text-green-600 hover:bg-amber-50 hover:text-amber-700'
                                  : 'text-slate-400 hover:bg-green-50 hover:text-green-700'
                              }`}
                            >
                              {togglingUid === acc.uid ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Power className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={resettingUid === acc.uid}
                            onClick={() => void handleSendReset(acc)}
                            title="Reset Password (Kirim Email)"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-sky-50 hover:text-[#00529B] transition-colors disabled:opacity-50"
                          >
                            {resettingUid === acc.uid ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <KeyRound className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(acc.uid)}
                              title="Hapus Akun"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredAccounts.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center text-slate-500">
                    Belum ada akun yang sesuai filter pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Batch 32 Trial Account Provisioning Modal */}
      <TrialProvisionModal
        open={batchModalOpen}
        units={units}
        existingAccounts={accounts}
        onClose={() => setBatchModalOpen(false)}
        onToast={onToast}
      />

      {/* QR Code Admin Access Modal */}
      <AdminQrAccessModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        onToast={onToast}
      />

      {/* Detail Account Modal */}
      {detailAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-mayapada-gradient px-5 py-4 text-white flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold">Detail Akun Pengguna</h2>
                <p className="text-[11px] text-white/85">{detailAccount.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailAccount(null)}
                className="rounded-lg p-1 text-white/90 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs">
              {[
                ['UID Firebase', detailAccount.uid, true],
                ['Nama Pengguna', detailAccount.name, false],
                ['Jabatan Lengkap', detailAccount.fullJobTitle || '—', false],
                ['Jabatan', detailAccount.jobRole || '—', false],
                ['Email / Username Login', detailAccount.email || detailAccount.username, true],
                ['Role Sistem', detailAccount.role === 'admin_qr' ? 'ADMIN (All Access 32 Unit)' : 'UNIT', false],
                [
                  'Unit yang Diakses',
                  detailAccount.role === 'admin_qr'
                    ? `Semua Unit (${units.length} Unit · All Access)`
                    : (detailAccount.allowedUnitNames && detailAccount.allowedUnitNames.length > 0
                        ? detailAccount.allowedUnitNames
                        : detailAccount.unitName
                        ? [detailAccount.unitName]
                        : []
                      ).join(', ') || '—',
                  false,
                ],
                ['Status Akun', detailAccount.active ? 'Aktif' : 'Nonaktif', false],
                [
                  'Tipe Masa Aktif',
                  detailAccount.isTrial ? 'Akun Trial' : 'Akun Permanen',
                  false,
                ],
                [
                  'Mulai Trial',
                  detailAccount.isTrial ? formatTrialDateId(detailAccount.trialStartDate) : '—',
                  false,
                ],
                [
                  'Berakhir Trial',
                  detailAccount.isTrial ? formatTrialDateId(detailAccount.trialEndDate) : '—',
                  false,
                ],
                [
                  'Terakhir Login',
                  formatDateTimeWibId(detailAccount.lastLoginAt),
                  false,
                ],
                [
                  'Data Risiko Unit',
                  detailAccount.role === 'unit'
                    ? `${riskCountByUnit.get(normalizeUnitNameKey(detailAccount.unitName)) ?? 0} risiko tersimpan`
                    : `${allRisks.length} total risiko`,
                  false,
                ],
              ].map(([label, val, mono]) => (
                <div
                  key={String(label)}
                  className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0"
                >
                  <span className="text-slate-500 shrink-0">{label}</span>
                  <span
                    className={`text-right text-slate-900 font-semibold break-all ${
                      mono ? 'font-mono text-[11px]' : ''
                    }`}
                  >
                    {val}
                  </span>
                </div>
              ))}
              <div className="pt-3 flex items-center justify-end gap-2">
                {detailAccount.role === 'unit' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailAccount;
                      setDetailAccount(null);
                      onPreviewUnit(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Preview Unit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailAccount(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Extend Trial Modal */}
      {extendTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-mayapada-gradient px-5 py-4 text-white flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-1.5">
                  <CalendarPlus className="h-4 w-4" />
                  <span>Perpanjang Masa Trial</span>
                </h2>
                <p className="text-[11px] text-white/85">
                  {extendTarget.name} ({extendTarget.unitName})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="rounded-lg p-1 text-white/90 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleExtendSubmit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mulai Trial</label>
                  <input
                    type="date"
                    value={extendStart}
                    onChange={(e) => setExtendStart(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:border-[#00529B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Berakhir Baru</label>
                  <input
                    type="date"
                    value={extendEnd}
                    min={extendStart}
                    onChange={(e) => setExtendEnd(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:border-[#00529B] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[7, 14, 30, 60, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const base =
                        extendTarget.trialEndDate && extendTarget.trialEndDate >= todayIso
                          ? extendTarget.trialEndDate
                          : todayIso;
                      setExtendEnd(addDaysToIsoDate(base, d));
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#009E60] hover:text-[#007A4B]"
                  >
                    +{d} Hari
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Akun yang sudah expired akan diaktifkan kembali secara otomatis dan seluruh data
                Risk Register sebelumnya tetap utuh.
              </p>
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setExtendTarget(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={extending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-4 py-2 font-semibold text-white disabled:opacity-60"
                >
                  {extending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Simpan Perpanjangan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Audit Logs Modal */}
      {logsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-mayapada-gradient px-5 py-4 text-white flex items-center justify-between gap-2 shrink-0">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <History className="h-4 w-4" />
                  <span>Riwayat Aktivitas Preview Unit</span>
                </h2>
                <p className="text-[11px] text-white/85">
                  Catatan permanen (immutable) sesi Preview Mode administrator di Firestore.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLogsModalOpen(false)}
                className="rounded-lg p-1 text-white/90 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {previewLogs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Belum ada aktivitas Preview Unit yang tercatat.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {previewLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">
                          {log.adminEmail}{' '}
                          <span className="font-normal text-slate-500">
                            {log.action === 'start'
                              ? 'membuka preview'
                              : log.action === 'end'
                              ? 'keluar dari preview'
                              : 'simulasi uji input pada'}
                          </span>{' '}
                          <span className="text-[#00529B]">{log.unitName}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">{log.targetName}</div>
                      </div>
                      <div className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                        {new Intl.DateTimeFormat('id-ID', {
                          timeZone: 'Asia/Jakarta',
                          dateStyle: 'short',
                          timeStyle: 'short',
                        }).format(new Date(log.createdAt))}{' '}
                        WIB
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Account Modal (Screenshot 2 + Screenshot 3 Layout) */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
        >
          <div className="w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200">
            <div className="bg-white border-b border-slate-200 px-6 py-4 flex items-start justify-between gap-3 shrink-0">
              <div>
                <h2 id="account-modal-title" className="text-base font-extrabold text-slate-900">
                  {modalMode === 'create' ? 'Buat Akun Karyawan Baru' : 'Edit Data Akun Karyawan'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Lengkapi data karyawan dan atur hak akses unit kerja MHKN
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto p-6 space-y-4 text-xs"
            >
              {formError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Dedicated "Jadikan Admin" Toggle (available on BOTH Create & Edit Account) */}
              {(() => {
                const isEditingSelf =
                  modalMode === 'edit' && editingAccount?.uid === currentUser.uid;
                const isBootstrappedOwner =
                  modalMode === 'edit' &&
                  editingAccount?.email.trim().toLowerCase() ===
                    BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                const isAdminLocked = isEditingSelf || isBootstrappedOwner;
                const isAdminRole = role === 'admin_qr';

                return (
                  <div
                    className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                      isAdminRole
                        ? 'bg-emerald-50/80 border-emerald-300'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <ShieldCheck
                        className={`h-5 w-5 shrink-0 mt-0.5 ${
                          isAdminRole ? 'text-[#009E60]' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">Jadikan Admin</span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              isAdminRole
                                ? 'bg-[#009E60] text-white'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {isAdminRole ? 'Admin Aktif' : 'Akun Unit'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                          {isAdminRole
                            ? 'Akun memperoleh hak akses penuh sebagai Admin (seluruh 32 unit, Manajemen Akun, Manajemen Unit, Kamus Register Risiko, & Dashboard gabungan). Dapat diaktifkan untuk lebih dari satu akun.'
                            : 'Jika dinonaktifkan, akun tetap menjadi pengguna unit biasa yang hanya dapat mengakses dan mengelola Risk Register unit yang dipilih.'}
                        </p>
                        {isAdminLocked && (
                          <p className="text-[10px] font-semibold text-amber-700 mt-1">
                            {isBootstrappedOwner
                              ? 'Akun Admin utama terlindungi dan tidak dapat diturunkan menjadi akun unit.'
                              : 'Tidak dapat mencabut hak akses Admin dari akun yang sedang Anda gunakan.'}
                          </p>
                        )}
                      </div>
                    </div>

                    <label
                      className={`inline-flex items-center gap-2.5 shrink-0 select-none ${
                        isAdminLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <span className="text-[11px] font-semibold text-slate-700">
                        {isAdminRole ? 'Aktif' : 'Nonaktif'}
                      </span>
                      <span className="relative inline-flex items-center">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label="Jadikan Admin"
                          checked={isAdminRole}
                          disabled={isAdminLocked}
                          onChange={(e) =>
                            handleRoleSwitch(e.target.checked ? 'admin_qr' : 'unit')
                          }
                          className="sr-only peer"
                        />
                        <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-[#009E60] peer-focus-visible:ring-2 peer-focus-visible:ring-[#00529B]/40 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-5" />
                      </span>
                    </label>
                  </div>
                );
              })()}

              {/* Row 1: Nama Lengkap, Email Karyawan (editable & otomatis jadi Username), Kata Sandi (saat create) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Lengkap &amp; Gelar *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: dr. Dimas Pratama, Sp.EM"
                    required
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Email Karyawan (Sekaligus Username Login) *
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama.karyawan@mayapadahospital.com"
                    required
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Username akun otomatis disamakan dengan Email Karyawan (unik per akun).
                  </p>
                  {modalMode === 'edit' &&
                    editingAccount &&
                    email.trim().toLowerCase() !== editingAccount.email.trim().toLowerCase() && (
                      <p className="text-[10px] text-amber-700 mt-1 leading-snug bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                        Perubahan email memperbarui database &amp; mempertahankan UID/riwayat data.
                        Pada Firebase Starter Tier, sesuaikan juga email login di Firebase Console →
                        Authentication → Users.
                      </p>
                    )}
                </div>
              </div>

              {/* Row 2: Jabatan (4 pilihan resmi), Nama Jabatan Lengkap, & Kata Sandi Awal (create only) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jabatan *
                  </label>
                  <select
                    value={jobRole}
                    onChange={(e) => handleJobRoleChange(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#00529B] focus:outline-none"
                  >
                    {JOB_ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {modalMode === 'create' ? (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Kata Sandi Awal (Min. 6 karakter) *
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        minLength={6}
                        required
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 pr-10 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700">
                        Nama Jabatan Lengkap *
                      </label>
                      {jobTitleEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            const firstUnit =
                              allowedUnitIds.length > 0
                                ? unitById.get(allowedUnitIds[0])
                                : undefined;
                            setFullJobTitle(
                              buildDefaultJobTitle(
                                jobRole,
                                role === 'admin_qr' ? 'QR' : firstUnit?.name ?? ''
                              )
                            );
                            setJobTitleEdited(false);
                          }}
                          className="text-[11px] font-semibold text-[#00529B] hover:underline"
                        >
                          Isi ulang otomatis
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={fullJobTitle}
                      onChange={(e) => {
                        setFullJobTitle(e.target.value);
                        setJobTitleEdited(true);
                      }}
                      placeholder="Contoh: Kanit IGD"
                      required
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {modalMode === 'create' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-slate-700">
                      Nama Jabatan Lengkap *
                    </label>
                    {jobTitleEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          const firstUnit =
                            allowedUnitIds.length > 0
                              ? unitById.get(allowedUnitIds[0])
                              : undefined;
                          setFullJobTitle(
                            buildDefaultJobTitle(
                              jobRole,
                              role === 'admin_qr' ? 'QR' : firstUnit?.name ?? ''
                            )
                          );
                          setJobTitleEdited(false);
                        }}
                        className="text-[11px] font-semibold text-[#00529B] hover:underline"
                      >
                        Isi ulang otomatis
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={fullJobTitle}
                    onChange={(e) => {
                      setFullJobTitle(e.target.value);
                      setJobTitleEdited(true);
                    }}
                    placeholder="Contoh: Kanit IGD"
                    required
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Terisi otomatis mengikuti jabatan dan unit pertama yang dicentang, dan dapat
                    diubah secara manual.
                  </p>
                </div>
              )}

              {/* Trial settings */}
              {role === 'unit' && (
                <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <div>
                      <div className="font-semibold text-slate-800">Aktifkan Masa Trial</div>
                      <div className="text-[11px] text-slate-500">
                        Terkunci ke mode baca saat masa trial berakhir.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={isTrial}
                      onChange={(e) => setIsTrial(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#00529B]"
                    />
                  </label>
                  {isTrial && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Mulai Trial
                        </label>
                        <input
                          type="date"
                          value={trialStartDate}
                          onChange={(e) => setTrialStartDate(e.target.value)}
                          required
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#00529B] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Akhir Trial
                        </label>
                        <input
                          type="date"
                          value={trialEndDate}
                          min={trialStartDate}
                          onChange={(e) => setTrialEndDate(e.target.value)}
                          required
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#00529B] focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Flat 32-unit checkbox picker (preserved for Admin so demoting later restores units) */}
              {role === 'admin_qr' && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-900 flex items-center gap-2.5">
                  <ShieldCheck className="h-5 w-5 text-[#009E60] shrink-0" />
                  <span>
                    Akun <strong>ADMIN</strong> otomatis memiliki <strong>All Access</strong>{' '}
                    terhadap seluruh 32 unit, Risk Register, Evaluasi Semester, Manajemen Akun,
                    Manajemen Unit, serta Kamus Register Risiko. Pilihan unit di bawah bersifat
                    opsional (sebagai unit asal apabila hak Admin dinonaktifkan di kemudian hari).
                  </span>
                </div>
              )}
              <UnitHierarchyPicker
                units={units}
                selectedUnitIds={allowedUnitIds}
                onChangeSelectedUnitIds={handleAllowedUnitsChange}
              />

              {modalMode === 'edit' && (
                <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-800">Status Akun</div>
                    <div className="text-[11px] text-slate-500">
                      Nonaktifkan untuk mencabut akses sementara tanpa menghapus akun.
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={active}
                      disabled={editingAccount?.uid === currentUser.uid}
                      onChange={(e) => setActive(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#00529B]"
                    />
                    <span className="font-semibold text-slate-700">
                      {active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </label>
                </div>
              )}

              {/* Starter Tier Auth Note & Submit Footer */}
              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500 leading-relaxed max-w-lg">
                  Password tidak pernah disimpan di database Firestore. Pastikan metode{' '}
                  <strong>Email/Password</strong> sudah diaktifkan di Firebase Console sebelum
                  membuat akun baru.
                </p>
                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-mayapada-btn px-5 py-2 font-semibold text-white shadow-xs disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {submitting
                        ? 'Menyimpan...'
                        : modalMode === 'create'
                        ? 'Simpan Akun'
                        : 'Simpan Perubahan'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
