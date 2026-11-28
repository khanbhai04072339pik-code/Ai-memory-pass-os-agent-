package com.aimemorypass.agent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.speech.tts.TextToSpeech
import java.util.Locale

class MemoryPassAlarmReceiver : BroadcastReceiver(), TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null
    private var pendingMessage: String = "Reminder from AI Memory Pass."
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onReceive(context: Context, intent: Intent) {
        pendingMessage = intent.getStringExtra("spokenMessage") ?: "Reminder from AI Memory Pass."
        val title = intent.getStringExtra("title") ?: "AI Memory Pass Alarm"

        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        wakeLock = pm?.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
            "AIMemoryPass:AlarmWakeLock"
        )
        wakeLock?.acquire(30_000L)

        tts = TextToSpeech(context.applicationContext, this)

        AndroidOSBridge.emitEventToWeb(
            "alarm_${System.currentTimeMillis()}",
            "voice_alarm_triggered",
            "$title: $pendingMessage",
            pendingMessage
        )
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale("en", "IN")
            tts?.speak(pendingMessage, TextToSpeech.QUEUE_FLUSH, null, "MEMORY_PASS_ALARM")
        }
    }
}
