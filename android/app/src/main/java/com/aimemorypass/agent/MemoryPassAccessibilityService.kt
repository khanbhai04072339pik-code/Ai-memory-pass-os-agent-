package com.aimemorypass.agent

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.Gravity
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.URL
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

data class AutonomousWorkflow(
    val actionId: String,
    val appName: String,
    val targetPackage: String,
    val payloadText: String,
    val autoSubmit: Boolean,
    val stopBeforePayment: Boolean,
    val shouldScrollFirst: Boolean,
    val buttonCandidates: List<String>,
    val returnResultToApp: Boolean,
    val hostPackage: String,
    val voiceLanguage: String = "hinglish",
    val actionType: String = ""
)

private data class CapturedScreenNode(
    val index: Int,
    val node: AccessibilityNodeInfo,
    val bounds: Rect,
    val clsShort: String,
    val text: String,
    val desc: String,
    val hint: String,
    val clickable: Boolean,
    val editable: Boolean,
    val scrollable: Boolean
)

class MemoryPassAccessibilityService : AccessibilityService(), TextToSpeech.OnInitListener {

    companion object {
        @Volatile
        var instance: MemoryPassAccessibilityService? = null

        @Volatile
        var backendBaseUrl: String = ""

        @Volatile
        var authToken: String = ""

        @Volatile
        var preferredVoiceLang: String = "hinglish"

        fun updateSessionConfig(backendUrl: String, token: String, voiceLang: String) {
            val cleanUrl = backendUrl.trim().trimEnd('/')
            if (cleanUrl.startsWith("https://")) {
                backendBaseUrl = cleanUrl
            }
            if (token.isNotBlank()) {
                authToken = token.trim()
            }
            if (voiceLang.isNotBlank()) {
                preferredVoiceLang = voiceLang.trim()
            }
        }

        private val UPDATE_KEYWORDS = listOf(
            "update available",
            "update required",
            "needs an update",
            "install update",
            "update app",
            "new version available",
            "update from google play"
        )

        private val PAYMENT_STOP_KEYWORDS = listOf(
            "proceed to pay",
            "place order",
            "pay now",
            "confirm booking",
            "complete payment",
            "book ride",
            "confirm order",
            "upi pin",
            "enter pin",
            "pay ₹",
            "make payment",
            "confirm & pay",
            "checkout",
            "buy now",
            "netbanking",
            "enter cvv",
            "card number"
        )

        private val PAYMENT_PACKAGES = setOf(
            "com.phonepe.app",
            "com.google.android.apps.nbu.paisa.user",
            "net.one97.paytm",
            "in.org.npci.upiapp",
            "com.dreamplug.androidapp"
        )
    }

    private enum class Stage {
        IDLE,
        WAIT_FOR_FOREGROUND_GREETING,
        WAIT_AND_CLICK_MEDIA_RESULT,
        WAIT_AND_SCROLL,
        WAIT_AND_INJECT,
        WAIT_AND_CLICK_SUBMIT,
        WAIT_AND_CAPTURE_RESULT
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val networkExecutor = Executors.newSingleThreadExecutor()

    private var activeWorkflow: AutonomousWorkflow? = null
    private var currentExternalAppName: String = ""
    private var currentExternalPackage: String = ""
    private var stage: Stage = Stage.IDLE
    private var attemptCount = 0

    // Native OS-level Text-to-Speech (continues speaking across all 58+ apps)
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeech: Triple<String, String, (() -> Unit)?>? = null
    private val utteranceCallbacks = ConcurrentHashMap<String, () -> Unit>()
    private var pendingFallbackRunnable: Runnable? = null

    @Volatile
    var isVoiceMuted: Boolean = false

    @Volatile
    var isListeningInApp: Boolean = false

    @Volatile
    private var isExecutingCommand: Boolean = false

    @Volatile
    private var blankSpeechRetryCount: Int = 0

    private var speechRecognizer: SpeechRecognizer? = null

    // Compact Floating Accessibility HUD Overlay with Interactive Mic Pill
    private var windowManager: WindowManager? = null
    private var hudView: LinearLayout? = null
    private var hudStatusText: TextView? = null
    private var hudMicBtn: TextView? = null
    private var hudMuteBtn: TextView? = null

