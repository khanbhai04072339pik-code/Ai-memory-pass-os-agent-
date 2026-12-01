import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Eye,
  ImagePlus,
  Loader2,
  Megaphone,
  Radio,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AnnouncementAudience,
  BroadcastAlertConfig,
  PopupBannerConfig,
} from '../../types';

interface AnnouncementsPageProps {
  broadcastAlert: BroadcastAlertConfig;
  popupBanner: PopupBannerConfig;
  adminEmail: string;
  isReadOnly?: boolean;
  onSaveBroadcast: (
    next: Omit<BroadcastAlertConfig, 'updatedAt' | 'updatedBy'>
  ) => Promise<void>;
  onSavePopup: (
    next: Omit<PopupBannerConfig, 'updatedAt' | 'updatedBy'>
  ) => Promise<void>;
  onUploadPopupImage: (file: File) => Promise<{ downloadUrl: string; storagePath: string }>;
}

const AUDIENCE_OPTIONS: Array<{ value: AnnouncementAudience; label: string }> = [
  { value: 'all', label: 'All Users' },
  { value: 'free', label: 'Free Plan Only' },
  { value: 'paid', label: 'Paid Users (Pro + Ultra)' },
  { value: 'pro', label: 'Pro Plan Only' },
  { value: 'ultra', label: 'Ultra Pro Only' },
];

