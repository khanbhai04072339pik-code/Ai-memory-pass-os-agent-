export type PlanTier = 'free' | 'pro' | 'ultra';

export type AppCategory =
  | 'Food & Dining'
  | 'Grocery & Quick Commerce'
  | 'Cabs & Travel'
  | 'Shopping'
  | 'Payments & Utilities'
  | 'Entertainment & Social'
  | 'Productivity & AI';

export const ALL_TARGET_APPS = [
  // A. Food Delivery & Dining
  'Zomato',
  'Swiggy',
  "Domino's Pizza",
  "McDonald's",
  'EatSure',
  'Behrouz Biryani',
  'Faasos',
  'Magicpin',
  // B. Grocery & Quick Commerce
  'Blinkit',
  'Zepto',
  'Instamart (Swiggy)',
  'BigBasket',
  'Amazon Fresh',
  'Flipkart Minutes',
  'JioMart',
  'Porter / Dunzo',
  // C. Cabs, Travel & Transit
  'Ola',
  'Uber',
  'Rapido',
  'Namma Yatri',
  'IRCTC Rail Connect',
  'MakeMyTrip',
  'Goibibo',
  'Agoda',
  'Booking.com',
  'RedBus',
  'Ixigo',
  // D. Shopping & E-Commerce
  'Amazon',
  'Flipkart',
  'Myntra',
  'Ajio',
  'Meesho',
  'Nykaa',
  'Tata Cliq',
  'FirstCry',
  // E. Payments & Utilities
  'PhonePe',
  'Google Pay (GPay)',
  'Paytm',
  'CRED',
  'BHIM UPI',
  // F. Entertainment & Social Media
  'YouTube',
  'Instagram',
  'WhatsApp',
  'Telegram',
  'Spotify',
  'Netflix',
  'Prime Video',
  'Disney+ Hotstar',
  'Truecaller',
  'Facebook',
  'Twitter (X)',
  // G. Productivity, Browsers & AI Tools
  'Chrome',
  'Gmail',
  'Google Maps',
  'Google Calendar',
  'ChatGPT',
  'Gemini',
  'Lovable',
] as const;

export type TargetApp = (typeof ALL_TARGET_APPS)[number];

export interface AgentSettings {
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  preferredVoice?: string;
  securityShieldAlwaysOn: boolean;
  callSecretaryEnabled: boolean;
  enabledApps: Record<string, boolean>;
}

