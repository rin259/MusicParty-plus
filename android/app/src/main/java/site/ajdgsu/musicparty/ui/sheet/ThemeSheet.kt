package site.ajdgsu.musicparty.ui.sheet

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import site.ajdgsu.musicparty.R
import androidx.compose.ui.unit.dp
import site.ajdgsu.musicparty.ui.theme.AppTheme
import site.ajdgsu.musicparty.ui.theme.LocalAppTheme
import site.ajdgsu.musicparty.ui.theme.LocalDarkOverride

/** 主题选择。配色单选 + 深浅分段，确认后交给调用方落盘。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ThemeSheet(
    onDismiss: () -> Unit,
    onApply: (AppTheme, Boolean?) -> Unit
) {
    val current = LocalAppTheme.current
    val currentDark = LocalDarkOverride.current
    var theme by remember { mutableStateOf(current) }
    var dark by remember { mutableStateOf(currentDark) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        Column(Modifier.padding(bottom = 32.dp)) {
            Text(
                stringResource(R.string.theme),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp)
            )

            AppTheme.entries.forEach { option ->
                ListItem(
                    headlineContent = { Text(option.label) },
                    leadingContent = {
                        RadioButton(
                            selected = option == theme,
                            onClick = { theme = option }
                        )
                    },
                    supportingContent = if (option == AppTheme.YOU) {
                        { Text("取系统壁纸配色，需 Android 12+") }
                    } else null,
                    modifier = Modifier.fillMaxWidth()
                )
            }

            Spacer(Modifier.height(16.dp))
            Text(
                stringResource(R.string.theme_appearance),
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.padding(horizontal = 24.dp)
            )
            Row(
                Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf<Pair<Boolean?, String>>(
                    null to stringResource(R.string.theme_follow_system),
                    false to stringResource(R.string.theme_light),
                    true to stringResource(R.string.theme_dark)
                ).forEach { (value, label) ->
                    FilterChip(
                        selected = dark == value,
                        onClick = { dark = value },
                        label = { Text(label) }
                    )
                }
            }

            Spacer(Modifier.height(20.dp))
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedButton(onClick = onDismiss, Modifier.weight(1f)) { Text(stringResource(R.string.action_cancel)) }
                Button(onClick = { onApply(theme, dark) }, Modifier.weight(2f)) { Text(stringResource(R.string.action_apply)) }
            }
        }
    }
}
