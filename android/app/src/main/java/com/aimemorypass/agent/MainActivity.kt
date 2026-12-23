package com.aimemorypass.agent

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Message
import android.view.Gravity
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebChromeClient
import com.getcapacitor.BridgeWebViewClient

class MainActivity : BridgeActivity() {
    companion object {
        private const val REQ_RECORD_AUDIO = 4102
    }

    private var activePopupDialog: Dialog? = null
    private var activePopupWebView: WebView? = null
    private var activePopupIsOAuth: Boolean = false
    private var osBridge: AndroidOSBridge? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        configureWebViewForOAuth()
        attachOSBridge(rebindInterface = true)
        handleAuthCallbackIntent(intent)
        ensureAudioPermission()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        attachOSBridge(rebindInterface = false)
        handleAuthCallbackIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        attachOSBridge(rebindInterface = false)
        handleAuthCallbackIntent(intent)
    }

    override fun onDestroy() {
        dismissPopupDialog()
        super.onDestroy()
    }

    fun ensureAudioPermission(): Boolean {
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.RECORD_AUDIO),
                REQ_RECORD_AUDIO
            )
        }
        return granted
    }

    private fun cleanBrowserUserAgent(rawUa: String?): String {
        val base = rawUa?.trim().orEmpty()
        if (base.isEmpty()) return ""
        return base
            .replace("; wv)", ")")
            .replace("; wv;", ";")
            .replace(" wv ", " ")
            .replace(Regex("""Version/\d+\.\d+\s*"""), "")
            .replace(Regex("""\s{2,}"""), " ")
            .trim()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebViewForOAuth() {
        val activeBridge = this.bridge ?: return
        val webView = activeBridge.webView ?: return

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.setSupportMultipleWindows(true)
        val cleanUa = cleanBrowserUserAgent(settings.userAgentString)
        if (cleanUa.isNotEmpty()) {
            settings.userAgentString = cleanUa
        }

        webView.webViewClient = object : BridgeWebViewClient(activeBridge) {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase().orEmpty()
                if (scheme == "com.aimemorypass.agent" && url.host == "auth-callback") {
                    AndroidOSBridge.dispatchApkAuthCallback(url)
                    return true
                }
                if (isExternalPaymentOrAppScheme(scheme)) {
                    return tryLaunchExternalPaymentOrAppIntent(url, view)
                }
                return super.shouldOverrideUrlLoading(view, request)
            }
        }
        webView.webChromeClient = PopupBridgeWebChromeClient(activeBridge)
    }

    private fun isExternalPaymentOrAppScheme(scheme: String): Boolean {
        return when (scheme.lowercase()) {
            "upi", "tez", "phonepe", "paytmmp", "credpay", "bhim", "intent" -> true
            else -> false
        }
    }

    private fun tryLaunchExternalPaymentOrAppIntent(uri: Uri, webView: WebView? = null): Boolean {
        val scheme = uri.scheme?.lowercase().orEmpty()
        return try {
            if (scheme == "intent") {
                val parsedIntent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (parsedIntent.resolveActivity(packageManager) != null) {
                    startActivity(parsedIntent)
                    return true
                }
                val fallbackUrl = parsedIntent.getStringExtra("browser_fallback_url")
                if (!fallbackUrl.isNullOrBlank() &&
                    (fallbackUrl.startsWith("https://", ignoreCase = true) ||
                        fallbackUrl.startsWith("http://", ignoreCase = true))
                ) {
                    if (webView != null) {
                        webView.loadUrl(fallbackUrl)
                    } else {
                        startActivity(
                            Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                        )
                    }
                    return true
                }
                return true
            }

            val externalIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(externalIntent)
            true
        } catch (_: ActivityNotFoundException) {
            true
        } catch (_: Exception) {
            true
        }
    }

    private fun dispatchPopupClosedToParentWebView() {
        val mainWebView = this.bridge?.webView ?: return
        mainWebView.postDelayed({
            try {
                mainWebView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('amp-oauth-popup-closed'));",
                    null
                )
            } catch (_: Exception) {
            }
        }, 350)
    }

    private fun dismissPopupDialog(userCancelled: Boolean = false) {
        val dialog = activePopupDialog
        val popupWebView = activePopupWebView
        val wasOAuthPopup = activePopupIsOAuth
        activePopupDialog = null
        activePopupWebView = null
        activePopupIsOAuth = false

        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
        }

        if (popupWebView != null) {
            try {
                popupWebView.evaluateJavascript("try { window.close(); } catch (_) {}", null)
            } catch (_: Exception) {
            }
        }

        if (dialog != null && dialog.isShowing) {
            try {
                dialog.dismiss()
            } catch (_: Exception) {
            }
        }
        if (popupWebView != null) {
            try {
                (popupWebView.parent as? ViewGroup)?.removeView(popupWebView)
                popupWebView.stopLoading()
                popupWebView.destroy()
            } catch (_: Exception) {
            }
        }

        if (userCancelled && wasOAuthPopup) {
            dispatchPopupClosedToParentWebView()
        }
    }

    private inner class PopupBridgeWebChromeClient(
        bridge: Bridge
    ) : BridgeWebChromeClient(bridge) {

        @SuppressLint("SetJavaScriptEnabled")
        override fun onCreateWindow(
            view: WebView?,
            isDialog: Boolean,
            isUserGesture: Boolean,
            resultMsg: Message?
        ): Boolean {
            if (isFinishing || isDestroyed || resultMsg == null) {
                return false
            }

            dismissPopupDialog()

            val popupWebView = WebView(this@MainActivity)
            val settings = popupWebView.settings
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(true)
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            val cleanUa = cleanBrowserUserAgent(settings.userAgentString)
            if (cleanUa.isNotEmpty()) {
                settings.userAgentString = cleanUa
            }

            val cookieManager = CookieManager.getInstance()
            cookieManager.setAcceptCookie(true)
            cookieManager.setAcceptThirdPartyCookies(popupWebView, true)

            val dialog = Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_NoActionBar)

            val rootLayout = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                fitsSystemWindows = true
                setBackgroundColor(Color.parseColor("#0B1228"))
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            }

            val headerBar = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.parseColor("#0B1228"))
                val padH = (16 * resources.displayMetrics.density).toInt()
                val padV = (12 * resources.displayMetrics.density).toInt()
                setPadding(padH, padV, padH, padV)
            }

            val titleView = TextView(this@MainActivity).apply {
                text = "Secure Window"
                textSize = 15f
                setTextColor(Color.WHITE)
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }

            val closeButton = TextView(this@MainActivity).apply {
                text = "Close"
                textSize = 14f
                setTextColor(Color.parseColor("#38BDF8"))
                val pad = (8 * resources.displayMetrics.density).toInt()
                setPadding(pad, pad / 2, pad, pad / 2)
                setOnClickListener {
                    dismissPopupDialog(userCancelled = true)
                }
            }

            headerBar.addView(titleView)
            headerBar.addView(closeButton)

            popupWebView.layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )

            popupWebView.webViewClient = object : WebViewClient() {
                private fun updatePopupHeaderForUrl(rawUrl: String?) {
                    val lower = rawUrl?.lowercase().orEmpty()
                    if (lower.contains("accounts.google.com") || lower.contains("/__/auth") || lower.contains("oauth")) {
                        activePopupIsOAuth = true
                        titleView.text = "Sign in with Google"
                    } else if (
                        lower.contains("razorpay") ||
                        lower.contains("acs") ||
                        lower.contains("3ds") ||
                        lower.contains("netbanking") ||
                        lower.contains("upi") ||
                        lower.contains("payment")
                    ) {
                        activePopupIsOAuth = false
                        titleView.text = "Complete Payment"
                    }
                }

                override fun onPageStarted(wv: WebView?, url: String?, favicon: Bitmap?) {
                    super.onPageStarted(wv, url, favicon)
                    updatePopupHeaderForUrl(url)
                }

                override fun shouldOverrideUrlLoading(
                    wv: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val url = request?.url ?: return false
                    updatePopupHeaderForUrl(url.toString())
                    val scheme = url.scheme?.lowercase().orEmpty()
                    if (scheme == "http" || scheme == "https" || scheme == "about" || scheme == "data" || scheme == "blob") {
                        return false
                    }
                    if (scheme == "com.aimemorypass.agent" && url.host == "auth-callback") {
                        AndroidOSBridge.dispatchApkAuthCallback(url)
                        dismissPopupDialog(userCancelled = false)
                        return true
                    }
                    if (isExternalPaymentOrAppScheme(scheme)) {
                        return tryLaunchExternalPaymentOrAppIntent(url, wv)
                    }
                    return tryLaunchExternalPaymentOrAppIntent(url, wv)
                }
            }

            popupWebView.webChromeClient = object : WebChromeClient() {
                override fun onCloseWindow(window: WebView?) {
                    runOnUiThread {
                        dismissPopupDialog(userCancelled = false)
                    }
                }

                override fun onCreateWindow(
                    childView: WebView?,
                    childIsDialog: Boolean,
                    childIsUserGesture: Boolean,
                    childResultMsg: Message?
                ): Boolean {
                    val transport = childResultMsg?.obj as? WebView.WebViewTransport ?: return false
                    val tempWebView = WebView(this@MainActivity)
                    tempWebView.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            w: WebView?,
                            req: WebResourceRequest?
                        ): Boolean {
                            val reqUri = req?.url
                            val target = reqUri?.toString().orEmpty()
                            val scheme = reqUri?.scheme?.lowercase().orEmpty()
                            if (reqUri != null && isExternalPaymentOrAppScheme(scheme)) {
                                tryLaunchExternalPaymentOrAppIntent(reqUri, popupWebView)
                            } else if (target.startsWith("https://") || target.startsWith("http://")) {
                                popupWebView.loadUrl(target)
                            }
                            w?.post {
                                try {
                                    w.destroy()
                                } catch (_: Exception) {
                                }
                            }
                            return true
                        }
                    }
                    transport.webView = tempWebView
                    childResultMsg.sendToTarget()
                    return true
                }
            }

            rootLayout.addView(headerBar)
            rootLayout.addView(popupWebView)
            dialog.setContentView(rootLayout)
            @Suppress("DEPRECATION")
            dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            dialog.setCancelable(true)
            dialog.setOnKeyListener { _, keyCode, event ->
                if (keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP && popupWebView.canGoBack()) {
                    popupWebView.goBack()
                    true
                } else {
                    false
                }
            }
            dialog.setOnCancelListener {
                dismissPopupDialog(userCancelled = true)
            }
            dialog.setOnDismissListener {
                if (activePopupDialog === dialog) {
                    activePopupDialog = null
                    activePopupWebView = null
                }
                try {
                    CookieManager.getInstance().flush()
                } catch (_: Exception) {
                }
                try {
                    (popupWebView.parent as? ViewGroup)?.removeView(popupWebView)
                    popupWebView.stopLoading()
                    popupWebView.destroy()
                } catch (_: Exception) {
                }
            }

            activePopupDialog = dialog
            activePopupWebView = popupWebView
            dialog.show()

            val transport = resultMsg.obj as? WebView.WebViewTransport
            if (transport == null) {
                dismissPopupDialog(userCancelled = true)
                return false
            }
            transport.webView = popupWebView
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView?) {
            runOnUiThread {
                dismissPopupDialog(userCancelled = false)
            }
        }
    }

    private fun handleAuthCallbackIntent(incomingIntent: Intent?) {
        val data = incomingIntent?.data ?: return
        if (data.scheme == "com.aimemorypass.agent" && data.host == "auth-callback") {
            AndroidOSBridge.dispatchApkAuthCallback(data)
            incomingIntent.data = null
        }
    }

    private fun attachOSBridge(rebindInterface: Boolean) {
        val webView = this.bridge?.webView ?: return
        val instance = osBridge ?: AndroidOSBridge(this).also { osBridge = it }
        AndroidOSBridge.attachWebView(webView)
        if (rebindInterface) {
            webView.removeJavascriptInterface("AndroidOSBridge")
            webView.addJavascriptInterface(instance, "AndroidOSBridge")
        }
    }
}