export const AnnouncementsPage: React.FC<AnnouncementsPageProps> = ({
  broadcastAlert,
  popupBanner,
  isReadOnly = false,
  onSaveBroadcast,
  onSavePopup,
  onUploadPopupImage,
}) => {
  const [subTab, setSubTab] = useState<'banner' | 'popup'>('banner');

  // Broadcast Banner Draft
  const [bActive, setBActive] = useState(broadcastAlert.active);
  const [bTitle, setBTitle] = useState(broadcastAlert.title);
  const [bMessage, setBMessage] = useState(broadcastAlert.message);
  const [bSeverity, setBSeverity] = useState<BroadcastAlertConfig['severity']>(
    broadcastAlert.severity
  );
  const [bAudience, setBAudience] = useState<AnnouncementAudience>(
    broadcastAlert.audience || 'all'
  );
  const [bStartDate, setBStartDate] = useState(broadcastAlert.startDate || '');
  const [bEndDate, setBEndDate] = useState(broadcastAlert.endDate || '');
  const [savingBanner, setSavingBanner] = useState(false);

  // Popup Modal Draft
  const [pActive, setPActive] = useState(popupBanner.active);
  const [pTitle, setPTitle] = useState(popupBanner.title);
  const [pMessage, setPMessage] = useState(popupBanner.message);
  const [pImageUrl, setPImageUrl] = useState(popupBanner.imageUrl || '');
  const [pStoragePath, setPStoragePath] = useState(popupBanner.imageStoragePath || '');
  const [pCtaLabel, setPCtaLabel] = useState(popupBanner.ctaLabel || '');
  const [pCtaUrl, setPCtaUrl] = useState(popupBanner.ctaUrl || '');
  const [pAudience, setPAudience] = useState<AnnouncementAudience>(
    popupBanner.audience || 'all'
  );
  const [pStartDate, setPStartDate] = useState(popupBanner.startDate || '');
  const [pEndDate, setPEndDate] = useState(popupBanner.endDate || '');
  const [savingPopup, setSavingPopup] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Confirmation modal state
  const [confirmPublish, setConfirmPublish] = useState<'banner' | 'popup' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setBActive(broadcastAlert.active);
    setBTitle(broadcastAlert.title);
    setBMessage(broadcastAlert.message);
    setBSeverity(broadcastAlert.severity);
    setBAudience(broadcastAlert.audience || 'all');
    setBStartDate(broadcastAlert.startDate || '');
    setBEndDate(broadcastAlert.endDate || '');
  }, [broadcastAlert]);

  useEffect(() => {
    setPActive(popupBanner.active);
    setPTitle(popupBanner.title);
    setPMessage(popupBanner.message);
    setPImageUrl(popupBanner.imageUrl || '');
    setPStoragePath(popupBanner.imageStoragePath || '');
    setPCtaLabel(popupBanner.ctaLabel || '');
    setPCtaUrl(popupBanner.ctaUrl || '');
    setPAudience(popupBanner.audience || 'all');
    setPStartDate(popupBanner.startDate || '');
    setPEndDate(popupBanner.endDate || '');
  }, [popupBanner]);

  const executeBannerSave = async () => {
    if (isReadOnly) return;
    if (bStartDate && bEndDate && bStartDate > bEndDate) {
      setStatusMessage('Banner expiry date cannot be earlier than the start date.');
      setConfirmPublish(null);
      return;
    }
    setSavingBanner(true);
    setStatusMessage(null);
    try {
      await onSaveBroadcast({
        active: bActive,
        title: bTitle,
        message: bMessage,
        severity: bSeverity,
        audience: bAudience,
        startDate: bStartDate,
        endDate: bEndDate,
      });
      setStatusMessage(
        bActive
          ? 'Broadcast alert banner published to targeted users.'
          : 'Broadcast alert banner saved (currently inactive).'
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to save broadcast banner.');
    } finally {
      setSavingBanner(false);
      setConfirmPublish(null);
    }
  };

  const executePopupSave = async () => {
    if (isReadOnly) return;
    const cleanCtaUrl = pCtaUrl.trim();
    if (cleanCtaUrl && !/^https?:\/\//i.test(cleanCtaUrl)) {
      setStatusMessage('CTA link must start with https:// or http://.');
      setConfirmPublish(null);
      return;
    }
    if (pStartDate && pEndDate && pStartDate > pEndDate) {
      setStatusMessage('Pop-up expiry date cannot be earlier than the start date.');
      setConfirmPublish(null);
      return;
    }
    setSavingPopup(true);
    setStatusMessage(null);
    try {
      await onSavePopup({
        active: pActive,
        title: pTitle,
        message: pMessage,
        imageUrl: pImageUrl,
        imageStoragePath: pStoragePath,
        ctaLabel: pCtaLabel,
        ctaUrl: cleanCtaUrl,
        audience: pAudience,
        startDate: pStartDate,
        endDate: pEndDate,
      });
      setStatusMessage(
        pActive
          ? 'Startup announcement modal published to targeted users.'
          : 'Startup announcement modal saved (currently inactive).'
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to save pop-up announcement.');
    } finally {
      setSavingPopup(false);
      setConfirmPublish(null);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isReadOnly) return;
    setUploadingImage(true);
    setStatusMessage(null);
    try {
      const uploaded = await onUploadPopupImage(file);
      setPImageUrl(uploaded.downloadUrl);
      setPStoragePath(uploaded.storagePath);
      setStatusMessage('Announcement image uploaded to Firebase Storage.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#F4F5F7] flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-amber-500" />
            <span>Announcements & Notifications</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
            Schedule and target live top broadcast banners and startup pop-up modals across user tiers.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-white/[0.05] p-1 border border-slate-200 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setSubTab('banner')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors flex items-center gap-1.5 ${
              subTab === 'banner'
                ? 'bg-white dark:bg-[#101318] text-slate-900 dark:text-[#F4F5F7] shadow-xs'
                : 'text-slate-600 dark:text-[#9CA3AF]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Top Broadcast Banner</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('popup')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors flex items-center gap-1.5 ${
              subTab === 'popup'
                ? 'bg-white dark:bg-[#101318] text-slate-900 dark:text-[#F4F5F7] shadow-xs'
                : 'text-slate-600 dark:text-[#9CA3AF]'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Startup Pop-up Modal</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-xl px-4 py-2.5 text-xs bg-emerald-500/10 border border-emerald-500/25 text-emerald-800 dark:text-emerald-200">
          {statusMessage}
        </div>
      )}

      {subTab === 'banner' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
                Top Broadcast Alert Configuration
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-[#E5E7EB] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={bActive}
                  onChange={(e) => setBActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Active Live Banner</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Title
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  maxLength={120}
                  value={bTitle}
                  onChange={(e) => setBTitle(e.target.value)}
                  placeholder="Important Notice"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Severity Tone
                </label>
                <select
                  disabled={isReadOnly}
                  value={bSeverity}
                  onChange={(e) => setBSeverity(e.target.value as BroadcastAlertConfig['severity'])}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                >
                  <option value="info">Info (Sky Blue)</option>
                  <option value="warning">Warning / Maintenance (Amber)</option>
                  <option value="promo">Promotion / Announcement (Emerald)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                Announcement Message
              </label>
              <textarea
                rows={3}
                disabled={isReadOnly}
                maxLength={500}
                value={bMessage}
                onChange={(e) => setBMessage(e.target.value)}
                placeholder="Write a clear notice displayed at the top of the app…"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  <Users className="w-3 h-3" />
                  <span>Target Audience</span>
                </label>
                <select
                  disabled={isReadOnly}
                  value={bAudience}
                  onChange={(e) => setBAudience(e.target.value as AnnouncementAudience)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                >
                  {AUDIENCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  <Calendar className="w-3 h-3" />
                  <span>Start Date (Optional)</span>
                </label>
                <input
                  type="date"
                  disabled={isReadOnly}
                  value={bStartDate}
                  onChange={(e) => setBStartDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
              <div>
                <label className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  <Calendar className="w-3 h-3" />
                  <span>Expiry Date (Optional)</span>
                </label>
                <input
                  type="date"
                  disabled={isReadOnly}
                  value={bEndDate}
                  onChange={(e) => setBEndDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                Last updated by {broadcastAlert.updatedBy || 'Admin'}
              </p>
              <button
                type="button"
                disabled={isReadOnly || savingBanner}
                onClick={() => {
                  if (bActive) {
                    setConfirmPublish('banner');
                  } else {
                    void executeBannerSave();
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-950 dark:bg-amber-400 text-white dark:text-[#07090D] text-xs font-semibold flex items-center gap-2 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savingBanner ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{bActive ? 'Publish Broadcast Banner' : 'Save Inactive Draft'}</span>
              </button>
            </div>
          </div>

          {/* Live Banner Preview */}
          <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-[#F4F5F7]">
              <Eye className="w-4 h-4 text-sky-500" />
              <span>User View Preview</span>
            </div>
            <div
              className={`rounded-xl px-3.5 py-2.5 border text-xs ${
                bSeverity === 'warning'
                  ? 'bg-amber-500/12 border-amber-500/25 text-amber-900 dark:text-amber-200'
                  : bSeverity === 'promo'
                    ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
                    : 'bg-sky-500/10 border-sky-500/25 text-sky-900 dark:text-sky-200'
              }`}
            >
              <p className="font-semibold">{bTitle || 'Banner Title'}</p>
              <p className="mt-0.5 opacity-90">{bMessage || 'Banner message preview renders here.'}</p>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#9CA3AF] space-y-1">
              <p>Audience: {AUDIENCE_OPTIONS.find((a) => a.value === bAudience)?.label}</p>
              <p>
                Window: {bStartDate || 'Immediate'} → {bEndDate || 'No expiry'}
              </p>
              <p>Status: {bActive ? 'Visible when window matches' : 'Paused'}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
                Startup Pop-up Modal Configuration
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-[#E5E7EB] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={pActive}
                  onChange={(e) => setPActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Active Startup Pop-up</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Modal Title
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  maxLength={140}
                  value={pTitle}
                  onChange={(e) => setPTitle(e.target.value)}
                  placeholder="Welcome Update"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Target Audience
                </label>
                <select
                  disabled={isReadOnly}
                  value={pAudience}
                  onChange={(e) => setPAudience(e.target.value as AnnouncementAudience)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                >
                  {AUDIENCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                Modal Message Body
              </label>
              <textarea
                rows={3}
                disabled={isReadOnly}
                maxLength={600}
                value={pMessage}
                onChange={(e) => setPMessage(e.target.value)}
                placeholder="Share release highlights, notices, or upgrade campaigns…"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  CTA Button Label (Optional)
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  maxLength={60}
                  value={pCtaLabel}
                  onChange={(e) => setPCtaLabel(e.target.value)}
                  placeholder="Learn More"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  CTA Link (https://…)
                </label>
                <input
                  type="url"
                  disabled={isReadOnly}
                  maxLength={500}
                  value={pCtaUrl}
                  onChange={(e) => setPCtaUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Start Date (Optional)
                </label>
                <input
                  type="date"
                  disabled={isReadOnly}
                  value={pStartDate}
                  onChange={(e) => setPStartDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Expiry Date (Optional)
                </label>
                <input
                  type="date"
                  disabled={isReadOnly}
                  value={pEndDate}
                  onChange={(e) => setPEndDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-[#F4F5F7]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:bg-slate-50 dark:hover:bg-white/[0.04] inline-flex items-center gap-1.5 cursor-pointer">
                {uploadingImage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5" />
                )}
                <span>Upload Header Image</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={isReadOnly || uploadingImage}
                  onChange={handleImageFile}
                  className="hidden"
                />
              </label>
              {pImageUrl && (
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => {
                    setPImageUrl('');
                    setPStoragePath('');
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-500/25 text-xs text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove Image</span>
                </button>
              )}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                Last updated by {popupBanner.updatedBy || 'Admin'}
              </p>
              <button
                type="button"
                disabled={isReadOnly || savingPopup}
                onClick={() => {
                  if (pActive) {
                    setConfirmPublish('popup');
                  } else {
                    void executePopupSave();
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-950 dark:bg-amber-400 text-white dark:text-[#07090D] text-xs font-semibold flex items-center gap-2 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savingPopup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{pActive ? 'Publish Startup Modal' : 'Save Inactive Draft'}</span>
              </button>
            </div>
          </div>

          {/* Live Pop-up Preview */}
          <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-[#F4F5F7]">
              <Eye className="w-4 h-4 text-sky-500" />
              <span>Modal Preview</span>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden bg-slate-50 dark:bg-[#07090D]">
              {pImageUrl && (
                <img
                  src={pImageUrl}
                  alt="Preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-32 object-cover"
                />
              )}
              <div className="p-3.5 space-y-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-[#F4F5F7]">
                  {pTitle || 'Pop-up Headline'}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-[#9CA3AF] whitespace-pre-wrap">
                  {pMessage || 'Pop-up message body renders here.'}
                </p>
                {pCtaLabel && (
                  <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-amber-400 text-white dark:text-[#07090D] text-[10px] font-semibold">
                    {pCtaLabel}
                  </span>
                )}
              </div>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#9CA3AF] space-y-1">
              <p>Audience: {AUDIENCE_OPTIONS.find((a) => a.value === pAudience)?.label}</p>
              <p>
                Window: {pStartDate || 'Immediate'} → {pEndDate || 'No expiry'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog before publishing live announcements */}
      {confirmPublish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.12] p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-[#F4F5F7]">
              Confirm Global Publication
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#D1D5DB] leading-relaxed">
              This will immediately activate the{' '}
              <strong>
                {confirmPublish === 'banner' ? 'Top Broadcast Banner' : 'Startup Pop-up Modal'}
              </strong>{' '}
              for{' '}
              <strong>
                {
                  AUDIENCE_OPTIONS.find(
                    (a) => a.value === (confirmPublish === 'banner' ? bAudience : pAudience)
                  )?.label
                }
              </strong>
              .
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPublish(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#D1D5DB] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingBanner || savingPopup}
                onClick={() =>
                  confirmPublish === 'banner'
                    ? void executeBannerSave()
                    : void executePopupSave()
                }
                className="min-h-[38px] px-4 py-2 rounded-xl bg-slate-950 dark:bg-amber-400 text-white dark:text-[#07090D] text-xs font-semibold cursor-pointer"
              >
                Confirm & Publish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
