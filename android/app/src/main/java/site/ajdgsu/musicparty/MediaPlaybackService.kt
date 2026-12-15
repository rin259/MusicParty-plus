package site.ajdgsu.musicparty

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.ServiceCompat

/**
 * 前台服务：让系统把 app 视为"正在播放媒体"，退后台/锁屏时不节流、不杀进程。
 * 前台通知复用 MediaSessionManager 的媒体通知（同一个 NOTIF_ID），不重复。
 * 音频本体在 WebView 里，本服务只负责保活 + 承载媒体通知。
 */
class MediaPlaybackService : Service() {

    private var foreground = false

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        val hasTrack = MediaSessionManager.hasTrack()
        if (hasTrack && !foreground) {
            ServiceCompat.startForeground(this, MediaSessionManager.NOTIF_ID,
                MediaSessionManager.currentNotification(),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
            foreground = true
            MediaSessionManager.setForeground(true)
        }
        if (!hasTrack) stopSelf(startId)
        else if (action != null) MediaSessionManager.control(action)
        return START_NOT_STICKY
    }
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        MediaSessionManager.setForeground(false)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    /**
     * 划掉最近任务：进程会被前台服务保活，WebView 里的音频也不会自己停，
     * 所以这里显式释放播放器并结束服务。
     */
    override fun onTaskRemoved(rootIntent: Intent?) {
        MusicBridge.release()
        MediaSessionManager.destroy()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }
}
