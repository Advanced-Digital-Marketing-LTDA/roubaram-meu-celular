package br.com.roubarammeucelular.feature.settings

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import br.com.roubarammeucelular.CrashLogger
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.ui.CancelTextButton
import br.com.roubarammeucelular.ui.ConfirmTextButton
import br.com.roubarammeucelular.ui.FunctionItem
import br.com.roubarammeucelular.ui.MyScaffold
import br.com.roubarammeucelular.ui.MySmallTitleScaffold
import br.com.roubarammeucelular.ui.navigation.Destination

@Composable
fun SettingsSyncScreen(
    vm: SettingsViewModel, navigate: (Destination) -> Unit, onNavigateUp: () -> Unit
) {
    MyScaffold(R.string.sync_transfer, onNavigateUp, 0.dp) {
        FunctionItem(
            R.string.sync_export_title,
            stringResource(R.string.sync_export_desc),
            R.drawable.qr_code_fill0
        ) {
            vm.clearSyncExport()
            vm.buildSyncQr()
            navigate(Destination.ExportSettings)
        }
        FunctionItem(
            R.string.sync_import_title,
            stringResource(R.string.sync_import_desc),
            R.drawable.qr_code_scanner_fill0
        ) {
            navigate(Destination.ImportSettings)
        }
    }
}

@Composable
fun ExportSettingsScreen(
    qrBitmap: android.graphics.Bitmap?,
    summary: QrCodeSummary?,
    onNavigateUp: () -> Unit
) {
    MySmallTitleScaffold(R.string.export, onNavigateUp) {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (qrBitmap != null && summary != null) {
                Image(
                    bitmap = qrBitmap.asImageBitmap(),
                    contentDescription = null,
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .padding(16.dp),
                    filterQuality = FilterQuality.None // QR codes need crisp module edges
                )
                Text(
                    stringResource(
                        R.string.sync_export_summary,
                        summary.rules,
                        stringResource(
                            if (summary.totp) R.string.sync_totp_included
                            else R.string.sync_totp_not_included
                        )
                    ),
                    style = MaterialTheme.typography.bodyMedium
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    stringResource(R.string.sync_export_warning),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error
                )
            } else {
                Spacer(Modifier.height(48.dp))
                CircularProgressIndicator()
                Spacer(Modifier.height(16.dp))
                Text(stringResource(R.string.sync_export_generating))
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
fun ImportSettingsScreen(vm: SettingsViewModel, onNavigateUp: () -> Unit) {
    // Pending scanned payload waiting for user confirmation
    var pendingPayload by remember { mutableStateOf<SyncPayload?>(null) }
    val importResult by vm.syncImportResult.collectAsState()

    DisposableEffect(Unit) { onDispose { vm.clearSyncImportResult() } }

    MySmallTitleScaffold(R.string.import_str, onNavigateUp) {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            QrScanner(
                hint = R.string.sync_import_hint,
                invalid = R.string.sync_import_invalid,
                decode = {
                    try {
                        SyncCodec.decode(it)
                    } catch (e: SyncCodec.InvalidPayloadException) {
                        CrashLogger.log(e)
                        null
                    }
                },
                onResult = { pendingPayload = it }
            )
            Spacer(Modifier.height(24.dp))
        }
    }

    // Confirmation dialog: show summary, require explicit replace
    pendingPayload?.let { payload ->
        val (validRules, skipped) = SyncCodec.validate(payload)
        val totpIncluded = payload.totpSecret.isNotEmpty() &&
                SyncCodec.isValidTotpSecret(payload.totpSecret)
        AlertDialog(
            onDismissRequest = { pendingPayload = null },
            title = { Text(stringResource(R.string.sync_import_confirm_title)) },
            text = {
                Column {
                    Text(
                        stringResource(
                            R.string.sync_import_confirm_msg,
                            validRules.size,
                            stringResource(
                                if (totpIncluded) R.string.sync_totp_included
                                else R.string.sync_totp_not_included
                            )
                        )
                    )
                    if (skipped > 0) {
                        Spacer(Modifier.height(4.dp))
                        Text(
                            stringResource(R.string.sync_import_skipped, skipped),
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        stringResource(R.string.sync_import_replace_warning),
                        color = MaterialTheme.colorScheme.error
                    )
                }
            },
            confirmButton = {
                TextButton({
                    vm.importSyncPayload(payload)
                    pendingPayload = null
                }) {
                    Text(stringResource(R.string.import_str))
                }
            },
            dismissButton = {
                CancelTextButton { pendingPayload = null }
            }
        )
    }

    // Import result confirmation
    importResult?.let { result ->
        AlertDialog(
            onDismissRequest = {},
            title = { Text(stringResource(R.string.sync_import_title)) },
            text = {
                Text(
                    stringResource(
                        R.string.sync_import_result,
                        result.rulesImported,
                        stringResource(
                            if (result.totpImported) R.string.sync_totp_included
                            else R.string.sync_totp_not_included
                        ),
                        result.rulesSkipped
                    )
                )
            },
            confirmButton = {
                ConfirmTextButton(onClick = onNavigateUp)
            }
        )
    }
}
