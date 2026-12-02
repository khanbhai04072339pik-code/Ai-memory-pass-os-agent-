package com.aimemorypass.agent

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    companion object {
        private const val REQ_RECORD_AUDIO = 4102
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
