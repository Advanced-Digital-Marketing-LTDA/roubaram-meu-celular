package br.com.roubarammeucelular.feature.settings

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import br.com.roubarammeucelular.CrashLogger
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.ui.ConfirmTextButton
import java.io.IOException
import java.util.concurrent.Executors

/**
 * Asks for the camera and scans until [decode] gives a result. A QR code it gives null for shows the [invalid] text.
 * [onResult] is called once, off the main thread.
 */
@Composable
fun <T : Any> QrScanner(
    @StringRes hint: Int, @StringRes invalid: Int, decode: (ByteArray) -> T?, onResult: (T) -> Unit
) {
    val context = LocalContext.current
    var hasCameraPermission by remember {
        mutableStateOf(context.hasCamera())
    }
    val activity = LocalActivity.current
    // Android stops asking after the permission is refused for good; only the app's settings can grant it then.
    var refusedForGood by remember { mutableStateOf(false) }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
        refusedForGood = !granted && activity?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == false
    }
    val settingsLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { hasCameraPermission = context.hasCamera() }
    var cameraFailed by remember { mutableStateOf(false) }
    var invalidQrShown by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (!hasCameraPermission) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    if (hasCameraPermission) {
        CameraScanner(
            decode = decode,
            onResult = onResult,
            onInvalid = { invalidQrShown = true },
            onCameraState = { failed -> cameraFailed = failed }
        )
        Spacer(Modifier.height(12.dp))
        // One text for both, because a screen reader announces a text that changes.
        Text(
            stringResource(if (cameraFailed) R.string.camera_failed else hint),
            Modifier.semantics { liveRegion = LiveRegionMode.Assertive },
            color = if (cameraFailed) MaterialTheme.colorScheme.error else Color.Unspecified,
            style = MaterialTheme.typography.bodyMedium
        )
    } else {
        Spacer(Modifier.height(24.dp))
        Text(
            stringResource(R.string.sync_camera_permission_needed),
            style = MaterialTheme.typography.bodyMedium
        )
        Spacer(Modifier.height(12.dp))
        Button({
            if (refusedForGood) {
                settingsLauncher.launch(
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                )
            } else {
                permissionLauncher.launch(Manifest.permission.CAMERA)
            }
        }) {
            Text(stringResource(if (refusedForGood) R.string.camera_open_settings else R.string.sync_grant_camera))
        }
    }

    if (invalidQrShown) {
        AlertDialog(
            onDismissRequest = { invalidQrShown = false },
            title = { Text(stringResource(R.string.error)) },
            text = { Text(stringResource(invalid)) },
            confirmButton = {
                ConfirmTextButton { invalidQrShown = false }
            }
        )
    }
}

private fun Context.hasCamera() =
    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

@Composable
private fun <T : Any> CameraScanner(
    decode: (ByteArray) -> T?,
    onResult: (T) -> Unit,
    onInvalid: () -> Unit,
    onCameraState: (failed: Boolean) -> Unit
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val cameraProviderState = remember { mutableStateOf<ProcessCameraProvider?>(null) }
    var scanning by remember { mutableStateOf(true) }
    // The last foreign/invalid QR, to handle it only once while it stays in view
    var lastInvalid by remember { mutableStateOf<ByteArray?>(null) }
    // Set when the composable is disposed before the camera finished binding
    val disposed = remember { java.util.concurrent.atomic.AtomicBoolean(false) }

    DisposableEffect(Unit) {
        onDispose {
            disposed.set(true)
            cameraProviderState.value?.unbindAll()
            executor.shutdown()
        }
    }

    AndroidView(
        factory = { ctx ->
            val previewView = PreviewView(ctx)
            val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)
            cameraProviderFuture.addListener({
                if (disposed.get()) {
                    // Composable left while camera was starting; don't leak the binding
                    return@addListener
                }
                val preview = Preview.Builder().build().also {
                    it.surfaceProvider = previewView.surfaceProvider
                }
                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                analysis.setAnalyzer(executor) { imageProxy ->
                    imageProxy.use {
                        if (scanning) {
                            val bytes = QrUtils.decodeImageProxy(it)
                            if (bytes != null && !bytes.contentEquals(lastInvalid)) {
                                val result = decode(bytes)
                                if (result != null) {
                                    scanning = false
                                    onResult(result)
                                } else {
                                    lastInvalid = bytes
                                    onInvalid()
                                }
                            }
                        }
                    }
                }
                try {
                    val cameraProvider = cameraProviderFuture.get()
                    cameraProviderState.value = cameraProvider
                    cameraProvider.unbindAll()
                    val camera = cameraProvider.bindToLifecycle(
                        lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis
                    )
                    // The camera opens later, and reports here when another app or a policy keeps it closed.
                    camera.cameraInfo.cameraState.observe(lifecycleOwner) { state ->
                        state.error?.let { CrashLogger.log(IOException("Camera error ${it.code}", it.cause)) }
                        onCameraState(state.error != null)
                    }
                } catch (e: Exception) {
                    CrashLogger.log(e)
                    onCameraState(true)
                }
            }, ContextCompat.getMainExecutor(ctx))
            previewView
        },
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(1f)
            .padding(8.dp)
    )
}
