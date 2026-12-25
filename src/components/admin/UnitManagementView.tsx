import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Building2,
  ShieldCheck,
  X,
  AlertCircle,
  Loader2,
  UserCheck,
  UserX,
  Power,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import {
  HospitalUnit,
  RiskItem,
  UserAccountRecord,
  isProtectedAdminQrUnit,
  isSameUnitName,
  normalizeUnitNameKey,
} from '../../types/risk';
import {
  createHospitalUnit,
  deleteHospitalUnit,
  normalizeUnitCode,
  toggleHospitalUnitActive,
  updateHospitalUnitName,
} from '../../services/firestoreService';
import { formatFriendlyError } from '../../utils/firestoreErrors';

interface UnitManagementViewProps {
  units: HospitalUnit[];
  accounts: UserAccountRecord[];
  allRisks: RiskItem[];
  onToast: (msg: string) => void;
}

type UnitFilterType = 'ALL' | 'ACTIVE' | 'INACTIVE' | 'DEFAULT' | 'CUSTOM' | 'NO_ACCOUNT';

export const UnitManagementView: React.FC<UnitManagementViewProps> = ({
  units,
  accounts,
  allRisks,
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<UnitFilterType>('ALL');
  const [deleteCandidate, setDeleteCandidate] = useState<HospitalUnit | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Add / Edit Modal
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingUnit, setEditingUnit] = useState<HospitalUnit | null>(null);
  const [unitName, setUnitName] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const accountByUnitId = useMemo(() => {
    const map = new Map<string, UserAccountRecord>();
    for (const acc of accounts) {
      if (acc.role === 'unit' && acc.unitId) {
        map.set(acc.unitId, acc);
      }
    }
    return map;
  }, [accounts]);

  const linkedAccountCountByUnit = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of units) {
      let count = 0;
      for (const acc of accounts) {
        if (acc.role !== 'unit') continue;
        const allowedIds = acc.allowedUnitIds ?? [];
        const allowedNames = acc.allowedUnitNames ?? [];
        if (
          acc.unitId === u.id ||
          isSameUnitName(acc.unitName, u.name) ||
          allowedIds.includes(u.id) ||
          allowedNames.some((n) => isSameUnitName(n, u.name))
        ) {
          count++;
        }
      }
      map.set(u.id, count);
    }
    return map;
  }, [units, accounts]);

  const riskCountByUnitKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of allRisks) {
      const k = normalizeUnitNameKey(r.ownerPrimary);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [allRisks]);

  const filteredUnits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return units.filter((u) => {
      if (filterType === 'ACTIVE' && !u.active) return false;
      if (filterType === 'INACTIVE' && u.active) return false;
      if (filterType === 'DEFAULT' && !u.isDefault) return false;
      if (filterType === 'CUSTOM' && u.isDefault) return false;
      if (filterType === 'NO_ACCOUNT' && (linkedAccountCountByUnit.get(u.id) ?? 0) > 0) {
        return false;
      }
      if (!q) return true;
      return `${u.name} ${u.code}`.toLowerCase().includes(q);
    });
  }, [units, searchQuery, filterType, linkedAccountCountByUnit]);

  const stats = useMemo(() => {
    const activeCount = units.filter((u) => u.active).length;
    const inactiveCount = units.length - activeCount;
    const defaultCount = units.filter((u) => u.isDefault).length;
    const customCount = units.length - defaultCount;
    const withAccount = units.filter((u) => (linkedAccountCountByUnit.get(u.id) ?? 0) > 0).length;
    return {
      total: units.length,
      activeCount,
      inactiveCount,
      defaultCount,
      customCount,
      withAccount,
    };
  }, [units, linkedAccountCountByUnit]);

  const openCreateModal = () => {
    setEditingUnit(null);
    setUnitName('');
    setUnitCode('');
    setFormError(null);
    setModalMode('create');
  };

  const openEditModal = (unit: HospitalUnit) => {
    setEditingUnit(unit);
    setUnitName(unit.name);
    setUnitCode(unit.code);
    setFormError(null);
    setModalMode('edit');
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingUnit(null);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (modalMode === 'create') {
        const created = await createHospitalUnit(
          { name: unitName, code: normalizeUnitCode(unitCode) },
          units
        );
        onToast(
          `Unit baru "${created.name}" (${created.code}) berhasil ditambahkan ke Master Data Unit.`
        );
      } else if (modalMode === 'edit' && editingUnit) {
        await updateHospitalUnitName(editingUnit, unitName, units);
        onToast(
          `Nama unit berhasil diperbarui menjadi "${unitName.trim()}" dan disinkronkan ke seluruh akun serta data risiko.`
        );
      }
      closeModal();
    } catch (err) {
      setFormError(formatFriendlyError(err, 'Gagal menyimpan data unit.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (unit: HospitalUnit) => {
    setTogglingId(unit.id);
    const nextActive = !unit.active;
    try {
      await toggleHospitalUnitActive(unit, nextActive);
      onToast(
        nextActive
          ? `Unit "${unit.name}" berhasil diaktifkan kembali.`
          : `Unit "${unit.name}" dinonaktifkan. Seluruh riwayat data risiko tetap aman tersimpan.`
      );
      if (deleteCandidate?.id === unit.id) {
        setDeleteCandidate(null);
      }
    } catch (err) {
      onToast(formatFriendlyError(err, 'Gagal mengubah status aktif unit.'));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (unit: HospitalUnit) => {
    setDeletingId(unit.id);
    try {
      await deleteHospitalUnit(unit);
      onToast(`Unit "${unit.name}" berhasil dihapus dari Master Data Unit.`);
      setDeleteCandidate(null);
    } catch (err) {
      onToast(formatFriendlyError(err, 'Gagal menghapus unit.'));
    } finally {
      setDeletingId(null);
    }
  };

  const candidateRiskCount = deleteCandidate
    ? riskCountByUnitKey.get(normalizeUnitNameKey(deleteCandidate.name)) ?? 0
    : 0;
  const candidateAccountCount = deleteCandidate
    ? linkedAccountCountByUnit.get(deleteCandidate.id) ?? 0
    : 0;
  const candidateCanHardDelete =
    deleteCandidate !== null &&
    !deleteCandidate.isDefault &&
    candidateRiskCount === 0 &&
    candidateAccountCount === 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-mhkn-page-banner p-5 text-white shadow-[0_12px_32px_rgba(7,56,130,0.2)] border border-[#38BDF8]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.2)]">
            Manajemen Master Data Unit Kerja ({stats.total} Unit)
          </h1>
          <p className="text-xs text-sky-100/95 mt-0.5 leading-relaxed">
            Satu sumber resmi Master Data Unit yang otomatis terhubung ke Manajemen Akun, formulir
            Risk Register, Risk Owner Tambahan, Dashboard, dan Laporan.{' '}
            <strong className="text-white font-semibold">Unit 29 (QR)</strong> merupakan akun{' '}
            <strong className="text-white font-semibold">ADMIN QR (All Access)</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#008A48] to-[#00A658] hover:from-[#00783E] hover:to-[#00934D] border border-white/40 px-4 py-2.5 text-xs font-bold text-white shadow-[0_6px_16px_rgba(4,24,60,0.28)] hover:-translate-y-0.5 transition-all whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Unit</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
          <div className="text-xs font-medium text-slate-500">Total Unit Kerja</div>
          <div className="mt-1.5 text-2xl font-bold text-[#00529B] font-mono tabular-nums">
            {stats.total}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {stats.defaultCount} Resmi · {stats.customCount} Tambahan
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
          <div className="text-xs font-medium text-slate-500">Unit Aktif</div>
          <div className="mt-1.5 text-2xl font-bold text-[#009E60] font-mono tabular-nums">
            {stats.activeCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Tersedia pada dropdown input
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
          <div className="text-xs font-medium text-slate-500">Unit Nonaktif</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-700 font-mono tabular-nums">
            {stats.inactiveCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Riwayat risiko tetap tersimpan
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
          <div className="text-xs font-medium text-slate-500">Unit Memiliki Akun</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {stats.withAccount}{' '}
            <span className="text-xs font-normal text-slate-400">/ {stats.total}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Terhubung ke Manajemen Akun
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama unit atau kode unit..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `Semua (${units.length})` },
                { id: 'ACTIVE', label: `Aktif (${stats.activeCount})` },
                { id: 'INACTIVE', label: `Nonaktif (${stats.inactiveCount})` },
                { id: 'DEFAULT', label: `Resmi MHKN (${stats.defaultCount})` },
                { id: 'CUSTOM', label: `Tambahan (${stats.customCount})` },
                {
                  id: 'NO_ACCOUNT',
                  label: `Belum Ada Akun (${Math.max(0, stats.total - stats.withAccount)})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  filterType === tab.id
                    ? 'bg-mayapada-gradient text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[900px]">
            <thead>
              <tr className="bg-mayapada-gradient-soft text-white">
                <th className="px-4 py-3 font-semibold w-12 text-center">No</th>
                <th className="px-4 py-3 font-semibold">Nama Unit Kerja</th>
                <th className="px-4 py-3 font-semibold w-28 text-center">Kode Unit</th>
                <th className="px-4 py-3 font-semibold w-32 text-center">Status</th>
                <th className="px-4 py-3 font-semibold w-36">Tipe</th>
                <th className="px-4 py-3 font-semibold">Akun Terhubung</th>
                <th className="px-4 py-3 font-semibold text-center w-28">Total Risiko</th>
                <th className="px-4 py-3 font-semibold text-center w-40">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUnits.map((unit, idx) => {
                const linkedAcc = accountByUnitId.get(unit.id);
                const linkedCount = linkedAccountCountByUnit.get(unit.id) ?? 0;
                const riskCount = riskCountByUnitKey.get(normalizeUnitNameKey(unit.name)) ?? 0;
                const isProtectedQr = isProtectedAdminQrUnit(unit.id);
                const isBusy = togglingId === unit.id || deletingId === unit.id;

                return (
                  <tr
                    key={unit.id}
                    className={`transition-colors ${
                      unit.active ? 'hover:bg-sky-50/40' : 'bg-slate-50/80 text-slate-500'
                    }`}
                  >
                    <td className="px-4 py-3 text-center font-mono text-slate-500 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      <div className="flex items-center gap-2">
                        <Building2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            unit.active ? 'text-[#00529B]' : 'text-slate-400'
                          }`}
                        />
                        <span className={unit.active ? 'text-slate-900' : 'text-slate-500 line-through'}>
                          {unit.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-block rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono font-bold text-[#00529B]">
                        {unit.code}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {unit.active ? (
                        <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-[#00864C]">
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-slate-200 border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          Nonaktif
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {unit.isDefault ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-[#00864C]">
                          <ShieldCheck className="h-3 w-3" /> Resmi MHKN
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 text-[11px] font-semibold text-[#00529B]">
                          Unit Tambahan
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isProtectedQr ? (
                        <div className="flex items-center gap-1.5 text-emerald-800">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#009E60] shrink-0" />
                          <span className="font-bold">Akun ADMIN QR (All Access)</span>
                        </div>
                      ) : linkedAcc ? (
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <UserCheck className="h-3.5 w-3.5 text-[#009E60] shrink-0" />
                          <span className="font-semibold">{linkedAcc.name}</span>
                          {linkedCount > 1 && (
                            <span className="text-[10px] font-semibold text-[#00529B]">
                              (+{linkedCount - 1} akun)
                            </span>
                          )}
                        </div>
                      ) : linkedCount > 0 ? (
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <UserCheck className="h-3.5 w-3.5 text-[#00529B] shrink-0" />
                          <span className="font-semibold">{linkedCount} akun multi-unit</span>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <UserX className="h-3.5 w-3.5" /> Belum ada akun
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center font-mono font-semibold text-slate-700 tabular-nums">
                      {riskCount}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(unit)}
                          title="Edit Nama Unit"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#00529B] transition-colors disabled:opacity-40"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>

                        {!isProtectedQr && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(unit)}
                            title={
                              unit.active
                                ? 'Nonaktifkan Unit (riwayat risiko tetap tersimpan)'
                                : 'Aktifkan Kembali Unit'
                            }
                            className={`rounded-lg p-1.5 transition-colors disabled:opacity-40 ${
                              unit.active
                                ? 'text-slate-500 hover:bg-amber-50 hover:text-amber-700'
                                : 'text-[#00864C] hover:bg-emerald-50 hover:text-[#009E60]'
                            }`}
                          >
                            {unit.active ? (
                              <Power className="h-4 w-4" />
                            ) : (
                              <RotateCcw className="h-4 w-4" />
                            )}
                          </button>
                        )}

                        {!isProtectedQr && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setDeleteCandidate(unit)}
                            title={
                              unit.isDefault || riskCount > 0 || linkedCount > 0
                                ? 'Periksa opsi hapus / nonaktifkan unit'
                                : 'Hapus Unit Tambahan'
                            }
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredUnits.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-slate-500">
                    Tidak ada unit kerja yang sesuai dengan filter atau pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Unit Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unit-modal-title"
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
            <div className="bg-mayapada-gradient px-6 py-4 text-white flex items-center justify-between gap-3">
              <div>
                <h2 id="unit-modal-title" className="text-base font-bold">
                  {modalMode === 'create' ? 'Tambah Unit Kerja Baru' : 'Edit Nama Unit Kerja'}
                </h2>
                <p className="text-xs text-white/85 mt-0.5">
                  {modalMode === 'create'
                    ? 'Unit baru akan langsung tersedia pada seluruh menu, akun, dan dropdown.'
                    : 'Perubahan nama akan otomatis disinkronkan ke akun dan data Risk Register.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 shrink-0"
                aria-label="Tutup modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
              {formError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Unit Kerja *
                </label>
                <input
                  type="text"
                  value={unitName}
                  onChange={(e) => {
                    const next = e.target.value;
                    setUnitName(next);
                    if (modalMode === 'create' && !unitCode) {
                      const autoCode = normalizeUnitCode(
                        next
                          .split(/\s+/)
                          .map((w) => (w.length > 3 ? w.slice(0, 3) : w))
                          .join('')
                      ).slice(0, 8);
                      if (autoCode.length >= 2) setUnitCode(autoCode);
                    }
                  }}
                  placeholder="Contoh: Rehabilitasi Medik atau MCU"
                  maxLength={80}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#00529B] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Kode Singkatan Unit *{' '}
                  <span className="font-normal text-slate-400">(dipakai pada Risk Code Unit)</span>
                </label>
                <input
                  type="text"
                  value={unitCode}
                  disabled={modalMode === 'edit'}
                  onChange={(e) => setUnitCode(normalizeUnitCode(e.target.value))}
                  placeholder="Contoh: REHAB atau MCU"
                  maxLength={20}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-bold text-[#00529B] disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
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
                      ? 'Simpan Unit Baru'
                      : 'Simpan Perubahan'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete / Deactivate Protection Confirmation Modal */}
      {deleteCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unit-delete-modal-title"
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
                <h2 id="unit-delete-modal-title" className="text-sm font-bold">
                  {candidateCanHardDelete
                    ? 'Konfirmasi Hapus Unit'
                    : 'Perlindungan Riwayat Data Unit'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeleteCandidate(null)}
                className="rounded-lg p-1 text-white/80 hover:bg-white/15"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-slate-700 leading-relaxed">
              <div>
                Unit: <strong className="text-slate-900">{deleteCandidate.name}</strong> (
                <span className="font-mono font-semibold text-[#00529B]">
                  {deleteCandidate.code}
                </span>
                )
              </div>

              {candidateCanHardDelete ? (
                <p>
                  Unit tambahan ini belum memiliki akun pengguna maupun data Risk Register. Anda
                  dapat menghapusnya secara permanen dari Master Data Unit.
                </p>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2 text-amber-900">
                  <div className="font-bold">Unit ini tidak dapat dihapus permanen karena:</div>
                  <ul className="list-disc pl-4 space-y-1">
                    {deleteCandidate.isDefault && (
                      <li>Merupakan bagian dari 32 unit resmi awal MHKN.</li>
                    )}
                    {candidateAccountCount > 0 && (
                      <li>Masih terhubung dengan {candidateAccountCount} akun pengguna aktif.</li>
                    )}
                    {candidateRiskCount > 0 && (
                      <li>Memiliki {candidateRiskCount} data Risk Register yang tercatat.</li>
                    )}
                  </ul>
                  <p className="pt-1 text-[11px]">
                    Gunakan <strong>Nonaktifkan Unit</strong> agar unit tidak muncul pada pilihan
                    input baru tanpa menghapus riwayat Risk Register.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteCandidate(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>

                {!candidateCanHardDelete ? (
                  <button
                    type="button"
                    disabled={togglingId === deleteCandidate.id}
                    onClick={() => void handleToggleActive(deleteCandidate)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white shadow-xs disabled:opacity-60 ${
                      deleteCandidate.active
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#009E60] hover:bg-[#00864C]'
                    }`}
                  >
                    {togglingId === deleteCandidate.id && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      {deleteCandidate.active ? 'Nonaktifkan Unit' : 'Aktifkan Kembali Unit'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={deletingId === deleteCandidate.id}
                    onClick={() => void handleDelete(deleteCandidate)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 shadow-xs disabled:opacity-60"
                  >
                    {deletingId === deleteCandidate.id && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>Hapus Permanen</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
