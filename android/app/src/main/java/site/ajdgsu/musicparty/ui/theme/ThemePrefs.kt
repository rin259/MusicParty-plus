package site.ajdgsu.musicparty.ui.theme

import android.content.Context
import androidx.compose.runtime.staticCompositionLocalOf

/** 主题偏好。全局持有，连接页与正文共用。 */
object ThemePrefs {

    private const val PREFS = "musicparty_theme"
    private const val KEY_THEME = "theme"
    private const val KEY_DARK = "dark"

    fun theme(context: Context): AppTheme {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_THEME, AppTheme.YOU.key)
        return AppTheme.entries.firstOrNull { it.key == raw } ?: AppTheme.YOU
    }

    /** null = 跟随系统。 */
    fun dark(context: Context): Boolean? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return if (raw.contains(KEY_DARK)) raw.getBoolean(KEY_DARK, false) else null
    }

    fun save(context: Context, theme: AppTheme, dark: Boolean?) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply {
            putString(KEY_THEME, theme.key)
            if (dark == null) remove(KEY_DARK) else putBoolean(KEY_DARK, dark)
        }.apply()
    }
}

/** 当前主题，供界面读取以渲染选择器。 */
val LocalAppTheme = staticCompositionLocalOf { AppTheme.YOU }
val LocalDarkOverride = staticCompositionLocalOf<Boolean?> { null }

/** 按偏好取 XML 主题，状态栏与 Compose 同深浅。 */
@androidx.annotation.StyleRes
fun themeOf(context: android.content.Context): Int {
    val dark = ThemePrefs.dark(context) ?: (
        (context.resources.configuration.uiMode and
            android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        )
    return if (dark) site.ajdgsu.musicparty.R.style.Theme_MusicParty_Dark
    else site.ajdgsu.musicparty.R.style.Theme_MusicParty
}
