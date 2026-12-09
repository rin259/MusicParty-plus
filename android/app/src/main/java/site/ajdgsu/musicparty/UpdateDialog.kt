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
object UpdateDialog {

    // 十分钟最多自动查一次。原来六小时 + 只在启动时查 = 开一整天都可能一次都没有，
    // 加上「跳过此版」也只在跳过的那一版里生效，看起来就像永远不检查。
    private const val CHECK_INTERVAL_MS = 10 * 60 * 1000L

    /** 自动检查：有新版弹框，没有就静默。 */
    fun maybeCheck(activity: androidx.appcompat.app.AppCompatActivity) {
        val due = System.currentTimeMillis() - Updater.lastCheck(activity) > CHECK_INTERVAL_MS
        if (!due) return
        check(activity, silent = true)
    }

    /**
     * @param silent 由 [maybeCheck] 触发；命令行点进来的手动检查必须给出结果，
     *               不能「点了没反应」，所以那时 silent=false。
     */
    fun check(activity: androidx.appcompat.app.AppCompatActivity, silent: Boolean = false) {
        activity.lifecycleScope.launch {
            val release = Updater.fetchLatest()
            Updater.markChecked(activity)
            if (release == null) {
                if (!silent) inform(activity, R.string.update_check_failed_title, activity.getString(R.string.update_check_failed_body))
                return@launch
            }
            val newer = Updater.isNewer(release.version, BuildConfig.VERSION_NAME)
            if (!newer) {
                if (!silent) inform(activity, R.string.update_latest_title, activity.getString(R.string.update_latest_body, BuildConfig.VERSION_NAME))
                return@launch
            }
            // 有新版就弹框。跳过记录只决定「要不要主动跳出来」与「是否还提示默认版本」，
            // 不能把整个弹框吞掉——否则手点了也是一片安静，比不弹更糟。
            val skipped = release.version == Updater.skipped(activity)
            if (silent && skipped) return@launch
            prompt(activity, release, skipped)
        }
    }

    /** 纯告知用的单按钮弹框。toast 一闪而过，结论必须留得住。 */
    private fun inform(
        activity: androidx.appcompat.app.AppCompatActivity,
        title: Int,
        body: CharSequence,
    ) {
        AlertDialog.Builder(activity)
            .setTitle(title)
            .setMessage(body)
            .setPositiveButton(R.string.update_ok, null)
            .show()
    }

    private fun prompt(
        activity: androidx.appcompat.app.AppCompatActivity,
        release: Updater.Release,
        skipped: Boolean = false,
    ) {
        val body = LayoutInflater.from(activity).inflate(R.layout.dialog_update, null)
        body.findViewById<android.widget.TextView>(R.id.version).text =
            "${BuildConfig.VERSION_NAME} → ${release.version}"
        val notesView = body.findViewById<android.widget.TextView>(R.id.notes)
        val notes = release.notes.trim()
        // 发文时没收过内文就不硬塞空行，直接显示「本次更新」
        notesView.text = notes.ifEmpty { activity.getString(R.string.update_notes_empty) }

        AlertDialog.Builder(activity)
            .setTitle(if (skipped) R.string.update_skipped_title else R.string.update_found_title)
            .setView(body)
            .setPositiveButton(if (skipped) R.string.update_install_now else R.string.update_now) { _, _ ->
                if (skipped) Updater.unskip(activity)
                start(activity, release)
            }
            .setNegativeButton(R.string.update_later, null)
            .setNeutralButton(R.string.update_skip) { _, _ -> Updater.skip(activity, release.version) }
            .show()
    }

    private fun start(activity: androidx.appcompat.app.AppCompatActivity, release: Updater.Release) {
        // Android 8+ 必须由用户允许该来源安装
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            // toast 一闪而过，用户回来还是不知道要干什么；改成说清楚再加个直达按钮
            AlertDialog.Builder(activity)
                .setTitle(R.string.update_perm_title)
                .setMessage(R.string.update_perm_body)
                .setPositiveButton(R.string.update_go_settings) { _, _ -> openInstallSettings(activity) }
                .setNegativeButton(R.string.update_later, null)
                .show()
            return
        }

        val id = Updater.download(activity, release)
        if (id <= 0) {
            AlertDialog.Builder(activity)
                .setTitle(R.string.update_download_failed_title)
                .setMessage(R.string.update_download_failed_body)
                .setPositiveButton(R.string.update_retry) { _, _ -> start(activity, release) }
                .setNegativeButton(R.string.update_later, null)
                .show()
            return
        }
        Updater.registerInstallReceiver(activity, id, release.version)
        toast(activity, activity.getString(R.string.update_downloading))
    }

    private fun openInstallSettings(activity: androidx.appcompat.app.AppCompatActivity) {
        runCatching {
            activity.startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${activity.packageName}")
                )
            )
        }
    }

    private fun toast(activity: Context, message: String) =
        android.widget.Toast.makeText(activity, message, android.widget.Toast.LENGTH_SHORT).show()
}
