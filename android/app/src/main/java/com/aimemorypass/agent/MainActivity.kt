package com.aimemorypass.agent

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Intent
import android.content.pm.PackageManager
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

class MainActivity : BridgeActivity() {
    companion object {
        private const val REQ_RECORD_AUDIO = 4102
    }

    private var activePopupDialog: Dialog? = null
    private var activePopupWebView: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        configureWebViewForOAuth()
        attachOSBridge()
        handleAuthCallbackIntent(intent)
        ensureAudioPermission()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        attachOSBridge()
        handleAuthCallbackIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        attachOSBridge()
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

        webView.webChromeClient = PopupBridgeWebChromeClient(activeBridge)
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
        activePopupDialog = null
        activePopupWebView = null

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

        if (userCancelled) {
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
                text = "Sign in with Google"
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
                override fun shouldOverrideUrlLoading(
                    wv: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val url = request?.url ?: return false
                    val scheme = url.scheme?.lowercase().orEmpty()
                    if (scheme == "http" || scheme == "https" || scheme == "about") {
                        return false
                    }
                    if (scheme == "com.aimemorypass.agent" && url.host == "auth-callback") {
                        AndroidOSBridge.dispatchApkAuthCallback(url)
                        dismissPopupDialog(userCancelled = false)
                        return true
                    }
                    return true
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
                            val target = req?.url?.toString()
                            if (!target.isNullOrBlank() && (target.startsWith("https://") || target.startsWith("http://"))) {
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

    private fun attachOSBridge() {
        val webView = this.bridge?.webView ?: return
        val osBridge = AndroidOSBridge(this)
        AndroidOSBridge.attachWebView(webView)
        webView.removeJavascriptInterface("AndroidOSBridge")
        webView.addJavascriptInterface(osBridge, "AndroidOSBridge")
    }
}
