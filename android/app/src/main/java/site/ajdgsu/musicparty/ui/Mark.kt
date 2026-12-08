package site.ajdgsu.musicparty.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * 标识：方块右下角斜切。
 *
 * 用 Canvas 画，与网页 favicon 同一个形（M14 14h36v26l-10 10H14z）：
 * 右边先下到 74%，再斜切 45° 收回底边。
 */
@Composable
fun Mark(
    size: Dp = 30.dp,
    color: Color = MaterialTheme.colorScheme.primary,
    modifier: Modifier = Modifier
) {
    Canvas(modifier.size(size)) {
        val full = this.size.width
        val cut = full * 0.278f
        val path = Path().apply {
            moveTo(0f, 0f)
            lineTo(full, 0f)
            lineTo(full, full - cut)
            lineTo(full - cut, full)
            lineTo(0f, full)
            close()
        }
        drawPath(path, color)
    }
}
