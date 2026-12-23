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

export type SubscriptionStatus = 'free' | 'active' | 'expired' | 'cancelled';

export interface UserProfile {
  uid: string;
  name: string;
  email?: string;
  phone?: string;
  authProvider: 'google' | 'phone' | 'email';
  activePlan: PlanTier;
  activeModel: string;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionStartedAt?: number;
  subscriptionExpiresAt?: number;
  billingCycleStart?: number;
  billingCycleEnd?: number;
  lastSubscriptionPlan?: PlanTier;
  dailyUsageDate?: string;
  dailyMessagesUsed?: number;
  monthlyUsageKey?: string;
  monthlyMessagesUsed?: number;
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

export type ComposerMode = 'chat' | 'deep';

export interface ChatImageAttachment {
  dataUrl: string;
  mimeType: string;
  name?: string;
}

export interface GmailMessagePreview {
  id: string;
  threadId?: string;
  messageIdHeader?: string;
  from: string;
  fromEmail: string;
  subject: string;
  snippetMasked: string;
  receivedAtLabel: string;
  receivedAtMs: number;
  isUnread: boolean;
  isImportant: boolean;
  summaryHindi?: string;
}

export interface GmailTodaySummary {
  dateLabel: string;
  totalTodayCount: number;
  unreadCount: number;
  importantCount: number;
  overallSummaryHindi: string;
  messages: GmailMessagePreview[];
  source: 'live_gmail' | 'demo_preview';
  fetchedAt: number;
  connectedEmail?: string;
}

export interface GmailEmailDraft {
  id: string;
  to: string;
  subject: string;
  body: string;
  replyToMessageId?: string;
  threadId?: string;
  isReply?: boolean;
  sourcePrompt?: string;
  status: 'draft' | 'sent' | 'cancelled';
  sentMessageId?: string;
  isDemoPreview?: boolean;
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
  taskPlan?: ParsedTaskPlan;
  mediaTaskPlan?: MediaTaskPlan;
  appBuildPlan?: AppBuildPipelineInput & {
    pipelineId?: string;
    stage?: AppBuilderStage;
  };
  gmailSummary?: GmailTodaySummary;
  gmailDraft?: GmailEmailDraft;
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

export type MediaActionType =
  | 'video_edit'
  | 'video_generate'
  | 'image_generate'
  | 'media_import';

export interface MediaTaskPlan {
  id: string;
  mediaActionType: MediaActionType;
  targetApp: string;
  title: string;
  promptOrEditBrief: string;
  vaultFolder: string;
  tags: string[];
  steps: string[];
  packageName: string;
  nativeUri: string;
  webFallbackUrl: string;
  requiresExternalAppLaunch: boolean;
  status: 'planned' | 'launched' | 'saved_to_vault' | 'cancelled';
  executionNote?: string;
  savedMediaId?: string;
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
  sourceApp?: string;
  vaultFolder?: string;
  tags?: string[];
  mediaActionType?: MediaActionType;
  isEdited?: boolean;
  createdAt: number;
}

export type PaymentGatewayMode = 'sandbox' | 'live';

export type RazorpayOrderStatus =
  | 'created'
  | 'attempted'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export interface PaymentRecord {
  id: string;
  uid: string;
  plan: PlanTier;
  amountInr: number;
  orderId: string;
  paymentId: string;
  status: 'verified' | 'downgraded' | 'refunded';
  gateway?: 'razorpay' | 'admin';
  mode?: PaymentGatewayMode;
  method?: string;
  refundId?: string;
  createdAt: number;
}

export interface PaymentSettingsConfig {
  gateway: 'razorpay';
  gatewayMode: PaymentGatewayMode;
  merchantName: string;
  proPriceInr: number;
  ultraPriceInr: number;
  paymentsEnabled: boolean;
  updatedBy: string;
  updatedAt: number;
}

export interface RazorpayOrderRecord {
  id: string;
  orderId: string;
  receipt: string;
  uid: string;
  userEmail: string;
  userName: string;
  userPhone?: string;
  currentPlan: PlanTier;
  requestedPlan: Exclude<PlanTier, 'free'>;
  baseAmountInr: number;
  discountPercent: number;
  discountAmountInr: number;
  finalAmountInr: number;
  amountPaise: number;
  currency: 'INR';
  promoCode?: string;
  gateway: 'razorpay';
  mode: PaymentGatewayMode;
  status: RazorpayOrderStatus;
  paymentId?: string;
  signatureVerified: boolean;
  paymentMethod?: string;
  paymentEmail?: string;
  paymentContact?: string;
  subscriptionActivated: boolean;
  subscriptionAction?: 'activated' | 'renewed' | 'upgraded';
  subscriptionExpiresAt?: number;
  failureCode?: string;
  failureReason?: string;
  failureDescription?: string;
  cancellationReason?: string;
  refundId?: string;
  refundAmountInr?: number;
  refundStatus?: 'pending' | 'processed' | 'failed';
  refundedAt?: number;
  refundedBy?: string;
  webhookConfirmed?: boolean;
  webhookEventIds?: string[];
  notes?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  paidAt?: number;
}

export interface RazorpayWebhookEventRecord {
  id: string;
  eventId: string;
  eventType: string;
  mode: PaymentGatewayMode;
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  signatureValid: boolean;
  processed: boolean;
  duplicateIgnored?: boolean;
  outcome: string;
  errorMessage?: string;
  receivedAt: number;
}

export interface RazorpayPublicConfig {
  ok: boolean;
  gateway: 'razorpay';
  mode: PaymentGatewayMode;
  keyId: string | null;
  configured: boolean;
  webhookConfigured: boolean;
  liveConfigured: boolean;
  paymentsEnabled: boolean;
  merchantName: string;
  currency: 'INR';
  proPriceInr: number;
  ultraPriceInr: number;
  keyPreview?: string | null;
  configWarning?: string;
  starterTierNote?: string;
}

export interface PricingSettingsConfig {
  proPriceInr: number;
  ultraPriceInr: number;
  proSubtitle?: string;
  ultraSubtitle?: string;
  updatedBy: string;
  updatedAt: number;
}

export type QuotaLimitScope = 'daily' | 'monthly' | 'hourly' | 'session';

export interface QuotaSettingsConfig {
  enforced: boolean;
  limitScope: QuotaLimitScope;
  freeLimit: number;
  proLimit: number;
  ultraLimit: number;
  freeDailyLimit?: number;
  freeMonthlyLimit?: number;
  proMonthlyLimit?: number;
  ultraMonthlyLimit?: number;
  updatedBy: string;
  updatedAt: number;
}

export type SubscriptionHistoryAction =
  | 'activated'
  | 'renewed'
  | 'upgraded'
  | 'downgraded'
  | 'expired_to_free'
  | 'payment_failed'
  | 'payment_cancelled'
  | 'refunded';

export interface SubscriptionHistoryEntry {
  id: string;
  uid: string;
  plan: PlanTier;
  previousPlan?: PlanTier;
  action: SubscriptionHistoryAction;
  amountInr: number;
  paymentRef?: string;
  orderId?: string;
  paymentId?: string;
  note?: string;
  actorEmail?: string;
  expiresAt?: number;
  createdAt: number;
}

export interface SubscriptionUsageSnapshot {
  activePlan: PlanTier;
  planName: string;
  monthlyPriceInr: number;
  subscriptionStatus: SubscriptionStatus;
  subscriptionStartedAt: number | null;
  subscriptionExpiresAt: number | null;
  billingCycleStart: number | null;
  billingCycleEnd: number | null;
  expiredRevertedFrom?: PlanTier | null;
  quotaEnforced: boolean;
  dailyLimit: number | null;
  dailyUsed: number;
  dailyRemaining: number | null;
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  walletCreditsRemaining: number;
  dailyResetAt: string;
  monthlyResetAt: string;
}

export interface AppMasterSwitchesConfig {
  apps: Record<string, boolean>;
  updatedBy: string;
  updatedAt: number;
}

export type AnnouncementAudience = 'all' | 'free' | 'paid' | 'pro' | 'ultra';

export interface BroadcastAlertConfig {
  active: boolean;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'promo';
  audience?: AnnouncementAudience;
  startDate?: string;
  endDate?: string;
  updatedBy: string;
  updatedAt: number;
}

export interface PromoCodeEntry {
  code: string;
  discountPercent: number;
  applicablePlans: 'all' | 'pro' | 'ultra';
  validUntil: string;
  active: boolean;
  maxRedemptions?: number;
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
  | 'security'
  | 'sessions'
  | 'health';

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
  lastActionReason?: string;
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
  hindiVoiceEnabled?: boolean;
  statusAnnouncementsEnabled?: boolean;
  customErrorMessage?: string;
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
  audience?: AnnouncementAudience;
  startDate?: string;
  endDate?: string;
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
  startedAt?: number;
  status?: 'active' | 'idle' | 'terminated';
  terminatedAt?: number;
  terminatedBy?: string;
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

export type AdminRoleType =
  | 'super_admin'
  | 'admin'
  | 'support_admin'
  | 'finance_admin'
  | 'readonly_admin';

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

export type HealthServiceStatus =
  | 'operational'
  | 'degraded'
  | 'disconnected'
  | 'not_configured'
  | 'unknown';

export interface SystemHealthCheckItem {
  id: string;
  label: string;
  category?: string;
  status: HealthServiceStatus;
  detail: string;
  latencyMs?: number;
  checkedAt: number;
}

export interface RecentServerErrorEntry {
  id: string;
  timestamp: number;
  route: string;
  statusCode: number;
  message: string;
}

export interface SecurityTelemetryEvent {
  id: string;
  timestamp: number;
  kind: string;
  detail: string;
  actorOrUid?: string;
}

export interface SystemHealthReport {
  ok?: boolean;
  checkedAt: number;
  overallStatus: HealthServiceStatus;
  serverUptimeSec?: number;
  memoryRssMb?: number;
  services: SystemHealthCheckItem[];
  keyVaultSummary: {
    totalSlots: number;
    healthy: number;
    cooldown: number;
    exhausted: number;
    totalRequests: number;
    totalErrors: number;
    slots?: ServerKeySlotSummary[];
  };
  recentErrors: RecentServerErrorEntry[];
  telemetry: {
    totalGeminiRequests?: number;
    totalGeminiErrors?: number;
    healthyKeySlots?: number;
    totalKeySlots?: number;
    trackedUsersCount?: number;
    failedAdminAuthCount: number;
    quotaBlockedCount: number;
    rejectedPaymentCount?: number;
    suspiciousAttemptsCount: number;
    recentEvents?: SecurityTelemetryEvent[];
  };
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
  offlineMode?: boolean;
  pendingOfflineCount?: number;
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
  remaining?: number;
  dailyUsed?: number;
  dailyLimit?: number | null;
  monthlyUsed?: number;
  monthlyLimit?: number;
  resetAt?: string;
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

export type ActivityHistoryCategory =
  | 'travel_flight'
  | 'travel_train'
  | 'travel_cab'
  | 'booking'
  | 'payment'
  | 'app_action'
  | 'other';

export type ActivityHistoryStatus =
  | 'completed'
  | 'scheduled'
  | 'pending_approval'
  | 'cancelled';

export type ActivityPaymentMethod = 'UPI' | 'Card' | 'Wallet' | 'Cash' | 'N/A';

export interface ActivityHistoryEntry {
  id: string;
  uid: string;
  title: string;
  category: ActivityHistoryCategory;
  appName: string;
  destinationOrRoute?: string;
  status: ActivityHistoryStatus;
  amountInr: number;
  paymentMethod?: ActivityPaymentMethod;
  notes?: string;
  metaSummary?: string;
  hisabEntryId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ActivityHistoryInput {
  title: string;
  category: ActivityHistoryCategory;
  appName: string;
  destinationOrRoute?: string;
  status?: ActivityHistoryStatus;
  amountInr?: number;
  paymentMethod?: ActivityPaymentMethod;
  notes?: string;
  metaSummary?: string;
}

export type ScheduledTaskType =
  | 'flight'
  | 'train'
  | 'cab'
  | 'hotel'
  | 'food'
  | 'other_booking'
  | 'general_action';

export type ScheduledTaskExecutionMode = 'immediate' | 'scheduled';

export type ScheduledTaskStatus =
  | 'scheduled'
  | 'ready_for_approval'
  | 'approved_executing'
  | 'executed'
  | 'cancelled';

export interface ParsedSubTask {
  tempId: string;
  taskType: ScheduledTaskType;
  targetApp: TargetApp;
  title: string;
  origin?: string;
  destination?: string;
  routeOrTour?: string;
  scheduledAt: number;
  scheduleLabel: string;
  executionMode: ScheduledTaskExecutionMode;
  estimatedAmountInr: number;
  automationSummary: string;
  missingFields: string[];
}

export interface ParsedTaskPlan {
  planGroupId: string;
  originalCommand: string;
  summaryText: string;
  plannerSource: 'gemini_ai' | 'local_parser';
  requiresUserDetails: boolean;
  subTasks: ParsedSubTask[];
}

export interface ScheduledTask {
  id: string;
  uid: string;
  planGroupId: string;
  originalCommand: string;
  taskType: ScheduledTaskType;
  targetApp: TargetApp;
  title: string;
  origin?: string;
  destination?: string;
  routeOrTour?: string;
  scheduledAt: number;
  scheduleLabel: string;
  executionMode: ScheduledTaskExecutionMode;
  status: ScheduledTaskStatus;
  estimatedAmountInr: number;
  automationSummary?: string;
  activityHistoryId?: string;
  hisabEntryId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ScheduledTaskInput {
  taskType: ScheduledTaskType;
  targetApp: TargetApp;
  title: string;
  origin?: string;
  destination?: string;
  routeOrTour?: string;
  scheduledAt: number;
  scheduleLabel: string;
  executionMode: ScheduledTaskExecutionMode;
  status?: ScheduledTaskStatus;
  estimatedAmountInr: number;
  automationSummary?: string;
}

export type AppBuilderPlatform = 'Lovable' | 'Replit' | 'Bolt' | 'Custom';

export type AppBuilderStage =
  | 'spec_approval'
  | 'building_in_platform'
  | 'ready_for_github_push'
  | 'pushing_to_github'
  | 'ready_for_apk_build'
  | 'building_apk'
  | 'completed'
  | 'cancelled';

export interface AppBuildPipeline {
  id: string;
  uid: string;
  projectName: string;
  builderPlatform: AppBuilderPlatform;
  targetPlatform: 'Web + Android APK' | 'Web App' | 'Android APK';
  appPromptSpec: string;
  repoFullName: string;
  branchName: string;
  commitMessage: string;
  workflowName: string;
  stage: AppBuilderStage;
  specApprovedAt?: number;
  githubPushApprovedAt?: number;
  apkBuildApprovedAt?: number;
  commitSha?: string;
  commitUrl?: string;
  workflowRunId?: number;
  workflowRunUrl?: string;
  workflowRunStatus?: string;
  workflowConclusion?: string;
  apkArtifactUrl?: string;
  liveOnlineUrl?: string;
  lastError?: string;
  activityHistoryId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AppBuildPipelineInput {
  projectName: string;
  builderPlatform: AppBuilderPlatform;
  targetPlatform: 'Web + Android APK' | 'Web App' | 'Android APK';
  appPromptSpec: string;
  repoFullName: string;
  branchName: string;
  commitMessage: string;
  workflowName: string;
  liveOnlineUrl?: string;
}

export type ActiveDrawerSheet =
  | null
  | 'upgrade'
  | 'code-vault'
  | 'hisab-notes'
  | 'alarms'
  | 'activity-history'
  | 'agent-settings';

export type FirebaseCollectionKey =
  | 'users'
  | 'userSessions'
  | 'chats'
  | 'messages'
  | 'hisab'
  | 'notes'
  | 'codeSnippets'
  | 'alarms'
  | 'activityHistory'
  | 'scheduledTasks'
  | 'appBuildPipelines'
  | 'config'
  | 'paymentOrders'
  | 'adminAuditLogs'
  | 'promoCodes'
  | 'scamReports'
  | 'walletTransactions'
  | 'adminRoles'
  | 'adminVault'
  | 'other';

export interface FirebaseCollectionUsageEntry {
  collection: FirebaseCollectionKey;
  reads: number;
  writes: number;
  deletes: number;
  snapshots: number;
  approxBytes: number;
}

export interface FirebaseClientUsageSnapshot {
  pacificDateKey: string;
  istDateKey: string;
  monthKey: string;
  readsToday: number;
  writesToday: number;
  deletesToday: number;
  snapshotDeliveriesToday: number;
  approxBytesTransferredToday: number;
  approxBytesTransferredMonth: number;
  storageBytesUploadedMonth: number;
  storageUploadsToday: number;
  storageDeletesToday: number;
  activeListenersCount: number;
  activeListenerCollections: string[];
  byCollection: Record<FirebaseCollectionKey, FirebaseCollectionUsageEntry>;
  lastUpdatedAt: number;
}

export interface ServerFirebaseUsageReport {
  ok: boolean;
  projectId: string;
  databaseId: string;
  pacificDateKey: string;
  istDateKey: string;
  monthKey: string;
  nextPacificResetIso: string;
  nextMonthResetIso: string;
  serverReadsToday: number;
  serverWritesToday: number;
  serverDeletesToday: number;
  serverReadsMonth: number;
  serverWritesMonth: number;
  serverDeletesMonth: number;
  serverApproxBytesMonth: number;
  authVerificationsToday: number;
  authAdminOpsToday: number;
  authUsersCount: number | null;
  authProvidersBreakdown: {
    google: number;
    phone: number;
    email: number;
    other: number;
  } | null;
  authUsersSource: 'firebase_admin_auth' | 'unavailable';
  byRouteCollection: Record<string, { reads: number; writes: number; deletes: number }>;
  lastUpdatedAt: number;
}


