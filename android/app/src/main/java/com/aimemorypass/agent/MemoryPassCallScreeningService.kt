package com.aimemorypass.agent

import android.os.Build
import android.telecom.Call
import android.telecom.CallScreeningService
import androidx.annotation.RequiresApi
import org.json.JSONObject

@RequiresApi(Build.VERSION_CODES.N)
class MemoryPassCallScreeningService : CallScreeningService() {

    override fun onScreenCall(callDetails: Call.Details) {
        val handle = callDetails.handle?.schemeSpecificPart ?: "Unknown"
        val isUnknownCaller = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            callDetails.contactDisplayName.isNullOrBlank()
        } else {
            true
        }

        val eventPayload = JSONObject().apply {
            put("type", "incoming_unknown_call")
            put("callerNumber", handle)
            put("isUnknown", isUnknownCaller)
            put("timestamp", System.currentTimeMillis())
        }.toString()

        if (isUnknownCaller) {
            AndroidOSBridge.emitEventToWeb(
                "call_screen_${System.currentTimeMillis()}",
                "incoming_call_screened",
                "AI Call Secretary intercepting unknown number: $handle",
                eventPayload
            )
        }

        // Allow call connection while keeping Call Secretary notification active (non-destructive)
        val response = CallResponse.Builder()
            .setDisallowCall(false)
            .setSkipCallLog(false)
            .setSkipNotification(false)
            .build()

        respondToCall(callDetails, response)
    }
}
