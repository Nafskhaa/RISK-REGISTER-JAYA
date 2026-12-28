import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Lock, Sparkles, Calendar, Info, Plus, Trash2, CheckCircle2, Building2 } from 'lucide-react';
import {
  ADMIN_QR_UNIT_ID,
  AuthUser,
  DEFAULT_RISK_YEARS,
  DUE_MONTHS,
  EvaluationStatus,
  HospitalUnit,
  MAX_RISK_YEAR,
  MIN_DUE_DATE_ISO,
  MIN_RISK_YEAR,
  OWNER_ADDITIONAL_ALL_DEPARTMENTS,
  RISK_CATEGORIES,
  RiskActiveSemesters,
  RiskCategoryName,
  RiskItem,
  RiskOriginSemester,
  RiskYear,
  UserAccountRecord,
  calculateScore,
  deriveEvaluationStatusFromGrading,
  generateNextRiskCodes,
  getIsoDateYear,
  getRiskActiveSemesters,
  getRiskGrading,
  getRiskOriginSemester,
  isSameUnitName,
  isValidCalendarIsoDate,
  monthFromIsoDate,
  normalizeDueMonthName,
  parseOwnerAdditionalUnits,
  shiftIsoDateToYear,
} from '../../types/risk';
import { SaveRiskInput, previewAtomicRiskCodes } from '../../services/firestoreService';
import { GradingBadge } from '../ui/RiskBadges';
import { RichListEditor } from '../ui/RichListEditor';
import {
  detectLine,
  parseEditorToArray,
  renumberLines,
  serializeArrayToEditor,
} from '../../utils/richList';

export type RiskFormPayload = SaveRiskInput;

interface AdditionalOwnerEntry {
  id: string;
  unitName: string;
}