export interface UserProfile {
  uid: string;
  name: string;
  email?: string;
  phone?: string;
  authProvider: 'google' | 'phone' | 'email';
  activePlan: PlanTier;
  activeModel: string;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  preferredVoice?: string;
  securityShieldAlwaysOn: boolean;
  callSecretaryEnabled: boolean;
  enabledApps: Record<string, boolean>;
  isSuspended?: boolean;
  suspendedReason?: string;
  totalPromptTokens?: number;
  totalCompletionTokens?: number;
  totalTokensUsed?: number;
  dailyTokenDate?: string;
  dailyTokensUsed?: number;
  estimatedTokenCostInr?: number;
  walletMessageCredits?: number;
  walletMessagesConsumed?: number;
  walletTokenBonus?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AgentPausePrompt {
  actionId: string;
  chatId: string;
  messageId: string;
  app: TargetApp;
  packageName: string;
  reason: 'app_update_required' | 'ui_layout_changed';
  spokenPrompt: string;
}

export interface AgentPermissionRequest {
  id:
    | 'launch_app'
    | 'accessibility_input'
    | 'auto_submit'
    | 'clipboard_handoff'
    | 'deliver_result';
  label: string;
  description: string;
  granted: boolean;
}

export interface DeliveredAppArtifact {
  title: string;
  appType: string;
  summary: string;
  htmlCode: string;
  lovableUrl?: string;
}

export interface OrderCheckoutSummary {
  itemOrRoute: string;
  destinationOrAddress?: string;
  estimatedAmount?: string;
  paymentNote?: string;
}

export interface AgentAction {
  id: string;
  app: TargetApp;
  category?: AppCategory;
  actionType: string;
  title: string;
  target: string;
  payload: string;
  packageName: string;
  uriScheme: string;
  nativeUriScheme?: string;
  webFallbackUrl?: string;
  requiresExternalApiKey?: false;
  automationArchitecture?: '3_layer_api_free_os';
  riskLevel: 'medium' | 'high';
  buttonCandidates?: string[];
  deliverResultInApp?: boolean;
  requiresCheckoutStop?: boolean;
  orderSummary?: OrderCheckoutSummary;
  requestedPermissions?: AgentPermissionRequest[];
  steps: string[];
  status:
    | 'pending_approval'
    | 'running'
    | 'checkout_ready'
    | 'paused_update'
    | 'executed'
    | 'cancelled'
    | 'failed';
  executionChannel?: 'android_apk_bridge' | 'os_deep_link';
  executionNote?: string;
  liveStepIndex?: number;
  capturedOutput?: string;
  deliveredArtifact?: DeliveredAppArtifact;
}

export interface MemorySaveRecord {
  kind: 'hisab' | 'note' | 'code' | 'media';
  title: string;
  content: string;
  amount?: number;
  hisabType?: 'expense' | 'income';
  category?: string;
  language?: string;
  mediaType?: 'image' | 'video' | 'audio';
}

export interface GeneratedChatImage {
  dataUrl: string;
  prompt: string;
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  modelUsed?: string;
}

export type ComposerMode = 'chat' | 'image' | 'deep';

export interface ChatImageAttachment {
  dataUrl: string;
  mimeType: string;
  name?: string;
}

export interface ChatMessage {
  id: string;
  uid: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  detectedLanguage?: string;
  modelUsed?: string;
  action?: AgentAction;
  memorySaved?: MemorySaveRecord;
  generatedImage?: GeneratedChatImage;
  attachedImage?: ChatImageAttachment;
}

export interface ChatSession {
  id: string;
  uid: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface HisabEntry {
  id: string;
  uid: string;
  title: string;
  amount: number;
  type: 'expense' | 'income';
  category: string;
  createdAt: number;
}

export interface NoteEntry {
  id: string;
  uid: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface CodeSnippet {
  id: string;
  uid: string;
  title: string;
  language: string;
  code: string;
  createdAt: number;
}

export interface MediaItem {
  id: string;
  uid: string;
  title: string;
  mediaType: 'image' | 'video' | 'audio';
  summary: string;
  storagePath: string;
  downloadUrl: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt: number;
}

export interface PaymentRecord {
  id: string;
  uid: string;
  plan: PlanTier;
  amountInr: number;
  orderId: string;
  paymentId: string;
  status: 'verified' | 'downgraded';
  createdAt: number;
}

export interface PaymentSettingsConfig {
  upiVpa: string;
  merchantName: string;
  proPriceInr: number;
  ultraPriceInr: number;
  paymentsEnabled: boolean;
  qrMode: 'dynamic' | 'custom';
  customQrUrl?: string;
  customQrStoragePath?: string;
  updatedBy: string;
  updatedAt: number;
}

export interface PaymentVerificationRequest {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  currentPlan: PlanTier;
  requestedPlan: Exclude<PlanTier, 'free'>;
  amountInr: number;
  transactionRef: string;
  utrNumber: string;
  screenshotUrl?: string;
  screenshotStoragePath?: string;
  promoCode?: string;
  discountPercent?: number;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PricingSettingsConfig {
  proPriceInr: number;
  ultraPriceInr: number;
  proSubtitle?: string;
  ultraSubtitle?: string;
  updatedBy: string;
  updatedAt: number;
}

export type QuotaLimitScope = 'daily' | 'hourly' | 'session';

export interface QuotaSettingsConfig {
  enforced: boolean;
  limitScope: QuotaLimitScope;
  freeLimit: number;
  proLimit: number;
  ultraLimit: number;
  updatedBy: string;
  updatedAt: number;
}

export interface AppMasterSwitchesConfig {
  apps: Record<string, boolean>;
  updatedBy: string;
  updatedAt: number;
}

export interface BroadcastAlertConfig {
  active: boolean;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'promo';
  updatedBy: string;
  updatedAt: number;
}

export interface PromoCodeEntry {
  code: string;
  discountPercent: number;
  applicablePlans: 'all' | 'pro' | 'ultra';
  validUntil: string;
  active: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export type AuditLogCategory =
  | 'pricing'
  | 'payment'
  | 'quota'
  | 'user'
  | 'broadcast'
  | 'apps'
  | 'promo'
  | 'features'
  | 'tone'
  | 'wallet'
  | 'roles'
  | 'keys'
  | 'popup'
  | 'export'
  | 'security';

export interface AdminAuditLogEntry {
  id: string;
  category: AuditLogCategory;
  action: string;
  details: string;
  targetId?: string;
  actorEmail: string;
  createdAt: number;
}

export interface FeatureKillSwitchConfig {
  liveVoiceMode: boolean;
  appAutomation58: boolean;
  callSecretary: boolean;
  voiceAlarms: boolean;
  codeVault: boolean;
  mediaVault: boolean;
  autoHisab: boolean;
  updatedBy: string;
  updatedAt: number;
}

export interface GlobalKillSwitchConfig {
  appShutdown: boolean;
  shutdownTitle: string;
  shutdownMessage: string;
  updatedBy: string;
  updatedAt: number;
}

export type AiTonePreset =
  | 'balanced'
  | 'hinglish_friendly'
  | 'executive_concise'
  | 'technical_expert'
  | 'formal_polite';

export interface AiBehaviorSettingsConfig {
  tonePreset: AiTonePreset;
  systemPromptOverride: string;
  responseLength: 'concise' | 'balanced' | 'detailed';
  enforceLanguage: 'auto' | 'en-IN' | 'hi-IN' | 'hinglish';
  updatedBy: string;
  updatedAt: number;
}

export interface PopupBannerConfig {
  active: boolean;
  title: string;
  message: string;
  imageUrl?: string;
  imageStoragePath?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  updatedBy: string;
  updatedAt: number;
}

export interface UserSessionEntry {
  uid: string;
  email?: string;
  userName: string;
  deviceType: 'Android APK' | 'Mobile Web' | 'Desktop Web';
  platform: string;
  ipAddress: string;
  currentAction: string;
  activePlan: PlanTier;
  lastActiveAt: number;
}

export interface ScamReportEntry {
  id: string;
  uid: string;
  userEmail?: string;
  callerNumber: string;
  callerLabel: string;
  riskLevel: 'suspicious' | 'scam';
  fraudIndicators: string[];
  summary: string;
  createdAt: number;
}

export interface WalletTransactionEntry {
  id: string;
  targetUid: string;
  targetEmail: string;
  type: 'credit' | 'debit';
  messageCreditsDelta: number;
  tokenBonusDelta: number;
  reason: string;
  actorEmail: string;
  createdAt: number;
}

export type AdminRoleType = 'super_admin' | 'support_admin' | 'finance_admin';

export interface AdminRoleEntry {
  id: string;
  email: string;
  role: AdminRoleType;
  label?: string;
  active: boolean;
  addedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ServerKeySlotSummary {
  id: string;
  label: string;
  source: 'env' | 'admin';
  maskedKey: string;
  enabled: boolean;
  isActive: boolean;
  priority: number;
  status: 'healthy' | 'cooldown' | 'exhausted' | 'unconfigured';
  errorCount: number;
  requestCount: number;
  lastError?: string;
  lastUsedAt?: number;
  cooldownUntil?: number;
}

export interface KeyVaultPersistenceInfo {
  envSlotsCount: number;
  adminSlotsCount: number;
  healthyCount: number;
  hasCustomVaultSecret: boolean;
  diskVaultExists: boolean;
  cloudBackupSynced?: boolean;
  lastBackupAt?: number;
}

export interface EncryptedKeyVaultBackup {
  encryptedPayload: string;
  slotCount: number;
  activeSlotId?: string;
  updatedBy: string;
  updatedAt: number;
}

export interface TokenUsageMetrics {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  estimatedCostInr: number;
}

export interface QuotaExceededError {
  code: 'QUOTA_EXCEEDED';
  error: string;
  limit: number;
  used: number;
  scope: QuotaLimitScope;
  activePlan: PlanTier;
}

export interface CallLogEntry {
  id: string;
  uid: string;
  callerNumber: string;
  callerLabel: string;
  riskLevel: 'safe' | 'suspicious' | 'scam';
  fraudIndicators: string[];
  summary: string;
  transcript: string;
  dismissedAlert: boolean;
  isEncrypted: boolean;
  createdAt: number;
}

export interface VoiceAlarm {
  id: string;
  uid: string;
  title: string;
  spokenMessage: string;
  timeHHMM: string;
  repeatDaily: boolean;
  enabled: boolean;
  lastTriggeredDate?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProcessingStep {
  id: string;
  label: string;
  status: 'done' | 'active';
}

export interface StreamingReplyState {
  chatId: string | null;
  text: string;
  modelUsed?: string;
  isStreaming: boolean;
  generatedImage?: GeneratedChatImage;
}

export type ActiveDrawerSheet =
  | null
  | 'upgrade'
  | 'app-control'
  | 'code-vault'
  | 'media-vault'
  | 'hisab-notes'
  | 'call-shield'
  | 'alarms'
  | 'agent-settings';
