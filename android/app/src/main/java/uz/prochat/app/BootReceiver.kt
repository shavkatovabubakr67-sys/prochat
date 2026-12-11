package uz.prochat.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return

        val prefs = context.getSharedPreferences(
            ProchatNotificationService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val cookie = prefs.getString(ProchatNotificationService.KEY_AUTH_COOKIE, null)
        if (!cookie.isNullOrBlank()) {
            val svcIntent = Intent(context, ProchatNotificationService::class.java).apply {
                action = ProchatNotificationService.ACTION_START
            }
            try {
                ContextCompat.startForegroundService(context, svcIntent)
            } catch (_: Exception) {
            }
        }
    }
}