function makeOwnerEntryId(): string {
  return `ao_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function parseOwnerAdditionalString(raw: string): {
  notApplicable: boolean;
  allDepartments: boolean;
  entries: AdditionalOwnerEntry[];
} {
  const parsed = parseOwnerAdditionalUnits(raw);
  if (parsed.notApplicable) {
    return { notApplicable: true, allDepartments: false, entries: [] };
  }
  if (parsed.allDepartments) {
    return { notApplicable: false, allDepartments: true, entries: [] };
  }
  return {
    notApplicable: false,
    allDepartments: false,
    entries: parsed.units.map((unitName) => ({
      id: makeOwnerEntryId(),
      unitName,
    })),
  };
}

function serializeOwnerAdditional(
  notApplicable: boolean,
  allDepartments: boolean,
  entries: AdditionalOwnerEntry[]
): string {
  if (notApplicable) return 'Tidak Berlaku';
  if (allDepartments) return OWNER_ADDITIONAL_ALL_DEPARTMENTS;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of entries) {
    const unit = e.unitName.trim();
    if (!unit) continue;
    if (unit.toLowerCase() === OWNER_ADDITIONAL_ALL_DEPARTMENTS.toLowerCase()) {
      return OWNER_ADDITIONAL_ALL_DEPARTMENTS;
    }
    const key = unit.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(unit);
  }
  return out.join('; ').slice(0, 500);
}

function resolveAutoReporterForAdmin(
  targetUnitName: string,
  adminUser: AuthUser,
  accounts: UserAccountRecord[],
  masterUnits: HospitalUnit[]
): string {
  const cleanTarget = targetUnitName.trim();
  const adminName = (adminUser.name ?? '').trim();
  if (!cleanTarget) return adminName;

  const targetUnit = masterUnits.find((u) => isSameUnitName(u.name, cleanTarget));
  const isQrOrAdminOwnUnit =
    isSameUnitName(cleanTarget, 'QR') ||
    (targetUnit ? targetUnit.id === ADMIN_QR_UNIT_ID || targetUnit.code.toUpperCase() === 'QR' : false) ||
    Boolean(adminUser.unitName && isSameUnitName(cleanTarget, adminUser.unitName)) ||
    Boolean(adminUser.unitId && targetUnit && targetUnit.id === adminUser.unitId);

  if (isQrOrAdminOwnUnit) {
    return adminName;
  }

  const matchesPrimaryUnit = (acc: UserAccountRecord): boolean =>
    Boolean(targetUnit && acc.unitId && acc.unitId === targetUnit.id) ||
    Boolean(acc.unitName && isSameUnitName(acc.unitName, cleanTarget));

  const matchesAllowedUnit = (acc: UserAccountRecord): boolean =>
    Boolean(targetUnit && acc.allowedUnitIds?.includes(targetUnit.id)) ||
    Boolean(acc.allowedUnitNames?.some((n) => isSameUnitName(n, cleanTarget)));

  const activeAccounts = accounts.filter((acc) => acc.active);

  const matchedAccount =
    activeAccounts.find((acc) => acc.role === 'unit' && matchesPrimaryUnit(acc) && acc.name.trim()) ??
    activeAccounts.find((acc) => acc.role === 'unit' && matchesAllowedUnit(acc) && acc.name.trim()) ??
    activeAccounts.find((acc) => acc.role === 'admin_qr' && (matchesPrimaryUnit(acc) || matchesAllowedUnit(acc)) && acc.name.trim());

  // Safe fallback: empty string if selected external unit has no mapped active PIC account
  return matchedAccount ? matchedAccount.name.trim() : '';
}

interface RiskFormModalProps {
  open: boolean;
  editingRisk: RiskItem | null;
  allRisks: RiskItem[];
  units: HospitalUnit[];
  allMasterUnits?: HospitalUnit[];
  accounts?: UserAccountRecord[];
  availableYears?: number[];
  defaultYear: RiskYear;
  defaultUnit: string;
  defaultPriority: boolean;
  defaultOriginSemester?: RiskOriginSemester;
  user: AuthUser;
  onClose: () => void;
  onSave: (payload: RiskFormPayload, editingId: string | null) => Promise<void>;
}

export const RiskFormModal: React.FC<RiskFormModalProps> = ({
  open,
  editingRisk,
  allRisks,
  units,
  allMasterUnits,
  accounts = [],
  availableYears = DEFAULT_RISK_YEARS,
  defaultYear,
  defaultUnit,
  defaultPriority,
  defaultOriginSemester = 'S1',
  user,
  onClose,
  onSave,
}) => {
  const isEdit = Boolean(editingRisk);
  const isUnitUser = user.role === 'admin_qr' ? false : user.role === 'unit';
  const reporterManuallyEditedRef = useRef(false);
  const assignedUnitNames =
    isUnitUser
      ? Array.from(
          new Set([
            ...(user.allowedUnitNames ?? []),
            ...(user.unitName ? [user.unitName] : []),
          ])
        )
      : [];
  const hasMultipleUnits = isUnitUser && assignedUnitNames.length > 1;
  const lockedUnitName =
    isUnitUser && !hasMultipleUnits && user.unitName ? user.unitName : null;

  const masterList = allMasterUnits && allMasterUnits.length > 0 ? allMasterUnits : units;
  const activeMasterUnits = useMemo(
    () => masterList.filter((u) => u.active),
    [masterList]
  );

  const selectableUnits = useMemo(() => {
    const base = isUnitUser
      ? units.filter((u) => assignedUnitNames.some((name) => isSameUnitName(name, u.name)))
      : units;
    return base.filter(
      (u) => u.active || (editingRisk && isSameUnitName(u.name, editingRisk.ownerPrimary))
    );
  }, [isUnitUser, units, assignedUnitNames, editingRisk]);

  const fallbackUnitName = selectableUnits[0]?.name ?? activeMasterUnits[0]?.name ?? units[0]?.name ?? 'IT';

  const [year, setYear] = useState<RiskYear>(
    defaultYear >= MIN_RISK_YEAR ? defaultYear : MIN_RISK_YEAR
  );
  const [ownerPrimary, setOwnerPrimary] = useState<string>(
    lockedUnitName ?? (defaultUnit !== 'ALL' ? defaultUnit : fallbackUnitName)
  );
  const [additionalNotApplicable, setAdditionalNotApplicable] = useState<boolean>(false);
  const [additionalAllDepartments, setAdditionalAllDepartments] = useState<boolean>(false);
  const [additionalEntries, setAdditionalEntries] = useState<AdditionalOwnerEntry[]>([]);
  const [category, setCategory] = useState<RiskCategoryName>('Operational');
  const [description, setDescription] = useState<string>('');
  const [impactText, setImpactText] = useState<string>('');
  const [reporter, setReporter] = useState<string>('');
  const [severity, setSeverity] = useState<number>(3);
  const [likelihood, setLikelihood] = useState<number>(2);
  const [mitigationText, setMitigationText] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');
  const [dueDateMonth, setDueDateMonth] = useState<string>('Juni');
  const [isPriority, setIsPriority] = useState<boolean>(defaultPriority);
  const [formError, setFormError] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // Semester 1 & 2 integration
  const [originSemester, setOriginSemester] = useState<RiskOriginSemester>(defaultOriginSemester);
  const [activeSemesters, setActiveSemesters] = useState<RiskActiveSemesters>(
    defaultOriginSemester === 'S2' ? 'S2_ONLY' : 'BOTH'
  );

  // Semester 1 residual evaluation (used when editing S1-origin risks)
  const [sem1Severity, setSem1Severity] = useState<string>('');
  const [sem1Likelihood, setSem1Likelihood] = useState<string>('');
  const [sem1Status, setSem1Status] = useState<EvaluationStatus>('Belum Dievaluasi');
  const [sem1Notes, setSem1Notes] = useState<string>('');

  // Semester 2 residual evaluation (New Risk - Semester 2 create/edit & S1-origin edit)
  const [sem2Severity, setSem2Severity] = useState<string>('');
  const [sem2Likelihood, setSem2Likelihood] = useState<string>('');
  const [sem2Status, setSem2Status] = useState<EvaluationStatus>('Belum Dievaluasi');
  const [sem2Notes, setSem2Notes] = useState<string>('');

  // Optional manual Risk Code / MHG Code
  const [useCustomCode, setUseCustomCode] = useState(false);
  const [customMhgCode, setCustomMhgCode] = useState('');
  const [customUnitCode, setCustomUnitCode] = useState('');

  const [previewCodes, setPreviewCodes] = useState<{
    riskCodeMhg: string;
    riskCodeUnit: string;
  }>({ riskCodeMhg: '...', riskCodeUnit: '...' });

  useEffect(() => {
    if (!open) return;
    setFormError('');
    setFieldErrors({});
    setUseCustomCode(false);

    if (editingRisk) {
      reporterManuallyEditedRef.current = true;
      setYear(editingRisk.year);
      setOwnerPrimary(editingRisk.ownerPrimary);
      const parsedOwners = parseOwnerAdditionalString(editingRisk.ownerAdditional ?? '');
      setAdditionalNotApplicable(parsedOwners.notApplicable);
      setAdditionalAllDepartments(parsedOwners.allDepartments);
      setAdditionalEntries(
        parsedOwners.notApplicable || parsedOwners.allDepartments
          ? []
          : parsedOwners.entries.length > 0
          ? parsedOwners.entries
          : [{ id: makeOwnerEntryId(), unitName: '' }]
      );
      setCategory(editingRisk.category);
      setDescription(editingRisk.description);
      setImpactText(serializeArrayToEditor(editingRisk.impactDescription));
      setReporter(editingRisk.reporter);
      setSeverity(editingRisk.severity ?? 3);
      setLikelihood(editingRisk.likelihood ?? 2);
      setMitigationText(serializeArrayToEditor(editingRisk.mitigationPlan));
      setDueDate(editingRisk.dueDate ?? '');
      setDueDateMonth(normalizeDueMonthName(editingRisk.dueDateMonth) || 'Juni');
      setIsPriority(editingRisk.isPriority);
      setOriginSemester(getRiskOriginSemester(editingRisk));
      setActiveSemesters(getRiskActiveSemesters(editingRisk));
      setCustomMhgCode(editingRisk.riskCodeMhg);
      setCustomUnitCode(editingRisk.riskCodeUnit);
      setSem1Severity(
        editingRisk.semester1.severity !== null ? String(editingRisk.semester1.severity) : ''
      );
      setSem1Likelihood(
        editingRisk.semester1.likelihood !== null ? String(editingRisk.semester1.likelihood) : ''
      );
      setSem1Status(editingRisk.semester1.status);
      setSem1Notes(editingRisk.semester1.notes ?? '');
      setSem2Severity(
        editingRisk.semester2.severity !== null ? String(editingRisk.semester2.severity) : ''
      );
      setSem2Likelihood(
        editingRisk.semester2.likelihood !== null ? String(editingRisk.semester2.likelihood) : ''
      );
      setSem2Status(editingRisk.semester2.status);
      setSem2Notes(editingRisk.semester2.notes ?? '');
      setPreviewCodes({
        riskCodeMhg: editingRisk.riskCodeMhg,
        riskCodeUnit: editingRisk.riskCodeUnit,
      });
    } else {
      const nextOrigin = defaultOriginSemester;
      const candidateDefault =
        defaultUnit !== 'ALL' &&
        (!isUnitUser || assignedUnitNames.some((n) => isSameUnitName(n, defaultUnit)))
          ? defaultUnit
          : fallbackUnitName;
      const initialOwner = lockedUnitName ?? candidateDefault;
      const initialReporter =
        user.role === 'admin_qr'
          ? resolveAutoReporterForAdmin(initialOwner, user, accounts, masterList)
          : user.name || '';
      const safeDefaultYear =
        defaultYear >= MIN_RISK_YEAR && defaultYear <= MAX_RISK_YEAR
          ? defaultYear
          : MIN_RISK_YEAR;
      reporterManuallyEditedRef.current = false;
      setYear(safeDefaultYear);
      setOwnerPrimary(initialOwner);
      setAdditionalNotApplicable(false);
      setAdditionalAllDepartments(false);
      setAdditionalEntries([{ id: makeOwnerEntryId(), unitName: '' }]);
      setCategory('Operational');
      setDescription('');
      setImpactText('');
      setReporter(initialReporter);
      setSeverity(3);
      setLikelihood(2);
      setMitigationText('');
      setDueDate(nextOrigin === 'S2' ? `${safeDefaultYear}-12-15` : `${safeDefaultYear}-06-30`);
      setDueDateMonth(nextOrigin === 'S2' ? 'Desember' : 'Juni');
      setIsPriority(defaultPriority);
      setOriginSemester(nextOrigin);
      setActiveSemesters(nextOrigin === 'S2' ? 'S2_ONLY' : 'BOTH');
      setSem1Severity('');
      setSem1Likelihood('');
      setSem1Status('Belum Dievaluasi');
      setSem1Notes('');
      setSem2Severity('');
      setSem2Likelihood('');
      setSem2Status('Belum Dievaluasi');
      setSem2Notes('');
      setCustomMhgCode('');
      setCustomUnitCode('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    editingRisk,
    defaultYear,
    defaultUnit,
    defaultPriority,
    defaultOriginSemester,
    lockedUnitName,
    fallbackUnitName,
    user.name,
  ]);

  // Keep Admin auto-filled Risk Reporter in sync only when accounts/masterList load asynchronously,
  // strictly without overwriting any manual edit made by the user.
  const openRef = useRef(open);
  const editingRiskRef = useRef(editingRisk);
  const ownerPrimaryRef = useRef(ownerPrimary);
  const userRef = useRef(user);
  openRef.current = open;
  editingRiskRef.current = editingRisk;
  ownerPrimaryRef.current = ownerPrimary;
  userRef.current = user;

  useEffect(() => {
    if (!openRef.current || editingRiskRef.current || userRef.current.role !== 'admin_qr') return;
    if (reporterManuallyEditedRef.current) return;
    const autoName = resolveAutoReporterForAdmin(
      ownerPrimaryRef.current,
      userRef.current,
      accounts,
      masterList
    );
    setReporter(autoName);
  }, [accounts, masterList]);

  // Preview exact next atomic codes from Firestore risk_counters
  useEffect(() => {
    if (!open || editingRisk) return;
    let cancelled = false;
    previewAtomicRiskCodes(year, ownerPrimary, category, units, allRisks)
      .then((codes) => {
        if (!cancelled) {
          setPreviewCodes(codes);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewCodes(generateNextRiskCodes(allRisks, year, ownerPrimary, category, units));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, editingRisk, year, ownerPrimary, category, units, allRisks]);

  if (!open) return null;

  const isS2Origin = originSemester === 'S2';
  const isSem1Locked = Boolean(isEdit && isUnitUser && editingRisk?.semester1.status === 'Closed');
  const isSem2Locked = Boolean(isEdit && isUnitUser && editingRisk?.semester2.status === 'Closed');
  const inherentScore = calculateScore(severity, likelihood);
  const inherentGrading = getRiskGrading(inherentScore);

  const sem1Partial = (sem1Severity === '') !== (sem1Likelihood === '');
  const sem1Score =
    sem1Severity !== '' && sem1Likelihood !== ''
      ? calculateScore(Number(sem1Severity), Number(sem1Likelihood))
      : null;
  const sem1Grading = sem1Score !== null ? getRiskGrading(sem1Score) : null;

  const sem2Partial = (sem2Severity === '') !== (sem2Likelihood === '');
  const sem2Score =
    sem2Severity !== '' && sem2Likelihood !== ''
      ? calculateScore(Number(sem2Severity), Number(sem2Likelihood))
      : null;
  const sem2Grading = sem2Score !== null ? getRiskGrading(sem2Score) : null;

  const handleSem1ScoreChange = (nextSev: string, nextLik: string) => {
    setSem1Severity(nextSev);
    setSem1Likelihood(nextLik);
    clearFieldError('sem1');
    if (nextSev !== '' && nextLik !== '') {
      const nextGrading = getRiskGrading(calculateScore(Number(nextSev), Number(nextLik)));
      setSem1Status((prev) =>
        deriveEvaluationStatusFromGrading(inherentGrading, nextGrading, prev)
      );
    } else if (nextSev === '' && nextLik === '' && sem1Status !== 'Closed') {
      setSem1Status('Belum Dievaluasi');
    }
  };

  const handleSem2ScoreChange = (nextSev: string, nextLik: string) => {
    setSem2Severity(nextSev);
    setSem2Likelihood(nextLik);
    clearFieldError('sem2');
    if (nextSev !== '' && nextLik !== '') {
      const baseline = isS2Origin ? null : inherentGrading;
      const nextGrading = getRiskGrading(calculateScore(Number(nextSev), Number(nextLik)));
      setSem2Status((prev) => deriveEvaluationStatusFromGrading(baseline, nextGrading, prev));
    } else if (nextSev === '' && nextLik === '' && sem2Status !== 'Closed') {
      setSem2Status('Belum Dievaluasi');
    }
  };

  const handleDueDateChange = (val: string) => {
    setDueDate(val);
    if (isValidCalendarIsoDate(val)) {
      const derived = monthFromIsoDate(val);
      if (derived) setDueDateMonth(derived);
    }
  };

  const handlePeriodSelection = (mode: 'BOTH' | 'S1_ONLY' | 'S2_ONLY') => {
    if (isEdit) {
      if (originSemester === 'S1' && (mode === 'BOTH' || mode === 'S1_ONLY')) {
        setActiveSemesters(mode);
      }
      return;
    }
    if (mode === 'S2_ONLY') {
      setOriginSemester('S2');
      setActiveSemesters('S2_ONLY');
      setDueDate(`${year}-12-15`);
      setDueDateMonth('Desember');
    } else {
      setOriginSemester('S1');
      setActiveSemesters(mode);
      if (dueDate === `${year}-12-15`) {
        setDueDate(`${year}-06-30`);
        setDueDateMonth('Juni');
      }
    }
  };

  const handleToggleCustomCode = (checked: boolean) => {
    setUseCustomCode(checked);
    if (checked) {
      if (!customMhgCode.trim() && previewCodes.riskCodeMhg !== '...') {
        setCustomMhgCode(previewCodes.riskCodeMhg);
      }
      if (!customUnitCode.trim() && previewCodes.riskCodeUnit !== '...') {
        setCustomUnitCode(previewCodes.riskCodeUnit);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const nextErrors: Record<string, string> = {};

    const minAllowedYear =
      isEdit && editingRisk && editingRisk.year < MIN_RISK_YEAR ? 2026 : MIN_RISK_YEAR;
    if (!year || year < minAllowedYear || year > MAX_RISK_YEAR) {
      nextErrors.year = `Pilih tahun yang valid (mulai ${MIN_RISK_YEAR}).`;
    }
    if (!ownerPrimary.trim()) {
      nextErrors.ownerPrimary = 'Risk Owner Utama wajib dipilih.';
    }
    if (!category) {
      nextErrors.category = 'Risk Category wajib dipilih.';
    }

    const normalizedDesc = renumberLines(description.replace(/\r\n/g, '\n').split('\n'))
      .filter((line, i, arr) => line.trim().length > 0 || (i > 0 && i < arr.length - 1))
      .join('\n')
      .trimEnd();

    const descPlain = normalizedDesc
      .split('\n')
      .map((l) => detectLine(l).text)
      .join(' ')
      .trim();

    if (descPlain.length < 3) {
      nextErrors.description = 'Deskripsi risiko wajib diisi (minimal 3 karakter).';
    }

    const impacts = parseEditorToArray(impactText, 25, 1000).filter(
      (item) => item.trim().length > 0
    );
    if (impacts.length === 0) {
      nextErrors.impactDescription = 'Isi minimal 1 poin dampak risiko.';
    }

    if (reporter.trim().length < 2) {
      nextErrors.reporter = 'Risk Reporter wajib diisi (minimal 2 karakter).';
    }
    const serializedOwnerAdditional = serializeOwnerAdditional(
      additionalNotApplicable,
      additionalAllDepartments,
      additionalEntries
    );
    if (serializedOwnerAdditional.trim().length === 0) {
      nextErrors.ownerAdditional =
        'Pilih minimal 1 unit Risk Owner Tambahan, aktifkan "All Departemen", atau pilih "Tidak Berlaku".';
    }
    const trimmedDueDate = dueDate.trim();
    if (!trimmedDueDate) {
      nextErrors.dueDate = 'Due Date wajib diisi.';
    } else if (!isValidCalendarIsoDate(trimmedDueDate)) {
      nextErrors.dueDate =
        'Tanggal Due Date tidak valid sesuai kalender (periksa jumlah hari setiap bulan & tahun kabisat).';
    } else {
      const dueDateYear = getIsoDateYear(trimmedDueDate);
      const minDueYear =
        isEdit && editingRisk && editingRisk.year < MIN_RISK_YEAR ? 2026 : MIN_RISK_YEAR;
      if (dueDateYear === null || dueDateYear < minDueYear || dueDateYear > MAX_RISK_YEAR) {
        nextErrors.dueDate = `Tanggal Due Date harus dimulai dari tahun ${MIN_RISK_YEAR} dan seterusnya.`;
      }
    }
    if (!dueDateMonth.trim()) {
      nextErrors.dueDateMonth = 'Due Date Month wajib dipilih.';
    }
    if (!isS2Origin) {
      if (severity < 1 || severity > 5) {
        nextErrors.severity = 'Pilih Severity (1–5).';
      }
      if (likelihood < 1 || likelihood > 5) {
        nextErrors.likelihood = 'Pilih Likelihood (1–5).';
      }
    }

    const mitigations = parseEditorToArray(mitigationText, 30, 1000).filter(
      (item) => item.trim().length > 0
    );
    if (mitigations.length === 0) {
      nextErrors.mitigationPlan = 'Isi minimal 1 poin rencana mitigasi.';
    }

    if (!isEdit && useCustomCode) {
      if (customMhgCode.trim().length < 3) {
        nextErrors.customMhgCode = 'Kode MHG minimal 3 karakter.';
      }
      if (customUnitCode.trim().length < 3) {
        nextErrors.customUnitCode = 'Kode Risiko Unit minimal 3 karakter.';
      }
    }

    if (isEdit && !isS2Origin && !isSem1Locked && sem1Partial) {
      nextErrors.sem1 =
        'Lengkapi Severity & Likelihood Semester 1 keduanya, atau kosongkan keduanya.';
    }
    if ((isS2Origin || isEdit) && !isSem2Locked && sem2Partial) {
      nextErrors.sem2 =
        'Lengkapi Severity & Likelihood Semester 2 keduanya, atau kosongkan keduanya.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError(
        `Terdapat ${Object.keys(nextErrors).length} field wajib yang belum lengkap. Periksa tanda merah di bawah.`
      );
      return;
    }
    setFieldErrors({});

    const initialSemester1 =
      isEdit && !isS2Origin && !isSem1Locked
        ? {
            severity: sem1Severity === '' ? null : Number(sem1Severity),
            likelihood: sem1Likelihood === '' ? null : Number(sem1Likelihood),
            status:
              sem1Severity !== '' && sem1Likelihood !== '' && sem1Status === 'Belum Dievaluasi'
                ? deriveEvaluationStatusFromGrading(
                    inherentGrading,
                    getRiskGrading(calculateScore(Number(sem1Severity), Number(sem1Likelihood))),
                    sem1Status
                  )
                : sem1Status,
            notes: sem1Notes.trim(),
          }
        : undefined;

    const initialSemester2 =
      (isS2Origin || isEdit) && !isSem2Locked
        ? {
            severity: sem2Severity === '' ? null : Number(sem2Severity),
            likelihood: sem2Likelihood === '' ? null : Number(sem2Likelihood),
            status:
              sem2Severity !== '' && sem2Likelihood !== '' && sem2Status === 'Belum Dievaluasi'
                ? deriveEvaluationStatusFromGrading(
                    isS2Origin ? null : inherentGrading,
                    getRiskGrading(calculateScore(Number(sem2Severity), Number(sem2Likelihood))),
                    sem2Status
                  )
                : sem2Status,
            notes: sem2Notes.trim(),
          }
        : undefined;

    setSubmitting(true);
    try {
      await onSave(
        {
          year,
          category,
          description: normalizedDesc,
          impactDescription: impacts,
          reporter: reporter.trim(),
          ownerPrimary: lockedUnitName ?? ownerPrimary,
          ownerAdditional: serializedOwnerAdditional,
          severity: isS2Origin ? null : severity,
          likelihood: isS2Origin ? null : likelihood,
          mitigationPlan: mitigations,
          dueDate,
          dueDateMonth,
          isPriority,
          originSemester,
          activeSemesters,
          customRiskCodeMhg: !isEdit && useCustomCode ? customMhgCode.trim() : undefined,
          customRiskCodeUnit: !isEdit && useCustomCode ? customUnitCode.trim() : undefined,
          initialSemester1,
          initialSemester2,
        },
        editingRisk ? editingRisk.id : null
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data risiko.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="risk-form-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[92vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-slate-200 flex flex-col">
        {/* Header */}
        <div
          className={`px-6 py-4 text-white flex items-center justify-between gap-3 ${
            isS2Origin
              ? 'bg-gradient-to-r from-[#00529B] via-[#007C7B] to-[#009E60]'
              : 'bg-mayapada-gradient'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="risk-form-modal-title" className="text-base font-bold">
                {isEdit
                  ? 'Edit Risiko'
                  : isS2Origin
                  ? 'Tambah Risiko Baru — Semester 2'
                  : 'Tambah Risiko Baru'}
              </h2>
              {isS2Origin && (
                <span className="rounded-md bg-white/20 border border-white/30 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                  New Risk - Semester 2
                </span>
              )}
            </div>
            <p className="text-xs text-white/85 mt-0.5">
              {isEdit
                ? 'Kode risiko terkunci otomatis untuk menjaga konsistensi histori.'
                : isS2Origin
                ? 'Tersinkronisasi otomatis ke Risk Assessment All & Evaluasi Semester 2. Nilai Sem 1 ditampilkan sebagai N/A.'
                : 'Kode risiko MHG & Unit digenerate atomik oleh Firestore (dapat disesuaikan manual).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15"
            aria-label="Tutup form"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Period Identification Selector */}
          <div className="rounded-xl bg-sky-50/60 border border-sky-200/80 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#00529B]">
                Periode Identifikasi Risiko
              </label>
              <span className="text-[11px] font-medium text-slate-500">Tahun {year}</span>
            </div>

            {isEdit ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2 text-xs">
                <span className="font-semibold text-[#00529B]">
                  {originSemester === 'S2'
                    ? 'Semester 2 (Risiko Baru — Terkunci Asal Semester 2)'
                    : activeSemesters === 'S1_ONLY'
                    ? 'Semester 1 (Hanya Semester 1)'
                    : 'Semester 1 (Berlanjut ke Semester 2)'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {originSemester === 'S2'
                    ? 'Semester 1 = N/A'
                    : 'Ubah status lanjut di Evaluasi Semester'}
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handlePeriodSelection('BOTH')}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-all ${
                    originSemester === 'S1'
                      ? 'border-[#00529B] bg-[#00529B] text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-[#00529B]/40'
                  }`}
                >
                  <div className="font-bold">Semester 1</div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      originSemester === 'S1' ? 'text-white/85' : 'text-slate-500'
                    }`}
                  >
                    Risiko Semester 1 (otomatis terpantau ke Semester 2)
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handlePeriodSelection('S2_ONLY')}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-all ${
                    originSemester === 'S2'
                      ? 'border-[#009E60] bg-[#009E60] text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-[#009E60]/50'
                  }`}
                >
                  <div className="font-bold">Semester 2</div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      originSemester === 'S2' ? 'text-white/85' : 'text-slate-500'
                    }`}
                  >
                    Risiko baru khusus Semester 2 (Sem 1 = N/A)
                  </div>
                </button>
              </div>
            )}

            {isS2Origin && (
              <div className="flex items-start gap-2 rounded-lg bg-emerald-50/90 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
                <Info className="h-3.5 w-3.5 text-[#009E60] shrink-0 mt-0.5" />
                <span>
                  Risiko baru Semester 2 tidak membutuhkan nilai Semester 1. Pada tabel &amp; laporan,
                  kolom Semester 1 otomatis ditampilkan sebagai <strong>N/A</strong> (bukan 0).
                </span>
              </div>
            )}
          </div>

          {/* Dual Risk Code Preview + Optional Manual Override */}
          <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#00529B]">
                {isEdit ? (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>Kode Risiko Terkunci</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-[#009E60]" />
                    <span>
                      {useCustomCode
                        ? 'Input Kode Risiko Manual (Validasi Anti-Duplikat)'
                        : 'Pratinjau Kode Otomatis (Firestore Atomic)'}
                    </span>
                  </>
                )}
              </div>

              {!isEdit && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useCustomCode}
                    onChange={(e) => handleToggleCustomCode(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#00529B]"
                  />
                  <span>Sesuaikan kode manual (opsional)</span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg bg-white px-3.5 py-2.5 border border-slate-200">
                <label className="block text-[11px] text-slate-500 mb-0.5">RISK CODE (MHG)</label>
                {!isEdit && useCustomCode ? (
                  <>
                    <input
                      type="text"
                      value={customMhgCode}
                      onChange={(e) => {
                        setCustomMhgCode(e.target.value);
                        clearFieldError('customMhgCode');
                      }}
                      maxLength={40}
                      placeholder="Contoh: MHG/KN.O.001"
                      className={`w-full rounded-md border px-2.5 py-1 font-mono text-sm font-bold text-[#00529B] focus:border-[#00529B] focus:outline-none ${
                        fieldErrors.customMhgCode ? 'border-red-400' : 'border-slate-300'
                      }`}
                    />
                    {fieldErrors.customMhgCode && (
                      <p className="mt-1 text-[11px] text-red-600">{fieldErrors.customMhgCode}</p>
                    )}
                  </>
                ) : (
                  <div className="font-mono text-sm font-bold text-[#00529B]">
                    {previewCodes.riskCodeMhg}
                  </div>
                )}
              </div>
              <div className="rounded-lg bg-white px-3.5 py-2.5 border border-slate-200">
                <label className="block text-[11px] text-slate-500 mb-0.5">RISK CODE UNIT</label>
                {!isEdit && useCustomCode ? (
                  <>
                    <input
                      type="text"
                      value={customUnitCode}
                      onChange={(e) => {
                        setCustomUnitCode(e.target.value);
                        clearFieldError('customUnitCode');
                      }}
                      maxLength={40}
                      placeholder="Contoh: IT.KN.O.001"
                      className={`w-full rounded-md border px-2.5 py-1 font-mono text-sm font-bold text-[#009E60] focus:border-[#009E60] focus:outline-none ${
                        fieldErrors.customUnitCode ? 'border-red-400' : 'border-slate-300'
                      }`}
                    />
                    {fieldErrors.customUnitCode && (
                      <p className="mt-1 text-[11px] text-red-600">{fieldErrors.customUnitCode}</p>
                    )}
                  </>
                ) : (
                  <div className="font-mono text-sm font-bold text-[#009E60]">
                    {previewCodes.riskCodeUnit}
                  </div>
                )}
              </div>
            </div>
          </div>

          {formError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          {/* Row 1 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tahun *
              </label>
              <select
                value={year}
                disabled={isEdit}
                onChange={(e) => {
                  const nextYear = Number(e.target.value) as RiskYear;
                  setYear(nextYear);
                  clearFieldError('year');
                  if (!isEdit) {
                    const fallbackMd = originSemester === 'S2' ? '12-15' : '06-30';
                    const syncedDueDate = shiftIsoDateToYear(dueDate, nextYear, fallbackMd);
                    setDueDate(syncedDueDate);
                    const derivedMonth = monthFromIsoDate(syncedDueDate);
                    if (derivedMonth) setDueDateMonth(derivedMonth);
                    clearFieldError('dueDate');
                  }
                }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none ${
                  fieldErrors.year ? 'border-red-400' : 'border-slate-300'
                }`}
              >
                {Array.from(new Set([...availableYears, year]))
                  .filter((y) => isEdit || y >= MIN_RISK_YEAR)
                  .sort((a, b) => a - b)
                  .map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
              </select>
              {fieldErrors.year && (
                <p className="mt-1 text-[11px] text-red-600">{fieldErrors.year}</p>
              )}
            </div>

            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                <span>Risk Owner Utama *</span>
                {isUnitUser && (
                  <span className="text-[10px] font-medium text-[#00529B]">
                    {hasMultipleUnits ? 'Multi-unit' : 'Otomatis unit'}
                  </span>
                )}
              </label>
              <select
                value={ownerPrimary}
                disabled={isEdit || Boolean(lockedUnitName)}
                onChange={(e) => {
                  const nextOwner = e.target.value;
                  setOwnerPrimary(nextOwner);
                  clearFieldError('ownerPrimary');
                  if (!isEdit && user.role === 'admin_qr') {
                    reporterManuallyEditedRef.current = false;
                    setReporter(resolveAutoReporterForAdmin(nextOwner, user, accounts, masterList));
                    clearFieldError('reporter');
                  }
                }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-600 focus:border-[#00529B] focus:outline-none ${
                  fieldErrors.ownerPrimary ? 'border-red-400' : 'border-slate-300'
                }`}
              >
                {selectableUnits.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
              {fieldErrors.ownerPrimary && (
                <p className="mt-1 text-[11px] text-red-600">{fieldErrors.ownerPrimary}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Risk Category *
              </label>
              <select
                value={category}
                disabled={isEdit}
                onChange={(e) => {
                  setCategory(e.target.value as RiskCategoryName);
                  clearFieldError('category');
                }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none ${
                  fieldErrors.category ? 'border-red-400' : 'border-slate-300'
                }`}
              >
                {RISK_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({c.mhgCode})
                  </option>
                ))}
              </select>
              {fieldErrors.category && (
                <p className="mt-1 text-[11px] text-red-600">{fieldErrors.category}</p>
              )}
            </div>
          </div>

          {/* Description (Rich Multi-Level List Editor) */}
          <div>
            <label
              htmlFor="risk-description-editor"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Risk Description *{' '}
              <span className="font-normal text-slate-500">
                (mendukung numbering 1., a., i. &amp; bullet)
              </span>
            </label>
            <div className={fieldErrors.description ? 'rounded-xl ring-1 ring-red-400' : ''}>
              <RichListEditor
                id="risk-description-editor"
                rows={3}
                maxLength={2500}
                value={description}
                onChange={(val) => {
                  setDescription(val);
                  clearFieldError('description');
                }}
                ariaLabel="Risk Description"
                placeholder={`Tuliskan deskripsi risiko...\nContoh:\n1. Potensi gangguan layanan\n  a. Sub-risiko utama\n    i. Detail teknis`}
              />
            </div>
            {fieldErrors.description && (
              <p className="mt-1 text-[11px] text-red-600">{fieldErrors.description}</p>
            )}
          </div>

          {/* Impact Description (Rich Multi-Level List Editor) */}
          <div>
            <label
              htmlFor="risk-impact-editor"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Impact Description *{' '}
              <span className="font-normal text-slate-500">
                (gunakan toolbar atau Tab untuk sub-level)
              </span>
            </label>
            <div className={fieldErrors.impactDescription ? 'rounded-xl ring-1 ring-red-400' : ''}>
              <RichListEditor
                id="risk-impact-editor"
                rows={3}
                maxLength={4000}
                value={impactText}
                onChange={(val) => {
                  setImpactText(val);
                  clearFieldError('impactDescription');
                }}
                ariaLabel="Impact Description"
                placeholder={`1. Pelayanan pendaftaran terhambat\n  a. Waktu tunggu pasien meningkat\n2. Potensi keluhan pasien`}
              />
            </div>
            {fieldErrors.impactDescription && (
              <p className="mt-1 text-[11px] text-red-600">{fieldErrors.impactDescription}</p>
            )}
          </div>

          {/* Reporter, Due Date & Due Date Month (ALL Mandatory) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Risk Reporter *
              </label>
              <input
                type="text"
                value={reporter}
                onChange={(e) => {
                  reporterManuallyEditedRef.current = true;
                  setReporter(e.target.value);
                  clearFieldError('reporter');
                }}
                maxLength={120}
                placeholder="Misal: Kepala Unit IT"
                className={`w-full rounded-xl border px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#00529B] focus:outline-none ${
                  fieldErrors.reporter ? 'border-red-400 bg-red-50/30' : 'border-slate-300'
                }`}
              />
              {fieldErrors.reporter && (
                <p className="mt-1 text-[11px] text-red-600">{fieldErrors.reporter}</p>
              )}
            </div>

            <div>
              <label className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1">
                <Calendar className="h-3 w-3 text-[#00529B]" />
                <span>Due Date *</span>
              </label>
              <input
                type="date"
                value={dueDate}
                min={isEdit && year < MIN_RISK_YEAR ? '2026-01-01' : MIN_DUE_DATE_ISO}
                max={`${MAX_RISK_YEAR}-12-31`}
                onChange={(e) => {
                  handleDueDateChange(e.target.value);
                  clearFieldError('dueDate');
                }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#00529B] focus:outline-none ${
                  fieldErrors.dueDate ? 'border-red-400 bg-red-50/30' : 'border-slate-300'
                }`}
              />
              {fieldErrors.dueDate && (
                <p className="mt-1 text-[11px] text-red-600">{fieldErrors.dueDate}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Due Date Month *
              </label>
              <select
                value={dueDateMonth}
                onChange={(e) => {
                  setDueDateMonth(e.target.value);
                  clearFieldError('dueDateMonth');
                }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#00529B] focus:outline-none ${
                  fieldErrors.dueDateMonth ? 'border-red-400' : 'border-slate-300'
                }`}
              >
                {DUE_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {fieldErrors.dueDateMonth && (
                <p className="mt-1 text-[11px] text-red-600">{fieldErrors.dueDateMonth}</p>
              )}
            </div>
          </div>

          {/* Multi-Entry Dynamic Risk Owner Tambahan (Master Data Unit) */}
          <div
            className={`rounded-xl border p-4 space-y-3 ${
              fieldErrors.ownerAdditional
                ? 'border-red-400 bg-red-50/30'
                : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-800">
                  Risk Owner Tambahan *
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Pilih satu atau lebih unit terkait dari daftar {activeMasterUnits.length} unit
                  Master Data Unit, pilih <strong>All Departemen</strong>, atau{' '}
                  <strong>Tidak Berlaku</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdditionalAllDepartments((prev) => {
                      const next = !prev;
                      if (next) {
                        setAdditionalNotApplicable(false);
                        setAdditionalEntries([]);
                      } else if (additionalEntries.length === 0) {
                        setAdditionalEntries([{ id: makeOwnerEntryId(), unitName: '' }]);
                      }
                      clearFieldError('ownerAdditional');
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                    additionalAllDepartments
                      ? 'border-[#00529B] bg-[#00529B] text-white shadow-xs'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-[#00529B] hover:text-[#00529B]'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  <span>All Departemen</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAdditionalNotApplicable((prev) => {
                      const next = !prev;
                      if (next) {
                        setAdditionalAllDepartments(false);
                        setAdditionalEntries([]);
                      } else if (additionalEntries.length === 0) {
                        setAdditionalEntries([{ id: makeOwnerEntryId(), unitName: '' }]);
                      }
                      clearFieldError('ownerAdditional');
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                    additionalNotApplicable
                      ? 'border-[#009E60] bg-[#009E60] text-white shadow-xs'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-[#00529B] hover:text-[#00529B]'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Tidak Berlaku</span>
                </button>
              </div>
            </div>

            {additionalNotApplicable ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-[#00864C]">
                Status: <strong>Tidak Berlaku</strong> — tidak ada Risk Owner Tambahan untuk risiko ini.
              </div>
            ) : additionalAllDepartments ? (
              <div className="rounded-xl bg-sky-50/90 border border-sky-200 px-3.5 py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#00529B]">
                  <span>
                    Status: <strong>All Departemen</strong> — seluruh{' '}
                    <strong>{activeMasterUnits.length} unit aktif</strong> terpilih otomatis.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAdditionalAllDepartments(false);
                      setAdditionalEntries([{ id: makeOwnerEntryId(), unitName: '' }]);
                      clearFieldError('ownerAdditional');
                    }}
                    className="text-[11px] font-semibold text-slate-600 hover:text-[#00529B] underline"
                  >
                    Pilih unit manual
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-0.5">
                  {activeMasterUnits.map((u) => (
                    <span
                      key={u.id}
                      className="rounded-md bg-white/90 border border-sky-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                    >
                      {u.name}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {additionalEntries.map((entry, idx) => {
                  const isCustomLegacyUnit =
                    entry.unitName.trim() !== '' &&
                    entry.unitName !== OWNER_ADDITIONAL_ALL_DEPARTMENTS &&
                    !activeMasterUnits.some((u) => isSameUnitName(u.name, entry.unitName));

                  return (
                    <div
                      key={entry.id}
                      className="grid grid-cols-12 gap-2 items-center rounded-xl bg-white border border-slate-200 p-2.5"
                    >
                      <div className="col-span-10 sm:col-span-11">
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 sm:hidden">
                          Unit Tambahan #{idx + 1}
                        </label>
                        <select
                          value={entry.unitName}
                          aria-label={`Unit Risk Owner Tambahan ${idx + 1}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === OWNER_ADDITIONAL_ALL_DEPARTMENTS) {
                              setAdditionalAllDepartments(true);
                              setAdditionalNotApplicable(false);
                              setAdditionalEntries([]);
                              clearFieldError('ownerAdditional');
                              return;
                            }
                            setAdditionalEntries((prev) =>
                              prev.map((row) =>
                                row.id === entry.id ? { ...row, unitName: val } : row
                              )
                            );
                            clearFieldError('ownerAdditional');
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-[#00529B] focus:outline-none"
                        >
                          <option value="">— Pilih Unit Kerja —</option>
                          <option value={OWNER_ADDITIONAL_ALL_DEPARTMENTS}>
                            All Departemen (Semua {activeMasterUnits.length} Unit)
                          </option>
                          {isCustomLegacyUnit && (
                            <option value={entry.unitName}>
                              {entry.unitName} (data sebelumnya)
                            </option>
                          )}
                          {activeMasterUnits.map((u) => (
                            <option key={u.id} value={u.name}>
                              {u.name} ({u.code})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-2 sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setAdditionalEntries((prev) => {
                              const next = prev.filter((row) => row.id !== entry.id);
                              return next.length > 0
                                ? next
                                : [{ id: makeOwnerEntryId(), unitName: '' }];
                            });
                          }}
                          title="Hapus baris"
                          aria-label={`Hapus Risk Owner Tambahan ${idx + 1}`}
                          className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAdditionalEntries((prev) => [
                        ...prev,
                        { id: makeOwnerEntryId(), unitName: '' },
                      ]);
                      clearFieldError('ownerAdditional');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#00529B]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#00529B] hover:bg-sky-50 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Unit Terkait</span>
                  </button>

                  {serializeOwnerAdditional(
                    additionalNotApplicable,
                    additionalAllDepartments,
                    additionalEntries
                  ) && (
                    <span className="text-[11px] text-slate-500">
                      Tersimpan sebagai:{' '}
                      <strong className="text-slate-700">
                        {serializeOwnerAdditional(
                          additionalNotApplicable,
                          additionalAllDepartments,
                          additionalEntries
                        )}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            )}

            {fieldErrors.ownerAdditional && (
              <p className="text-[11px] font-medium text-red-600">
                {fieldErrors.ownerAdditional}
              </p>
            )}
          </div>

          {/* Inherent Scoring — hidden for New Risk Semester 2 (no fake Semester 1 baseline) */}
          {!isS2Origin && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
              <div className="mb-3">
                <div className="text-xs font-bold text-slate-800">
                  Skor Inherent Awal (Severity × Likelihood)
                </div>
                {isEdit && (
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Skor awal identifikasi risiko. Untuk mencatat evaluasi ulang Semester 1 atau Semester 2 tanpa mengubah skor awal atau histori S1, gunakan panel <strong>Evaluasi Residual</strong> di bawah.
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Severity (1–5)
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#00529B] focus:outline-none"
                  >
                    <option value={1}>1 — Sangat Ringan</option>
                    <option value={2}>2 — Minor</option>
                    <option value={3}>3 — Moderat</option>
                    <option value={4}>4 — Mayor</option>
                    <option value={5}>5 — Katastrofik</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Likelihood (1–5)
                  </label>
                  <select
                    value={likelihood}
                    onChange={(e) => setLikelihood(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#00529B] focus:outline-none"
                  >
                    <option value={1}>1 — Sangat Jarang</option>
                    <option value={2}>2 — Jarang</option>
                    <option value={3}>3 — Mungkin</option>
                    <option value={4}>4 — Sering</option>
                    <option value={5}>5 — Sangat Sering</option>
                  </select>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 px-4 py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-slate-500">Inherent</div>
                    <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {inherentScore}
                    </div>
                  </div>
                  <GradingBadge grading={inherentGrading} size="md" />
                </div>
              </div>
            </div>
          )}

          {/* Residual Semester 1 & Semester 2 Evaluation Panels (Edit S1-origin risks) */}
          {isEdit && !isS2Origin && (
            <div className="space-y-3">
              {/* Semester 1 Residual Evaluation */}
              <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#00529B]">
                    <span>Evaluasi Residual Semester 1</span>
                    {isSem1Locked && <Lock className="h-3.5 w-3.5 text-slate-500" />}
                  </div>
                  <span className="text-[11px] font-medium text-sky-700">
                    {isSem1Locked
                      ? 'Terkunci (Status Closed)'
                      : 'Terpisah dari skor Inherent Awal & Semester 2'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Severity Sem 1
                    </label>
                    <select
                      value={sem1Severity}
                      disabled={isSem1Locked}
                      onChange={(e) => handleSem1ScoreChange(e.target.value, sem1Likelihood)}
                      className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none ${
                        sem1Partial ? 'border-amber-400 ring-1 ring-amber-300' : 'border-sky-200'
                      }`}
                    >
                      <option value="">Belum diisi</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Likelihood Sem 1
                    </label>
                    <select
                      value={sem1Likelihood}
                      disabled={isSem1Locked}
                      onChange={(e) => handleSem1ScoreChange(sem1Severity, e.target.value)}
                      className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none ${
                        sem1Partial ? 'border-amber-400 ring-1 ring-amber-300' : 'border-sky-200'
                      }`}
                    >
                      <option value="">Belum diisi</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Status Sem 1
                    </label>
                    <select
                      value={sem1Status}
                      disabled={isSem1Locked}
                      onChange={(e) => setSem1Status(e.target.value as EvaluationStatus)}
                      className="w-full rounded-xl border border-sky-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none"
                    >
                      <option value="Belum Dievaluasi">Belum Dievaluasi</option>
                      <option value="On Progress">On Progress</option>
                      <option value="Not Yet">Not Yet</option>
                      <option value="Done">Done</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>

                  <div className="rounded-xl bg-white border border-sky-200 px-3 py-1.5 flex items-center justify-between min-h-[36px]">
                    <span className="font-mono text-sm font-bold text-slate-800 tabular-nums">
                      {sem1Score ?? '—'}
                    </span>
                    {sem1Grading ? (
                      <GradingBadge grading={sem1Grading} />
                    ) : (
                      <span className="text-[10px] text-slate-400">Residual</span>
                    )}
                  </div>
                </div>

                {fieldErrors.sem1 && (
                  <p className="text-[11px] font-medium text-red-600">{fieldErrors.sem1}</p>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Catatan Evaluasi Semester 1
                  </label>
                  <input
                    type="text"
                    value={sem1Notes}
                    disabled={isSem1Locked}
                    onChange={(e) => setSem1Notes(e.target.value)}
                    maxLength={500}
                    placeholder="Opsional: catatan evaluasi pengendalian Semester 1..."
                    className="w-full rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#00529B] focus:outline-none"
                  />
                </div>
              </div>

              {/* Semester 2 Residual Evaluation */}
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#00864C]">
                    <span>Evaluasi Residual Semester 2</span>
                    {isSem2Locked && <Lock className="h-3.5 w-3.5 text-slate-500" />}
                  </div>
                  <span className="text-[11px] font-medium text-emerald-700">
                    {isSem2Locked
                      ? 'Terkunci (Status Closed)'
                      : 'Menyimpan skor Sem 2 otomatis menampilkan risiko ini di filter Semester 2 tanpa mengubah histori Sem 1'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Severity Sem 2
                    </label>
                    <select
                      value={sem2Severity}
                      disabled={isSem2Locked}
                      onChange={(e) => handleSem2ScoreChange(e.target.value, sem2Likelihood)}
                      className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none ${
                        sem2Partial ? 'border-amber-400 ring-1 ring-amber-300' : 'border-emerald-200'
                      }`}
                    >
                      <option value="">Belum diisi</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Likelihood Sem 2
                    </label>
                    <select
                      value={sem2Likelihood}
                      disabled={isSem2Locked}
                      onChange={(e) => handleSem2ScoreChange(sem2Severity, e.target.value)}
                      className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none ${
                        sem2Partial ? 'border-amber-400 ring-1 ring-amber-300' : 'border-emerald-200'
                      }`}
                    >
                      <option value="">Belum diisi</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Status Sem 2
                    </label>
                    <select
                      value={sem2Status}
                      disabled={isSem2Locked}
                      onChange={(e) => setSem2Status(e.target.value as EvaluationStatus)}
                      className="w-full rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none"
                    >
                      <option value="Belum Dievaluasi">Belum Dievaluasi</option>
                      <option value="On Progress">On Progress</option>
                      <option value="Not Yet">Not Yet</option>
                      <option value="Done">Done</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>

                  <div className="rounded-xl bg-white border border-emerald-200 px-3 py-1.5 flex items-center justify-between min-h-[36px]">
                    <span className="font-mono text-sm font-bold text-slate-800 tabular-nums">
                      {sem2Score ?? '—'}
                    </span>
                    {sem2Grading ? (
                      <GradingBadge grading={sem2Grading} />
                    ) : (
                      <span className="text-[10px] text-slate-400">Residual</span>
                    )}
                  </div>
                </div>

                {fieldErrors.sem2 && (
                  <p className="text-[11px] font-medium text-red-600">{fieldErrors.sem2}</p>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Catatan Evaluasi Semester 2
                  </label>
                  <input
                    type="text"
                    value={sem2Notes}
                    disabled={isSem2Locked}
                    onChange={(e) => setSem2Notes(e.target.value)}
                    maxLength={500}
                    placeholder="Opsional: catatan evaluasi ulang Semester 2..."
                    className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Semester 2 Assessment (New Risk - Semester 2 create & edit) */}
          {isS2Origin && (
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#00864C]">
                    Penilaian Risiko Semester 2
                  </div>
                  <span className="text-[11px] font-medium text-emerald-700">
                    Semester 1: N/A
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Severity Sem 2
                    </label>
                    <select
                      value={sem2Severity}
                      disabled={isSem2Locked}
                      onChange={(e) => handleSem2ScoreChange(e.target.value, sem2Likelihood)}
                      className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none ${
                        sem2Partial ? 'border-amber-400 ring-1 ring-amber-300' : 'border-emerald-200'
                      }`}
                    >
                      <option value="">Belum diisi</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Likelihood Sem 2
                    </label>
                    <select
                      value={sem2Likelihood}
                      disabled={isSem2Locked}
                      onChange={(e) => handleSem2ScoreChange(sem2Severity, e.target.value)}
                      className={`w-full rounded-xl border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none ${
                        sem2Partial ? 'border-amber-400 ring-1 ring-amber-300' : 'border-emerald-200'
                      }`}
                    >
                      <option value="">Belum diisi</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Status Sem 2
                    </label>
                    <select
                      value={sem2Status}
                      disabled={isSem2Locked}
                      onChange={(e) => setSem2Status(e.target.value as EvaluationStatus)}
                      className="w-full rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none"
                    >
                      <option value="Belum Dievaluasi">Belum Dievaluasi</option>
                      <option value="On Progress">On Progress</option>
                      <option value="Not Yet">Not Yet</option>
                      <option value="Done">Done</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>

                  <div className="rounded-xl bg-white border border-emerald-200 px-3 py-1.5 flex items-center justify-between min-h-[36px]">
                    <span className="font-mono text-sm font-bold text-slate-800 tabular-nums">
                      {sem2Score ?? '—'}
                    </span>
                    {sem2Grading ? (
                      <GradingBadge grading={sem2Grading} />
                    ) : (
                      <span className="text-[10px] text-slate-400">Residual</span>
                    )}
                  </div>
                </div>

                {fieldErrors.sem2 && (
                  <p className="text-[11px] font-medium text-red-600">{fieldErrors.sem2}</p>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Catatan Evaluasi Semester 2
                  </label>
                  <input
                    type="text"
                    value={sem2Notes}
                    disabled={isSem2Locked}
                    onChange={(e) => setSem2Notes(e.target.value)}
                    maxLength={500}
                    placeholder="Misal: Risiko baru teridentifikasi dari audit triwulan III..."
                    className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#009E60] focus:outline-none"
                  />
                </div>
              </div>
          )}

          {/* Mitigation Plan (Rich Multi-Level List Editor) */}
          <div>
            <label
              htmlFor="risk-mitigation-editor"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Mitigation Plan or Measurement *{' '}
              <span className="font-normal text-slate-500">
                (gunakan numbering bertingkat 1., a., i. atau bullet)
              </span>
            </label>
            <div className={fieldErrors.mitigationPlan ? 'rounded-xl ring-1 ring-red-400' : ''}>
              <RichListEditor
                id="risk-mitigation-editor"
                rows={4}
                maxLength={4000}
                value={mitigationText}
                onChange={(val) => {
                  setMitigationText(val);
                  clearFieldError('mitigationPlan');
                }}
                ariaLabel="Mitigation Plan or Measurement"
                placeholder={`1. Jadwalkan preventive maintenance rutin\n  a. Cek server mingguan\n  b. Backup harian\n2. Sediakan perangkat cadangan`}
              />
            </div>
            {fieldErrors.mitigationPlan && (
              <p className="mt-1 text-[11px] text-red-600">{fieldErrors.mitigationPlan}</p>
            )}
          </div>

          {/* Priority Risk Checkbox */}
          <div className="pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={isPriority}
                onChange={(e) => setIsPriority(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#00529B] focus:ring-[#00529B]"
              />
              <span>Tandai sebagai Priority Risk</span>
            </label>
          </div>

          {/* Footer */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-mayapada-btn px-5 py-2 text-xs font-semibold text-white shadow-xs disabled:opacity-60"
            >
              {submitting
                ? 'Menyimpan...'
                : isEdit
                ? 'Simpan Perubahan'
                : isS2Origin
                ? 'Simpan Risiko Baru Semester 2'
                : 'Simpan Risiko'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

