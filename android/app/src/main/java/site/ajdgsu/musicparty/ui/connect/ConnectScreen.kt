package site.ajdgsu.musicparty.ui.connect

import android.webkit.WebView
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import site.ajdgsu.musicparty.R
import site.ajdgsu.musicparty.UrlNormalizer
import site.ajdgsu.musicparty.ui.Mark

/**
 * 连接页。只用原生组件：OutlinedTextField、Button、ListItem 式 Row、LazyColumn。
 *
 * 协议前缀不单列，写进输入框的 prefix；内网 IP 自动走 http。
 */
@Composable
fun ConnectScreen(
    recent: List<String>,
    initialText: String,
    onConnect: (String, (Boolean) -> Unit) -> Unit,
    onForget: (String) -> Unit,
    onClearRecent: () -> Unit,
    onStartScan: (found: (String, String) -> Unit, done: () -> Unit) -> Unit,
    onTheme: () -> Unit
) {
    var text by remember { mutableStateOf(initialText) }
    var busy by remember { mutableStateOf(false) }
    var scanning by remember { mutableStateOf(false) }
    var lanFound by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }

    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val errorInvalid = stringResource(R.string.connect_err_invalid)
    val errorEmpty = stringResource(R.string.connect_err_empty)
    val errorUnreachable = stringResource(R.string.connect_err_unreachable)

    val scheme = if (UrlNormalizer.isPrivate(text)) "http://" else "https://"
    val normalized = UrlNormalizer.normalize(text, scheme)
    val showInvalid = text.isNotBlank() && normalized == null

    fun say(msg: String) {
        scope.launch { snackbar.showSnackbar(msg) }
    }

    fun submit() {
        if (busy) return
        if (text.isBlank()) return say(errorEmpty)
        val url = normalized ?: return say(errorInvalid)
        busy = true
        onConnect(url) { ok ->
            busy = false
            if (!ok) say(errorUnreachable)
        }
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        contentWindowInsets = WindowInsets.safeDrawing
    ) { inner ->
        LazyColumn(
            Modifier.fillMaxSize().padding(inner).imePadding(),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(
                start = 24.dp, end = 24.dp, top = 16.dp, bottom = 32.dp
            ),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            item {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Mark(size = 24.dp)
                    Spacer(Modifier.width(10.dp))
                    Text(
                        stringResource(R.string.app_name),
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = onTheme) {
                        Icon(Icons.Outlined.Palette, stringResource(R.string.theme))
                    }
                    IconButton(
                        onClick = {
                            if (scanning) scanning = false
                            else {
                                scanning = true
                                lanFound = emptyList()
                                onStartScan(
                                    { u, n -> lanFound = lanFound + (u to n) },
                                    { scanning = false }
                                )
                            }
                        }
                    ) {
                        Icon(Icons.Outlined.Wifi, stringResource(R.string.connect_lan))
                    }
                }
            }

            item { Spacer(Modifier.height(16.dp)) }

            item {
                Text(
                    stringResource(R.string.connect_title),
                    style = MaterialTheme.typography.headlineLarge
                )
            }

            item { Spacer(Modifier.height(4.dp)) }

            item {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    label = { Text(stringResource(R.string.connect_label)) },
                    placeholder = { Text(stringResource(R.string.connect_hint)) },
                    // leadingIcon 自带槽位但没有内距，补一层以免贴左边框
                    leadingIcon = {
                        Text(
                            scheme,
                            style = MaterialTheme.typography.labelLarge,
                            modifier = Modifier.padding(start = 16.dp)
                        )
                    },
                    singleLine = true,
                    enabled = !busy,
                    isError = showInvalid,
                    supportingText = {
                        Text(if (showInvalid) errorInvalid else stringResource(R.string.connect_hint_help))
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Uri,
                        imeAction = ImeAction.Go
                    ),
                    keyboardActions = KeyboardActions(onGo = { submit() }),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            item { Spacer(Modifier.height(4.dp)) }

            item {
                Button(
                    onClick = { submit() },
                    enabled = normalized != null && !busy,
                    modifier = Modifier.fillMaxWidth().height(52.dp)
                ) {
                    if (busy) {
                        CircularProgressIndicator(
                            Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(stringResource(if (busy) R.string.connect_connecting else R.string.connect_action))
                }
            }

            if (scanning) {
                item {
                    Row(
                        Modifier.padding(top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text(
                            stringResource(R.string.connect_lan_scanning),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            if (lanFound.isNotEmpty()) {
                item { SectionHeader(stringResource(R.string.connect_lan)) }
                items(lanFound, key = { it.first }) { (url, name) ->
                    ServerRow(
                        display = UrlNormalizer.display(url),
                        secondary = name,
                        onClick = { text = UrlNormalizer.display(url) }
                    )
                }
            }

            if (recent.isNotEmpty()) {
                item {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        SectionHeader(stringResource(R.string.connect_recent), Modifier.weight(1f))
                        TextButton(onClick = onClearRecent) {
                            Text(stringResource(R.string.connect_clear_all))
                        }
                    }
                }
                itemsIndexed(recent, key = { _, u -> u }) { i, url ->
                    if (i > 0) HorizontalDivider()
                    ServerRow(
                        display = UrlNormalizer.display(url),
                        secondary = null,
                        onClick = { text = UrlNormalizer.display(url) },
                        onDelete = { onForget(url) }
                    )
                }
            }
        }
    }
}

@Composable
private fun SectionHeader(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(top = 16.dp, bottom = 4.dp)
    )
}

/** 一行服务器：点击填入，右侧可删。 */
@Composable
private fun ServerRow(
    display: String,
    secondary: String?,
    onClick: () -> Unit,
    onDelete: (() -> Unit)? = null
) {
    Row(
        Modifier.fillMaxWidth().height(56.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                display,
                style = MaterialTheme.typography.bodyLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (secondary != null) {
                Text(
                    secondary,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        if (onDelete != null) {
            IconButton(onClick = onDelete) {
                Icon(Icons.Outlined.Close, stringResource(R.string.connect_forget))
            }
        }
        TextButton(onClick = onClick) { Text(stringResource(R.string.connect_action)) }
    }
}
