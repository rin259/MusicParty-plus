package site.ajdgsu.musicparty.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

/**
 * 主题。全部来自 Material 3 原生方案，不自造色板：
 * 「跟随壁纸」用系统动态取色（Android 12+），其余以框架原生深浅方案为底，
 * 只替换 primary 一处，其余表面色阶、轮廓、容器色全部保持原生。
 */
@Composable
fun MusicPartyTheme(
    theme: AppTheme = LocalAppTheme.current,
    darkOverride: Boolean? = LocalDarkOverride.current,
    content: @Composable () -> Unit
) {
    val dark = darkOverride ?: isSystemInDarkTheme()
    val ctx = LocalContext.current

    val scheme = when {
        theme == AppTheme.YOU && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
            if (dark) dynamicDarkColorScheme(ctx) else dynamicLightColorScheme(ctx)
        dark -> darkColorScheme().withAccent(theme.accent, true)
        else -> lightColorScheme().withAccent(theme.accent, false)
    }

    CompositionLocalProvider(
        LocalAppTheme provides theme,
        LocalDarkOverride provides darkOverride
    ) {
        MaterialTheme(colorScheme = scheme, content = content)
    }
}

/** 原生方案只换主色三角，其余槽位不动。 */
private fun androidx.compose.material3.ColorScheme.withAccent(
    accent: Color,
    dark: Boolean
) = if (dark) {
    copy(
        primary = accent.copy(alpha = 0.85f),
        onPrimary = Color.Black,
        primaryContainer = accent.copy(alpha = 0.30f),
        onPrimaryContainer = Color.White
    )
} else {
    copy(
        primary = accent,
        onPrimary = Color.White,
        primaryContainer = accent.copy(alpha = 0.14f),
        onPrimaryContainer = Color.Black
    )
}
