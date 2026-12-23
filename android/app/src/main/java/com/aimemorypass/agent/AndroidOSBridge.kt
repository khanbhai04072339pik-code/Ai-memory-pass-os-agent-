package com.aimemorypass.agent

import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.app.role.RoleManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.util.Calendar
import java.util.Locale

class AndroidOSBridge(private val context: Context) {

    @Volatile
    private var bridgeTts: TextToSpeech? = null
    @Volatile
    private var bridgeTtsReady = false
    @Volatile
    private var activeGoogleSignInCancellation: CancellationSignal? = null

    companion object {
        @Volatile
        private var webViewRef: WeakReference<WebView>? = null

        @Volatile
        private var pendingApkAuthResultJson: String? = null

        @Volatile
        private var pendingNativeGoogleResultJson: String? = null

        fun attachWebView(webView: WebView) {
            webViewRef = WeakReference(webView)
        }

        fun dispatchNativeGoogleAuthResult(json: String) {
            pendingNativeGoogleResultJson = json
            val wv = webViewRef?.get() ?: return
            val escaped = JSONObject.quote(json)
            wv.post {
                wv.evaluateJavascript(
                    "if (window.__onMemoryPassNativeGoogleAuthResult) { window.AndroidOSBridge && window.AndroidOSBridge.consumePendingNativeGoogleAuthResult && window.AndroidOSBridge.consumePendingNativeGoogleAuthResult(); window.__onMemoryPassNativeGoogleAuthResult(JSON.parse($escaped)); }",
                    null
                )
            }
        }

        fun dispatchApkAuthCallback(uri: Uri?) {
            if (uri == null) return
            if (uri.scheme != "com.aimemorypass.agent" || uri.host != "auth-callback") return
            val paramSource = uri.encodedFragment?.takeIf { it.isNotBlank() } ?: uri.encodedQuery ?: ""
            val parsed = Uri.parse("https://callback.local/?$paramSource")
            val json = JSONObject().apply {
                put("idToken", parsed.getQueryParameter("idToken") ?: "")
                put("accessToken", parsed.getQueryParameter("accessToken") ?: "")
                put("nonce", parsed.getQueryParameter("nonce") ?: "")
                put("error", parsed.getQueryParameter("error") ?: "")
            }.toString()
            pendingApkAuthResultJson = json
            val wv = webViewRef?.get() ?: return
            val escaped = JSONObject.quote(json)
            wv.post {
                wv.evaluateJavascript(
                    "if (window.__onMemoryPassApkAuthCallback) { window.AndroidOSBridge && window.AndroidOSBridge.consumePendingApkAuthResult && window.AndroidOSBridge.consumePendingApkAuthResult(); window.__onMemoryPassApkAuthCallback(JSON.parse($escaped)); }",
                    null
                )
            }
        }

        fun emitEventToWeb(actionId: String, stage: String, message: String, output: String?) {
            val wv = webViewRef?.get() ?: return
            val eventJson = JSONObject().apply {
                put("actionId", actionId)
                put("stage", stage)
                put("message", message)
                if (output != null) put("output", output)
            }.toString()
            val escaped = JSONObject.quote(eventJson)
            wv.post {
                wv.evaluateJavascript(
                    "window.__onMemoryPassAgentEvent && window.__onMemoryPassAgentEvent(JSON.parse($escaped));",
                    null
                )
            }
        }
    }

    @JavascriptInterface
    fun isNativeBridgeAvailable(): Boolean = true

    @JavascriptInterface
    fun isAccessibilityEnabled(): Boolean {
        return MemoryPassAccessibilityService.instance != null
    }

