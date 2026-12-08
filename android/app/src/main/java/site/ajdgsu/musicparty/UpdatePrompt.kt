package site.ajdgsu.musicparty

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.LayoutInflater
import androidx.appcompat.app.AlertDialog
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

/**
 * 更新检查的界面部分。检查本身在 [Updater]，这里只负责询问与启动下载。
 */
object UpdatePrompt {

    // 六小时最多自动查一次。首次安装 lastCheck=0 会立刻查，便于新用户直接拿到最新版。
    private const val CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000L

    fun maybeCheck(activity: androidx.appcompat.app.AppCompatActivity) {
        val due = System.currentTimeMillis() - Updater.lastCheck(activity) > CHECK_INTERVAL_MS
        if (!due) return
        check(activity, silent = true)
    }

    fun check(activity: androidx.appcompat.app.AppCompatActivity, silent: Boolean = false) {
        activity.lifecycleScope.launch {
            val release = Updater.fetchLatest()
            Updater.markChecked(activity)
            if (release == null) {
                if (!silent) toast(activity, activity.getString(R.string.update_failed))
                return@launch
            }
            val newer = Updater.isNewer(release.version, BuildConfig.VERSION_NAME)
            if (!newer || release.version == Updater.skipped(activity)) {
                if (!silent) toast(activity, "已是最新版本")
                return@launch
            }
            prompt(activity, release)
        }
    }

    private fun prompt(activity: androidx.appcompat.app.AppCompatActivity, release: Updater.Release) {
        val body = LayoutInflater.from(activity).inflate(R.layout.dialog_update, null)
        body.findViewById<android.widget.TextView>(R.id.version).text =
            "${BuildConfig.VERSION_NAME} → ${release.version}"
        body.findViewById<android.widget.TextView>(R.id.notes).text = release.notes.take(600)

        AlertDialog.Builder(activity)
            .setTitle(R.string.update_title)
            .setView(body)
            .setPositiveButton(R.string.update_now) { _, _ -> start(activity, release) }
            .setNegativeButton(R.string.update_later, null)
            .setNeutralButton(R.string.update_skip) { _, _ -> Updater.skip(activity, release.version) }
            .show()
    }

    private fun start(activity: androidx.appcompat.app.AppCompatActivity, release: Updater.Release) {
        // Android 8+ 必须由用户允许该来源安装
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            toast(activity, activity.getString(R.string.update_no_perm))
            runCatching {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}")
                    )
                )
            }
            return
        }

        val id = Updater.download(activity, release)
        if (id <= 0) {
            toast(activity, activity.getString(R.string.update_failed))
            return
        }
        Updater.registerInstallReceiver(activity, id, release.version)
        toast(activity, activity.getString(R.string.update_downloading))
    }

    private fun toast(activity: Context, message: String) =
        android.widget.Toast.makeText(activity, message, android.widget.Toast.LENGTH_SHORT).show()
}
