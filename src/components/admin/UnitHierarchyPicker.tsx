import React, { useMemo, useState } from 'react';
import { Search, CheckCircle2, X, ShieldCheck } from 'lucide-react';
import { HospitalUnit, MHKN_UNITS, isProtectedAdminQrUnit } from '../../types/risk';

interface UnitHierarchyPickerProps {
  units: HospitalUnit[];
  selectedUnitIds: string[];
  onChangeSelectedUnitIds: (nextIds: string[]) => void;
  allowProtectedUnit29?: boolean;
}

/**
 * Flat 32-unit MHKN checkbox selector without any division grouping.
 * All 32 official units are displayed individually in exact MHKN order.
 */
export const UnitHierarchyPicker: React.FC<UnitHierarchyPickerProps> = ({
  units,
  selectedUnitIds,
  onChangeSelectedUnitIds,
  allowProtectedUnit29 = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  // Ensure exact 32 official MHKN unit ordering and exact casing (e.g., "Lab")
  const orderedUnits = useMemo(() => {
    const byId = new Map(units.map((u) => [u.id, u]));
    const officialList: HospitalUnit[] = MHKN_UNITS.map((def) => {
      const existing = byId.get(def.docId);
      if (existing) {
        return { ...existing, name: def.name, order: def.id };
      }
      return {
        id: def.docId,
        code: def.code,
        name: def.name,
        order: def.id,
        isDefault: true,
        active: true,
      };
    });
    return allowProtectedUnit29
      ? officialList
      : officialList.filter((u) => !isProtectedAdminQrUnit(u.id));
  }, [units, allowProtectedUnit29]);

  const filteredUnits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orderedUnits;
    return orderedUnits.filter((u) =>
      `${u.order} ${u.name} ${u.code}`.toLowerCase().includes(q)
    );
  }, [orderedUnits, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedUnitIds), [selectedUnitIds]);

  const selectedUnitsList = useMemo(
    () => orderedUnits.filter((u) => selectedSet.has(u.id)),
    [orderedUnits, selectedSet]
  );

  const toggleUnit = (unitId: string) => {
    if (selectedSet.has(unitId)) {
      onChangeSelectedUnitIds(selectedUnitIds.filter((id) => id !== unitId));
    } else {
      onChangeSelectedUnitIds([...selectedUnitIds, unitId]);
    }
  };

  const handleSelectAll = () => {
    onChangeSelectedUnitIds(orderedUnits.map((u) => u.id));
  };

  const handleClearAll = () => {
    onChangeSelectedUnitIds([]);
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Pilih Akses Unit Kerja MHKN ({orderedUnits.length} Unit)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Centang satu atau beberapa unit kerja secara individual tanpa pengelompokan divisi.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="rounded-full bg-sky-50 border border-sky-200 px-2.5 py-1 text-[11px] font-bold text-[#00529B] tabular-nums">
            {selectedUnitsList.length} Unit Dipilih
          </span>
          <button
            type="button"
            onClick={handleSelectAll}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#00529B] hover:text-[#00529B] transition-colors"
          >
            Pilih Semua
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-red-200 hover:text-red-600 transition-colors"
          >
            Hapus Semua
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama unit atau nomor unit (misal: IGD, LABORATORIUM, PPI)..."
          className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none"
        />
      </div>

      {/* Flat 32-unit checkbox grid */}
      <div className="rounded-xl bg-white border border-slate-200 p-3 max-h-72 overflow-y-auto">
        {filteredUnits.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Unit tidak ditemukan untuk pencarian tersebut.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {filteredUnits.map((unit) => {
              const checked = selectedSet.has(unit.id);
              const isQr = isProtectedAdminQrUnit(unit.id);
              return (
                <label
                  key={unit.id}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs cursor-pointer transition-all select-none ${
                    checked
                      ? 'bg-sky-50 border-[#00529B]/50 text-[#003E78] shadow-2xs'
                      : 'bg-slate-50/40 border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleUnit(unit.id)}
                    className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-[#00529B] focus:ring-[#00529B]"
                  />
                  <span className="font-mono text-[10px] text-slate-400 w-5 shrink-0 tabular-nums">
                    {unit.order}.
                  </span>
                  <span className="font-semibold truncate flex-1">{unit.name}</span>
                  {isQr && (
                    <span
                      title="Unit QR (Administrator Utama)"
                      className="shrink-0 text-[#009E60]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected summary chips */}
      {selectedUnitsList.length > 0 && (
        <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#009E60]" />
            <span>Unit Terpilih ({selectedUnitsList.length})</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selectedUnitsList.map((unit) => (
              <span
                key={unit.id}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2 py-1 text-[11px] font-semibold text-[#00529B]"
              >
                <span>{unit.name}</span>
                <button
                  type="button"
                  onClick={() => toggleUnit(unit.id)}
                  className="rounded hover:bg-sky-200/70 p-0.5 text-[#00529B]"
                  aria-label={`Hapus unit ${unit.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
