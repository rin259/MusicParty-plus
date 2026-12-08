package site.ajdgsu.musicparty.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * 可选主题。只有主色一个变量，其余全部走 Material 3 原生表面色阶。
 * 存 key 而非序号，增删项不会挪动用户的选择。
 */
enum class AppTheme(val key: String, val label: String, val accent: Color) {
    YOU("you", "跟随壁纸", Color(0xFFB34700)),
    EMBER("ember", "炭火", Color(0xFFB34700)),
    OCEAN("ocean", "深海", Color(0xFF0F6C8E)),
    MOSS("moss", "苔原", Color(0xFF4A6B2F)),
    PAPER("paper", "纸墨", Color(0xFF45474B))
}