    private val pollRunnable = object : Runnable {
        override fun run() {
            val wf = activeWorkflow ?: return
            attemptCount++

            if (stage == Stage.WAIT_FOR_FOREGROUND_GREETING) {
                val targetFocused = isTargetPackageInForeground(wf)
                if (targetFocused || attemptCount >= 5) {
                    currentExternalAppName = wf.appName
                    currentExternalPackage = wf.targetPackage
                    val prompt = buildOpenPrompt(wf.appName, wf.voiceLanguage)
                    updateHudStatus("${wf.appName} · Speak now")
                    AndroidOSBridge.emitEventToWeb(
                        wf.actionId,
                        "completed",
                        prompt,
                        null
                    )
                    resetWorkflowKeepSession()
                    speakNative(prompt, wf.voiceLanguage, true) {
                        if (!isVoiceMuted) {
                            startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                        }
                    }
                    return
                }
                mainHandler.postDelayed(this, 450)
                return
            }

            // Guardrail: Check for unexpected App Update prompts or UI Layout Drift
            val updatePhrase = detectAppUpdatePrompt(wf)
            if (updatePhrase != null) {
                val promptMsg =
                    "Sir, ${wf.appName} mein update prompt aa gaya hai. Kya main update karun ya aap handle karenge?"
                speakNative(promptMsg, wf.voiceLanguage, true)
                updateHudStatus("Update Prompt · ${wf.appName}")
                AndroidOSBridge.emitEventToWeb(
                    wf.actionId,
                    "ui_drift_or_update",
                    promptMsg,
                    updatePhrase
                )
                relaunchHostApp(wf.hostPackage)
                resetWorkflowKeepSession()
                return
            }

            if (attemptCount == 12 && (stage == Stage.WAIT_AND_INJECT || stage == Stage.WAIT_AND_CLICK_SUBMIT)) {
                val targetFocused = isTargetPackageInForeground(wf)
                if (targetFocused) {
                    val driftMsg = when (wf.voiceLanguage.lowercase()) {
                        "hi-in" -> "मैं यह नहीं कर पा रहा हूँ — कारण: ${wf.appName} में टाइप करने का बॉक्स या बटन अभी स्क्रीन पर नहीं मिला। आप बोलकर बताएं स्क्रीन पर क्या करना है?"
                        "en-in", "en-us", "en" -> "I cannot complete the input inside ${wf.appName} yet — Reason: the text box or submit button was not found on this screen. Tell me what to tap or search next."
                        else -> "Main yeh nahi kar pa raha hoon — Kaaran: ${wf.appName} mein input box ya button abhi screen par nahi mila. Boliye ab screen par kya karun?"
                    }
                    updateHudStatus("${wf.appName} · Speak now")
                    AndroidOSBridge.emitEventToWeb(
                        wf.actionId,
                        "completed",
                        driftMsg,
                        null
                    )
                    resetWorkflowKeepSession()
                    speakNative(driftMsg, wf.voiceLanguage, true) {
                        if (!isVoiceMuted) {
                            startInAppVoiceListening(wf.appName, wf.targetPackage)
                        }
                    }
                    return
                }
            }

            if (attemptCount > 35) {
                val openMsg = when (wf.voiceLanguage.lowercase()) {
                    "hi-in" -> "मैं यह नहीं कर पा रहा हूँ — कारण: ${wf.appName} की स्क्रीन समय पर लोड या कंट्रोल नहीं हो सकी। आप बोलकर बताएं अब क्या करूँ?"
                    "en-in", "en-us", "en" -> "I could not finish automating ${wf.appName} in time — Reason: the target screen did not become ready. Tell me what to do next."
                    else -> "Main yeh nahi kar pa raha hoon — Kaaran: ${wf.appName} screen samay par ready nahi hui. Boliye ab kya karun?"
                }
                updateHudStatus("${wf.appName} · Speak now")
                AndroidOSBridge.emitEventToWeb(
                    wf.actionId,
                    "timeout",
                    openMsg,
                    null
                )
                resetWorkflowKeepSession()
                speakNative(openMsg, wf.voiceLanguage, true) {
                    if (!isVoiceMuted) {
                        startInAppVoiceListening(wf.appName, wf.targetPackage)
                    }
                }
                return
            }

            when (stage) {
                Stage.WAIT_FOR_FOREGROUND_GREETING -> Unit

                Stage.WAIT_AND_CLICK_MEDIA_RESULT -> {
                    val targetFocused = isTargetPackageInForeground(wf)
                    if (targetFocused || attemptCount >= 3) {
                        val clickedMedia = clickFirstPlayableMediaResult(wf.targetPackage)
                        if (clickedMedia) {
                            currentExternalAppName = wf.appName
                            currentExternalPackage = wf.targetPackage
                            val queryLabel = wf.payloadText.take(40)
                            val playedMsg = when (wf.voiceLanguage.lowercase()) {
                                "hi-in" -> "सर, ${wf.appName} पर $queryLabel चालू कर दिया है। आगे बढ़ना हो तो बोलिए।"
                                "en-in", "en-us", "en" -> "Sir, started $queryLabel on ${wf.appName}. Say 'age badho' or tell me what to do next."
                                else -> "Sir, ${wf.appName} par $queryLabel chalu kar diya hai. Aage badhna ho ya doosra episode lagana ho to boliye."
                            }
                            updateHudStatus("${wf.appName} · Playing")
                            AndroidOSBridge.emitEventToWeb(
                                wf.actionId,
                                "completed",
                                playedMsg,
                                null
                            )
                            resetWorkflowKeepSession()
                            speakNative(playedMsg, wf.voiceLanguage, false) {
                                if (!isVoiceMuted) {
                                    startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                                }
                            }
                            return
                        }
                    }
                    if (attemptCount >= 7) {
                        currentExternalAppName = wf.appName
                        currentExternalPackage = wf.targetPackage
                        val askMsg = "Sir, ${wf.appName} search results khul gaye hain. Boliye kaunsa episode ya video chalu karun?"
                        updateHudStatus("${wf.appName} · Speak now")
                        AndroidOSBridge.emitEventToWeb(
                            wf.actionId,
                            "completed",
                            askMsg,
                            null
                        )
                        resetWorkflowKeepSession()
                        speakNative(askMsg, wf.voiceLanguage, true) {
                            if (!isVoiceMuted) {
                                startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                            }
                        }
                        return
                    }
                    mainHandler.postDelayed(this, 550)
                }

                Stage.WAIT_AND_SCROLL -> {
                    val scrolled = tryScrollActiveWindow(wf)
                    if (scrolled) {
                        updateHudStatus("Scrolling ${wf.appName}…")
                        speakNative("मैं ${wf.appName} में स्क्रॉल कर रहा हूँ।", wf.voiceLanguage, false)
                        AndroidOSBridge.emitEventToWeb(
                            wf.actionId,
                            "scrolled",
                            "मैं ${wf.appName} में स्क्रॉल कर रहा हूँ…",
                            null
                        )
                    }
                    stage = if (wf.payloadText.isNotBlank()) {
                        Stage.WAIT_AND_INJECT
                    } else if (wf.autoSubmit && wf.buttonCandidates.isNotEmpty()) {
                        Stage.WAIT_AND_CLICK_SUBMIT
                    } else {
                        Stage.WAIT_FOR_FOREGROUND_GREETING
                    }
                    attemptCount = 0
                    mainHandler.postDelayed(this, 600)
                }

                Stage.WAIT_AND_INJECT -> {
                    val injected = tryInjectTextIntoActiveWindow(wf)
                    if (injected) {
                        updateHudStatus("Typing in ${wf.appName}…")
                        speakNative("Ok kar raha hoon, ${wf.appName} mein type kar diya.", wf.voiceLanguage, false)
                        AndroidOSBridge.emitEventToWeb(
                            wf.actionId,
                            "text_injected",
                            "Finding input inside ${wf.appName}, typing...",
                            null
                        )
                        if (wf.autoSubmit && wf.buttonCandidates.isNotEmpty()) {
                            stage = Stage.WAIT_AND_CLICK_SUBMIT
                            attemptCount = 0
                            mainHandler.postDelayed(this, 600)
                        } else {
                            completeOrCapture(wf)
                        }
                        return
                    }
                    mainHandler.postDelayed(this, 400)
                }

                Stage.WAIT_AND_CLICK_SUBMIT -> {
                    if (wf.stopBeforePayment && detectPaymentCheckoutScreen(wf)) {
                        val checkoutMsg =
                            "Sir, ${wf.appName} mein checkout screen par pahunch gaye hain. Payment aap khud handle karein — main yahin ruk gaya hoon."
                        speakNative(checkoutMsg, wf.voiceLanguage, true)
                        updateHudStatus("Payment Guard · ${wf.appName}")
                        AndroidOSBridge.emitEventToWeb(
                            wf.actionId,
                            "checkout_ready",
                            checkoutMsg,
                            extractMeaningfulScreenText()
                        )
                        resetWorkflowKeepSession()
                        return
                    }

                    val clicked = tryClickCandidateButton(wf)
                    if (clicked) {
                        updateHudStatus("Tapped in ${wf.appName}")
                        AndroidOSBridge.emitEventToWeb(
                            wf.actionId,
                            "submitted",
                            "Clicking button inside ${wf.appName}...",
                            null
                        )
                        if (wf.returnResultToApp) {
                            stage = Stage.WAIT_AND_CAPTURE_RESULT
                            attemptCount = 0
                            mainHandler.postDelayed(this, 3200)
                        } else {
                            val nextAsk = "Ok sir, ${wf.appName} mein step poora kar diya. Ab aage kya karun?"
                            AndroidOSBridge.emitEventToWeb(
                                wf.actionId,
                                "completed",
                                "Completed action inside ${wf.appName}.",
                                null
                            )
                            resetWorkflowKeepSession()
                            speakNative(nextAsk, wf.voiceLanguage, false) {
                                if (!isVoiceMuted) {
                                    startInAppVoiceListening(wf.appName, wf.targetPackage)
                                }
                            }
                        }
                        return
                    }
                    mainHandler.postDelayed(this, 450)
                }

                Stage.WAIT_AND_CAPTURE_RESULT -> {
                    val captured = extractMeaningfulScreenText()
                    if (captured.isNotBlank() || attemptCount > 8) {
                        speakNative("${wf.appName} se result mil gaya hai.", wf.voiceLanguage, true)
                        updateHudStatus("Captured · ${wf.appName}")
                        AndroidOSBridge.emitEventToWeb(
                            wf.actionId,
                            "result_captured",
                            "Returned result from ${wf.appName} to AI Memory Pass.",
                            captured.ifBlank { "Task submitted inside ${wf.appName}." }
                        )
                        relaunchHostApp(wf.hostPackage)
                        resetWorkflowKeepSession()
                        return
                    }
                    mainHandler.postDelayed(this, 900)
                }

                Stage.IDLE -> Unit
            }
        }
    }

