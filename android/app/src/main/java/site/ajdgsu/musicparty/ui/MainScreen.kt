package site.ajdgsu.musicparty.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import site.ajdgsu.musicparty.R

sealed interface SplashState {
    data object Booting : SplashState
    data class Loading(val host: String) : SplashState
    data class Failed(val host: String) : SplashState
}

@Composable
fun MainScreen(
    splash: SplashState,
    webVisible: Boolean,
    errorDetail: String?,
    onWebViewReady: (android.webkit.WebView) -> Unit,
    onRetry: () -> Unit,
    onChangeServer: () -> Unit
) {
    Box(Modifier.fillMaxSize()) {
        if (webVisible) {
            site.ajdgsu.musicparty.ui.web.WebHost(onWebViewReady)
        }
        when (splash) {
            SplashState.Booting -> Centered {}
            is SplashState.Loading -> Centered {
                Text(
                    stringResource(R.string.splash_ready),
                    style = MaterialTheme.typography.titleMedium
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    splash.host,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(24.dp))
                LinearProgressIndicator(Modifier.width(160.dp))
            }
            is SplashState.Failed -> Centered {
                Text(
                    stringResource(R.string.splash_failed),
                    style = MaterialTheme.typography.titleMedium
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    splash.host,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(24.dp))
                Button(onClick = onRetry) { Text(stringResource(R.string.error_retry)) }
                TextButton(onClick = onChangeServer) {
                    Text(stringResource(R.string.error_change_server))
                }
            }
        }
        if (errorDetail != null) ErrorPane(errorDetail, onRetry, onChangeServer)
    }
}

@Composable
private fun Centered(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) { content() }
}

@Composable
private fun ErrorPane(detail: String, onRetry: () -> Unit, onChange: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(stringResource(R.string.error_title), style = MaterialTheme.typography.headlineSmall)
        Spacer(Modifier.height(8.dp))
        Text(
            detail,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(24.dp))
        Button(onClick = onRetry, Modifier.fillMaxWidth()) {
            Text(stringResource(R.string.error_retry))
        }
        TextButton(onClick = onChange, Modifier.fillMaxWidth()) {
            Text(stringResource(R.string.error_change_server))
        }
    }
}