    @JavascriptInterface
    fun speakNarration(text: String, lang: String, flush: Boolean) {
        val service = MemoryPassAccessibilityService.instance
        if (service != null) {
            service.speakNative(text, lang, flush)
            return
        }
        try {
            if (bridgeTts == null) {
                bridgeTts = TextToSpeech(context.applicationContext) { status ->
                    if (status == TextToSpeech.SUCCESS) {
                        bridgeTtsReady = true
                        val targetLocale = if (lang.lowercase().startsWith("en")) {
                            Locale("en", "IN")
                        } else {
                            Locale("hi", "IN")
                        }
                        bridgeTts?.language = targetLocale
                        bridgeTts?.speak(
                            text.take(500),
                            if (flush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD,
                            null,
                            "bridge_${System.currentTimeMillis()}"
                        )
                    }
                }
                return
            }
            if (bridgeTtsReady) {
                val targetLocale = if (lang.lowercase().startsWith("en")) {
                    Locale("en", "IN")
                } else {
                    Locale("hi", "IN")
                }
                bridgeTts?.language = targetLocale
                bridgeTts?.speak(
                    text.take(500),
                    if (flush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD,
                    null,
                    "bridge_${System.currentTimeMillis()}"
                )
            }
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface
    fun stopNarration() {
        MemoryPassAccessibilityService.instance?.stopNativeSpeech()
        try {
            bridgeTts?.stop()
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface
    fun showFloatingHud(statusText: String) {
        MemoryPassAccessibilityService.instance?.showFloatingHud(
            statusText.ifBlank { "AI Memory Pass Active" }
        )
    }

    @JavascriptInterface
    fun syncAgentSession(backendBaseUrl: String, authToken: String, voiceLanguage: String) {
        MemoryPassAccessibilityService.updateSessionConfig(
            backendUrl = backendBaseUrl,
            token = authToken,
            voiceLang = voiceLanguage
        )
    }

    @JavascriptInterface
    fun requestAudioPermission() {
        (context as? MainActivity)?.runOnUiThread {
            context.ensureAudioPermission()
        }
    }

    @JavascriptInterface
    fun hideFloatingHud() {
        MemoryPassAccessibilityService.instance?.hideFloatingHud()
    }

    @JavascriptInterface
    fun executeInteractiveStep(payloadJson: String): String {
        return try {
            val data = JSONObject(payloadJson)
            val stepType = data.optString("stepType", "")
            val appName = data.optString("appName", "")
            val packageName = data.optString("packageName", "")
            val targetLabel = data.optString("targetLabel", "")
            val voiceLanguage = data.optString("voiceLanguage", "hinglish")

            val service = MemoryPassAccessibilityService.instance
            if (service == null) {
                val fallbackMsg = "Accessibility Service abhi OFF hai. Kripya Settings se AI Memory Pass Accessibility ON karein."
                speakNarration(fallbackMsg, voiceLanguage, true)
                return JSONObject().apply {
                    put("ok", false)
                    put("accessibilityActive", false)
                    put("message", fallbackMsg)
                }.toString()
            }

            val (ok, message) = service.executeInteractiveStep(
                stepType = stepType,
                appName = appName,
                targetPackage = packageName,
                targetLabel = targetLabel,
                lang = voiceLanguage
            )
            JSONObject().apply {
                put("ok", ok)
                put("accessibilityActive", true)
                put("message", message)
            }.toString()
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("message", e.message ?: "Interactive step failed.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun openAccessibilitySettings() {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    @JavascriptInterface
    fun openCallScreeningSettings() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = context.getSystemService(RoleManager::class.java)
                if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING)) {
                    val roleIntent = roleManager.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(roleIntent)
                    return
                }
            }
            val fallback = Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
        } catch (_: Exception) {
            openAppDetailsSettings()
        }
    }

    @JavascriptInterface
    fun openBatteryOptimizationSettings() {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        } catch (_: Exception) {
            openAppDetailsSettings()
        }
    }

    @JavascriptInterface
    fun openAppDetailsSettings() {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    @JavascriptInterface
    fun openPlayStoreUpdate(packageName: String) {
        val uri = if (packageName.isNotBlank()) {
            Uri.parse("https://play.google.com/store/apps/details?id=$packageName")
        } else {
            Uri.parse("https://play.google.com/store")
        }
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    @JavascriptInterface
    fun copyToClipboard(text: String) {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        clipboard?.setPrimaryClip(ClipData.newPlainText("AIMemoryPass", text))
    }

    @JavascriptInterface
    fun consumePendingApkAuthResult(): String {
        val current = pendingApkAuthResultJson
        pendingApkAuthResultJson = null
        return current ?: ""
    }

    @JavascriptInterface
    fun consumePendingNativeGoogleAuthResult(): String {
        val current = pendingNativeGoogleResultJson
        pendingNativeGoogleResultJson = null
        return current ?: ""
    }

    @JavascriptInterface
    fun startNativeGoogleSignIn(serverClientId: String): String {
        val activity = context as? Activity
            ?: return JSONObject().apply {
                put("started", false)
                put("fallbackToChrome", true)
                put("error", "Native Activity context unavailable.")
            }.toString()
        if (activity.isFinishing || activity.isDestroyed) {
            return JSONObject().apply {
                put("started", false)
                put("fallbackToChrome", true)
                put("error", "Activity is closing.")
            }.toString()
        }

        val resolvedClientId = serverClientId.trim().ifBlank {
            try {
                context.getString(R.string.default_web_client_id).trim()
            } catch (_: Exception) {
                ""
            }
        }
        if (resolvedClientId.isBlank()) {
            return JSONObject().apply {
                put("started", false)
                put("fallbackToChrome", true)
                put("error", "Google Web Client ID is missing.")
            }.toString()
        }

        pendingNativeGoogleResultJson = null
        activity.runOnUiThread {
            launchCredentialManagerSignIn(
                activity = activity,
                webClientId = resolvedClientId,
                useExplicitSignInOption = true
            )
        }
        return JSONObject().apply {
            put("started", true)
        }.toString()
    }

    private fun launchCredentialManagerSignIn(
        activity: Activity,
        webClientId: String,
        useExplicitSignInOption: Boolean
    ) {
        try {
            val credentialManager = CredentialManager.create(activity)
            val option = if (useExplicitSignInOption) {
                GetSignInWithGoogleOption.Builder(webClientId).build()
            } else {
                GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(webClientId)
                    .setAutoSelectEnabled(false)
                    .build()
            }
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(option)
                .build()

            try {
                activeGoogleSignInCancellation?.cancel()
            } catch (_: Exception) {
            }
            val cancellationSignal = CancellationSignal()
            activeGoogleSignInCancellation = cancellationSignal

            credentialManager.getCredentialAsync(
                activity,
                request,
                cancellationSignal,
                ContextCompat.getMainExecutor(activity),
                object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                    override fun onResult(result: GetCredentialResponse) {
                        val credential = result.credential
                        if (credential is CustomCredential &&
                            credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                        ) {
                            try {
                                val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                                val idToken = googleCred.idToken.trim()
                                if (idToken.isBlank()) {
                                    dispatchNativeGoogleAuthResult(
                                        JSONObject().apply {
                                            put("ok", false)
                                            put("cancelled", false)
                                            put("fallbackToChrome", true)
                                            put("code", "auth/invalid-credential")
                                            put("error", "Google account picker returned an empty ID token.")
                                        }.toString()
                                    )
                                    return
                                }
                                dispatchNativeGoogleAuthResult(
                                    JSONObject().apply {
                                        put("ok", true)
                                        put("idToken", idToken)
                                        put("email", googleCred.id)
                                        put("displayName", googleCred.displayName ?: "")
                                    }.toString()
                                )
                            } catch (parseErr: GoogleIdTokenParsingException) {
                                dispatchNativeGoogleAuthResult(
                                    JSONObject().apply {
                                        put("ok", false)
                                        put("cancelled", false)
                                        put("fallbackToChrome", true)
                                        put("code", "auth/invalid-credential")
                                        put("error", parseErr.message ?: "Failed to parse Google ID token.")
                                    }.toString()
                                )
                            }
                        } else {
                            dispatchNativeGoogleAuthResult(
                                JSONObject().apply {
                                    put("ok", false)
                                    put("cancelled", false)
                                    put("fallbackToChrome", true)
                                    put("code", "auth/invalid-credential")
                                    put("error", "Unexpected credential type returned by Google account picker.")
                                }.toString()
                            )
                        }
                    }

                    override fun onError(e: GetCredentialException) {
                        if (e is GetCredentialCancellationException) {
                            dispatchNativeGoogleAuthResult(
                                JSONObject().apply {
                                    put("ok", false)
                                    put("cancelled", true)
                                    put("code", "auth/popup-closed-by-user")
                                    put("error", "Google Sign-In was cancelled before selecting an account.")
                                }.toString()
                            )
                            return
                        }
                        if (e is GetCredentialInterruptedException) {
                            dispatchNativeGoogleAuthResult(
                                JSONObject().apply {
                                    put("ok", false)
                                    put("cancelled", true)
                                    put("code", "auth/cancelled-popup-request")
                                    put("error", e.message ?: "Google Sign-In was interrupted. Please try again.")
                                }.toString()
                            )
                            return
                        }
                        if (useExplicitSignInOption && e is NoCredentialException) {
                            launchCredentialManagerSignIn(
                                activity = activity,
                                webClientId = webClientId,
                                useExplicitSignInOption = false
                            )
                            return
                        }
                        dispatchNativeGoogleAuthResult(
                            JSONObject().apply {
                                put("ok", false)
                                put("cancelled", false)
                                put("fallbackToChrome", true)
                                put("code", "native/credential-unavailable")
                                put("error", e.message ?: e.type)
                            }.toString()
                        )
                    }
                }
            )
        } catch (err: Exception) {
            dispatchNativeGoogleAuthResult(
                JSONObject().apply {
                    put("ok", false)
                    put("cancelled", false)
                    put("fallbackToChrome", true)
                    put("code", "native/credential-exception")
                    put("error", err.message ?: "Unable to launch Android Google account picker.")
                }.toString()
            )
        }
    }

    @JavascriptInterface
    fun openExternalAuthUrl(url: String): String {
        return try {
            val clean = url.trim()
            val parsed = Uri.parse(clean)
            if (parsed.scheme?.lowercase() != "https" || parsed.host.isNullOrBlank()) {
                return JSONObject().apply {
                    put("ok", false)
                    put("error", "Auth URL must be a valid HTTPS link.")
                }.toString()
            }
            val pm = context.packageManager
            val chromeIntent = Intent(Intent.ACTION_VIEW, parsed).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                setPackage("com.android.chrome")
            }
            if (chromeIntent.resolveActivity(pm) != null) {
                context.startActivity(chromeIntent)
                return JSONObject().apply { put("ok", true) }.toString()
            }
            val defaultIntent = Intent(Intent.ACTION_VIEW, parsed).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (defaultIntent.resolveActivity(pm) != null) {
                context.startActivity(defaultIntent)
                return JSONObject().apply { put("ok", true) }.toString()
            }
            JSONObject().apply {
                put("ok", false)
                put("error", "No browser app found to open Google Sign-In.")
            }.toString()
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("error", e.message ?: "Unable to open external browser.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun scheduleVoiceAlarm(payloadJson: String) {
        try {
            val data = JSONObject(payloadJson)
            val id = data.optString("id", "alarm")
            val title = data.optString("title", "AI Memory Pass")
            val spokenMessage = data.optString("spokenMessage", title)
            val timeHHMM = data.optString("timeHHMM", "12:00")
            val enabled = data.optBoolean("enabled", true)

            val parts = timeHHMM.split(":")
            val hour = parts.getOrNull(0)?.toIntOrNull() ?: 12
            val minute = parts.getOrNull(1)?.toIntOrNull() ?: 0

            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val intent = Intent(context, MemoryPassAlarmReceiver::class.java).apply {
                putExtra("title", title)
                putExtra("spokenMessage", spokenMessage)
            }
            val pi = PendingIntent.getBroadcast(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            if (!enabled) {
                alarmManager.cancel(pi)
                return
            }

            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, hour)
                set(Calendar.MINUTE, minute)
                set(Calendar.SECOND, 0)
                if (timeInMillis <= System.currentTimeMillis()) {
                    add(Calendar.DAY_OF_YEAR, 1)
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    cal.timeInMillis,
                    pi
                )
            } else {
                alarmManager.setExact(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pi)
            }
        } catch (_: Exception) {
        }
    }

    private fun isPackageInstalled(packageName: String): Boolean {
        if (packageName.isBlank()) return false
        return try {
            @Suppress("DEPRECATION")
            context.packageManager.getPackageInfo(packageName, 0)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun tryStartActivitySafely(intent: Intent): Boolean {
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openUrlInChromeOrBrowser(rawUrl: String): String? {
        val cleanUrl = rawUrl.trim().ifBlank { "https://www.google.com" }
        val parsedUri = Uri.parse(cleanUrl)
        val browserCandidates = listOf(
            "com.android.chrome",
            "com.chrome.beta",
            "com.sec.android.app.sbrowser",
            "com.vivo.browser",
            "com.heytap.browser",
            "com.mi.globalbrowser",
            "org.mozilla.firefox",
            "com.microsoft.emmx",
            "com.opera.browser"
        )

        for (browserPkg in browserCandidates) {
            if (!isPackageInstalled(browserPkg)) continue
            val browserIntent = Intent(Intent.ACTION_VIEW, parsedUri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                setPackage(browserPkg)
            }
            if (tryStartActivitySafely(browserIntent)) {
                return browserPkg
            }
        }

        val defaultBrowserIntent = Intent(Intent.ACTION_VIEW, parsedUri).apply {
            addCategory(Intent.CATEGORY_BROWSABLE)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return if (tryStartActivitySafely(defaultBrowserIntent)) {
            "com.android.chrome"
        } else {
            null
        }
    }

    @JavascriptInterface
    fun executeAction(payloadJson: String): String {
        return try {
            val data = JSONObject(payloadJson)
            val actionId = data.optString("actionId", "act_${System.currentTimeMillis()}")
            val appName = data.optString("app", "")
            val packageName = data.optString("packageName", "")
            val nativeUriScheme = data.optString("nativeUriScheme", "")
            val uriScheme = data.optString("uriScheme", "")
            val webFallbackUrl = data.optString("webFallbackUrl", "")
            val payload = data.optString("payload", "")
            val autoSubmit = data.optBoolean("autoSubmit", true)
            val stopBeforePayment = data.optBoolean("stopBeforePayment", false)
            val shouldScrollFirst = data.optBoolean("shouldScrollFirst", false)
            val returnResult = data.optBoolean("returnResultToApp", false)
            val actionType = data.optString("actionType", "")
            val voiceLanguage = data.optString("voiceLanguage", "hinglish").ifBlank { "hinglish" }
            MemoryPassAccessibilityService.preferredVoiceLang = voiceLanguage

            val buttonCandidates = mutableListOf<String>()
            val btnArray = data.optJSONArray("buttonCandidates") ?: JSONArray()
            for (i in 0 until btnArray.length()) {
                val label = btnArray.optString(i).trim()
                if (label.isNotBlank()) buttonCandidates.add(label)
            }
            if (buttonCandidates.isEmpty()) {
                buttonCandidates.addAll(listOf("Send", "Build", "Generate", "Submit", "Post", "Create", "Ask"))
            }

            if (payload.isNotBlank()) {
                copyToClipboard(payload)
            }

            val pm = context.packageManager
            val searchFallbackQuery = listOf(appName, payload).filter { it.isNotBlank() }.joinToString(" ").trim()
            val resolvedWebUrl = webFallbackUrl.trim().ifBlank {
                if (searchFallbackQuery.isNotBlank()) {
                    "https://www.google.com/search?q=${Uri.encode(searchFallbackQuery)}"
                } else {
                    "https://www.google.com"
                }
            }

            val isChromeTarget =
                packageName == "com.android.chrome" ||
                    appName.equals("Chrome", ignoreCase = true) ||
                    appName.equals("Lovable", ignoreCase = true)
            val appInstalled =
                !isChromeTarget &&
                    packageName.isNotBlank() &&
                    isPackageInstalled(packageName)

            // 3-Layer API-Free Dispatch Cascade:
            // 1) If target app IS installed: try native deep-link URI -> LAUNCHER activity -> web fallback
            // 2) If target app is NOT installed (or is Chrome/Lovable): directly open webFallbackUrl in Google Chrome
            var launched = false
            var openedInChrome = false
            var effectiveBrowserPkg = ""

            if (appInstalled) {
                val candidateUris = listOf(nativeUriScheme, uriScheme)
                    .map { it.trim() }
                    .filter { it.isNotBlank() }
                    .distinct()

                for (candidate in candidateUris) {
                    val parsedCandidate = Uri.parse(candidate)
                    val scopedIntent = Intent(Intent.ACTION_VIEW, parsedCandidate).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        setPackage(packageName)
                    }
                    if (scopedIntent.resolveActivity(pm) != null && tryStartActivitySafely(scopedIntent)) {
                        launched = true
                        break
                    }
                    val schemeLower = parsedCandidate.scheme?.lowercase().orEmpty()
                    if (schemeLower in setOf("upi", "tez", "phonepe", "paytmmp", "credpay", "bhim", "whatsapp", "mailto", "geo")) {
                        val genericSchemeIntent = Intent(Intent.ACTION_VIEW, parsedCandidate).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        if (genericSchemeIntent.resolveActivity(pm) != null && tryStartActivitySafely(genericSchemeIntent)) {
                            launched = true
                            break
                        }
                    }
                }

                if (!launched) {
                    val launchIntent = pm.getLaunchIntentForPackage(packageName)?.apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (launchIntent != null && tryStartActivitySafely(launchIntent)) {
                        launched = true
                    }
                }

                if (!launched) {
                    val launcherQueryIntent = Intent(Intent.ACTION_MAIN).apply {
                        addCategory(Intent.CATEGORY_LAUNCHER)
                        setPackage(packageName)
                    }
                    @Suppress("DEPRECATION")
                    val resolvedList = pm.queryIntentActivities(launcherQueryIntent, 0)
                    val activityInfo = resolvedList.firstOrNull()?.activityInfo
                    if (activityInfo != null) {
                        val explicitLaunch = Intent(Intent.ACTION_MAIN).apply {
                            addCategory(Intent.CATEGORY_LAUNCHER)
                            setClassName(activityInfo.packageName, activityInfo.name)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        if (tryStartActivitySafely(explicitLaunch)) {
                            launched = true
                        }
                    }
                }
            }

            if (!launched) {
                val browserUsed = openUrlInChromeOrBrowser(resolvedWebUrl)
                if (browserUsed != null) {
                    launched = true
                    openedInChrome = !isChromeTarget
                    effectiveBrowserPkg = browserUsed
                }
            }

            if (!launched) {
                return JSONObject().apply {
                    put("ok", false)
                    put("error", "$appName ($packageName) could not be launched and no browser was found to open $resolvedWebUrl.")
                }.toString()
            }

            val workflowTargetPackage = if (effectiveBrowserPkg.isNotBlank()) {
                effectiveBrowserPkg
            } else {
                packageName
            }
            val workflowActionType = if (openedInChrome && !isChromeTarget) {
                // Avoid overwriting Chrome's address bar when falling back to a website
                "open_and_voice_assist"
            } else {
                actionType
            }

            val service = MemoryPassAccessibilityService.instance
            if (service != null) {
                service.startWorkflow(
                    AutonomousWorkflow(
                        actionId = actionId,
                        appName = if (openedInChrome) "$appName (Chrome)" else appName.ifBlank { packageName },
                        targetPackage = workflowTargetPackage,
                        payloadText = if (openedInChrome && !isChromeTarget) "" else payload,
                        autoSubmit = if (openedInChrome && !isChromeTarget) false else autoSubmit,
                        stopBeforePayment = stopBeforePayment,
                        shouldScrollFirst = shouldScrollFirst,
                        buttonCandidates = buttonCandidates,
                        returnResultToApp = returnResult,
                        hostPackage = context.packageName,
                        voiceLanguage = voiceLanguage,
                        actionType = workflowActionType
                    )
                )
            }

            JSONObject().apply {
                put("ok", true)
                put("packageName", workflowTargetPackage)
                put("openedInChrome", openedInChrome)
                put("launchedUrl", if (openedInChrome || isChromeTarget) resolvedWebUrl else nativeUriScheme.ifBlank { resolvedWebUrl })
                put("accessibilityActive", service != null)
            }.toString()
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("error", e.message ?: "Native bridge execution failed")
            }.toString()
        }
    }
}
