import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, QrCode, Download, Copy, Check, ShieldCheck, ExternalLink } from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../firebase';

interface AdminQrAccessModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const AdminQrAccessModal: React.FC<AdminQrAccessModalProps> = ({
  open,
  onClose,
  onToast,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const targetUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?access=admin-qr`
      : 'https://ais-pre-gc2crd24lfjfmj6g7bhmio-413568729870.asia-southeast1.run.app/?access=admin-qr';

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(targetUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0B2C5C',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, targetUrl]);

  if (!open) return null;

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = 'QR_Akses_Admin_Risk_Register_MHKN.png';
    link.click();
    onToast('Gambar QR Code Akses Admin berhasil diunduh.');
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      onToast('Tautan akses QR Admin berhasil disalin.');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onToast('Gagal menyalin tautan secara otomatis.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-admin-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-mayapada-gradient px-6 py-4 text-white flex items-center justify-between gap-3">
          <div>
            <h2 id="qr-admin-modal-title" className="text-base font-bold flex items-center gap-2">
              <QrCode className="h-4 w-4" />
              <span>QR Code Akses ADMIN</span>
            </h2>
            <p className="text-[11px] text-white/85 mt-0.5">
              Jalur cepat menuju autentikasi Admin QR (All Access).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15"
            aria-label="Tutup modal QR"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-50 border border-slate-200 p-5">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR Code Akses Admin Risk Register MHKN"
                className="h-56 w-56 rounded-xl bg-white p-2 shadow-sm border border-slate-200"
              />
            ) : (
              <div className="h-56 w-56 flex items-center justify-center text-slate-400">
                Membuat QR Code...
              </div>
            )}
            <div className="mt-3 text-center">
              <div className="font-bold text-[#00529B] flex items-center justify-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#009E60]" />
                <span>Role: ADMIN (All Access 32 Unit)</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 break-all font-mono">{targetUrl}</div>
            </div>
          </div>

          <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-[11px] text-slate-700 leading-relaxed space-y-1">
            <div className="font-bold text-[#00529B]">Keamanan Autentikasi QR</div>
            <p>
              QR Code ini <strong>tidak melewati login</strong>. Setelah dipindai, pengguna
              diarahkan ke halaman autentikasi Admin QR dan tetap wajib masuk menggunakan akun
              Firebase Admin terverifikasi (seperti <code className="font-mono font-semibold">{BOOTSTRAPPED_ADMIN_EMAIL}</code>{' '}
              atau akun Admin QR terdaftar) untuk memperoleh akses penuh.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrDataUrl}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-mayapada-btn px-3.5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Unduh PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Disalin' : 'Salin Tautan'}</span>
            </button>
          </div>

          <a
            href={targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#00529B]/25 bg-sky-50/60 px-3.5 py-2 text-[11px] font-semibold text-[#00529B] hover:bg-sky-100/70"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Buka Halaman Tujuan QR</span>
          </a>
        </div>
      </div>
    </div>
  );
};