    private fun buildOpenPrompt(appName: String, lang: String): String {
        val cleanName = appName.ifBlank { "app" }
        return when (lang.lowercase()) {
            "hi-in" -> "सर, आपका $cleanName खोल दिया है। अब क्या करूँ?"
            "en-in", "en-us", "en" -> "Sir, I've opened $cleanName for you. What should I do now?"
            else -> "Sir, aapka $cleanName khol diya hai. Ab kya karun?"
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) = Unit
                override fun onDone(utteranceId: String?) {
                    triggerUtteranceCallback(utteranceId)
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    triggerUtteranceCallback(utteranceId)
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    triggerUtteranceCallback(utteranceId)
                }
            })
            pendingSpeech?.let { (txt, lang, cb) ->
                pendingSpeech = null
                speakNative(txt, lang, true, cb)
            }
        }
    }

    private fun triggerUtteranceCallback(utteranceId: String?) {
        if (utteranceId == null) return
        val cb = utteranceCallbacks.remove(utteranceId) ?: return
        mainHandler.post {
            pendingFallbackRunnable?.let { mainHandler.removeCallbacks(it) }
            pendingFallbackRunnable = null
            cb()
        }
    }

    fun speakNative(
        text: String,
        lang: String = preferredVoiceLang,
        flush: Boolean = true,
        onDone: (() -> Unit)? = null
    ) {
        if (text.isBlank()) {
            if (onDone != null) mainHandler.post { onDone() }
            return
        }
        if (isVoiceMuted) {
            if (onDone != null) mainHandler.post { onDone() }
            return
        }
        mainHandler.post {
            if (tts == null) {
                tts = TextToSpeech(applicationContext, this)
            }
            if (!ttsReady) {
                pendingSpeech = Triple(text, lang, onDone)
                return@post
            }
            try {
                val targetLocale = when (lang.lowercase()) {
                    "en-in", "en-us", "en" -> Locale("en", "IN")
                    else -> Locale("hi", "IN")
                }
                val res = tts?.setLanguage(targetLocale)
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts?.language = Locale("en", "IN")
                }
                tts?.setSpeechRate(1.04f)
                val queueMode = if (flush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                val utteranceId = "amp_${System.currentTimeMillis()}"

                if (onDone != null) {
                    utteranceCallbacks[utteranceId] = onDone
                    pendingFallbackRunnable?.let { mainHandler.removeCallbacks(it) }
                    val approxDurationMs = (text.length * 78L).coerceIn(2200L, 9500L)
                    val fallback = Runnable {
                        val cb = utteranceCallbacks.remove(utteranceId)
                        cb?.invoke()
                    }
                    pendingFallbackRunnable = fallback
                    mainHandler.postDelayed(fallback, approxDurationMs)
                }

                tts?.speak(text.take(500), queueMode, null, utteranceId)
            } catch (_: Exception) {
                if (onDone != null) onDone()
            }
        }
    }

    fun stopNativeSpeech() {
        utteranceCallbacks.clear()
        mainHandler.post {
            pendingFallbackRunnable?.let { mainHandler.removeCallbacks(it) }
            pendingFallbackRunnable = null
            try {
                tts?.stop()
            } catch (_: Exception) {
            }
        }
    }

    fun showFloatingHud(statusLabel: String) {
        mainHandler.post {
            try {
                if (windowManager == null) {
                    windowManager = getSystemService(Context.WINDOW_SERVICE) as? WindowManager
                }
                val wm = windowManager ?: return@post

                if (hudView != null) {
                    hudStatusText?.text = statusLabel
                    refreshHudMicUi()
                    return@post
                }

                val container = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    val padH = (12 * resources.displayMetrics.density).toInt()
                    val padV = (7 * resources.displayMetrics.density).toInt()
                    setPadding(padH, padV, padH, padV)
                    background = GradientDrawable().apply {
                        setColor(Color.parseColor("#EB111318"))
                        cornerRadius = 48 * resources.displayMetrics.density
                        setStroke((1 * resources.displayMetrics.density).toInt(), Color.parseColor("#44FFFFFF"))
                    }
                }

                val statusTv = TextView(this).apply {
                    text = statusLabel
                    setTextColor(Color.parseColor("#ECECEC"))
                    textSize = 12f
                    maxLines = 1
                }

                val micTv = TextView(this).apply {
                    text = "  🎙️"
                    setTextColor(Color.parseColor("#10B981"))
                    textSize = 14f
                    setOnClickListener {
                        if (isListeningInApp) {
                            stopInAppVoiceListening()
                            updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Tap 🎙️")
                        } else {
                            isVoiceMuted = false
                            hudMuteBtn?.text = "  🔊"
                            val activeCtx = resolveForegroundAppLabel()
                            startInAppVoiceListening(
                                activeCtx.first,
                                activeCtx.second
                            )
                        }
                    }
                }

                val muteTv = TextView(this).apply {
                    text = if (isVoiceMuted) "  🔇" else "  🔊"
                    setTextColor(Color.parseColor("#F59E0B"))
                    textSize = 13f
                    setOnClickListener {
                        isVoiceMuted = !isVoiceMuted
                        if (isVoiceMuted) {
                            stopNativeSpeech()
                            stopInAppVoiceListening()
                        }
                        text = if (isVoiceMuted) "  🔇" else "  🔊"
                    }
                }

                val closeTv = TextView(this).apply {
                    text = "  ✕"
                    setTextColor(Color.parseColor("#9CA3AF"))
                    textSize = 13f
                    setOnClickListener {
                        stopNativeSpeech()
                        stopInAppVoiceListening()
                        resetWorkflow()
                        hideFloatingHud()
                    }
                }

                container.addView(statusTv)
                container.addView(micTv)
                container.addView(muteTv)
                container.addView(closeTv)

                val params = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
                ).apply {
                    gravity = Gravity.TOP or Gravity.END
                    x = (14 * resources.displayMetrics.density).toInt()
                    y = (42 * resources.displayMetrics.density).toInt()
                }

                wm.addView(container, params)
                hudView = container
                hudStatusText = statusTv
                hudMicBtn = micTv
                hudMuteBtn = muteTv
                refreshHudMicUi()
            } catch (_: Exception) {
            }
        }
    }

    private fun refreshHudMicUi() {
        mainHandler.post {
            hudMicBtn?.text = if (isListeningInApp) "  🔴" else "  🎙️"
        }
    }

    private fun updateHudStatus(statusLabel: String) {
        mainHandler.post {
            if (hudView != null) {
                hudStatusText?.text = statusLabel
            }
        }
    }

    fun hideFloatingHud() {
        mainHandler.post {
            try {
                hudView?.let { windowManager?.removeView(it) }
            } catch (_: Exception) {
            } finally {
                hudView = null
                hudStatusText = null
                hudMicBtn = null
                hudMuteBtn = null
            }
        }
    }

    private fun resolveForegroundAppLabel(): Pair<String, String> {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg.isBlank() || pkg == packageName || pkg == "com.android.systemui") continue
            val knownName = if (pkg == currentExternalPackage && currentExternalAppName.isNotBlank()) {
                currentExternalAppName
            } else {
                pkg.substringAfterLast('.').replaceFirstChar { it.uppercase() }
            }
            return knownName to pkg
        }
        return (currentExternalAppName.ifBlank { "App" }) to currentExternalPackage
    }

    private fun stopInAppVoiceListening() {
        isListeningInApp = false
        refreshHudMicUi()
        mainHandler.post {
            try {
                speechRecognizer?.cancel()
                speechRecognizer?.destroy()
            } catch (_: Exception) {
            } finally {
                speechRecognizer = null
            }
        }
    }

    fun startInAppVoiceListening(appName: String, targetPackage: String) {
        if (isVoiceMuted || isExecutingCommand) return
        if (appName.isNotBlank()) currentExternalAppName = appName
        if (targetPackage.isNotBlank()) currentExternalPackage = targetPackage

        val hasAudioPerm = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasAudioPerm) {
            val label = currentExternalAppName.ifBlank { "App" }
            updateHudStatus("$label · Allow Mic")
            speakNative("Sir, mic permission ON karni hogi taaki main $label mein aapki baat sun sakoon.", preferredVoiceLang, true)
            return
        }

        mainHandler.post {
            if (!SpeechRecognizer.isRecognitionAvailable(applicationContext)) {
                updateHudStatus("${currentExternalAppName.ifBlank { "App" }} · Voice unavailable")
                return@post
            }
            stopNativeSpeech()
            stopInAppVoiceListening()

            try {
                val recognizer = SpeechRecognizer.createSpeechRecognizer(applicationContext)
                speechRecognizer = recognizer
                isListeningInApp = true
                refreshHudMicUi()
                updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Listening…")

                recognizer.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Listening…")
                    }

                    override fun onBeginningOfSpeech() {
                        updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Sun raha hoon…")
                    }

                    override fun onRmsChanged(rmsdB: Float) = Unit
                    override fun onBufferReceived(buffer: ByteArray?) = Unit

                    override fun onEndOfSpeech() {
                        updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Working…")
                    }

                    override fun onError(error: Int) {
                        isListeningInApp = false
                        refreshHudMicUi()
                        try {
                            recognizer.destroy()
                        } catch (_: Exception) {
                        }
                        if (speechRecognizer === recognizer) {
                            speechRecognizer = null
                        }
                        val activeLabel = currentExternalAppName.ifBlank { "Agent" }
                        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                            updateHudStatus("$activeLabel · Allow Mic")
                            speakNative(
                                "मैं आपकी आवाज़ नहीं सुन पा रहा हूँ — कारण: माइक परमिशन बंद है। कृपया Microphone Permission चालू करें।",
                                preferredVoiceLang,
                                true
                            )
                            return
                        }
                        val isSilence =
                            error == SpeechRecognizer.ERROR_NO_MATCH ||
                                error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        if (isSilence && blankSpeechRetryCount < 1 && !isVoiceMuted && !isExecutingCommand) {
                            blankSpeechRetryCount++
                            updateHudStatus("$activeLabel · Listening again…")
                            mainHandler.postDelayed({
                                if (!isVoiceMuted && !isExecutingCommand) {
                                    startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                                }
                            }, 350)
                            return
                        }
                        blankSpeechRetryCount = 0
                        updateHudStatus("$activeLabel · Tap 🎙️")
                    }

                    override fun onResults(results: Bundle?) {
                        isListeningInApp = false
                        refreshHudMicUi()
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val spoken = matches?.firstOrNull()?.trim() ?: ""
                        try {
                            recognizer.destroy()
                        } catch (_: Exception) {
                        }
                        if (speechRecognizer === recognizer) {
                            speechRecognizer = null
                        }
                        if (spoken.isBlank()) {
                            if (blankSpeechRetryCount < 1 && !isVoiceMuted && !isExecutingCommand) {
                                blankSpeechRetryCount++
                                mainHandler.postDelayed({
                                    if (!isVoiceMuted && !isExecutingCommand) {
                                        startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                                    }
                                }, 350)
                                return
                            }
                            blankSpeechRetryCount = 0
                            updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Tap 🎙️")
                            return
                        }
                        blankSpeechRetryCount = 0
                        handleSpokenInAppUtterance(spoken)
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val partial = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            ?.trim()
                        if (!partial.isNullOrBlank()) {
                            updateHudStatus("“${partial.take(22)}”")
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) = Unit
                })

                val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    )
                    val recLang = if (preferredVoiceLang.lowercase() == "hi-in") "hi-IN" else "en-IN"
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, recLang)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                }
                recognizer.startListening(recIntent)
            } catch (_: Exception) {
                isListeningInApp = false
                refreshHudMicUi()
                updateHudStatus("${currentExternalAppName.ifBlank { "Agent" }} · Tap 🎙️")
            }
        }
    }

    private fun handleSpokenInAppUtterance(spoken: String) {
        val lower = spoken.lowercase()
        val fgInfo = resolveForegroundAppLabel()
        val appLabel = fgInfo.first
        val fgPkg = fgInfo.second

        // 1. User stops/pauses voice assistance
        if (Regex("\\b(band karo|band kar|stop|ruko|bas|chup|mute|thank you|thanks|shukriya)\\b").containsMatchIn(lower)) {
            updateHudStatus("$appLabel · Tap 🎙️")
            speakNative("Theek hai sir, jab zaroorat ho mic par tap kar dena.", preferredVoiceLang, true)
            return
        }

        // 2. Return to AI Memory Pass
        if (Regex("(wapas|memory pass|exit|close this|ghar chalo)").containsMatchIn(lower)) {
            relaunchHostApp(packageName)
            hideFloatingHud()
            speakNative("AI Memory Pass par wapas aa gaye hain.", preferredVoiceLang, true)
            return
        }

        // 3. Hard Pre-Payment Stop Guard (User handles payments themselves)
        if (PAYMENT_PACKAGES.contains(fgPkg) &&
            Regex("(pin|upi|pay|bhej|send|transfer|paise)").containsMatchIn(lower)
        ) {
            updateHudStatus("Payment Guard · $appLabel")
            speakNative("Sir, payment aur UPI PIN aap khud handle karein. Security ke liye main payment nahi karunga.", preferredVoiceLang, true)
            return
        }
        if (PAYMENT_STOP_KEYWORDS.any { lower.contains(it) } ||
            Regex("\\b(payment|pay kar|pay karo|place order|confirm pay|upi pin)\\b").containsMatchIn(lower)
        ) {
            updateHudStatus("Payment Guard · $appLabel")
            speakNative("Sir, payment aap khud sambhal lijiye — main payment button par ruk gaya hoon.", preferredVoiceLang, true)
            return
        }

        // 4. Acknowledge immediately with "Ok, kar raha hoon..." and execute on active app screen!
        val quickAck = when (preferredVoiceLang.lowercase()) {
            "hi-in" -> "ठीक है सर, कर रहा हूँ।"
            "en-in", "en-us", "en" -> "Okay sir, doing that now."
            else -> "Ok, kar raha hoon."
        }
        updateHudStatus("$appLabel · Ok, kar raha hoon…")
        speakNative(quickAck, preferredVoiceLang, true)

        runAiScreenCommandRound(
            spokenCommand = spoken,
            appLabel = appLabel,
            activePackage = fgPkg,
            round = 1
        )
    }

    private fun runAiScreenCommandRound(
        spokenCommand: String,
        appLabel: String,
        activePackage: String,
        round: Int
    ) {
        isExecutingCommand = true
        mainHandler.post {
            val snapshot = captureActiveScreenSnapshot(activePackage)
            val nodesJson = JSONArray()
            for (n in snapshot) {
                nodesJson.put(
                    JSONObject().apply {
                        put("idx", n.index)
                        put("cls", n.clsShort)
                        if (n.text.isNotBlank()) put("text", n.text)
                        if (n.desc.isNotBlank()) put("desc", n.desc)
                        if (n.hint.isNotBlank()) put("hint", n.hint)
                        put("clickable", n.clickable)
                        put("editable", n.editable)
                        put("scrollable", n.scrollable)
                        put("cx", n.bounds.centerX())
                        put("cy", n.bounds.centerY())
                    }
                )
            }

            networkExecutor.execute {
                val plan = requestAiAccessibilityPlan(
                    command = spokenCommand,
                    appLabel = appLabel,
                    activePackage = activePackage,
                    nodesJson = nodesJson,
                    round = round
                ) ?: buildLocalFallbackPlan(spokenCommand, appLabel, snapshot)

                mainHandler.post {
                    executeAiScreenPlan(
                        plan = plan,
                        snapshot = snapshot,
                        spokenCommand = spokenCommand,
                        appLabel = appLabel,
                        activePackage = activePackage,
                        round = round
                    )
                }
            }
        }
    }

    private fun requestAiAccessibilityPlan(
        command: String,
        appLabel: String,
        activePackage: String,
        nodesJson: JSONArray,
        round: Int
    ): JSONObject? {
        val base = backendBaseUrl
        val token = authToken
        if (!base.startsWith("https://") || token.isBlank()) {
            return null
        }

        var conn: HttpsURLConnection? = null
        return try {
            val endpoint = URL("$base/api/accessibility-step")
            conn = (endpoint.openConnection() as HttpsURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 9000
                readTimeout = 12000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("Authorization", "Bearer $token")
            }

            val body = JSONObject().apply {
                put("command", command)
                put("activeAppName", appLabel)
                put("activePackage", activePackage)
                put("voiceLanguage", preferredVoiceLang)
                put("screenNodes", nodesJson)
                put("stepRound", round)
            }.toString()

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(body)
                writer.flush()
            }

            val status = conn.responseCode
            if (status !in 200..299) {
                return null
            }

            val responseText = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use {
                it.readText()
            }
            JSONObject(responseText)
        } catch (_: Exception) {
            null
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    private fun buildLocalFallbackPlan(
        command: String,
        appLabel: String,
        snapshot: List<CapturedScreenNode>
    ): JSONObject {
        val lower = command.lowercase()
        val actions = JSONArray()
        var doneSpeech = "Ho gaya sir, $appLabel mein step kar diya. Ab aage kya karun?"
        var listenAfter = true

        when {
            Regex("(neeche|niche|down|scroll down)").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "scroll_down"))
                doneSpeech = "Neeche scroll kar diya. Ab kya karun?"
            }
            Regex("(oopar|upar|scroll up)").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "scroll_up"))
                doneSpeech = "Oopar scroll kar diya. Ab kya karun?"
            }
            Regex("\\b(back|peeche jao|piche jao|go back)\\b").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "go_back"))
                doneSpeech = "Back kar diya. Ab kya karun?"
            }
            Regex("\\breel(s)?\\b").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "open_reels"))
                doneSpeech = "Instagram Reels khol di hai. Ab kya karun?"
            }
            Regex("(10\\s*sec|(aage|age)\\s*(badh|badha|badho|badhao|kar|karo)?|forward|skip)").containsMatchIn(lower) &&
                !Regex("(peeche|piche|back|rewind)").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "seek_forward_10s"))
                doneSpeech = "10 second aage badha diya."
            }
            Regex("(peeche|piche|rewind)").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "seek_backward_10s"))
                doneSpeech = "10 second peeche kar diya."
            }
            Regex("(chalu\\s*kar|chalao|play\\s*kar|episode|pehla\\s*video|first\\s*video|laga\\s*do)").containsMatchIn(lower) -> {
                actions.put(JSONObject().put("type", "play_first_media"))
                doneSpeech = "Ok sir, video chalu kar diya hai. Ab aage kya karun?"
            }
            Regex("\\b(search|likh|likho|type)\\b").containsMatchIn(lower) -> {
                val query = command
                    .replace(Regex("(?i)\\b(search|likh|likho|type|karo|kro|kar\\s*do|mein|me|par|pe)\\b"), " ")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                val editable = snapshot.firstOrNull { it.editable }
                if (editable != null && query.isNotBlank()) {
                    actions.put(
                        JSONObject()
                            .put("type", "type_text")
                            .put("nodeIndex", editable.index)
                            .put("text", query)
                            .put("submitAfter", true)
                    )
                    doneSpeech = "$query type karke search kar diya. Ab kya karun?"
                } else {
                    val searchIcon = snapshot.firstOrNull {
                        it.desc.lowercase().contains("search") || it.text.lowercase().contains("search")
                    }
                    if (searchIcon != null) {
                        actions.put(JSONObject().put("type", "click_node").put("nodeIndex", searchIcon.index))
                        return JSONObject()
                            .put("actions", actions)
                            .put("needsFollowUpScreen", true)
                            .put("listenAfter", true)
                            .put("doneSpeech", "Search khola hai.")
                    } else {
                        doneSpeech = "मैं यह नहीं कर पा रहा हूँ — कारण: $appLabel की स्क्रीन पर अभी सर्च बॉक्स नहीं मिला। पहले सर्च आइकन खोलकर बताएं।"
                    }
                }
            }
            else -> {
                val words = lower
                    .split(Regex("\\s+"))
                    .filter {
                        it.length > 2 && it !in setOf(
                            "karo", "kro", "kardo", "kar", "khol", "kholo", "open", "click",
                            "tap", "dabao", "par", "pe", "wala", "wali", "please", "bhai", "sir"
                        )
                    }
                val match = snapshot.firstOrNull { n ->
                    val combined = "${n.text} ${n.desc}".lowercase()
                    words.any { w -> combined.contains(w) }
                }
                if (match != null) {
                    actions.put(JSONObject().put("type", "click_node").put("nodeIndex", match.index))
                    doneSpeech = "मैं ${match.text.ifBlank { match.desc }.take(30)} पर क्लिक कर रहा हूँ। अब क्या करूँ?"
                } else {
                    doneSpeech = "मैं यह नहीं कर पा रहा हूँ — कारण: स्क्रीन पर वह बटन या विकल्प अभी नहीं दिखा। क्या मैं नीचे स्क्रॉल करूँ?"
                }
            }
        }

        return JSONObject()
            .put("stopForPayment", false)
            .put("actions", actions)
            .put("needsFollowUpScreen", false)
            .put("listenAfter", listenAfter)
            .put("doneSpeech", doneSpeech)
    }

    private fun executeAiScreenPlan(
        plan: JSONObject,
        snapshot: List<CapturedScreenNode>,
        spokenCommand: String,
        appLabel: String,
        activePackage: String,
        round: Int
    ) {
        if (plan.optBoolean("stopForPayment", false)) {
            isExecutingCommand = false
            val msg = plan.optString(
                "doneSpeech",
                "Sir, aap payment screen par hain. Payment aap khud handle karein."
            )
            updateHudStatus("Payment Guard · $appLabel")
            speakNative(msg, preferredVoiceLang, true)
            return
        }

        val actions = plan.optJSONArray("actions") ?: JSONArray()
        var anyExecuted = false

        for (i in 0 until actions.length()) {
            val act = actions.optJSONObject(i) ?: continue
            val type = act.optString("type", "").lowercase()
            when (type) {
                "click_node" -> {
                    val idx = act.optInt("nodeIndex", -1)
                    val targetLabel = act.optString("targetLabel", "")
                    val nodeEntry = snapshot.firstOrNull { it.index == idx }
                    if (nodeEntry != null) {
                        val combinedLabel = "${nodeEntry.text} ${nodeEntry.desc}".lowercase()
                        if (PAYMENT_STOP_KEYWORDS.any { combinedLabel.contains(it) }) {
                            isExecutingCommand = false
                            updateHudStatus("Payment Guard · $appLabel")
                            speakNative(
                                "Sir, main payment button dabane se pehle ruk gaya hoon. Payment aap khud confirm karein.",
                                preferredVoiceLang,
                                true
                            )
                            return
                        }
                        val clickable = findClickableAncestor(nodeEntry.node) ?: nodeEntry.node
                        var ok = clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                        if (!ok && !nodeEntry.bounds.isEmpty) {
                            ok = tapAtCoordinates(nodeEntry.bounds.exactCenterX(), nodeEntry.bounds.exactCenterY())
                        }
                        if (ok) anyExecuted = true
                    } else if (targetLabel.isNotBlank() && PAYMENT_STOP_KEYWORDS.none { targetLabel.lowercase().contains(it) }) {
                        if (clickNodeMatchingKeywords(listOf(targetLabel.lowercase()))) {
                            anyExecuted = true
                        }
                    }
                }

                "type_text" -> {
                    val idx = act.optInt("nodeIndex", -1)
                    val textToType = act.optString("text", "")
                    val submitAfter = act.optBoolean("submitAfter", true)
                    if (textToType.isNotBlank()) {
                        val nodeEntry = snapshot.firstOrNull { it.index == idx }
                        val targetNode = nodeEntry?.node ?: snapshot.firstOrNull { it.editable }?.node
                        if (targetNode != null) {
                            targetNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                            targetNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                            val args = Bundle().apply {
                                putCharSequence(
                                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                                    textToType
                                )
                            }
                            var ok = targetNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                            if (!ok) {
                                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipboard?.setPrimaryClip(ClipData.newPlainText("MemoryPassInput", textToType))
                                ok = targetNode.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                            }
                            if (ok) {
                                anyExecuted = true
                                if (submitAfter) {
                                    mainHandler.postDelayed({
                                        trySubmitActiveInput(targetNode)
                                    }, 320)
                                }
                            }
                        }
                    }
                }

                "scroll_down" -> {
                    if (performDirectionalScroll(forward = true)) anyExecuted = true
                }

                "scroll_up" -> {
                    if (performDirectionalScroll(forward = false)) anyExecuted = true
                }

                "go_back" -> {
                    if (performGlobalAction(GLOBAL_ACTION_BACK)) anyExecuted = true
                }

                "open_reels" -> {
                    if (!clickNodeMatchingKeywords(listOf("reels", "reel"))) {
                        try {
                            val reelsIntent = Intent(Intent.ACTION_VIEW, Uri.parse("instagram://reels")).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                setPackage("com.instagram.android")
                            }
                            startActivity(reelsIntent)
                        } catch (_: Exception) {
                        }
                    }
                    anyExecuted = true
                }

                "seek_forward_10s" -> {
                    val ok = clickNodeMatchingKeywords(
                        listOf("fast forward", "forward 10", "seek forward", "10 seconds forward", "skip forward")
                    ) || doubleTapPlayerSide(rightSide = true)
                    if (ok) anyExecuted = true
                }

                "seek_backward_10s" -> {
                    val ok = clickNodeMatchingKeywords(
                        listOf("rewind 10", "seek back", "10 seconds backward", "rewind")
                    ) || doubleTapPlayerSide(rightSide = false)
                    if (ok) anyExecuted = true
                }

                "play_first_media" -> {
                    if (clickFirstPlayableMediaResult(activePackage)) anyExecuted = true
                }

                "return_to_host" -> {
                    isExecutingCommand = false
                    relaunchHostApp(packageName)
                    hideFloatingHud()
                    speakNative("AI Memory Pass par wapas aa gaye hain.", preferredVoiceLang, true)
                    return
                }
            }
        }

        val needsFollowUp = plan.optBoolean("needsFollowUpScreen", false) && round < 3 && anyExecuted
        if (needsFollowUp) {
            updateHudStatus("$appLabel · Next step…")
            mainHandler.postDelayed({
                runAiScreenCommandRound(
                    spokenCommand = spokenCommand,
                    appLabel = appLabel,
                    activePackage = activePackage,
                    round = round + 1
                )
            }, 1150)
            return
        }

        isExecutingCommand = false
        val aiDoneSpeech = plan.optString("doneSpeech", "").trim()
        val doneSpeech = when {
            actions.length() > 0 && !anyExecuted ->
                "मैं यह नहीं कर पा रहा हूँ — कारण: $appLabel की वर्तमान स्क्रीन पर वह बटन या बॉक्स नहीं मिला। क्या मैं स्क्रॉल करके देखूँ?"
            aiDoneSpeech.isNotBlank() -> aiDoneSpeech
            anyExecuted -> "हो गया सर, $appLabel में यह काम कर दिया। अब आगे क्या करूँ?"
            else -> "मैं यह नहीं कर पा रहा हूँ — कारण: $appLabel की स्क्रीन पर सही विकल्प नहीं मिला।"
        }
        val listenAfter = plan.optBoolean("listenAfter", true)
        updateHudStatus("$appLabel · ${if (listenAfter && !isVoiceMuted) "Speak now" else "Tap 🎙️"}")

        speakNative(doneSpeech, preferredVoiceLang, false) {
            if (listenAfter && !isVoiceMuted) {
                startInAppVoiceListening(appLabel, activePackage)
            }
        }
    }

    private fun trySubmitActiveInput(node: AccessibilityNodeInfo) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                if (node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
                    return
                }
            } catch (_: Exception) {
            }
        }
        clickNodeMatchingKeywords(listOf("search", "send", "go", "submit", "done"))
    }

    private fun captureActiveScreenSnapshot(preferredPkg: String): List<CapturedScreenNode> {
        val result = mutableListOf<CapturedScreenNode>()
        val roots = getAllWindowRoots()
        val orderedRoots = roots.sortedByDescending {
            val p = it.packageName?.toString() ?: ""
            when {
                p == preferredPkg && preferredPkg.isNotBlank() -> 2
                p != packageName && p != "com.android.systemui" -> 1
                else -> 0
            }
        }

        for (root in orderedRoots) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg.isBlank() || pkg == packageName || pkg == "com.android.systemui") continue
            collectScreenNodesRecursive(root, result)
            if (result.size >= 55) break
        }
        return result
    }

    private fun collectScreenNodesRecursive(
        node: AccessibilityNodeInfo,
        out: MutableList<CapturedScreenNode>
    ) {
        if (out.size >= 55) return

        val text = node.text?.toString()?.trim()?.take(80) ?: ""
        val desc = node.contentDescription?.toString()?.trim()?.take(80) ?: ""
        val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            node.hintText?.toString()?.trim()?.take(60) ?: ""
        } else ""
        val clsFull = node.className?.toString() ?: ""
        val clsShort = clsFull.substringAfterLast('.').ifBlank { "View" }
        val isEditable = node.isEditable || clsFull.contains("EditText", ignoreCase = true)
        val isClickable = node.isClickable
        val isScrollable = node.isScrollable

        val isMeaningful = node.isVisibleToUser && (
            isEditable ||
                isClickable ||
                isScrollable ||
                text.isNotBlank() ||
                desc.isNotBlank() ||
                hint.isNotBlank()
            )

        if (isMeaningful) {
            val rect = Rect()
            node.getBoundsInScreen(rect)
            if (!rect.isEmpty) {
                out.add(
                    CapturedScreenNode(
                        index = out.size,
                        node = node,
                        bounds = rect,
                        clsShort = clsShort,
                        text = text,
                        desc = desc,
                        hint = hint,
                        clickable = isClickable,
                        editable = isEditable,
                        scrollable = isScrollable
                    )
                )
            }
        }

        for (i in 0 until node.childCount) {
            if (out.size >= 55) return
            val child = node.getChild(i) ?: continue
            collectScreenNodesRecursive(child, out)
        }
    }

    fun executeInteractiveStep(
        stepType: String,
        appName: String,
        targetPackage: String,
        targetLabel: String,
        lang: String = preferredVoiceLang
    ): Pair<Boolean, String> {
        val normalizedStep = stepType.trim().lowercase()
        val label = targetLabel.trim()
        if (appName.isNotBlank()) currentExternalAppName = appName
        if (targetPackage.isNotBlank()) currentExternalPackage = targetPackage
        if (lang.isNotBlank()) preferredVoiceLang = lang

        showFloatingHud("${appName.ifBlank { normalizedStep }} · Speak now")

        // Guardrail: never allow blind tap onto checkout/payment buttons
        if (label.isNotBlank() && PAYMENT_STOP_KEYWORDS.any { label.lowercase().contains(it) }) {
            val guardMsg =
                "Sir, ${appName.ifBlank { "App" }} mein payment aap khud handle karein. Security ke liye main payment button se pehle ruk gaya hoon."
            speakNative(guardMsg, lang, true)
            updateHudStatus("Payment Guard Active")
            return false to guardMsg
        }

        val activeLabel = appName.ifBlank { currentExternalAppName.ifBlank { "App" } }
        return when (normalizedStep) {
            "scroll_down" -> {
                val ok = performDirectionalScroll(forward = true)
                val msg = if (ok) {
                    "मैं $activeLabel में नीचे स्क्रॉल कर रहा हूँ। आगे क्या करना है?"
                } else {
                    "मैं यह नहीं कर पा रहा हूँ — कारण: $activeLabel स्क्रीन पर नीचे स्क्रॉल नहीं हो पाया।"
                }
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                ok to msg
            }

            "scroll_up" -> {
                val ok = performDirectionalScroll(forward = false)
                val msg = if (ok) {
                    "मैं $activeLabel में ऊपर स्क्रॉल कर रहा हूँ। आगे क्या करना है?"
                } else {
                    "मैं यह नहीं कर पा रहा हूँ — कारण: $activeLabel स्क्रीन पर ऊपर स्क्रॉल नहीं हो पाया।"
                }
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                ok to msg
            }

            "go_back" -> {
                val ok = performGlobalAction(GLOBAL_ACTION_BACK)
                val msg = if (ok) {
                    "मैं $activeLabel में वापस बैक कर रहा हूँ। अब क्या करूँ?"
                } else {
                    "मैं यह नहीं कर पा रहा हूँ — कारण: अभी बैक एक्शन काम नहीं कर सका।"
                }
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                ok to msg
            }

            "search_query" -> {
                if (label.isBlank()) {
                    val msg = "मैं यह नहीं कर पा रहा हूँ — कारण: आपने यह नहीं बताया कि क्या सर्च करना है।"
                    speakNative(msg, lang, true) {
                        if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                    }
                    return false to msg
                }
                val snapshot = captureActiveScreenSnapshot(currentExternalPackage)
                val editable = snapshot.firstOrNull { it.editable }?.node
                if (editable != null) {
                    editable.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                    editable.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                    val args = Bundle().apply {
                        putCharSequence(
                            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                            label
                        )
                    }
                    var typed = editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                    if (!typed) {
                        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        clipboard?.setPrimaryClip(ClipData.newPlainText("MemoryPassSearch", label))
                        typed = editable.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                    }
                    if (typed) {
                        mainHandler.postDelayed({ trySubmitActiveInput(editable) }, 320)
                        val msg = "मैं $activeLabel में \"$label\" सर्च कर रहा हूँ। अब क्या करूँ?"
                        speakNative(msg, lang, true) {
                            if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                        }
                        return true to msg
                    }
                }
                val openedSearch = clickNodeMatchingKeywords(listOf("search", "खोजें", "find"))
                if (openedSearch) {
                    updateHudStatus("$activeLabel · Searching…")
                    speakNative("मैं $activeLabel में सर्च खोल रहा हूँ…", lang, true)
                    mainHandler.postDelayed({
                        val nextSnap = captureActiveScreenSnapshot(currentExternalPackage)
                        val nextEditable = nextSnap.firstOrNull { it.editable }?.node
                        if (nextEditable != null) {
                            nextEditable.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                            nextEditable.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                            val args = Bundle().apply {
                                putCharSequence(
                                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                                    label
                                )
                            }
                            var okType = nextEditable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                            if (!okType) {
                                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipboard?.setPrimaryClip(ClipData.newPlainText("MemoryPassSearch", label))
                                okType = nextEditable.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                            }
                            if (okType) {
                                mainHandler.postDelayed({ trySubmitActiveInput(nextEditable) }, 320)
                                speakNative("मैं $activeLabel में \"$label\" सर्च कर रहा हूँ। अब क्या करूँ?", lang, false) {
                                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                                }
                                return@postDelayed
                            }
                        }
                        speakNative(
                            "मैं यह नहीं कर पा रहा हूँ — कारण: $activeLabel में सर्च खुलने के बाद भी टाइप बॉक्स नहीं मिला।",
                            lang,
                            false
                        ) {
                            if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                        }
                    }, 950)
                    return true to "मैं $activeLabel में सर्च खोल रहा हूँ और \"$label\" लिखने की कोशिश कर रहा हूँ।"
                }
                val failMsg =
                    "मैं यह नहीं कर पा रहा हूँ — कारण: $activeLabel की स्क्रीन पर सर्च बॉक्स या सर्च आइकन नहीं मिला।"
                speakNative(failMsg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                false to failMsg
            }

            "open_reels" -> {
                val clickedNode = clickNodeMatchingKeywords(listOf("reels", "reel"))
                if (!clickedNode) {
                    try {
                        val reelsIntent = Intent(Intent.ACTION_VIEW, Uri.parse("instagram://reels")).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            if (targetPackage.isNotBlank()) setPackage(targetPackage)
                        }
                        startActivity(reelsIntent)
                    } catch (_: Exception) {
                    }
                }
                val msg = "मैं Instagram Reels खोल रहा हूँ। अब क्या करूँ?"
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening("Instagram", "com.instagram.android")
                }
                true to msg
            }

            "seek_forward_10s" -> {
                val clickedNode = clickNodeMatchingKeywords(
                    listOf("fast forward", "forward 10", "seek forward", "10 seconds forward", "skip forward")
                )
                val ok = clickedNode || doubleTapPlayerSide(rightSide = true)
                val msg = if (ok) {
                    "मैं वीडियो 10 सेकंड आगे बढ़ा रहा हूँ। अब क्या करूँ?"
                } else {
                    "मैं यह नहीं कर पा रहा हूँ — कारण: वीडियो प्लेयर स्क्रीन पर फॉरवर्ड कंट्रोल नहीं मिला।"
                }
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                ok to msg
            }

            "seek_backward_10s" -> {
                val clickedNode = clickNodeMatchingKeywords(
                    listOf("rewind 10", "seek back", "10 seconds backward", "rewind")
                )
                val ok = clickedNode || doubleTapPlayerSide(rightSide = false)
                val msg = if (ok) {
                    "मैं वीडियो 10 सेकंड पीछे कर रहा हूँ। आगे क्या करना है?"
                } else {
                    "मैं यह नहीं कर पा रहा हूँ — कारण: वीडियो प्लेयर स्क्रीन पर रिवाइंड कंट्रोल नहीं मिला।"
                }
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                ok to msg
            }

            "tap_target", "select_item" -> {
                if (label.isBlank()) {
                    val msg = "मैं यह नहीं कर पा रहा हूँ — कारण: आपने स्क्रीन पर टैप करने वाले बटन या आइटम का नाम नहीं बताया।"
                    speakNative(msg, lang, true) {
                        if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                    }
                    return false to msg
                }
                val isMediaPlay = Regex("(chalu|chalao|play|episode|first|serial|video|laga)").containsMatchIn(label.lowercase())
                val ok = (isMediaPlay && clickFirstPlayableMediaResult(currentExternalPackage)) ||
                    clickNodeMatchingKeywords(listOf(label.lowercase()))
                val msg = if (ok) {
                    if (isMediaPlay) {
                        "मैं वीडियो/एपिसोड चालू कर रहा हूँ। आगे बढ़ना हो तो बोलिए।"
                    } else {
                        "मैं $activeLabel में \"$label\" पर क्लिक कर रहा हूँ। अब क्या करूँ?"
                    }
                } else {
                    "मैं यह नहीं कर पा रहा हूँ — कारण: $activeLabel की स्क्रीन पर \"$label\" नहीं मिला। क्या मैं नीचे स्क्रॉल करूँ?"
                }
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                ok to msg
            }

            "read_screen" -> {
                val txt = extractMeaningfulScreenText()
                val summary = if (txt.isNotBlank()) {
                    "स्क्रीन पर यह दिख रहा है: ${txt.replace('\n', ' ').take(220)}"
                } else {
                    "मैं स्क्रीन नहीं पढ़ पा रहा हूँ — कारण: वर्तमान स्क्रीन पर कोई पढ़ने योग्य टेक्स्ट नहीं मिला।"
                }
                speakNative(summary, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                txt.isNotBlank() to (txt.ifBlank { summary })
            }

            "return_to_host" -> {
                stopInAppVoiceListening()
                relaunchHostApp(packageName)
                hideFloatingHud()
                val msg = "AI Memory Pass पर वापस आ गए हैं।"
                speakNative(msg, lang, true)
                true to msg
            }

            else -> {
                val msg = "मैं यह नहीं कर पा रहा हूँ — कारण: अनसपोर्टेड कमांड ($normalizedStep)।"
                speakNative(msg, lang, true) {
                    if (!isVoiceMuted) startInAppVoiceListening(currentExternalAppName, currentExternalPackage)
                }
                false to msg
            }
        }
    }

    private fun performDirectionalScroll(forward: Boolean): Boolean {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == packageName) continue
            val scrollable = findScrollableNode(root)
            if (scrollable != null) {
                val action = if (forward) {
                    AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
                } else {
                    AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                }
                if (scrollable.performAction(action)) return true
            }
        }
        val dm = resources.displayMetrics
        val x = dm.widthPixels / 2f
        val startY = if (forward) dm.heightPixels * 0.74f else dm.heightPixels * 0.28f
        val endY = if (forward) dm.heightPixels * 0.26f else dm.heightPixels * 0.74f
        val path = Path().apply {
            moveTo(x, startY)
            lineTo(x, endY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 280))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun doubleTapPlayerSide(rightSide: Boolean): Boolean {
        val dm = resources.displayMetrics
        val x = if (rightSide) dm.widthPixels * 0.78f else dm.widthPixels * 0.22f
        val y = dm.heightPixels * 0.24f
        val tap1 = Path().apply { moveTo(x, y) }
        val tap2 = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(tap1, 0, 50))
            .addStroke(GestureDescription.StrokeDescription(tap2, 110, 50))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun clickNodeMatchingKeywords(keywords: List<String>): Boolean {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == packageName) continue
            for (kw in keywords) {
                val node = findButtonByLabel(root, kw.lowercase()) ?: continue
                val text = "${node.text?.toString() ?: ""} ${node.contentDescription?.toString() ?: ""}".lowercase()
                if (PAYMENT_STOP_KEYWORDS.any { text.contains(it) }) continue
                val clickable = findClickableAncestor(node) ?: node
                if (clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true
                }
                val rect = Rect()
                clickable.getBoundsInScreen(rect)
                if (!rect.isEmpty) {
                    return tapAtCoordinates(rect.exactCenterX(), rect.exactCenterY())
                }
            }
        }
        return false
    }

    private fun isMediaSearchApp(wf: AutonomousWorkflow): Boolean {
        val pkg = wf.targetPackage.lowercase()
        val name = wf.appName.lowercase()
        return pkg == "com.google.android.youtube" ||
            pkg == "com.google.android.apps.youtube.music" ||
            pkg == "com.spotify.music" ||
            pkg == "in.startv.hotstar" ||
            pkg == "com.netflix.mediaclient" ||
            name.contains("youtube") ||
            name.contains("hotstar") ||
            name.contains("spotify")
    }

    private fun clickFirstPlayableMediaResult(preferredPkg: String): Boolean {
        val snapshot = captureActiveScreenSnapshot(preferredPkg)
        if (snapshot.isEmpty()) return false
        val dm = resources.displayMetrics
        val minY = (dm.heightPixels * 0.19f).toInt()
        val maxY = (dm.heightPixels * 0.88f).toInt()
        val minRowHeightPx = (38 * dm.density).toInt()

        val excludedLabels = setOf(
            "search", "voice search", "filters", "all", "shorts", "unwatched",
            "watched", "recently uploaded", "live", "home", "subscriptions",
            "library", "you", "create", "notifications", "cast", "back",
            "navigate up", "more options", "account", "clear", "explore", "filter"
        )

        val candidate = snapshot.firstOrNull { entry ->
            if (entry.editable) return@firstOrNull false
            if (entry.bounds.top < minY || entry.bounds.bottom > maxY) return@firstOrNull false
            val combined = "${entry.text} ${entry.desc}".trim().lowercase()
            if (combined.isBlank()) return@firstOrNull false
            if (PAYMENT_STOP_KEYWORDS.any { combined.contains(it) }) return@firstOrNull false
            if (excludedLabels.contains(combined)) return@firstOrNull false
            if (combined.startsWith("search ") || combined == "search youtube") return@firstOrNull false
            val clickableAncestor = findClickableAncestor(entry.node)
            val looksLikeVideoCard =
                combined.length >= 10 ||
                    entry.bounds.height() >= minRowHeightPx ||
                    (clickableAncestor != null && entry.bounds.width() >= (dm.widthPixels * 0.45f))
            looksLikeVideoCard && (entry.clickable || clickableAncestor != null || !entry.bounds.isEmpty)
        } ?: return false

        val clickableTarget = findClickableAncestor(candidate.node) ?: candidate.node
        if (clickableTarget.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }
        return !candidate.bounds.isEmpty &&
            tapAtCoordinates(candidate.bounds.exactCenterX(), candidate.bounds.exactCenterY())
    }

    fun startWorkflow(workflow: AutonomousWorkflow) {
        mainHandler.removeCallbacks(pollRunnable)
        stopInAppVoiceListening()
        activeWorkflow = workflow
        currentExternalAppName = workflow.appName
        currentExternalPackage = workflow.targetPackage
        preferredVoiceLang = workflow.voiceLanguage
        attemptCount = 0

        val isOpenOnly = workflow.payloadText.isBlank() && !workflow.shouldScrollFirst
        val isMediaSearchPlay = isMediaSearchApp(workflow) && workflow.payloadText.isNotBlank()
        stage = when {
            isOpenOnly -> Stage.WAIT_FOR_FOREGROUND_GREETING
            isMediaSearchPlay -> Stage.WAIT_AND_CLICK_MEDIA_RESULT
            workflow.shouldScrollFirst -> Stage.WAIT_AND_SCROLL
            workflow.payloadText.isNotBlank() -> Stage.WAIT_AND_INJECT
            workflow.autoSubmit && workflow.buttonCandidates.isNotEmpty() -> Stage.WAIT_AND_CLICK_SUBMIT
            else -> Stage.WAIT_FOR_FOREGROUND_GREETING
        }

        showFloatingHud("${workflow.appName} · Opening…")

        AndroidOSBridge.emitEventToWeb(
            workflow.actionId,
            "entered_app",
            "Opening ${workflow.appName}…",
            null
        )

        when {
            isMediaSearchPlay -> {
                speakNative(
                    "Ok kar raha hoon, ${workflow.appName} par ${workflow.payloadText.take(40)} laga raha hoon.",
                    workflow.voiceLanguage,
                    true
                )
                mainHandler.postDelayed(pollRunnable, 1750)
            }
            !isOpenOnly -> {
                speakNative("Ok kar raha hoon, ${workflow.appName} open kar raha hoon.", workflow.voiceLanguage, true)
                mainHandler.postDelayed(pollRunnable, 950)
            }
            else -> {
                // Wait until target app is on screen, then greet: "Sir, aapka X khol diya hai. Ab kya karun?" and listen!
                mainHandler.postDelayed(pollRunnable, 1150)
            }
        }
    }

    private fun completeOrCapture(wf: AutonomousWorkflow) {
        if (wf.returnResultToApp) {
            stage = Stage.WAIT_AND_CAPTURE_RESULT
            attemptCount = 0
            mainHandler.postDelayed(pollRunnable, 2000)
        } else {
            val nextMsg = "Ok sir, ${wf.appName} mein daal diya hai. Ab aage kya karun?"
            updateHudStatus("${wf.appName} · Speak now")
            AndroidOSBridge.emitEventToWeb(
                wf.actionId,
                "completed",
                "Entered content inside ${wf.appName}.",
                null
            )
            resetWorkflowKeepSession()
            speakNative(nextMsg, wf.voiceLanguage, false) {
                if (!isVoiceMuted) {
                    startInAppVoiceListening(wf.appName, wf.targetPackage)
                }
            }
        }
    }

    private fun resetWorkflowKeepSession() {
        mainHandler.removeCallbacks(pollRunnable)
        activeWorkflow = null
        stage = Stage.IDLE
        attemptCount = 0
    }

    private fun resetWorkflow() {
        resetWorkflowKeepSession()
        currentExternalAppName = ""
        currentExternalPackage = ""
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        if (tts == null) {
            tts = TextToSpeech(applicationContext, this)
        }
    }

    override fun onDestroy() {
        stopInAppVoiceListening()
        resetWorkflow()
        hideFloatingHud()
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (_: Exception) {
        }
        try {
            networkExecutor.shutdownNow()
        } catch (_: Exception) {
        }
        tts = null
        ttsReady = false
        super.onDestroy()
        instance = null
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Polling & interactive HUD voice runner manage step transitions safely
    }

    override fun onInterrupt() {
        stopInAppVoiceListening()
        resetWorkflow()
        stopNativeSpeech()
    }

    private fun getAllWindowRoots(): List<AccessibilityNodeInfo> {
        val roots = mutableListOf<AccessibilityNodeInfo>()
        rootInActiveWindow?.let { roots.add(it) }
        try {
            for (win in windows) {
                win.root?.let { roots.add(it) }
            }
        } catch (_: Exception) {
        }
        return roots
    }

    private fun isTargetPackageInForeground(wf: AutonomousWorkflow): Boolean {
        return getAllWindowRoots().any {
            val pkg = it.packageName?.toString() ?: ""
            (pkg == wf.targetPackage && pkg.isNotBlank()) ||
                pkg == "com.android.chrome" ||
                (pkg.isNotBlank() && pkg != wf.hostPackage && pkg != "com.android.systemui")
        }
    }

    private fun detectAppUpdatePrompt(wf: AutonomousWorkflow): String? {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == wf.hostPackage) continue
            val lines = LinkedHashSet<String>()
            collectTextNodes(root, lines)
            for (line in lines) {
                val lower = line.lowercase()
                for (kw in UPDATE_KEYWORDS) {
                    if (lower.contains(kw)) {
                        return line
                    }
                }
            }
        }
        return null
    }

    private fun detectPaymentCheckoutScreen(wf: AutonomousWorkflow): Boolean {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == wf.hostPackage) continue
            if (PAYMENT_PACKAGES.contains(pkg)) return true
            val lines = LinkedHashSet<String>()
            collectTextNodes(root, lines)
            for (line in lines) {
                val lower = line.lowercase()
                if (PAYMENT_STOP_KEYWORDS.any { lower.contains(it) }) {
                    return true
                }
            }
        }
        return false
    }

    private fun tryScrollActiveWindow(wf: AutonomousWorkflow): Boolean {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == wf.hostPackage) continue
            val scrollable = findScrollableNode(root)
            if (scrollable != null && scrollable.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) {
                return true
            }
        }
        val dm = resources.displayMetrics
        val x = dm.widthPixels / 2f
        val path = Path().apply {
            moveTo(x, dm.heightPixels * 0.72f)
            lineTo(x, dm.heightPixels * 0.30f)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 260))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun findScrollableNode(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findScrollableNode(child)
            if (found != null) return found
        }
        return null
    }

    private fun tryInjectTextIntoActiveWindow(wf: AutonomousWorkflow): Boolean {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == wf.hostPackage) continue
            if (wf.targetPackage.isNotBlank() && pkg.isNotBlank() && pkg != wf.targetPackage && pkg != "com.android.chrome") {
                continue
            }

            val editable = findFirstEditableNode(root) ?: continue
            editable.performAction(AccessibilityNodeInfo.ACTION_FOCUS)

            val args = Bundle().apply {
                putCharSequence(
                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                    wf.payloadText
                )
            }
            if (editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                return true
            }

            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            clipboard?.setPrimaryClip(ClipData.newPlainText("MemoryPassPrompt", wf.payloadText))
            if (editable.performAction(AccessibilityNodeInfo.ACTION_PASTE)) {
                return true
            }
        }
        return false
    }

    private fun tryClickCandidateButton(wf: AutonomousWorkflow): Boolean {
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == wf.hostPackage) continue

            for (label in wf.buttonCandidates) {
                val node = findButtonByLabel(root, label.lowercase()) ?: continue
                val nodeText = "${node.text?.toString() ?: ""} ${node.contentDescription?.toString() ?: ""}".lowercase()
                if (wf.stopBeforePayment && PAYMENT_STOP_KEYWORDS.any { nodeText.contains(it) }) {
                    continue
                }
                val clickableTarget = findClickableAncestor(node) ?: node
                if (clickableTarget.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true
                }
                val rect = Rect()
                clickableTarget.getBoundsInScreen(rect)
                if (!rect.isEmpty) {
                    return tapAtCoordinates(rect.exactCenterX(), rect.exactCenterY())
                }
            }
        }
        return false
    }

    private fun tapAtCoordinates(x: Float, y: Float): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 80))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun findFirstEditableNode(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val className = node.className?.toString() ?: ""
        if (node.isEditable || className.contains("EditText", ignoreCase = true)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findFirstEditableNode(child)
            if (found != null) return found
        }
        return null
    }

    private fun findButtonByLabel(node: AccessibilityNodeInfo, targetLower: String): AccessibilityNodeInfo? {
        val text = node.text?.toString()?.lowercase() ?: ""
        val desc = node.contentDescription?.toString()?.lowercase() ?: ""
        val viewId = node.viewIdResourceName?.lowercase() ?: ""
        if (text.contains(targetLower) || desc.contains(targetLower) || viewId.endsWith(targetLower)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findButtonByLabel(child, targetLower)
            if (found != null) return found
        }
        return null
    }

    private fun findClickableAncestor(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        var cur = node
        var depth = 0
        while (cur != null && depth < 5) {
            if (cur.isClickable) return cur
            cur = cur.parent
            depth++
        }
        return null
    }

    private fun extractMeaningfulScreenText(): String {
        val lines = LinkedHashSet<String>()
        for (root in getAllWindowRoots()) {
            val pkg = root.packageName?.toString() ?: ""
            if (pkg == packageName) continue
            collectTextNodes(root, lines)
        }
        return lines.take(12).joinToString("\n").take(2500)
    }

    private fun collectTextNodes(node: AccessibilityNodeInfo, out: MutableSet<String>) {
        val t = node.text?.toString()?.trim()
        if (!t.isNullOrBlank() && t.length > 4) {
            out.add(t)
        }
        for (i in 0 until node.childCount) {
            if (out.size >= 16) return
            val child = node.getChild(i) ?: continue
            collectTextNodes(child, out)
        }
    }

    private fun relaunchHostApp(hostPackage: String) {
        val intent = packageManager.getLaunchIntentForPackage(hostPackage)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        }
        if (intent != null) {
            startActivity(intent)
        }
    }
}
