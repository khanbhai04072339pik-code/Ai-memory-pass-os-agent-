package com.aimemorypass.agent

import android.Manifest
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
        ensureAudioPermission()
    }

    override fun onResume() {
        super.onResume()
        attachOSBridge()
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

    private fun attachOSBridge() {
        val webView = this.bridge?.webView ?: return
        val osBridge = AndroidOSBridge(this)
        AndroidOSBridge.attachWebView(webView)
        webView.removeJavascriptInterface("AndroidOSBridge")
        webView.addJavascriptInterface(osBridge, "AndroidOSBridge")
    }
}
