package site.ajdgsu.musicparty.ui.room

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import site.ajdgsu.musicparty.R
import site.ajdgsu.musicparty.data.NowPlaying
import site.ajdgsu.musicparty.data.PlayerState
import site.ajdgsu.musicparty.data.QueueItem
import site.ajdgsu.musicparty.data.Track

/**
 * 房间页：正在播放 + 队列。
 *
 * 点歌进搜索页，队列可在原位删除。只读状态、只发指令，不做乐观更新。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RoomScreen(
    roomName: String,
    state: PlayerState,
    connected: Boolean,
    onSearch: () -> Unit,
    onNext: () -> Unit,
    onToggle: () -> Unit,
    onRemove: (String) -> Unit,
    onSeek: (Long) -> Unit,
    onReconnect: () -> Unit
) {
    val snackbar = remember { SnackbarHostState() }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        contentWindowInsets = WindowInsets.safeDrawing,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(roomName, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (!connected) {
                            Text(
                                stringResource(R.string.room_reconnecting),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.error
                            )
                        }
                    }
                },
                actions = {
                    if (!connected) {
                        TextButton(onClick = onReconnect) {
                            Text(stringResource(R.string.action_reconnect))
                        }
                    }
                }
            )
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = onSearch,
                icon = { Icon(Icons.Default.Add, null) },
                text = { Text(stringResource(R.string.action_add_song)) }
            )
        }
    ) { inner ->
        LazyColumn(
            Modifier.fillMaxSize().padding(inner),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 96.dp)
        ) {
            item {
                NowPlayingCard(
                    now = state.nowPlaying,
                    paused = state.isPaused,
                    loading = state.isLoading,
                    positionMs = state.positionMs,
                    onToggle = onToggle,
                    onNext = onNext
                )
            }

            if (state.queue.isEmpty()) {
                item {
                    Box(
                        Modifier.fillMaxWidth().padding(vertical = 32.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            stringResource(R.string.queue_empty),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            } else {
                item {
                    Text(
                        stringResource(R.string.queue_title),
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 8.dp, bottom = 8.dp)
                    )
                }
                itemsIndexed(state.queue, key = { _, q -> q.queueId }) { i, item ->
                    if (i > 0) HorizontalDivider()
                    QueueRow(item = item, onRemove = { onRemove(item.queueId) })
                }
            }
        }
    }
}

@Composable
private fun NowPlayingCard(
    now: NowPlaying?,
    paused: Boolean,
    loading: Boolean,
    positionMs: Long,
    onToggle: () -> Unit,
    onNext: () -> Unit
) {
    Column(Modifier.fillMaxWidth().padding(vertical = 12.dp)) {
        if (now == null) {
            Text(
                stringResource(R.string.room_idle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            return
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Cover(name = now.music.name)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    now.music.name,
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    now.music.artistLine,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (now.enqueuedByName != null) {
                    Text(
                        stringResource(R.string.queued_by, now.enqueuedByName),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onToggle, enabled = !loading) {
                if (loading) {
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                } else {
                    Icon(
                        if (paused) Icons.Default.PlayArrow else Icons.Default.Pause,
                        stringResource(if (paused) R.string.action_play else R.string.action_pause)
                    )
                }
            }
            IconButton(onClick = onNext) {
                Icon(Icons.Default.SkipNext, stringResource(R.string.action_next))
            }
            Spacer(Modifier.width(6.dp))
            Text(
                format(positionMs),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.width(6.dp))
            Text(
                format(now.music.duration),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun QueueRow(item: QueueItem, onRemove: () -> Unit) {
    ListItem(
        headlineContent = {
            Text(
                item.music.name,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                color = if (item.failed) MaterialTheme.colorScheme.error
                else MaterialTheme.colorScheme.onSurface
            )
        },
        supportingContent = {
            Text(
                if (item.failed) stringResource(R.string.queue_failed) else item.music.artistLine,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        },
        trailingContent = {
            TextButton(onClick = onRemove) { Text(stringResource(R.string.action_remove)) }
        }
    )
}

/** 无封面图时用首字占位，省一个图片库。 */
@Composable
fun Cover(name: String, size: Int = 56) {
    Box(
        Modifier.size(size.dp).padding(2.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            name.take(1).uppercase(),
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.primary
        )
    }
}

internal fun format(ms: Long): String {
    val total = ms / 1000
    return "%d:%02d".format(total / 60, total % 60)
}

/** 服务器给的是播放位置（毫秒），缺省当 0。 */
private val PlayerState.positionMs: Long
    get() = 0L

private val Track.durationMs: Long get() = duration

internal fun Track.subtitleFallback(): String = artistLine.ifBlank { platform }
