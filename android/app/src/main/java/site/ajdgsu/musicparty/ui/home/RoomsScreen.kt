package site.ajdgsu.musicparty.ui.home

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import site.ajdgsu.musicparty.R
import site.ajdgsu.musicparty.data.RoomInfo

/** 房间列表。一屏一列，行高宽松，重点在房间名。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RoomsScreen(
    rooms: List<RoomInfo>,
    loading: Boolean,
    error: String?,
    joining: String?,
    onOpen: (RoomInfo) -> Unit,
    onRefresh: () -> Unit,
    onChangeServer: () -> Unit
) {
    Scaffold(
        contentWindowInsets = WindowInsets.safeDrawing,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.rooms_title)) },
                actions = {
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Outlined.Refresh, stringResource(R.string.action_refresh))
                    }
                    IconButton(onClick = onChangeServer) {
                        Icon(Icons.Outlined.Settings, stringResource(R.string.action_server))
                    }
                }
            )
        }
    ) { inner ->
        when {
            loading && rooms.isEmpty() -> Center { CircularProgressIndicator() }

            error != null && rooms.isEmpty() -> Center {
                Text(error, color = MaterialTheme.colorScheme.error)
                Spacer(Modifier.height(12.dp))
                TextButton(onClick = onRefresh) { Text(stringResource(R.string.action_retry)) }
            }

            rooms.isEmpty() -> Center {
                Text(
                    stringResource(R.string.rooms_empty),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            else -> LazyColumn(
                Modifier.fillMaxSize().padding(inner),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)
            ) {
                items(rooms, key = { it.id }) { room ->
                    ListItem(
                        headlineContent = {
                            Text(room.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        },
                        supportingContent = when {
                            room.mainRoom -> {
                                { Text(stringResource(R.string.room_main)) }
                            }
                            room.onlineCount > 0 -> {
                                { Text(stringResource(R.string.room_online, room.onlineCount)) }
                            }
                            !room.listed -> {
                                { Text(stringResource(R.string.room_unlisted)) }
                            }
                            else -> null
                        },
                        trailingContent = {
                            if (joining == room.id) {
                                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                            } else {
                                TextButton(onClick = { onOpen(room) }) {
                                    Text(stringResource(R.string.action_enter))
                                }
                            }
                        }
                    )
                    HorizontalDivider()
                }
            }
        }
    }
}

@Composable
private fun Center(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) { content() }
    }
}
